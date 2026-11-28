import express from 'express'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { providerStatus } from './providers.js'
import { loadSurveys } from './surveys.js'

export function createApp() {
  const app = express()
  app.use(express.json({ limit: '1mb' }))
  const surveys = loadSurveys()

  app.get('/api/health', (_req, res) => res.json({ ok: true, providers: providerStatus() }))
  app.get('/api/surveys', (_req, res) =>
    res.json(Object.values(surveys).map((s) => ({ id: s.id, title: s.title }))),
  )
  app.get('/api/surveys/:id', (req, res) => {
    const s = surveys[req.params.id]
    if (!s) return res.status(404).json({ error: { code: 'not_found', message: 'Unknown survey' } })
    res.json(s)
  })
  // N1 adds: sessions, turns, answers, confirm, export, clips, tts (docs/ARCHITECTURE.md §4).

  app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'not_found', message: 'No such route' } }))

  // Serve the built web app (single container). SPA fallback to index.html.
  const webDist = process.env.WEB_DIST ?? path.resolve(import.meta.dirname, '../../web/dist')
  if (existsSync(webDist)) {
    app.use(express.static(webDist))
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')))
  }
  return app
}
