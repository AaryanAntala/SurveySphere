import express, { type NextFunction, type Request, type Response } from 'express'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { currentUser, loadUser, mountAuth, readCookie, requireUser } from './auth.js'
import { mountForms, ownedForm } from './forms-api.js'
import { analytics } from './analytics.js'
import { addDefaultForms } from './default-forms.js'
import { assertDemoCanChange } from './demo.js'
import { normalizeForm } from './forms.js'
import { providerStatus, refreshGpuStatus } from './providers.js'
import { createSessions, type TurnInput } from './sessions.js'
import { createStore, type Store } from './store/db.js'
import { demoScript, loadSurveys } from './surveys.js'
import { isCached, speak } from './tts.js'
import { toCsv } from './export.js'
import { limits, rateLimit } from './ratelimit.js'
import { draftForm, translateForm, translateText, type AnyForm } from './extract/forms-ai.js'
import { ApiError } from './types.js'
import type { Extractor } from './extract/index.js'
import { chainFor, transcribe as defaultTranscribe } from './stt/index.js'

const MAX_TURN_BYTES = 15 * 1024 * 1024

type AppOptions = { store?: Store; extract?: Extractor; transcribe?: typeof defaultTranscribe }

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
const langOf = (v: unknown) => (typeof v === 'string' && /^[a-z]{2,3}$/.test(v) ? v : undefined)
const speakerOf = (v: unknown) => (v === 'interviewer' || v === 'respondent' ? v : undefined)

async function readTurn(req: Request): Promise<TurnInput> {
  const type = req.headers['content-type'] ?? ''
  if (!type.startsWith('multipart/form-data')) {
    const b = req.body ?? {}
    return {
      transcript: typeof b.transcript === 'string' ? b.transcript : undefined,
      askedQuestionId: b.askedQuestionId,
      language: langOf(b.language),
      speaker: speakerOf(b.speaker),
      review: typeof b.review === 'boolean' ? b.review : undefined,
    }
  }
  const tooLarge = new ApiError(413, 'too_large', 'Audio clip is too long')
  if (Number(req.headers['content-length'] ?? 0) > MAX_TURN_BYTES) throw tooLarge
  // Count the bytes too: a chunked upload has no content-length, and formData() buffers it all in memory.
  let bytes = 0
  const body = (Readable.toWeb(req) as ReadableStream<Uint8Array>).pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, ctrl) {
        bytes += chunk.byteLength
        if (bytes > MAX_TURN_BYTES) ctrl.error(tooLarge)
        else ctrl.enqueue(chunk)
      },
    }),
  )
  const form = await new globalThis.Request('http://local/turn', { method: 'POST', headers: { 'content-type': type }, body, duplex: 'half' } as RequestInit)
    .formData()
    .catch(() => {
      throw bytes > MAX_TURN_BYTES ? tooLarge : new ApiError(400, 'bad_upload', 'Could not read the upload')
    })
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
    language: langOf(text('language')),
    speaker: speakerOf(text('speaker')),
    review: text('review') === undefined ? undefined : text('review') === 'true',
  }
}

// Headers on every response. CSP allows only this origin, plus: the inline no-flash theme script in index.html by
// its sha256 (read from the served file, so editing the script can't silently break it), WebAssembly for the speech
// detector, and ElevenLabs realtime speech-to-text, which the browser streams to with a single-use token.
// style-src keeps 'unsafe-inline' for style attributes set by React and animation code.
export function securityHeaders(webDist: string) {
  const index = path.join(webDist, 'index.html')
  const html = existsSync(index) ? readFileSync(index, 'utf8') : ''
  // The browser hashes the script text after turning CRLF into LF, so do the same (a Windows checkout has CRLF).
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash('sha256').update(m[1].replace(/\r\n?/g, '\n')).digest('base64')}'`,
  )
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://api.elevenlabs.io wss://api.elevenlabs.io",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  return (req: Request, res: Response, next: NextFunction) => {
    res.set({
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'microphone=(self), camera=(), geolocation=(), payment=(), usb=()',
    })
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains')
    next()
  }
}

export function createApp(opts: AppOptions = {}) {
  const app = express()
  app.disable('x-powered-by')
  // Only a proxy on this machine or private network (Caddy in front of the container) may set X-Forwarded-For/-Proto.
  // `true` trusted any client's header, so per-IP limits could be dodged and req.secure faked.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal')
  const webDist = process.env.WEB_DIST ?? path.resolve(import.meta.dirname, '../../web/dist')
  app.use(securityHeaders(webDist))
  app.use(express.json({ limit: '1mb' }))
  const surveys = loadSurveys()
  const store = opts.store ?? createStore()
  const sessions = createSessions({ store, surveys, extract: opts.extract, transcribe: opts.transcribe })

  // Accounts. loadUser never rejects; routes that need a login add requireUser.
  app.use(loadUser(store))
  mountAuth(app, store, wrap, (user) => addDefaultForms(store, user.id, surveys, true))
  // Accounts made before the default forms existed get them too (once).
  for (const id of store.usersWithoutDefaults()) addDefaultForms(store, id, surveys)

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

  // V2 §2: translate a form for read-aloud, and draft a form from a description. Both spend LLM quota.
  // Drafting needs a login. Translating works on the user's own forms, and on the public sample for the demo.
  const aiLimit = rateLimit('forms-ai', { perIp: 20, global: 200 })
  const language = (v: unknown) => {
    const l = typeof v === 'string' ? v.trim() : ''
    if (!/^[a-z]{2,3}(-[a-zA-Z]{2,4})?$/.test(l)) throw new ApiError(400, 'bad_language', 'language must be a code like "hi" or "ta"')
    return l
  }
  app.post(
    '/api/forms/draft',
    requireUser,
    aiLimit,
    wrap(async (req, res) => {
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : ''
      if (!description) throw new ApiError(400, 'bad_request', 'description is required')
      const draft = await draftForm(description, language(req.body?.language))
      if (!draft) throw new ApiError(503, 'llm_unavailable', 'No AI provider is set up or answering, so a draft is not available')
      res.json(draft)
    }),
  )
  app.post(
    '/api/forms/:id/translate',
    aiLimit,
    wrap(async (req, res) => {
      const id = String(req.params.id)
      const user = currentUser(res)
      const shared = respondentSession(req)?.formId === id ? store.getForm(id) : null // the form a share-link respondent is answering
      const form = surveys[id] ?? shared ?? (user ? ownedForm(store, id, user.id) : null)
      if (!form) throw new ApiError(401, 'auth_required', 'Log in to use this form')
      res.json(await translateForm(form as unknown as AnyForm, language(req.body?.language)))
    }),
  )

  const turnLimit = limits.turns()
  const ttsLimit = limits.tts()
  const sessionLimit = limits.sessions()

  // Share links. The owner turns a form's link on (or off); anyone with /s/<token> gives an interview on
  // that form, saved to the owner. The respondent's cookie names their one interview and its key, so they
  // can carry on with it (and only it) without an account.
  const RESPONDENT = 'ss_respondent'
  const sameKey = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
  const respondentSession = (req: Request) => {
    const [sid, key] = (readCookie(req, RESPONDENT) ?? '').split('.')
    const s = sid && key ? store.get(sid)?.session : undefined
    return s?.respondentKey && sameKey(s.respondentKey, key) ? s : undefined
  }
  app.post('/api/forms/:id/share', requireUser, (req, res) => {
    const form = ownedForm(store, req.params.id as string, currentUser(res)!.id)
    if (!form.shareToken) store.saveForm({ ...form, shareToken: randomBytes(12).toString('base64url') })
    res.json({ token: form.shareToken ?? store.getForm(form.id)!.shareToken })
  })
  app.delete('/api/forms/:id/share', requireUser, (req, res) => {
    const { shareToken: _off, ...form } = ownedForm(store, req.params.id as string, currentUser(res)!.id)
    store.saveForm(form)
    res.status(204).end()
  })
  app.get('/api/share/:token', (req, res) => {
    const form = store.formByShareToken(req.params.token)
    if (!form) throw new ApiError(404, 'not_found', 'This link is no longer shared')
    const { ownerId: _o, shareToken: _t, ...open } = normalizeForm(form)
    res.json(open)
  })

  // A user's sessions need that user; demo sessions (no owner) stay public; a share-link respondent
  // reaches only the interview in their cookie.
  const viewer = (req: Request, res: Response) => {
    const r = respondentSession(req)
    return r && r.id === req.params.id ? r.ownerId : currentUser(res)?.id
  }
  // Speech-to-text and translation spend credits: a logged-in user, or a share-link respondent.
  const userOrRespondent = (req: Request, res: Response, next: NextFunction) =>
    respondentSession(req) ? next() : requireUser(req, res, next)
  app.post('/api/sessions', sessionLimit, (req, res) => {
    const s = sessions.create(req.body, currentUser(res)?.id)
    if (s.respondentKey) {
      const secure = req.secure ? '; Secure' : ''
      res.append('Set-Cookie', `${RESPONDENT}=${s.id}.${s.respondentKey}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${2 * 86400}${secure}`)
    }
    res.status(201).json(s)
  })
  app.get('/api/sessions/:id', (req, res) => res.json(sessions.get(req.params.id, viewer(req, res))))
  app.post(
    '/api/sessions/:id/turns',
    turnLimit,
    wrap(async (req, res) => res.json(await sessions.turn(req.params.id as string, await readTurn(req), viewer(req, res)))),
  )
  // Analytics across the user's forms, or one form with ?formId= (adds question quality and answers).
  app.get('/api/analytics', requireUser, (req, res) => {
    const forms = store.listForms(currentUser(res)!.id).map(normalizeForm)
    const formId = typeof req.query.formId === 'string' ? req.query.formId : undefined
    if (formId && !forms.some((f) => f.id === formId)) throw new ApiError(404, 'not_found', 'Unknown form')
    res.json(analytics(forms, (id) => store.sessionsOfForm(id), formId))
  })

  // The whole interview's audio, uploaded at Finish. 202: the transcript is made in the background.
  app.post(
    '/api/sessions/:id/recording',
    turnLimit,
    wrap(async (req, res) => {
      const { audio } = await readTurn(req)
      if (!audio) throw new ApiError(400, 'no_audio', 'audio is required')
      const key = req.get('idempotency-key')?.slice(0, 200) || undefined
      res.status(202).json(await sessions.addRecording(req.params.id as string, audio, viewer(req, res), key))
    }),
  )
  app.patch('/api/sessions/:id/answers/:questionId', (req, res) =>
    res.json(sessions.setAnswer(req.params.id, req.params.questionId, req.body?.value, viewer(req, res))),
  )
  // Fix a wrong speaker label on a log line. Re-runs nothing.
  app.patch('/api/sessions/:id/log/:entryId', (req, res) =>
    res.json(sessions.setSpeaker(req.params.id as string, req.params.entryId as string, req.body?.speaker, viewer(req, res))),
  )
  app.post('/api/sessions/:id/said', turnLimit, wrap(async (req, res) => res.json(await sessions.sayByApp(req.params.id as string, req.body ?? {}, viewer(req, res)))))
  app.post('/api/sessions/:id/confirm', (req, res) => res.json(sessions.confirm(req.params.id, viewer(req, res))))
  // Withdraw consent: removes the interview, its answers and every audio clip. 204, or 404 if unknown.
  app.delete(
    '/api/sessions/:id',
    wrap(async (req, res) => {
      assertDemoCanChange(currentUser(res), sessions.withForm(req.params.id as string, viewer(req, res)).form)
      await sessions.remove(req.params.id as string, viewer(req, res))
      res.status(204).end()
    }),
  )

  // Per-session exports (v1, still used by older clients). Per-form exports live in forms-api.ts.
  const clipUrl = (req: Request) => (id: string) => `${req.protocol}://${req.get('host')}/api/clips/${id}`
  const sendCsv = (res: Response, name: string, csv: string) =>
    res.type('text/csv; charset=utf-8').attachment(`${name}.csv`).send(csv)
  app.get('/api/sessions/:id/export.csv', (req, res) => {
    const { session: s, form } = sessions.withForm(req.params.id, viewer(req, res))
    sendCsv(res, `surveysphere-${s.id}`, toCsv(form, [s], clipUrl(req)))
  })
  app.get('/api/sessions/:id/export.json', (req, res) => {
    const { session: s, form } = sessions.withForm(req.params.id, viewer(req, res))
    res.attachment(`surveysphere-${s.id}.json`).json({ survey: { id: form.id, version: form.version }, sessions: [s] })
  })
  // All-sessions exports moved to per-form, owner-only routes: /api/forms/:id/export.{csv,zip}.

  app.get('/api/clips/:clipId', (req, res) => {
    // A clip of a user's interview needs that user (sessions.get does the owner check).
    const owner = store.clipSessionId(req.params.clipId)
    if (owner) sessions.get(owner, viewer(req, res))
    const clip = store.readClip(req.params.clipId)
    if (!clip) throw new ApiError(404, 'not_found', 'Unknown clip')
    res.type('audio/webm').set('Cache-Control', 'private, max-age=86400').send(clip)
  })

  // 404 when no TTS key or the provider fails: the client then uses speechSynthesis.
  const ttsArgs = (body: any) => [
    typeof body?.text === 'string' ? body.text.trim() : '',
    typeof body?.language === 'string' ? body.language : 'hi',
    typeof body?.voice === 'string' ? body.voice : undefined, // 'interviewer' | 'respondent'
  ] as const
  app.post(
    '/api/tts',
    // Audio already made (the demo script, a form's questions) costs nothing to serve again, so it skips the
    // limit: a room of people playing the demo from one IP isn't cut to the browser voice.
    (req, res, next) => (isCached(...ttsArgs(req.body)) ? next() : ttsLimit(req, res, next)),
    wrap(async (req, res) => {
      const [text, language, voice] = ttsArgs(req.body)
      if (!text) throw new ApiError(400, 'bad_text', 'text is required')
      const out = await speak(text, language, voice)
      if (!out) throw new ApiError(404, 'tts_unavailable', 'TTS key not set')
      res.type(out.mime).send(out.audio)
    }),
  )

  // Short text into another language (the consent read aloud in the respondent's language).
  app.post(
    '/api/translate',
    userOrRespondent,
    ttsLimit,
    wrap(async (req, res) => {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : ''
      const language = typeof req.body?.language === 'string' ? req.body.language : ''
      if (!text || !/^[a-z]{2,3}$/.test(language)) throw new ApiError(400, 'bad_request', 'text and language are required')
      const out = await translateText(text, language)
      if (!out) throw new ApiError(503, 'translate_unavailable', 'No model could translate right now')
      res.json({ text: out })
    }),
  )

  // Speech-to-text only (fill after the interview): one clip in, its words and detected language out.
  // Each clip is detected on its own, so the interviewer's and the respondent's languages never mix up.
  app.post(
    '/api/stt',
    userOrRespondent,
    turnLimit,
    wrap(async (req, res) => {
      const { audio, language } = await readTurn(req)
      if (!audio) throw new ApiError(400, 'no_audio', 'audio is required')
      // `language` is the respondent's language: it only picks which provider goes first.
      const t = await (opts.transcribe ?? defaultTranscribe)(audio.data, audio.mime, undefined, chainFor(language))
      if (!t) throw new ApiError(422, 'no_transcript', 'Could not hear anything')
      res.json({ text: t.text, language: t.language ?? null, provider: t.provider })
    }),
  )

  // Realtime speech-to-text: a short-lived single-use ElevenLabs token, so the browser streams the mic
  // straight to Scribe and words show while people talk. The API key never leaves the server.
  app.post(
    '/api/stt/token',
    userOrRespondent,
    ttsLimit,
    wrap(async (_req, res) => {
      if (!process.env.ELEVENLABS_API_KEY?.trim()) throw new ApiError(404, 'stt_unavailable', 'ElevenLabs key not set')
      const r = await fetch('https://api.elevenlabs.io/v1/single-use-token/realtime_scribe', {
        method: 'POST',
        headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY },
        signal: AbortSignal.timeout(5000),
      })
      if (!r.ok) throw new ApiError(502, 'stt_token_failed', `ElevenLabs token: ${r.status}`)
      res.json({ token: (await r.json()).token, model: process.env.ELEVENLABS_RT_MODEL?.trim() || 'scribe_v3_live' })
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
  if (existsSync(webDist)) {
    // The speech detector's files (/vad/: 15 MB of wasm) go out gzipped and cached for a week.
    app.use('/vad', (req, res, next) => {
      const file = path.join(webDist, 'vad', path.basename(req.path))
      if (!/\bgzip\b/.test(req.headers['accept-encoding'] ?? '') || !existsSync(file + '.gz')) return next()
      res.set({ 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=604800', Vary: 'Accept-Encoding' })
      res.type(path.extname(file))
      res.sendFile(file + '.gz')
    })
    app.use(express.static(webDist))
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')))
  }
  return app
}
