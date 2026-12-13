import { randomBytes, randomUUID } from 'node:crypto'
import { extract as defaultExtract, type Extractor } from './extract/index.js'
import { detectCommand } from './commands.js'
import { evaluate, visibleQuestionIds } from './rules/engine.js'
import type { Store } from './store/db.js'
import { normalizeForm } from './forms.js'
import { translateText } from './extract/forms-ai.js'
import { isNameQuestion } from './extract/rules.js'
import { inScriptOf } from './languages.js'
import { buildLog } from './log.js'
import { checkInterview, type Integrity } from './integrity.js'
import { chainFor, keytermsFor, transcribe as defaultTranscribe, type SttResult } from './stt/index.js'
import { asText, transcribeRecording, type Recording, type TranscriptTurn } from './transcript.js'
import {
  ApiError,
  type Answer,
  type AnswerValue,
  type Choice,
  type ExtractResult,
  type ExtractUpdate,
  type LogEntry,
  type Form,
  type Question,
  type Session,
  type Survey,
  type TurnResult,
} from './types.js'

export type TurnInput = {
  audio?: { data: Buffer; mime: string }
  transcript?: string
  askedQuestionId?: string
  /** Language detected for `transcript` by the client's realtime speech-to-text. */
  language?: string
  /** 'respondent' when the app itself asked the question, so the reply is always the respondent's. */
  speaker?: 'interviewer' | 'respondent'
  /**
   * Which screen the interviewer is on. true: Review (Finish was tapped), so "haan" confirms, as after a
   * spoken finish. false: interviewing again (Continue interview), so "haan" is an answer. Absent: unchanged.
   */
  review?: boolean
}

type Deps = {
  store: Store
  surveys: Record<string, Survey>
  transcribe?: typeof defaultTranscribe
  extract?: Extractor
}

const YES = new Set(['true', 'yes', 'y', 'haan', 'han', 'ha', 'haa', 'ji', 'ji haan', 'हाँ', 'हां', '1'])
const NO = new Set(['false', 'no', 'n', 'nahi', 'nahin', 'na', 'नहीं', '0'])

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim()

// Turns whatever a provider or a manual edit sent into a value of the question's type, or null.
// Values are stored in the form language: codes for choices, digits, YYYY-MM-DD, booleans.
const choiceMatches = (c: Choice, w: string) =>
  norm(c.code) === w ||
  Object.values(c.label ?? {}).some((l) => norm(l) === w) ||
  [c.en, c.hi].some((l) => l && norm(l) === w) ||
  (c.aliases ?? []).some((a) => norm(a) === w)

function toDate(raw: unknown): string | null {
  const s = String(raw).trim()
  let y: number, m: number, d: number
  let r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (r) [y, m, d] = [+r[1], +r[2], +r[3]]
  else if ((r = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) [d, m, y] = [+r[1], +r[2], +r[3]] // Indian order: DD/MM/YYYY
  else return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

export function coerce(q: Question, raw: unknown, code?: string): { value: AnswerValue; code?: string } | null {
  if (raw === null || raw === undefined) return null
  switch (q.type) {
    case 'int':
    case 'number': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s₹]/g, ''))
      if (!Number.isFinite(n)) return null
      return { value: q.type === 'int' ? Math.round(n) : n }
    }
    case 'yes_no': {
      if (typeof raw === 'boolean') return { value: raw }
      const s = norm(String(raw))
      if (YES.has(s)) return { value: true }
      if (NO.has(s)) return { value: false }
      return null
    }
    case 'choice': {
      const wanted = [code, raw].filter((x) => x !== undefined && x !== null).map((x) => norm(String(x)))
      for (const w of wanted) {
        const c = q.choices?.find((c) => choiceMatches(c, w))
        if (c) return { value: c.code, code: c.code }
      }
      return null
    }
    case 'multi_choice': {
      // An array of codes/labels, or one string like "gas, lakdi" → known codes in form order, no repeats.
      const parts = (Array.isArray(raw) ? raw : String(raw).split(/\s*(?:,|;|\/|\band\b|\baur\b|और)\s*/))
        .map((x) => norm(String(x)))
        .filter(Boolean)
      const codes = (q.choices ?? []).filter((c) => parts.some((p) => choiceMatches(c, p))).map((c) => c.code)
      return codes.length ? { value: codes } : null
    }
    case 'date': {
      const d = toDate(raw)
      return d ? { value: d } : null
    }
    case 'text':
    case 'long_text':
    case 'audio': {
      // audio: the value is the original words; the recording is the answer's clipId.
      const s = String(raw).trim()
      return s ? { value: s.slice(0, q.type === 'text' ? 500 : 5000) } : null
    }
  }
  return null
}

// Every free-text answer reads in the form's language and script. When the model didn't give that version
// and the words are in another script (a Tamil name in an English form), translate/transliterate it once.
// The respondent's own words stay in `value` and `evidence`.
type Verified = ReturnType<typeof verifyUpdates>
export async function inFormScript(survey: Survey, updates: Verified, translate = translateText): Promise<Verified> {
  const lang = survey.language ?? 'en'
  return Promise.all(
    updates.map(async (u) => {
      const q = survey.questions.find((x) => x.id === u.questionId)
      if (!q || !['text', 'long_text', 'audio'].includes(q.type) || typeof u.value !== 'string') return u
      if (!/\p{L}/u.test(u.value)) {
        const { translation: _, ...digits } = u // a phone number or an ID reads the same everywhere: never spell it out
        return digits
      }
      if (u.translation && inScriptOf(u.translation, lang)) return u
      if (inScriptOf(u.value, lang)) return u
      const t = await translate(u.value, lang).catch(() => null)
      return t && inScriptOf(t, lang) ? { ...u, translation: t.slice(0, 5000) } : u
    }),
  )
}

// Hesitation sounds, in the scripts we serve. Evidence made only of these answers nothing ("अम्म..." became
// the name "आम" in a test). Yes/no questions are left alone: "हम्म" can mean yes.
const FILLERS = new Set(
  'um umm ummm uh uhh uhm hmm hmmm hm mm mmm amm ammm er erm ah aah aa अम्म अम्मम अम उम्म उम अं उं हम्म हम्मम ம்ம் ம்ம்ம் உம் அம் উম্ উম হুম অম અમ્મ અમ હમ્મ ਹੰਮ ਹਮ ਅਮ ఉమ్ అమ్ హ్మ్ ಉಮ್ ಅಮ್ ಹ್ಮ್ ഉം അം'.split(' '),
)
export const onlyFiller = (text: string) => {
  const words = text.normalize('NFC').toLowerCase().split(/[\s.,!?…।॥:;"'()-]+/u).filter(Boolean)
  return words.length > 0 && words.every((w) => FILLERS.has(w))
}

// The server, not the model, decides if an update is trustworthy: the evidence must be in the transcript.
export function verifyUpdates(survey: Survey, transcript: string, updates: ExtractUpdate[]) {
  const said = norm(transcript)
  const out: (Omit<Answer, 'turn' | 'source' | 'clipId'>)[] = []
  const used = new Map<string, number>()
  for (const u of updates ?? []) {
    const q = survey.questions.find((q) => q.id === u?.questionId)
    if (!q || typeof u.evidence !== 'string') continue
    const evidence = u.evidence.trim()
    if (!evidence || !said.includes(norm(evidence))) continue
    // Words said once back one field: a single "yes" can't answer every yes/no question (prompt injection).
    const uses = (used.get(norm(evidence)) ?? 0) + 1
    if (uses > said.split(norm(evidence)).length - 1) continue
    if (q.type !== 'yes_no' && onlyFiller(evidence)) continue
    // Free text keeps the respondent's own words. If the model paraphrased or translated them into the
    // value, store the quoted words instead and keep its version as the translation.
    const freeText = ['text', 'long_text', 'audio'].includes(q.type)
    const paraphrased = freeText && typeof u.value === 'string' && !said.includes(norm(u.value))
    const v = coerce(q, paraphrased ? evidence : u.value, u.code)
    if (!v) continue
    used.set(norm(evidence), uses)
    const confidence = Math.min(1, Math.max(0, Number(u.confidence) || 0))
    const given = typeof u.translation === 'string' && u.translation.trim() ? u.translation.trim() : paraphrased ? String(u.value).trim() : ''
    const translation = freeText && given ? given.slice(0, 5000) : undefined
    out.push({ questionId: q.id, ...v, evidence, confidence, ...(translation ? { translation } : {}) })
  }
  return out
}

export function createSessions({ store, surveys, transcribe = defaultTranscribe, extract = defaultExtract }: Deps) {
  // A session's form: a user's form from the store, or a shared survey file (the public demo).
  function resolveForm(formId: string): Form | null {
    const stored = store.getForm(formId)
    if (stored) return normalizeForm(stored)
    return surveys[formId] ? normalizeForm(surveys[formId]) : null
  }

  // A session with an owner needs that owner logged in (401 if nobody, 404 for anyone
  // else, so ids can't be probed). Demo sessions have no owner and stay public.
  function canSee(session: Session, viewerId?: string) {
    if (!session.ownerId) return
    if (!viewerId) throw new ApiError(401, 'auth_required', 'Please log in')
    if (viewerId !== session.ownerId) throw new ApiError(404, 'not_found', 'Unknown session')
  }

  function load(id: string, viewerId?: string) {
    const row = store.get(id)
    if (!row) throw new ApiError(404, 'not_found', 'Unknown session')
    canSee(row.session, viewerId)
    const survey = resolveForm(row.session.formId ?? row.session.surveyId)
    if (!survey) throw new ApiError(410, 'form_deleted', 'The form for this interview was deleted')
    return { ...row, survey }
  }

  // Drops answers hidden by skip logic, then recomputes prompts. Runs after every change.
  function refresh(session: Session, survey: Survey) {
    const visible = visibleQuestionIds(survey, session.answers)
    for (const id of Object.keys(session.answers)) if (!visible.has(id)) delete session.answers[id]
    session.prompts = session.status === 'confirmed' ? [] : evaluate(survey, session.answers)
  }

  function assertEditable(session: Session) {
    if (session.status === 'confirmed') throw new ApiError(409, 'confirmed', 'Session is already confirmed')
  }

  const queues = new Map<string, Promise<unknown>>()
  // Runs fn after everything already queued for this session, in arrival order.
  function enqueue<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const run = (queues.get(id) ?? Promise.resolve()).then(fn)
    const tail = run.catch(() => {})
    queues.set(id, tail)
    void tail.then(() => queues.get(id) === tail && queues.delete(id))
    return run
  }
  const api = {
    // { formId, language?, consent, interviewer?, respondent? }. `surveyId` still works for the demo.
    // A user's form needs its owner logged in; the shared demo survey needs no login.
    create(body: any, viewerId?: string): Session {
      const formId = typeof body?.formId === 'string' ? body.formId : body?.surveyId
      const stored = typeof formId === 'string' ? store.getForm(formId) : null
      let survey: Form | null
      // The form's share link lets anyone give an interview; it is saved to the form's owner.
      const viaLink = !!stored?.shareToken && body?.shareToken === stored.shareToken
      if (stored && !viaLink) {
        if (!viewerId) throw new ApiError(401, 'auth_required', 'Please log in')
        if (stored.ownerId !== viewerId) throw new ApiError(404, 'not_found', 'Unknown form')
        survey = normalizeForm(stored)
      } else {
        survey = typeof formId === 'string' && surveys[formId] ? normalizeForm(surveys[formId]) : null
      }
      if (viaLink) survey = normalizeForm(stored)
      if (!survey) throw new ApiError(400, 'bad_survey', 'Unknown formId')
      if (body?.consent !== true) throw new ApiError(400, 'consent_required', 'Consent must be true before recording')
      // Spoken language: the interviewer's pick is a hint for speech-to-text; with no pick it's detected
      // per turn. 'hi' is only the starting value until something is heard.
      const picked = typeof body?.language === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(body.language)
      const language = picked ? body.language : 'hi'
      const name = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 100) : undefined)
      if (viaLink && !name(body?.respondent)) throw new ApiError(400, 'name_required', 'Please type your name before starting')
      // An interview recorded offline brings its own id, made on the phone: a sync retried after a dropped
      // connection gets the same session back instead of a second one.
      const id = typeof body?.id === 'string' && UUID.test(body.id) ? body.id.toLowerCase() : randomUUID()
      const existing = store.get(id)?.session
      if (existing) {
        if (existing.formId !== survey.id || existing.ownerId !== (stored ? viewerId : undefined)) throw new ApiError(409, 'id_taken', 'This interview id is already in use')
        return existing
      }
      // ...and its own start time (when consent was given and recording began), if it isn't in the future.
      const started = typeof body?.startedAt === 'string' ? Date.parse(body.startedAt) : NaN
      const session: Session = {
        id,
        surveyId: survey.id,
        formId: survey.id,
        ...(stored ? { ownerId: viaLink ? stored.ownerId : viewerId } : {}),
        ...(viaLink ? { viaLink: true, respondentKey: randomBytes(24).toString('base64url') } : {}),
        ...(name(body?.interviewer) ? { interviewer: name(body.interviewer) } : {}),
        ...(name(body?.respondent) ? { respondent: name(body.respondent) } : {}),
        language,
        languagePicked: picked,
        status: 'active',
        answers: {},
        prompts: [],
        turns: 0,
        createdAt: new Date(started <= Date.now() + 5 * 60_000 ? started : Date.now()).toISOString(),
      }
      refresh(session, survey)
      store.create(session)
      return session
    },

    // Plus the interview check (integrity.ts), computed on read so it follows every correction.
    get(id: string, viewerId?: string): Session & { integrity: Integrity } {
      const { session, survey } = load(id, viewerId)
      const respondent = respondentName(session, survey.questions)
      return { ...session, ...(respondent ? { respondent } : {}), integrity: checkInterview(survey, session) }
    },

    // Flip a wrongly labelled log line. Re-runs nothing: answers stay as they are.
    setSpeaker(id: string, entryId: string, speaker: unknown, viewerId?: string): Session {
      if (speaker !== 'interviewer' && speaker !== 'respondent') throw new ApiError(400, 'bad_speaker', 'speaker must be interviewer or respondent')
      const { session, history } = load(id, viewerId)
      const entry = (session.log ?? []).find((e) => e.id === entryId)
      if (!entry) throw new ApiError(404, 'not_found', 'Unknown log entry')
      if (entry.speaker !== speaker) (session.speakerEdits ??= []).push({ at: new Date().toISOString(), entryId, from: entry.speaker, to: speaker })
      entry.speaker = speaker as LogEntry['speaker']
      store.save(session, history)
      return session
    },

    // Something the app itself said aloud ("The app asks" mode). Its voice is removed from the recording by
    // echo cancellation, so it's logged here to keep the conversation whole: question, then answer.
    sayByApp(id: string, input: { text?: unknown; language?: unknown; translation?: unknown; questionId?: unknown }, viewerId?: string): Promise<Session> {
      return enqueue(id, async () => {
        const { session, history } = load(id, viewerId)
        assertEditable(session)
        const text = typeof input.text === 'string' ? input.text.trim().slice(0, 2000) : ''
        if (!text) throw new ApiError(400, 'bad_text', 'text is required')
        const str = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined)
        const entry: LogEntry = {
          id: randomUUID(),
          turn: session.turns,
          at: new Date().toISOString(),
          speaker: 'interviewer',
          text,
          filled: [],
          byApp: true,
          ...(str(input.language, 8) ? { language: str(input.language, 8) } : {}),
          ...(str(input.translation, 2000) ? { translation: str(input.translation, 2000) } : {}),
          ...(str(input.questionId, 64) ? { questionId: str(input.questionId, 64) } : {}),
        }
        session.log = [...(session.log ?? []), entry]
        store.save(session, history)
        return session
      })
    },

    // The session plus the form it was taken on (for exports and the responses pages).
    withForm(id: string, viewerId?: string): { session: Session; form: Form } {
      const { session, survey } = load(id, viewerId)
      return { session, form: survey }
    },

    list(): Session[] {
      return store.all()
    },

    setAnswer(id: string, questionId: string, raw: unknown, viewerId?: string): Session {
      const { session, history, survey } = load(id, viewerId)
      assertEditable(session)
      const q = survey.questions.find((q) => q.id === questionId)
      if (!q) throw new ApiError(404, 'not_found', 'Unknown question')
      history.push(structuredClone(session.answers))
      if (raw === null || raw === '') {
        delete session.answers[questionId]
      } else {
        const v = coerce(q, raw)
        if (!v) throw new ApiError(400, 'bad_value', `Value does not fit a ${q.type} question`)
        session.answers[questionId] = { questionId, ...v, evidence: '', confidence: 1, turn: session.turns, source: 'manual' }
      }
      refresh(session, survey)
      store.save(session, history)
      return session
    },

    confirm(id: string, viewerId?: string): Session {
      const { session, history, survey } = load(id, viewerId)
      session.status = 'confirmed'
      refresh(session, survey)
      store.save(session, history)
      return session
    },

    // Turns of one session run one at a time, in arrival order. Run in parallel, each would read the
    // old answers and the slower one would save over the faster one's fields.
    turn(id: string, input: TurnInput, viewerId?: string): Promise<TurnResult> {
      return enqueue(id, () => api.runTurn(id, input, viewerId))
    },

    // The whole interview's recording (one per listening stretch). Saved now; the transcript is made in
    // the background and the session shows it when ready (status processing → ready / failed).
    // Queued like a turn: Finish uploads while the last turn may still be saving, and that save
    // must not drop the new recording.
    // `key` (an offline sync's Idempotency-Key): an upload retried after a lost reply is kept only once.
    addRecording(id: string, audio: { data: Buffer; mime: string }, viewerId?: string, key?: string): Promise<Session> {
      return enqueue(id, async () => {
        const { session, history } = load(id, viewerId)
        if (key && session.recordings?.some((r) => r.key === key)) return session
        const clipId = store.saveClip(audio.data, session.id)
        const rec: Recording = { clipId, status: 'processing', createdAt: new Date().toISOString(), ...(key ? { key } : {}) }
        session.recordings = [...(session.recordings ?? []), rec]
        store.save(session, history)
        void api.finishRecording(id, clipId)
        return session
      })
    },

    async finishRecording(id: string, clipId: string) {
      const file = store.clipPath(clipId)
      let turns: TranscriptTurn[] | undefined
      let error: string | undefined
      try {
        // A background job: no viewer to check (the upload route already did).
        const session = store.get(id)?.session
        const survey = session && resolveForm(session.formId ?? session.surveyId)
        turns = file && session && survey ? await transcribeRecording(file, survey, session) : undefined
      } catch (e) {
        error = (e as Error).message
      }
      // Apply in the session's queue so a late turn and the transcript don't overwrite each other.
      await enqueue(id, async () => {
        const row = store.get(id)
        if (!row) return
        const { session, history } = row
        const survey = resolveForm(session.formId ?? session.surveyId)
        const rec = session.recordings?.find((r) => r.clipId === clipId)
        if (!rec || !survey) return
        if (turns) Object.assign(rec, { status: 'ready', turns, error: undefined })
        else Object.assign(rec, { status: 'failed', error: error ?? 'no transcript' })
        // Fallback: anything the live pass missed is filled from the whole conversation, never overwriting.
        if (turns?.length && session.status !== 'confirmed' && survey.questions.some((q) => !session.answers[q.id])) {
          const text = asText(turns)
          const r = await extract({ survey, answers: session.answers, transcript: text, language: session.language, formLanguage: survey.language }).catch(() => null)
          const fresh = (await inFormScript(survey, verifyUpdates(survey, text, r?.updates ?? []))).filter((u) => !session.answers[u.questionId])
          if (fresh.length) {
            history.push(structuredClone(session.answers))
            for (const u of fresh) session.answers[u.questionId] = { ...u, turn: session.turns, source: 'voice', fromTranscript: true }
            refresh(session, survey)
          }
        }
        if (!session.respondent?.trim()) session.respondent = respondentName(session, survey.questions)
        store.save(session, history)
      })
    },

    // Respondent withdraws consent: delete the interview and all its audio. Queued behind any turn
    // in flight, so a late turn can't write the data back after it's gone.
    remove(id: string, viewerId?: string): Promise<void> {
      return enqueue(id, async () => {
        load(id, viewerId) // 404 / 401 / owner check before deleting anything
        if (!store.deleteSession(id)) throw new ApiError(404, 'not_found', 'Unknown session')
      })
    },

    async runTurn(id: string, input: TurnInput, viewerId?: string): Promise<TurnResult> {
      const { session, history, survey } = load(id, viewerId)
      assertEditable(session)

      let transcript = input.transcript?.trim() ?? ''
      let sttProvider: string | null = null
      let stt: SttResult | null = null
      if (input.audio?.data.length && !transcript) {
        // Detect the language when both people may be speaking: forcing the respondent's language writes
        // the interviewer's words in the wrong script. An answer the app asked for is the respondent alone,
        // so tell speech-to-text their language (a short Tamil clip left to auto-detect came back as Hindi).
        const lang = input.speaker === 'respondent' ? session.language : undefined
        stt = await transcribe(input.audio.data, input.audio.mime, lang, chainFor(session.language), undefined, { keyterms: keytermsFor(survey, input.askedQuestionId ?? undefined) }).catch(() => null)
        if (stt?.text.trim()) {
          transcript = stt.text.trim()
          sttProvider = stt.provider
          if (stt.language && session.languagePicked === false) session.language = stt.language
        }
      }
      // No words, no clip: audio from a failed turn is never kept.
      if (!transcript) throw new ApiError(422, 'no_transcript', 'Could not hear anything. Please try again, or type the answer.')
      if (input.transcript?.trim()) sttProvider = 'browser'
      const clipId = input.audio?.data.length ? store.saveClip(input.audio.data, session.id) : undefined

      session.turns += 1
      const askedQuestionId = survey.questions.some((q) => q.id === input.askedQuestionId) ? input.askedQuestionId : undefined
      // A bare command ("agla sawaal", "haan" on Review) skips the LLM: instant and works with no keys.
      if (input.review === false && session.status === 'review') session.status = 'active'
      const status = input.review && session.status === 'active' ? 'review' : session.status
      // On the read-back, "galat" means "something is wrong", not "undo my last answer": let the re-ask path handle it.
      const cmd = detectCommand(transcript, status)
      const quick = input.review && cmd === 'undo' ? null : cmd
      // The interviewer reading a question out fills nothing: skip the LLM (saves ~1 s and rate limit).
      const readOut = !quick && readsQuestion(transcript, survey)
      // v2 extraction input: form language, Scribe's speaker turns, and the last 2 log lines
      // for context. Extra fields are ignored by extractors that don't use them yet.
      const extractInput = {
        survey,
        answers: session.answers,
        askedQuestionId,
        transcript,
        language: session.language,
        formLanguage: survey.language,
        utterances: stt?.utterances,
        context: (session.log ?? []).slice(-2),
      }
      const result: (ExtractResult & { provider: string | null; backup?: boolean }) | null = quick
        ? { updates: [], command: quick, unrelated: false, provider: 'commands' }
        : readOut
          ? { updates: [], command: null, unrelated: false, provider: 'question' }
          : await extract(extractInput).catch(() => null)
      const verified = await inFormScript(survey, verifyUpdates(survey, transcript, result?.updates ?? []))
      const command = result?.command ?? null
      const spoken = (input.transcript?.trim() && input.language) || stt?.language || session.language

      const updates: Answer[] = verified.map((u) => ({ ...u, clipId, turn: session.turns, source: 'voice', language: spoken }))
      if (command === 'undo') {
        const previous = history.pop()
        if (previous) session.answers = previous
      } else if (updates.length) {
        history.push(structuredClone(session.answers))
        for (const u of updates) session.answers[u.questionId] = u
      }
      if (command === 'finish' && session.status === 'active') session.status = 'review'
      if (command === 'confirm' && status === 'review') session.status = 'confirmed'

      // Conversation log: who said what, in their words, and which fields it filled.
      const applied = updates.filter((u) => session.answers[u.questionId] === u)
      // No respondent name typed at the start: take it from the answer to the form's name question.
      if (!session.respondent?.trim()) {
        const named = applied.find((u) => typeof u.value === 'string' && isNameQuestion(survey.questions.find((q) => q.id === u.questionId)))
        if (named) session.respondent = String(named.translation ?? named.value).slice(0, 80)
      }

      const entries = buildLog({
        session,
        survey,
        transcript,
        utterances: result?.utterances,
        sttUtterances: stt?.utterances,
        language: spoken,
        clipId,
        filled: applied,
        // A bare command ("agla sawaal", "बस, खत्म करो", "haan" on review) is always the interviewer.
        speaker: quick || readOut ? 'interviewer' : input.speaker,
      })
      session.log = [...(session.log ?? []), ...entries]

      refresh(session, survey)
      store.save(session, history)
      return {
        transcript,
        sttProvider,
        llmProvider: result?.provider ?? null,
        // Who answered because the provider before it failed: the app shows a "backup" chip.
        backup: [stt?.backup && stt.provider, result?.backup && result.provider].filter((p): p is string => !!p),
        updates: applied,
        command,
        log: entries,
        session,
      }
    },
  }
  return api
}

const words = (t: string) => t.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)

/** True when the text is one of the form's questions read out: phrased as a question, with most of its words. */
export function readsQuestion(transcript: string, survey: Survey): boolean {
  // Answers often repeat the question's words ("हमारे घर में छह लोग रहते हैं"), so it must also be asked.
  if (!/[?？]\s*$/.test(transcript.trim())) return false
  const t = words(transcript)
  if (!t.length) return false
  const have = new Set(t)
  return survey.questions.some((q) =>
    Object.values(q.label ?? {}).some((label) => {
      const l = words(String(label))
      if (l.length < 2 || t.length > l.length + 3) return false
      return l.filter((w) => have.has(w)).length / l.length >= 0.75
    }),
  )
}


/** Who was interviewed: the name typed at the start, else the answer to the form's name question. */
export function respondentName(s: Session, questions: { id: string; type: string; label?: Record<string, string> }[]): string | undefined {
  if (s.respondent?.trim()) return s.respondent
  const q = questions.find((q) => isNameQuestion(q) && typeof s.answers[q.id]?.value === 'string')
  return q ? String(s.answers[q.id].translation ?? s.answers[q.id].value).slice(0, 80) : undefined
}
