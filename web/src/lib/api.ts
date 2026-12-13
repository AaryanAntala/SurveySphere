import type { Answer, Form, FormSummary, Health, LogEntry, Prefs, Question, ResponseSummary, Session, Text, TurnResult, User } from './types'

// Client for docs/V2.md §2. Sessions without a server (no /api/sessions) are kept locally so the
// UI still works end to end.

export class PipelineUnavailable extends Error {}
export type ApiErr = Error & { status?: number; code?: string }

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw Object.assign(new Error(body?.error?.message ?? res.statusText), { status: res.status, code: body?.error?.code })
  }
  return res.status === 204 ? (undefined as T) : (res.json() as Promise<T>)
}
// Kept for offline use: with no network (or when the request fails without an HTTP status), the last
// copy is served.
async function saved<T>(key: string, get: () => Promise<T>): Promise<T> {
  const offline = navigator.onLine ? null : localStorage.getItem(key)
  if (offline) return JSON.parse(offline) as T
  try {
    const v = await get()
    try {
      localStorage.setItem(key, JSON.stringify(v))
    } catch {} // storage full: it still works online
    return v
  } catch (e) {
    const copy = (e as ApiErr).status === undefined ? localStorage.getItem(key) : null
    if (copy) return JSON.parse(copy) as T
    throw e
  }
}
export const OFFLINE_KEYS = /^sb\.(forms|form\..+|user)$/ // the account's saved copies, cleared at log out

const send = (method: string, url: string, body?: unknown) =>
  fetch(url, { method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

// The sample survey file uses { code, en, hi } choices; v2 uses { code, label }. Accept both.
export function normaliseForm(f: any): Form {
  return {
    ...f,
    language: f.language ?? 'en',
    consistency: f.consistency ?? [],
    questions: (f.questions ?? []).map((q: any): Question => ({
      ...q,
      choices: q.choices?.map((c: any) => (c.label ? c : { code: c.code, label: { en: c.en, hi: c.hi }, aliases: c.aliases })),
    })),
  }
}

export const api = {
  health: () => fetch('/api/health').then((r) => json<Health>(r)),

  // ---- accounts ----
  me: () => fetch('/api/auth/me').then((r) => json<User>(r)),
  login: (username: string, password: string) => send('POST', '/api/auth/login', { username, password }).then((r) => json<User>(r)),
  signup: (username: string, password: string) => send('POST', '/api/auth/signup', { username, password }).then((r) => json<User>(r)),
  logout: () => send('POST', '/api/auth/logout').then((r) => json<void>(r)),
  updateMe: (prefs: Prefs) => send('PATCH', '/api/auth/me', prefs).then((r) => json<User>(r)),
  changePassword: (current: string, next: string) => send('POST', '/api/auth/password', { current, next }).then((r) => json<void>(r)),

  // ---- forms ----
  // The list, and every form in it whose saved copy is missing or older, so any of them opens offline.
  forms: () =>
    saved('sb.forms', () => fetch('/api/forms').then((r) => json<FormSummary[]>(r))).then((list) => {
      for (const f of list) {
        const copy = JSON.parse(localStorage.getItem(`sb.form.${f.id}`) ?? 'null') as Form | null
        if (navigator.onLine && (!copy || (copy.updatedAt ?? copy.createdAt ?? '') !== f.updatedAt)) api.form(f.id).catch(() => {}) // as the server dates the summary
      }
      return list
    }),
  form: (id: string) => saved(`sb.form.${id}`, () => fetch(`/api/forms/${id}`).then((r) => json<unknown>(r)).then(normaliseForm)),
  createForm: (f: Pick<Form, 'title' | 'language' | 'questions'>) => send('POST', '/api/forms', f).then((r) => json<unknown>(r)).then(normaliseForm),
  saveForm: (id: string, f: Pick<Form, 'title' | 'language' | 'questions'>) =>
    send('PUT', `/api/forms/${id}`, f).then((r) => json<unknown>(r)).then(normaliseForm),
  deleteForm: (id: string) => send('DELETE', `/api/forms/${id}`).then((r) => json<void>(r)),
  /** Turns on the form's share link (the same link each time) and returns its token. */
  shareForm: (id: string) => send('POST', `/api/forms/${id}/share`).then((r) => json<{ token: string }>(r)),
  unshareForm: (id: string) => send('DELETE', `/api/forms/${id}/share`).then((r) => json<void>(r)),
  /** A shared form, for anyone with the link (no login). */
  sharedForm: (token: string) => fetch(`/api/share/${encodeURIComponent(token)}`).then((r) => json<unknown>(r)).then(normaliseForm),
  duplicateForm: (id: string) => send('POST', `/api/forms/${id}/duplicate`).then((r) => json<unknown>(r)).then(normaliseForm),
  responses: (id: string) => fetch(`/api/forms/${id}/responses`).then((r) => json<ResponseSummary[]>(r)),
  exportUrl: (id: string, kind: 'csv' | 'zip') => `/api/forms/${id}/export.${kind}`,
  translate: (id: string, language: string) =>
    send('POST', `/api/forms/${id}/translate`, { language }).then((r) =>
      json<{ language: string; questions: Record<string, { label: string; choices?: Record<string, string> }> }>(r),
    ),
  draft: (description: string, language: string) =>
    send('POST', '/api/forms/draft', { description, language }).then((r) => json<{ title: Text; questions: Question[] }>(r)),

  // ---- demo survey (public) ----
  survey: (id: string) => fetch(`/api/surveys/${id}`).then((r) => json<unknown>(r)).then(normaliseForm),
  demoScript: (id: string) => fetch(`/api/surveys/${id}/demo`).then((r) => (r.ok ? r.json() : null)),

  // ---- sessions ----
  async createSession(input: { formId?: string; surveyId?: string; shareToken?: string; language: string; interviewer?: string; respondent?: string }): Promise<Session> {
    const res = await send('POST', '/api/sessions', { ...input, consent: true })
    if (res.status === 404) return localSession(input.formId ?? input.surveyId!, input.language)
    return json<Session>(res)
  },
  /** An interview recorded offline: its id and start time come from the phone, so sending it twice is safe. */
  syncSession: (input: { id: string; formId: string; language: string; interviewer?: string; respondent?: string; startedAt: string }) =>
    send('POST', '/api/sessions', { ...input, consent: true }).then((r) => json<Session>(r)),
  session: (id: string) => fetch(`/api/sessions/${id}`).then((r) => json<Session>(r)),
  deleteSession: (id: string) => send('DELETE', `/api/sessions/${id}`).then((r) => json<void>(r)),

  async turn(
    session: Session,
    input: { audio?: Blob; transcript?: string; askedQuestionId?: string; language?: string; speaker?: 'interviewer' | 'respondent'; review?: boolean },
  ): Promise<TurnResult> {
    if (session.id.startsWith('local-')) throw new PipelineUnavailable()
    const form = new FormData()
    if (input.audio) form.append('audio', input.audio, input.audio.type.includes('wav') ? 'turn.wav' : 'turn.webm')
    if (input.transcript) form.append('transcript', input.transcript)
    if (input.askedQuestionId) form.append('askedQuestionId', input.askedQuestionId)
    if (input.language) form.append('language', input.language)
    if (input.speaker) form.append('speaker', input.speaker)
    if (input.review !== undefined) form.append('review', String(input.review)) // which screen: "haan" confirms only on Review
    const res = await fetch(`/api/sessions/${session.id}/turns`, { method: 'POST', body: form })
    if (res.status === 404) throw new PipelineUnavailable()
    return json<TurnResult>(res)
  },

  async setAnswer(session: Session, a: Answer): Promise<Session> {
    if (session.id.startsWith('local-')) return applyLocal(session, [a])
    return json<Session>(await send('PATCH', `/api/sessions/${session.id}/answers/${a.questionId}`, { value: a.value }))
  },

  flipSpeaker: (session: Session, entry: LogEntry) =>
    send('PATCH', `/api/sessions/${session.id}/log/${entry.id}`, { speaker: entry.speaker === 'interviewer' ? 'respondent' : 'interviewer' }).then((r) =>
      json<Session>(r),
    ),

  async confirm(session: Session): Promise<Session> {
    if (session.id.startsWith('local-')) return { ...session, status: 'confirmed' }
    return json<Session>(await send('POST', `/api/sessions/${session.id}/confirm`))
  },

  clipUrl: (clipId: string) => `/api/clips/${clipId}`,
  /** Log a line the app said aloud (its question, intro or thank-you) so the conversation stays whole. */
  saidByApp: (sessionId: string, line: { text: string; language: string; translation?: string; questionId?: string }) =>
    send('POST', `/api/sessions/${sessionId}/said`, line).then((r) => json<Session>(r)),
  analytics: (formId?: string) => fetch(`/api/analytics${formId ? `?formId=${encodeURIComponent(formId)}` : ''}`).then((r) => json<any>(r)),
  /** The whole interview's audio; the server makes the speaker-separated transcript from it. */
  /** `key`: the same upload sent again (a retried sync) is kept once. */
  async uploadRecording(sessionId: string, audio: Blob, key?: string): Promise<Session> {
    const form = new FormData()
    form.append('audio', audio, audio.type.includes('mp4') ? 'interview.mp4' : 'interview.webm')
    return json(await fetch(`/api/sessions/${sessionId}/recording`, { method: 'POST', body: form, headers: key ? { 'idempotency-key': key } : undefined }))
  },
  translateText: (text: string, language: string) => send('POST', '/api/translate', { text, language }).then((r) => json<{ text: string }>(r)),
  /** Speech-to-text only: the clip's words and detected language. */
  async stt(audio: Blob, respondentLanguage?: string): Promise<{ text: string; language: string | null }> {
    const form = new FormData()
    form.append('audio', audio, audio.type.includes('wav') ? 'part.wav' : 'part.webm')
    if (respondentLanguage) form.append('language', respondentLanguage)
    return json(await fetch('/api/stt', { method: 'POST', body: form }))
  },
}

export function localSession(formId: string, language: string): Session {
  return {
    id: `local-${crypto.randomUUID().slice(0, 8)}`,
    surveyId: formId,
    formId,
    language,
    status: 'active',
    answers: {},
    prompts: [],
    turns: 0,
    createdAt: new Date().toISOString(),
    log: [],
  }
}

export function applyLocal(s: Session, updates: Answer[]): Session {
  const answers = { ...s.answers }
  for (const u of updates) answers[u.questionId] = u
  return { ...s, answers, turns: s.turns + 1 }
}
