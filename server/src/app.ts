import express, { type NextFunction, type Request, type Response } from 'express'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { providerStatus } from './providers.js'
import { createSessions, type TurnInput } from './sessions.js'
import { createStore, type Store } from './store/db.js'
import { loadSurveys } from './surveys.js'
import { speak } from './tts.js'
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
  app.use(express.json({ limit: '1mb' }))
  const surveys = loadSurveys()
  const store = opts.store ?? createStore()
  const sessions = createSessions({ store, surveys, extract: opts.extract, transcribe: opts.transcribe })

  app.get('/api/health', (_req, res) => res.json({ ok: true, providers: providerStatus() }))
  app.get('/api/surveys', (_req, res) =>
    res.json(Object.values(surveys).map((s) => ({ id: s.id, title: s.title }))),
  )
  app.get('/api/surveys/:id', (req, res) => {
    const s = surveys[req.params.id]
    if (!s) return res.status(404).json({ error: { code: 'not_found', message: 'Unknown survey' } })
    res.json(s)
  })

  app.post('/api/sessions', (req, res) => res.status(201).json(sessions.create(req.body)))
  app.get('/api/sessions/:id', (req, res) => res.json(sessions.get(req.params.id)))
  app.post(
    '/api/sessions/:id/turns',
    wrap(async (req, res) => res.json(await sessions.turn(req.params.id as string, await readTurn(req)))),
  )
  app.patch('/api/sessions/:id/answers/:questionId', (req, res) =>
    res.json(sessions.setAnswer(req.params.id, req.params.questionId, req.body?.value)),
  )
  app.post('/api/sessions/:id/confirm', (req, res) => res.json(sessions.confirm(req.params.id)))

  app.get('/api/clips/:clipId', (req, res) => {
    const clip = store.readClip(req.params.clipId)
    if (!clip) throw new ApiError(404, 'not_found', 'Unknown clip')
    res.type('audio/webm').set('Cache-Control', 'private, max-age=86400').send(clip)
  })

  // 404 when no TTS key or the provider fails: the client then uses speechSynthesis.
  app.post(
    '/api/tts',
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
