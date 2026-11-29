import type { Answer, Health, Session, Survey, TurnResult } from './types'

// Thin client for docs/ARCHITECTURE.md §4. While the server's session routes (N1) aren't live,
// sessions are kept locally so the UI still works end to end (manual edits, demo, export).

export class PipelineUnavailable extends Error {}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw Object.assign(new Error(body?.error?.message ?? res.statusText), { status: res.status })
  }
  return res.json() as Promise<T>
}

export const api = {
  health: () => fetch('/api/health').then((r) => json<Health>(r)),
  surveys: () => fetch('/api/surveys').then((r) => json<{ id: string; title: Survey['title'] }[]>(r)),
  survey: (id: string) => fetch(`/api/surveys/${id}`).then((r) => json<Survey>(r)),

  async createSession(surveyId: string, language: string): Promise<Session> {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ surveyId, language, consent: true }),
    })
    if (res.status === 404) return localSession(surveyId, language)
    return json<Session>(res)
  },

  async turn(session: Session, input: { audio?: Blob; transcript?: string; askedQuestionId?: string }): Promise<TurnResult> {
    if (session.id.startsWith('local-')) throw new PipelineUnavailable()
    const form = new FormData()
    if (input.audio) form.append('audio', input.audio, 'turn.webm')
    if (input.transcript) form.append('transcript', input.transcript)
    if (input.askedQuestionId) form.append('askedQuestionId', input.askedQuestionId)
    const res = await fetch(`/api/sessions/${session.id}/turns`, { method: 'POST', body: form })
    if (res.status === 404) throw new PipelineUnavailable()
    return json<TurnResult>(res)
  },

  async setAnswer(session: Session, a: Answer): Promise<Session> {
    if (session.id.startsWith('local-')) return applyLocal(session, [a])
    const res = await fetch(`/api/sessions/${session.id}/answers/${a.questionId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ value: a.value }),
    })
    return json<Session>(res)
  },

  async confirm(session: Session): Promise<Session> {
    if (session.id.startsWith('local-')) return { ...session, status: 'confirmed' }
    return json<Session>(await fetch(`/api/sessions/${session.id}/confirm`, { method: 'POST' }))
  },

  clipUrl: (clipId: string) => `/api/clips/${clipId}`,
}

export function localSession(surveyId: string, language: string): Session {
  return {
    id: `local-${crypto.randomUUID().slice(0, 8)}`,
    surveyId,
    language,
    status: 'active',
    answers: {},
    prompts: [],
    turns: 0,
    createdAt: new Date().toISOString(),
  }
}

export function applyLocal(s: Session, updates: Answer[]): Session {
  const answers = { ...s.answers }
  for (const u of updates) answers[u.questionId] = u
  return { ...s, answers, turns: s.turns + 1 }
}
