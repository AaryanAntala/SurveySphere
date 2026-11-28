import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp } from './app.js'

test('health works with no keys and surveys load', async () => {
  for (const k of ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'SARVAM_API_KEY', 'LOCAL_STT_URL']) delete process.env[k]
  const server = createApp().listen(0)
  const { port } = server.address() as { port: number }
  try {
    const health = await (await fetch(`http://localhost:${port}/api/health`)).json()
    assert.equal(health.ok, true)
    assert.equal(health.providers.llm.find((p: any) => p.name === 'claude').ready, false)
    const list = await (await fetch(`http://localhost:${port}/api/surveys`)).json()
    assert.ok(list.some((s: any) => s.id === 'health_household_v1'))
    assert.equal((await fetch(`http://localhost:${port}/api/surveys/nope`)).status, 404)
  } finally {
    server.close()
  }
})
