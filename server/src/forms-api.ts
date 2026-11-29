import { randomUUID } from 'node:crypto'
import type { Express, NextFunction, Request, RequestHandler, Response } from 'express'
import { currentUser } from './auth.js'
import { normalizeForm, readFormInput } from './forms.js'
import type { Store } from './store/db.js'
import { ApiError, type Form } from './types.js'

// Forms API (docs/V2.md §2). Every route needs a login; another user's form is a 404.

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
      const input = readFormInput(req.body)
      const form: Form = { ...old, ...input, version: (old.version ?? 0) + 1, updatedAt: new Date().toISOString() }
      store.saveForm(form)
      res.json(form)
    }),
  )

  app.delete('/api/forms/:id', requireUser, (req, res) => {
    ownedForm(store, req.params.id as string, userId(res))
    store.deleteForm(req.params.id as string) // its responses and their clips go too
    res.status(204).end()
  })

  app.post('/api/forms/:id/duplicate', requireUser, (req, res) => {
    const old = ownedForm(store, req.params.id as string, userId(res))
    const now = new Date().toISOString()
    const title = Object.fromEntries(Object.entries(old.title).map(([lang, t]) => [lang, `${t} (copy)`]))
    const copy: Form = { ...structuredClone(old), id: randomUUID(), title, version: 1, createdAt: now, updatedAt: now }
    store.createForm(copy)
    res.status(201).json(copy)
  })
}
