import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createApp } from './app.js'
import type { Extractor } from './extract/index.js'
import { createStore } from './store/db.js'

// "Fill after the interview" (#81) sends every recorded part back-to-back at Finish, and skips any part
// that fails. 100 parts in a burst must all go through, not stop at the old 60/min limit.
test('a long recording processed at Finish is not rate-limited', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
  const store = createStore(dir)
  const extract: Extractor = async () => ({ updates: [], command: null, unrelated: true, provider: 'fake' })
  const server = createApp({ store, extract }).listen(0)
  const base = `http://localhost:${(server.address() as { port: number }).port}/api`
  try {
    const s = await (await fetch(`${base}/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"surveyId":"health_household_v1","consent":true}' })).json()
    const codes: number[] = []
    for (let i = 0; i < 100; i++) {
      const r = await fetch(`${base}/sessions/${s.id}/turns`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transcript: `part ${i}` }) })
      codes.push(r.status)
    }
    assert.deepEqual([...new Set(codes)], [200])
  } finally {
    server.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
