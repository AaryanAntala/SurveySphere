import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from './app.js'
import { createStore } from './store/db.js'

test('health works with no keys and surveys load', async () => {
  for (const k of ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'SARVAM_API_KEY', 'LOCAL_STT_URL']) delete process.env[k]
  process.env.GEMINI_API_KEY = 'your-gemini-key-here' // copied from .env.example = not set
  const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
  const store = createStore(dir)
  const server = createApp({ store }).listen(0)
  const { port } = server.address() as { port: number }
  try {
    const health = await (await fetch(`http://localhost:${port}/api/health`)).json()
    assert.equal(health.ok, true)
    assert.equal(health.providers.llm.find((p: any) => p.name === 'claude').ready, false)
    assert.equal(health.providers.llm.find((p: any) => p.name === 'gemini').ready, false)
    const list = await (await fetch(`http://localhost:${port}/api/surveys`)).json()
    assert.ok(list.some((s: any) => s.id === 'health_household_v1'))
    assert.equal((await fetch(`http://localhost:${port}/api/surveys/nope`)).status, 404)
  } finally {
    server.close()
    store.close()
    delete process.env.GEMINI_API_KEY
    rmSync(dir, { recursive: true, force: true })
  }
})
