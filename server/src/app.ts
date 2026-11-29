import express, { type NextFunction, type Request, type Response } from 'express'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { currentUser, loadUser, mountAuth, requireUser } from './auth.js'
import { mountForms } from './forms-api.js'
import { sampleCopy, SAMPLE_FORM_ID } from './forms.js'
import { providerStatus, refreshGpuStatus } from './providers.js'
import { createSessions, type TurnInput } from './sessions.js'
import { createStore, type Store } from './store/db.js'
import { demoScript, loadSurveys } from './surveys.js'
import { speak } from './tts.js'
import { toCsv } from './export.js'
import { limits } from './ratelimit.js'
import { timingSafeEqual } from 'node:crypto'
import { ApiError } from './types.js'
import type { Extractor } from './extract/index.js'
import type { transcribe } from './stt/index.js'

const MAX_TURN_BYTES = 15 * 1024 * 1024

type AppOptions = { store?: Store; extract?: Extractor; transcribe?: typeof transcribe }

// Express 5 forwards rejected promises to the error handler, so handlers can just throw ApiError.
const wrap =
  (fn: (req: Request, res: Response) => unknown) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await fn(req, res)
    } catch (e) {
      next(e)
    }
  }

// Turns accept multipart (audio + fields) or JSON ({ transcript, askedQuestionId }) for demo mode.
async function readTurn(req: Request): Promise<TurnInput> {
  const type = req.headers['content-type'] ?? ''
  if (!type.startsWith('multipart/form-data')) {
    const b = req.body ?? {}
    return { transcript: typeof b.transcript === 'string' ? b.transcript : undefined, askedQuestionId: b.askedQuestionId }
  }
  if (Number(req.headers['content-length'] ?? 0) > MAX_TURN_BYTES) throw new ApiError(413, 'too_large', 'Audio clip is too long')
  const form = await new globalThis.Request('http://local/turn', {
    method: 'POST',
    headers: { 'content-type': type },
    body: Readable.toWeb(req) as ReadableStream,
    duplex: 'half',
  } as RequestInit).formData()
  const audio = form.get('audio')
  const text = (k: string) => {
    const v = form.get(k)
    return typeof v === 'string' ? v : undefined
  }
  return {
    audio:
      audio && typeof audio !== 'string' && audio.size > 0
        ? { data: Buffer.from(await audio.arrayBuffer()), mime: audio.type || 'audio/webm' }
        : undefined,
    transcript: text('transcript'),
    askedQuestionId: text('askedQuestionId'),
  }
}

export function createApp(opts: AppOptions = {}) {
  const app = express()
  app.set('trust proxy', true) // behind Render's proxy, so clip links in exports use https
  app.use(express.json({ limit: '1mb' }))
  const surveys = loadSurveys()
  const store = opts.store ?? createStore()
  const sessions = createSessions({ store, surveys, extract: opts.extract, transcribe: opts.transcribe })

  // Accounts (docs/V2.md §2). loadUser never rejects; routes that need a login add requireUser.
  app.use(loadUser(store))
  mountAuth(app, store, wrap, (user) => {
    const sample = surveys[SAMPLE_FORM_ID]
    if (sample) store.createForm(sampleCopy(sample, user.id))
  })

  mountForms(app, store, wrap, requireUser)

  app.get(
    '/api/health',
    wrap(async (_req, res) => {
      await refreshGpuStatus() // cached 30 s; at most a 3 s wait when the GPU box doesn't answer
      res.json({ ok: true, providers: providerStatus() })
    }),
  )
  app.get('/api/surveys', (_req, res) =>
    res.json(Object.values(surveys).map((s) => ({ id: s.id, title: s.title }))),
  )
  app.get('/api/surveys/:id', (req, res) => {
    const s = surveys[req.params.id]
    if (!s) return res.status(404).json({ error: { code: 'not_found', message: 'Unknown survey' } })
    res.json(s)
  })

  // Demo mode plays this script through the real pipeline (survey/demo_script.json).
  app.get('/api/surveys/:id/demo', (req, res) => {
    const d = demoScript()
    if (!d || d.surveyId !== req.params.id) return res.status(404).json({ error: { code: 'not_found', message: 'No demo for this survey' } })
    res.json(d)
  })

  const turnLimit = limits.turns()
  const ttsLimit = limits.tts()
  const sessionLimit = limits.sessions()

  // docs/V2.md §2: a user's sessions need that user; demo sessions (no owner) stay public.
  const viewer = (res: Response) => currentUser(res)?.id
  app.post('/api/sessions', sessionLimit, (req, res) => res.status(201).json(sessions.create(req.body, viewer(res))))
  app.get('/api/sessions/:id', (req, res) => res.json(sessions.get(req.params.id, viewer(res))))
  app.post(
    '/api/sessions/:id/turns',
    turnLimit,
    wrap(async (req, res) => res.json(await sessions.turn(req.params.id as string, await readTurn(req), viewer(res)))),
  )
  app.patch('/api/sessions/:id/answers/:questionId', (req, res) =>
    res.json(sessions.setAnswer(req.params.id, req.params.questionId, req.body?.value, viewer(res))),
  )
  app.post('/api/sessions/:id/confirm', (req, res) => res.json(sessions.confirm(req.params.id, viewer(res))))
  // Withdraw consent: removes the interview, its answers and every audio clip. 204, or 404 if unknown.
  app.delete(
    '/api/sessions/:id',
    wrap(async (req, res) => {
      await sessions.remove(req.params.id as string, viewer(res))
      res.status(204).end()
    }),
  )

  // Exports: one session or all sessions of a survey (default: the first survey), as CSV or JSON.
  const clipUrl = (req: Request) => (id: string) => `${req.protocol}://${req.get('host')}/api/clips/${id}`
  const sendCsv = (res: Response, name: string, csv: string) =>
    res.type('text/csv; charset=utf-8').attachment(`${name}.csv`).send(csv)
  const surveyFor = (id: unknown) => {
    const s = surveys[typeof id === 'string' && id ? id : Object.keys(surveys)[0]]
    if (!s) throw new ApiError(404, 'not_found', 'Unknown survey')
    return s
  }
  app.get('/api/sessions/:id/export.csv', (req, res) => {
    const { session: s, form } = sessions.withForm(req.params.id, viewer(res))
    sendCsv(res, `survey-bol-${s.id}`, toCsv(form, [s], clipUrl(req)))
  })
  app.get('/api/sessions/:id/export.json', (req, res) => {
    const { session: s, form } = sessions.withForm(req.params.id, viewer(res))
    res.attachment(`survey-bol-${s.id}.json`).json({ survey: { id: form.id, version: form.version }, sessions: [s] })
  })
  // All-sessions exports hold every respondent's answers, so on a public URL they're locked: they need
  // EXPORT_TOKEN set on the server and sent as X-Export-Token. Per-session export stays open (it needs
  // the session's unguessable id), and the Done screen builds its own CSV.
  const exportAllowed = (req: Request) => {
    const want = process.env.EXPORT_TOKEN?.trim()
    if (!want) throw new ApiError(403, 'export_locked', 'Exporting all interviews is off. Set EXPORT_TOKEN on the server to enable it.')
    const got = req.get('x-export-token') ?? ''
    // Compare byte lengths: a non-ASCII header can match in characters but not bytes, and
    // timingSafeEqual throws on unequal buffers (that was a 500 instead of a 403).
    const a = Buffer.from(got)
    const b = Buffer.from(want)
    if (a.length !== b.length || !timingSafeEqual(a, b))
      throw new ApiError(403, 'export_locked', 'Missing or wrong X-Export-Token')
  }
  app.get('/api/export.csv', (req, res) => {
    exportAllowed(req)
    const survey = surveyFor(req.query.surveyId)
    sendCsv(res, `survey-bol-${survey.id}`, toCsv(survey, sessions.list().filter((s) => s.surveyId === survey.id), clipUrl(req)))
  })
  app.get('/api/export.json', (req, res) => {
    exportAllowed(req)
    const survey = surveyFor(req.query.surveyId)
    res
      .attachment(`survey-bol-${survey.id}.json`)
      .json({ survey: { id: survey.id, version: survey.version }, sessions: sessions.list().filter((s) => s.surveyId === survey.id) })
  })

  app.get('/api/clips/:clipId', (req, res) => {
    // A clip of a user's interview needs that user (sessions.get does the owner check).
    const owner = store.clipSessionId(req.params.clipId)
    if (owner) sessions.get(owner, viewer(res))
    const clip = store.readClip(req.params.clipId)
    if (!clip) throw new ApiError(404, 'not_found', 'Unknown clip')
    res.type('audio/webm').set('Cache-Control', 'private, max-age=86400').send(clip)
  })

  // 404 when no TTS key or the provider fails: the client then uses speechSynthesis.
  app.post(
    '/api/tts',
    ttsLimit,
    wrap(async (req, res) => {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : ''
      if (!text) throw new ApiError(400, 'bad_text', 'text is required')
      const out = await speak(text, typeof req.body?.language === 'string' ? req.body.language : 'hi')
      if (!out) throw new ApiError(404, 'tts_unavailable', 'TTS key not set')
      res.type(out.mime).send(out.audio)
    }),
  )

  app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'not_found', message: 'No such route' } }))

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) return res.status(err.status).json({ error: { code: err.code, message: err.message } })
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'bad_json', message: 'Invalid JSON' } })
    // Log only the error class, never request bodies (respondent data).
    console.error('request failed:', err?.name ?? 'Error', err?.code ?? '')
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong' } })
  })

  // Serve the built web app (single container). SPA fallback to index.html.
  const webDist = process.env.WEB_DIST ?? path.resolve(import.meta.dirname, '../../web/dist')
  if (existsSync(webDist)) {
    app.use(express.static(webDist))
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')))
  }
  return app
}
