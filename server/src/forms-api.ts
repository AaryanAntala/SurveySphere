import { randomUUID } from 'node:crypto'
import type { Express, NextFunction, Request, RequestHandler, Response } from 'express'
import { currentUser } from './auth.js'
import { assertDemoCanChange } from './demo.js'
import { formCsv } from './export.js'
import { normalizeForm, readFormInput, textIn } from './forms.js'
import { checkInterview, type Integrity } from './integrity.js'
import { respondentName } from './sessions.js'
import { visibleQuestionIds } from './rules/engine.js'
import { zip, type ZipEntry } from './zip.js'
import type { Store } from './store/db.js'
import { ApiError, type Form, type Session } from './types.js'

// Forms API. Every route needs a login; another user's form is a 404.

type Wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) => void

export type FormSummary = {
  id: string
  title: Form['title']
  language: string
  questionCount: number
  responseCount: number
  lastResponseAt: string | null
  updatedAt: string
}

/** The user's own form, normalised, or 404 (also for someone else's form, so ids can't be probed). */
export function ownedForm(store: Store, id: string, userId: string): Form {
  const f = store.getForm(id)
  if (!f || f.ownerId !== userId) throw new ApiError(404, 'not_found', 'Unknown form')
  return normalizeForm(f)
}

export function summarize(store: Store, f: Form): FormSummary {
  const responses = store.sessionsOfForm(f.id) // newest first
  return {
    id: f.id,
    title: f.title,
    language: f.language,
    questionCount: f.questions.length,
    responseCount: responses.length,
    lastResponseAt: responses[0]?.createdAt ?? null,
    updatedAt: f.updatedAt ?? f.createdAt ?? '',
  }
}

const userId = (res: Response) => currentUser(res)!.id

export type ResponseSummary = {
  id: string
  status: Session['status']
  createdAt: string
  interviewer?: string
  respondent?: string
  language: string
  answered: number // questions answered among those shown (skip logic applied)
  total: number // questions shown
  integrity: Integrity // the interview check: ok, or review with reasons
}

export function responseSummary(form: Form, s: Session): ResponseSummary {
  const shown = visibleQuestionIds(form, s.answers)
  return {
    id: s.id,
    status: s.status,
    createdAt: s.createdAt,
    ...(s.interviewer ? { interviewer: s.interviewer } : {}),
    ...(respondentName(s, form.questions) ? { respondent: respondentName(s, form.questions) } : {}),
    language: s.language,
    answered: [...shown].filter((id) => s.answers[id] !== undefined).length,
    total: shown.size,
    integrity: checkInterview(form, s),
  }
}

const clipUrl = (req: Request) => (id: string) => `${req.protocol}://${req.get('host')}/api/clips/${id}`
// A file name from the form title: letters, digits and dashes only.
const fileName = (f: Form) => (textIn(f.title, f.language).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'form').slice(0, 60)

export function mountForms(app: Express, store: Store, wrap: Wrap, requireUser: RequestHandler) {
  app.get('/api/forms', requireUser, (_req, res) => {
    const forms = store.listForms(userId(res)).map(normalizeForm) // newest updatedAt first
    res.json(forms.map((f) => summarize(store, f)))
  })

  app.post(
    '/api/forms',
    requireUser,
    wrap((req, res) => {
      const input = readFormInput(req.body)
      const now = new Date().toISOString()
      const form: Form = { id: randomUUID(), ...input, version: 1, consistency: [], ownerId: userId(res), createdAt: now, updatedAt: now }
      store.createForm(form)
      res.status(201).json(form)
    }),
  )

  app.get('/api/forms/:id', requireUser, (req, res) => res.json(ownedForm(store, req.params.id as string, userId(res))))

  // PUT replaces title, language and questions; version + 1. Consistency rules are left untouched
  // (the builder doesn't edit them), and so are rules that point at questions that still exist.
  app.put(
    '/api/forms/:id',
    requireUser,
    wrap((req, res) => {
      const old = ownedForm(store, req.params.id as string, userId(res))
      assertDemoCanChange(currentUser(res), old)
      const input = readFormInput(req.body)
      const form: Form = { ...old, ...input, version: (old.version ?? 0) + 1, updatedAt: new Date().toISOString() }
      store.saveForm(form)
      res.json(form)
    }),
  )

  app.delete('/api/forms/:id', requireUser, (req, res) => {
    assertDemoCanChange(currentUser(res), ownedForm(store, req.params.id as string, userId(res)))
    store.deleteForm(req.params.id as string) // its responses and their clips go too
    res.status(204).end()
  })

  // --- responses and exports. Nothing is locked: the owner can download everything. ---

  app.get('/api/forms/:id/responses', requireUser, (req, res) => {
    const form = ownedForm(store, req.params.id as string, userId(res))
    res.json(store.sessionsOfForm(form.id).map((s) => responseSummary(form, s))) // newest first
  })

  app.get('/api/forms/:id/export.csv', requireUser, (req, res) => {
    const form = ownedForm(store, req.params.id as string, userId(res))
    const csv = formCsv(form, store.sessionsOfForm(form.id), clipUrl(req))
    res.type('text/csv; charset=utf-8').attachment(`${fileName(form)}-responses.csv`).send(csv)
  })

  // responses.csv + conversations.json + clips/<sessionId>/<clipId>.webm
  app.get('/api/forms/:id/export.zip', requireUser, (req, res) => {
    const form = ownedForm(store, req.params.id as string, userId(res))
    const sessions = store.sessionsOfForm(form.id)
    const entries: ZipEntry[] = [
      { name: 'responses.csv', data: Buffer.from(formCsv(form, sessions, clipUrl(req)), 'utf8') },
      {
        name: 'conversations.json',
        data: Buffer.from(
          JSON.stringify(
            sessions.map((s) => ({ sessionId: s.id, createdAt: s.createdAt, status: s.status, language: s.language, interviewer: s.interviewer, respondent: respondentName(s, form.questions), log: s.log ?? [] })),
            null,
            2,
          ),
          'utf8',
        ),
      },
    ]
    for (const s of sessions)
      for (const clipId of store.clipIdsOf(s.id)) {
        const data = store.readClip(clipId)
        if (data) entries.push({ name: `clips/${s.id}/${clipId}.webm`, data })
      }
    res.type('application/zip').attachment(`${fileName(form)}-responses.zip`).send(zip(entries))
  })

  app.post('/api/forms/:id/duplicate', requireUser, (req, res) => {
    const old = ownedForm(store, req.params.id as string, userId(res))
    const now = new Date().toISOString()
    const title = Object.fromEntries(Object.entries(old.title).map(([lang, t]) => [lang, `${t} (copy)`]))
    const { seed: _seed, starter: _starter, shareToken: _share, ...rest } = structuredClone(old) // a copy is the user's own, not a default form, and not shared
    const copy: Form = { ...rest, id: randomUUID(), title, version: 1, createdAt: now, updatedAt: now }
    store.createForm(copy)
    res.status(201).json(copy)
  })
}
