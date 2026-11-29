import { randomUUID } from 'node:crypto'
import { extract as defaultExtract, type Extractor } from './extract/index.js'
import { detectCommand } from './commands.js'
import { evaluate, visibleQuestionIds } from './rules/engine.js'
import type { Store } from './store/db.js'
import { transcribe as defaultTranscribe } from './stt/index.js'
import {
  ApiError,
  type Answer,
  type AnswerValue,
  type ExtractUpdate,
  type Question,
  type Session,
  type Survey,
  type TurnResult,
} from './types.js'

export type TurnInput = {
  audio?: { data: Buffer; mime: string }
  transcript?: string
  askedQuestionId?: string
}

type Deps = {
  store: Store
  surveys: Record<string, Survey>
  transcribe?: typeof defaultTranscribe
  extract?: Extractor
}

const YES = new Set(['true', 'yes', 'y', 'haan', 'han', 'ha', 'haa', 'ji', 'ji haan', 'हाँ', 'हां', '1'])
const NO = new Set(['false', 'no', 'n', 'nahi', 'nahin', 'na', 'नहीं', '0'])

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim()

// Turns whatever a provider or a manual edit sent into a value of the question's type, or null.
export function coerce(q: Question, raw: unknown, code?: string): { value: AnswerValue; code?: string } | null {
  if (raw === null || raw === undefined) return null
  switch (q.type) {
    case 'int': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s₹]/g, ''))
      return Number.isFinite(n) ? { value: Math.round(n) } : null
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
        const c = q.choices?.find(
          (c) => norm(c.code) === w || norm(c.en) === w || norm(c.hi) === w || c.aliases.some((a) => norm(a) === w),
        )
        if (c) return { value: c.code, code: c.code }
      }
      return null
    }
    case 'text': {
      const s = String(raw).trim()
      return s ? { value: s.slice(0, 500) } : null
    }
  }
}

// The server, not the model, decides if an update is trustworthy: the evidence must be in the transcript.
export function verifyUpdates(survey: Survey, transcript: string, updates: ExtractUpdate[]) {
  const said = norm(transcript)
  const out: (Omit<Answer, 'turn' | 'source' | 'clipId'>)[] = []
  for (const u of updates ?? []) {
    const q = survey.questions.find((q) => q.id === u?.questionId)
    if (!q || typeof u.evidence !== 'string') continue
    const evidence = u.evidence.trim()
    if (!evidence || !said.includes(norm(evidence))) continue
    const v = coerce(q, u.value, u.code)
    if (!v) continue
    const confidence = Math.min(1, Math.max(0, Number(u.confidence) || 0))
    out.push({ questionId: q.id, ...v, evidence, confidence })
  }
  return out
}

export function createSessions({ store, surveys, transcribe = defaultTranscribe, extract = defaultExtract }: Deps) {
  function load(id: string) {
    const row = store.get(id)
    if (!row) throw new ApiError(404, 'not_found', 'Unknown session')
    const survey = surveys[row.session.surveyId]
    if (!survey) throw new ApiError(500, 'survey_missing', 'Survey for this session is gone')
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
    create(body: any): Session {
      const survey = surveys[body?.surveyId]
      if (!survey) throw new ApiError(400, 'bad_survey', 'Unknown surveyId')
      if (body?.consent !== true) throw new ApiError(400, 'consent_required', 'Consent must be true before recording')
      const language = typeof body?.language === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(body.language) ? body.language : 'hi'
      const session: Session = {
        id: randomUUID(),
        surveyId: survey.id,
        language,
        status: 'active',
        answers: {},
        prompts: [],
        turns: 0,
        createdAt: new Date().toISOString(),
      }
      refresh(session, survey)
      store.create(session)
      return session
    },

    get(id: string): Session {
      return load(id).session
    },

    list(): Session[] {
      return store.all()
    },

    setAnswer(id: string, questionId: string, raw: unknown): Session {
      const { session, history, survey } = load(id)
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

    confirm(id: string): Session {
      const { session, history, survey } = load(id)
      session.status = 'confirmed'
      refresh(session, survey)
      store.save(session, history)
      return session
    },

    // Turns of one session run one at a time, in arrival order. Run in parallel, each would read the
    // old answers and the slower one would save over the faster one's fields.
    turn(id: string, input: TurnInput): Promise<TurnResult> {
      return enqueue(id, () => api.runTurn(id, input))
    },

    // Respondent withdraws consent: delete the interview and all its audio. Queued behind any turn
    // in flight, so a late turn can't write the data back after it's gone.
    remove(id: string): Promise<void> {
      return enqueue(id, async () => {
        if (!store.deleteSession(id)) throw new ApiError(404, 'not_found', 'Unknown session')
      })
    },

    async runTurn(id: string, input: TurnInput): Promise<TurnResult> {
      const { session, history, survey } = load(id)
      assertEditable(session)

      let transcript = input.transcript?.trim() ?? ''
      let sttProvider: string | null = null
      if (input.audio?.data.length && !transcript) {
        const stt = await transcribe(input.audio.data, input.audio.mime, session.language).catch(() => null)
        if (stt?.text.trim()) {
          transcript = stt.text.trim()
          sttProvider = stt.provider
        }
      }
      // No words, no clip: audio from a failed turn is never kept.
      if (!transcript) throw new ApiError(422, 'no_transcript', 'Could not hear anything. Please try again, or type the answer.')
      if (input.transcript?.trim()) sttProvider = 'browser'
      const clipId = input.audio?.data.length ? store.saveClip(input.audio.data, session.id) : undefined

      session.turns += 1
      const askedQuestionId = survey.questions.some((q) => q.id === input.askedQuestionId) ? input.askedQuestionId : undefined
      // A bare command ("agla sawaal", "haan" on Review) skips the LLM: instant and works with no keys.
      const quick = detectCommand(transcript, session.status)
      const result = quick
        ? { updates: [], command: quick, unrelated: false, provider: 'commands' }
        : await extract({ survey, answers: session.answers, askedQuestionId, transcript, language: session.language }).catch(() => null)
      const verified = verifyUpdates(survey, transcript, result?.updates ?? [])
      const command = result?.command ?? null

      const updates: Answer[] = verified.map((u) => ({ ...u, clipId, turn: session.turns, source: 'voice' }))
      if (command === 'undo') {
        const previous = history.pop()
        if (previous) session.answers = previous
      } else if (updates.length) {
        history.push(structuredClone(session.answers))
        for (const u of updates) session.answers[u.questionId] = u
      }
      if (command === 'finish' && session.status === 'active') session.status = 'review'
      if (command === 'confirm' && session.status === 'review') session.status = 'confirmed'

      refresh(session, survey)
      store.save(session, history)
      return {
        transcript,
        sttProvider,
        llmProvider: result?.provider ?? null,
        updates: updates.filter((u) => session.answers[u.questionId] === u),
        command,
        session,
      }
    },
  }
  return api
}
