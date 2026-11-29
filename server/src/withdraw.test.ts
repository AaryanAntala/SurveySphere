import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createApp } from './app.js'
import type { Extractor } from './extract/index.js'
import { createStore } from './store/db.js'

const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
const store = createStore(dir)
// "umar N" fills the age; a later "umar M" overwrites it, so the first clip is no longer referenced.
const extract: Extractor = async ({ transcript }) => {
  const m = transcript.match(/umar (\d+)/)
  return { updates: m ? [{ questionId: 'respondent_age', value: m[1], evidence: m[0], confidence: 0.9 }] : [], command: null, unrelated: false, provider: 'fake' }
}
const server = createApp({ store, extract }).listen(0)
const base = `http://localhost:${(server.address() as { port: number }).port}/api`
after(() => {
  server.close()
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

const newSession = async () =>
  (await (await fetch(`${base}/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"surveyId":"health_household_v1","consent":true}' })).json()).id as string
const voiceTurn = (id: string, text: string) => {
  const f = new FormData()
  f.set('audio', new Blob([Buffer.from(`opus:${text}`)], { type: 'audio/webm' }), 't.webm')
  f.set('transcript', text)
  return fetch(`${base}/sessions/${id}/turns`, { method: 'POST', body: f }).then((r) => r.json())
}
const clipFiles = () => readdirSync(path.join(dir, 'clips'))

test('withdrawing consent deletes the interview and every clip, including overwritten ones', async () => {
  const keep = await newSession()
  await voiceTurn(keep, 'umar 50')
  const gone = await newSession()
  const first = await voiceTurn(gone, 'umar 34')
  const second = await voiceTurn(gone, 'nahi, umar 35')
  assert.equal(second.session.answers.respondent_age.value, 35)
  const firstClip = first.updates[0].clipId
  assert.equal(clipFiles().length, 3)

  assert.equal((await fetch(`${base}/sessions/${gone}`, { method: 'DELETE' })).status, 204)
  assert.equal((await fetch(`${base}/sessions/${gone}`)).status, 404)
  assert.equal((await fetch(`${base}/clips/${firstClip}`)).status, 404, 'overwritten answer clip is gone too')
  assert.equal(clipFiles().length, 1, "the other interview's clip stays")
  assert.equal((await fetch(`${base}/sessions/${keep}`)).status, 200)
  assert.equal((await fetch(`${base}/sessions/${gone}`, { method: 'DELETE' })).status, 404)
})

test('a delete waits for a turn in flight, so the turn cannot bring the data back', async () => {
  const id = await newSession()
  const turn = voiceTurn(id, 'umar 41')
  const del = fetch(`${base}/sessions/${id}`, { method: 'DELETE' })
  await turn
  assert.equal((await del).status, 204)
  assert.equal((await fetch(`${base}/sessions/${id}`)).status, 404)
  assert.ok(!existsSync(path.join(dir, 'clips', `${id}.webm`)))
  assert.equal(clipFiles().length, 1)
})
