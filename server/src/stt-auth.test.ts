import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createApp } from './app.js'
import { createStore } from './store/db.js'

// Both routes spend ElevenLabs credits, so on a public URL they need a login (docs/V2.md §2).
test('speech-to-text routes need a login', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'stt-auth-'))
  const store = createStore(dir)
  const server = createApp({ store }).listen(0)
  const base = `http://localhost:${(server.address() as { port: number }).port}/api`
  try {
    assert.equal((await fetch(`${base}/stt/token`, { method: 'POST' })).status, 401)
    assert.equal((await fetch(`${base}/stt`, { method: 'POST', body: new FormData() })).status, 401)
  } finally {
    server.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
