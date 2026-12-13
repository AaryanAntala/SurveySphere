import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createApp } from './app.js'
import type { Extractor } from './extract/index.js'
import { createStore } from './store/db.js'

const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
const store = createStore(dir)

// A fake extractor: "umar 34" → age, "haan" in review → confirm, "wapas" → undo, "khatam" → finish.
const fakeExtract: Extractor = async ({ transcript }) => {
  const updates = []
  const age = transcript.match(/umar (\d+)/)
  if (age) updates.push({ questionId: 'respondent_age', value: Number(age[1]), evidence: age[0], confidence: 0.9 })
  if (transcript.includes('kheti')) updates.push({ questionId: 'main_income_source', value: 'kheti', evidence: 'kheti', confidence: 0.8 })
  if (transcript.includes('made up')) updates.push({ questionId: 'household_size', value: 5, evidence: 'paanch log', confidence: 0.9 })
  const command = transcript.includes('wapas') ? 'undo' : transcript.includes('khatam') ? 'finish' : transcript === 'haan' ? 'confirm' : null
  return { updates, command, unrelated: false, provider: 'fake', backup: transcript.includes('backup') }
}

const server = createApp({ store, extract: fakeExtract }).listen(0)
const base = `http://localhost:${(server.address() as { port: number }).port}/api`
after(() => {
  server.close()
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

const json = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}

test('session needs consent and a known survey', async () => {
  assert.equal((await json('POST', '/sessions', { surveyId: 'health_household_v1', consent: false })).status, 400)
  assert.equal((await json('POST', '/sessions', { surveyId: 'nope', consent: true })).status, 400)
  const ok = await json('POST', '/sessions', { surveyId: 'health_household_v1', language: 'hi', consent: true })
  assert.equal(ok.status, 201)
  assert.equal(ok.body.status, 'active')
  assert.equal((await json('GET', `/sessions/${ok.body.id}`)).body.id, ok.body.id)
  assert.equal((await json('GET', '/sessions/missing')).status, 404)
})

test('voice turn fills fields, drops unverified evidence, undo and finish work', async () => {
  const { body: s } = await json('POST', '/sessions', { surveyId: 'health_household_v1', language: 'hi', consent: true })

  const form = new FormData()
  form.set('audio', new Blob([Buffer.from('fake-opus')], { type: 'audio/webm' }), 'turn.webm')
  form.set('transcript', 'meri umar 34 hai, hum kheti karte hain, made up')
  const r1 = await (await fetch(`${base}/sessions/${s.id}/turns`, { method: 'POST', body: form })).json()
  assert.equal(r1.sttProvider, 'browser')
  assert.equal(r1.llmProvider, 'fake')
  assert.deepEqual(r1.backup, [])
  assert.deepEqual(r1.updates.map((u: any) => u.questionId).sort(), ['main_income_source', 'respondent_age'])
  assert.equal(r1.session.answers.respondent_age.value, 34)
  assert.equal(r1.session.answers.main_income_source.code, 'farming')
  assert.equal(r1.session.answers.household_size, undefined, 'evidence not in transcript is dropped')

  const clip = await fetch(`${base}/clips/${r1.updates[0].clipId}`)
  assert.equal(clip.status, 200)
  assert.equal(Buffer.from(await clip.arrayBuffer()).toString(), 'fake-opus')
  // Encoded so fetch keeps it under /api/clips (a plain ../ is normalised away by the client).
  assert.equal((await fetch(`${base}/clips/..%2F..%2Fsurvey-bol.db`)).status, 404)
  assert.equal((await fetch(`${base}/clips/not-a-uuid`)).status, 404)

  const r2 = await json('POST', `/sessions/${s.id}/turns`, { transcript: 'meri umar 35 hai (backup)' })
  assert.equal(r2.body.session.answers.respondent_age.value, 35)
  assert.deepEqual(r2.body.backup, ['fake'], 'a fallback provider that answered is named')
  const r3 = await json('POST', `/sessions/${s.id}/turns`, { transcript: 'wapas karo' })
  assert.equal(r3.body.command, 'undo')
  assert.equal(r3.body.session.answers.respondent_age.value, 34)

  assert.equal((await json('POST', `/sessions/${s.id}/turns`, { transcript: '  ' })).status, 422)

  const r4 = await json('POST', `/sessions/${s.id}/turns`, { transcript: 'bas khatam' })
  assert.equal(r4.body.session.status, 'review')
  const r5 = await json('POST', `/sessions/${s.id}/turns`, { transcript: 'haan' })
  assert.equal(r5.body.session.status, 'confirmed')
  assert.equal((await json('POST', `/sessions/${s.id}/turns`, { transcript: 'umar 40' })).status, 409)
})

test('manual edits are typed and validated', async () => {
  const { body: s } = await json('POST', '/sessions', { surveyId: 'health_household_v1', consent: true })
  const a = await json('PATCH', `/sessions/${s.id}/answers/monthly_income_inr`, { value: '12,000' })
  assert.equal(a.body.answers.monthly_income_inr.value, 12000)
  assert.equal(a.body.answers.monthly_income_inr.source, 'manual')
  assert.equal((await json('PATCH', `/sessions/${s.id}/answers/health_insurance`, { value: 'haan' })).body.answers.health_insurance.value, true)
  assert.equal((await json('PATCH', `/sessions/${s.id}/answers/cooking_fuel`, { value: 'banana' })).status, 400)
  assert.equal((await json('PATCH', `/sessions/${s.id}/answers/nope`, { value: 1 })).status, 404)
  const cleared = await json('PATCH', `/sessions/${s.id}/answers/monthly_income_inr`, { value: null })
  assert.equal(cleared.body.answers.monthly_income_inr, undefined)
  const done = await json('POST', `/sessions/${s.id}/confirm`)
  assert.equal(done.body.status, 'confirmed')
})

test('tts says no key so the client speaks', async () => {
  assert.equal((await json('POST', '/tts', { text: 'namaste', language: 'hi' })).status, 404)
})

test('turns sent at the same time keep both answers (slow first turn does not overwrite)', async () => {
  // The first turn's extraction is slow, the second is fast: both must end up saved.
  const slowFirst: Extractor = async ({ transcript }) => {
    if (transcript.includes('umar')) await new Promise((r) => setTimeout(r, 150))
    return fakeExtract({ transcript } as any)
  }
  const app = createApp({ store, extract: slowFirst }).listen(0)
  const url = `http://localhost:${(app.address() as { port: number }).port}/api`
  try {
    const post = (u: string, b: unknown) =>
      fetch(url + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json())
    const s = await post('/sessions', { surveyId: 'health_household_v1', language: 'hi', consent: true })
    const turn = (t: string) => {
      const fd = new FormData()
      fd.append('transcript', t)
      return fetch(`${url}/sessions/${s.id}/turns`, { method: 'POST', body: fd }).then((r) => r.json())
    }
    await Promise.all([turn('meri umar 34 hai'), turn('hum kheti karte hain')])
    const final = await (await fetch(`${url}/sessions/${s.id}`)).json()
    assert.equal(final.answers.respondent_age?.value, 34)
    assert.ok(final.answers.main_income_source, 'the faster turn is not lost')
  } finally {
    app.close()
  }
})

test('a realtime transcript keeps its detected language, and an app-asked reply is the respondent', async () => {
  const { body: s } = await json('POST', '/sessions', { surveyId: 'health_household_v1', language: 'hi', consent: true })
  const r = await json('POST', `/sessions/${s.id}/turns`, { transcript: 'meri umar 34 hai', language: 'ta', speaker: 'respondent', askedQuestionId: 'respondent_age' })
  assert.equal(r.status, 200)
  const entry = r.body.session.log.at(-1)
  assert.equal(entry.speaker, 'respondent')
  assert.equal(entry.language, 'ta')
  assert.equal(r.body.session.answers.respondent_age.language, 'ta')
})

test('reading a form question out is the interviewer and skips extraction', async () => {
  const { readsQuestion } = await import('./sessions.js')
  const survey = { questions: [{ id: 'household_size', label: { en: 'How many people live in your house?', hi: 'घर में कितने लोग रहते हैं' } }] } as any
  assert.equal(readsQuestion('How many people live in your house?', survey), true)
  assert.equal(readsQuestion('घर में कितने लोग रहते हैं?', survey), true)
  assert.equal(readsQuestion('Six people live in our house', survey), false)
  assert.equal(readsQuestion('हमारे घर में छह लोग रहते हैं', survey), false)
})

test("the respondent's name comes from the conversation when none was typed", async () => {
  const { body: s } = await json('POST', '/sessions', { surveyId: 'health_household_v1', language: 'hi', consent: true })
  const named: Extractor = async () => ({ updates: [{ questionId: 'respondent_name', value: 'Sunita Devi', evidence: 'Sunita Devi', confidence: 0.9 }], command: null, unrelated: false, provider: 'fake' })
  const app = createApp({ store, extract: named }).listen(0)
  try {
    const url = `http://localhost:${(app.address() as { port: number }).port}/api`
    const r = await (await fetch(`${url}/sessions/${s.id}/turns`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transcript: 'mera naam Sunita Devi hai' }) })).json()
    assert.equal(r.session.respondent, 'Sunita Devi')
  } finally {
    app.close()
  }
})

test("what the app says aloud is kept in the conversation, in order", async () => {
  const { body: s } = await json('POST', '/sessions', { surveyId: 'health_household_v1', language: 'gu', consent: true })
  const q = await json('POST', `/sessions/${s.id}/said`, { text: 'તમારી ઉંમર કેટલી છે?', language: 'gu', translation: 'How old are you?', questionId: 'respondent_age' })
  assert.equal(q.status, 200)
  const e = q.body.log.at(-1)
  assert.deepEqual([e.speaker, e.byApp, e.language, e.questionId, e.translation], ['interviewer', true, 'gu', 'respondent_age', 'How old are you?'])
  const a = await json('POST', `/sessions/${s.id}/turns`, { transcript: 'meri umar 34 hai', speaker: 'respondent', askedQuestionId: 'respondent_age' })
  assert.deepEqual(a.body.session.log.map((x: any) => x.speaker), ['interviewer', 'respondent'])
  assert.equal((await json('POST', `/sessions/${s.id}/said`, { text: ' ' })).status, 400)
  await json('POST', `/sessions/${s.id}/confirm`)
  assert.equal((await json('POST', `/sessions/${s.id}/said`, { text: 'thank you' })).status, 409)
})

test('a recording uploaded while the last turn is still saving is not lost', async () => {
  const slow: Extractor = async (input) => {
    await new Promise((r) => setTimeout(r, 150))
    return fakeExtract(input)
  }
  const app = createApp({ store, extract: slow }).listen(0)
  try {
    const url = `http://localhost:${(app.address() as { port: number }).port}/api`
    const post = (u: string, init: RequestInit) => fetch(url + u, { method: 'POST', ...init })
    const s = await (await post('/sessions', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ surveyId: 'health_household_v1', language: 'hi', consent: true }) })).json()
    const rec = new FormData()
    rec.set('audio', new Blob([Buffer.from('fake-opus')], { type: 'audio/webm' }), 'interview.webm')
    const turn = post(`/sessions/${s.id}/turns`, { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transcript: 'meri umar 34 hai' }) })
    await new Promise((r) => setTimeout(r, 20)) // the turn is now mid-extraction
    const up = await post(`/sessions/${s.id}/recording`, { body: rec })
    assert.equal(up.status, 202)
    await turn
    const final = await (await fetch(`${url}/sessions/${s.id}`)).json()
    assert.equal(final.answers.respondent_age?.value, 34)
    assert.equal(final.recordings?.length, 1, 'the turn save kept the recording')
    // let the background transcript job finish before the store closes
    for (let i = 0; i < 100 && (await (await fetch(`${url}/sessions/${s.id}`)).json()).recordings?.[0]?.status === 'processing'; i++) await new Promise((r) => setTimeout(r, 50))
  } finally {
    app.close()
  }
})

test('free-text answers get a version in the form’s script; ones already in it are left alone', async () => {
  const { inFormScript } = await import('./sessions.js')
  const survey = { id: 'f', language: 'en', title: { en: 'f' }, questions: [{ id: 'name', type: 'text', label: { en: 'Name' } }, { id: 'n', type: 'int', label: { en: 'N' } }] } as any
  const asked: string[] = []
  const translate = async (t: string) => (asked.push(t), t === 'लक्ष्मी' ? 'Lakshmi' : null)
  const out = await inFormScript(survey, [
    { questionId: 'name', value: 'लक्ष्मी', evidence: 'लक्ष्मी', confidence: 0.9 },
    { questionId: 'n', value: 6, evidence: 'छह', confidence: 0.9 },
  ] as any, translate)
  assert.equal(out[0].translation, 'Lakshmi')
  assert.equal(out[0].value, 'लक्ष्मी', 'the respondent’s own words stay as the value')
  assert.equal(out[1].translation, undefined, 'numbers need no translation')
  const same = await inFormScript(survey, [{ questionId: 'name', value: 'Sunita', evidence: 'Sunita', confidence: 0.9 }] as any, translate)
  assert.equal(same[0].translation, undefined)
  const digits = await inFormScript(survey, [{ questionId: 'name', value: '98765 43210', evidence: '98765 43210', confidence: 0.9, translation: 'Nine eight seven six five, four three two one zero' }] as any, translate)
  assert.equal(digits[0].translation, undefined, 'numbers and IDs are the same in every script')
  assert.deepEqual(asked, ['लक्ष्मी'], 'only the off-script answer is translated')
})

test('a hesitation sound fills nothing, except as a yes/no answer', async () => {
  const { onlyFiller } = await import('./sessions.js')
  for (const t of ['अम्म...', 'Umm', 'ம்ம்...', 'ਹੰਮ...', 'hmm, um']) assert.equal(onlyFiller(t), true, t)
  for (const t of ['मेरा नाम सुनीता है', 'umm, six people', 'हम छह लोग हैं']) assert.equal(onlyFiller(t), false, t)
})

test('an offline interview synced twice makes one session and keeps each recording once', async () => {
  const id = '6f1c2a9e-4b7d-4c3e-9a51-2d8e7f0b1c34'
  const startedAt = '2026-12-01T05:30:00.000Z'
  const body = { id, surveyId: 'health_household_v1', language: 'hi', consent: true, startedAt }
  const first = await json('POST', '/sessions', body)
  assert.equal(first.status, 201)
  assert.equal(first.body.id, id, 'the phone’s id becomes the session id')
  assert.equal(first.body.createdAt, startedAt, 'the interview keeps the time it was recorded')
  const again = await json('POST', '/sessions', body) // the reply was lost, so the phone sends it again
  assert.equal(again.body.id, id)
  assert.equal(store.all().filter((s) => s.id === id).length, 1)
  assert.equal((await json('POST', '/sessions', { ...body, surveyId: 'ration_pds_check_v1' })).status, 409, 'an id is never reused for another form')
  assert.equal((await json('POST', '/sessions', { ...body, consent: false })).status, 400, 'consent is still required')
  const future = await json('POST', '/sessions', { surveyId: 'health_household_v1', consent: true, startedAt: '2999-01-01T00:00:00.000Z' })
  assert.ok(Date.parse(future.body.createdAt) <= Date.now(), 'a start time in the future is ignored')

  const upload = (key: string) => {
    const rec = new FormData()
    rec.set('audio', new Blob([Buffer.from('fake-opus')], { type: 'audio/webm' }), 'interview.webm')
    return fetch(`${base}/sessions/${id}/recording`, { method: 'POST', body: rec, headers: { 'idempotency-key': key } })
  }
  const [a, b] = await Promise.all([upload(`${id}:0`), upload(`${id}:0`)]) // a retry while the first is still in flight
  assert.deepEqual([a.status, b.status], [202, 202])
  assert.equal((await upload(`${id}:1`)).status, 202, 'a second recording stretch is a new key')
  const s = (await json('GET', `/sessions/${id}`)).body
  assert.deepEqual(s.recordings.map((r: any) => r.key), [`${id}:0`, `${id}:1`])
  assert.equal(store.clipIdsOf(id).length, 2, 'the repeated upload saved no second clip')
  // let the background transcript jobs finish before the store closes
  for (let i = 0; i < 100 && (await json('GET', `/sessions/${id}`)).body.recordings.some((r: any) => r.status === 'processing'); i++) await new Promise((r) => setTimeout(r, 50))
})
