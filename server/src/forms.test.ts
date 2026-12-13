import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createApp } from './app.js'
import type { Extractor } from './extract/index.js'
import { readFormInput } from './forms.js'
import { coerce } from './sessions.js'
import { createStore } from './store/db.js'
import type { Question } from './types.js'

const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
const store = createStore(dir)
const extract: Extractor = async () => ({ updates: [], command: null, unrelated: true, provider: 'fake' })
const server = createApp({ store, extract }).listen(0)
const base = `http://localhost:${(server.address() as { port: number }).port}/api`
after(() => {
  server.close()
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

async function account(username: string) {
  const r = await fetch(`${base}/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: 'pass1234' }) })
  const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0]
  const call = (method: string, url: string, body?: unknown) =>
    fetch(base + url, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const json = async (method: string, url: string, body?: unknown) => {
    const r = await call(method, url, body)
    return { status: r.status, body: r.status === 204 ? null : await r.json() }
  }
  const voiceTurn = (sessionId: string, text: string, asCookie = cookie) => {
    const fd = new FormData()
    fd.set('audio', new Blob([Buffer.from(`opus:${text}`)], { type: 'audio/webm' }), 't.webm')
    fd.set('transcript', text)
    return fetch(`${base}/sessions/${sessionId}/turns`, { method: 'POST', body: fd, headers: asCookie ? { cookie: asCookie } : {} })
  }
  return { call, json, voiceTurn, cookie }
}

const myForm = {
  title: 'Clinic visit',
  language: 'en',
  questions: [
    { type: 'text', label: 'Patient name', required: true },
    { id: 'weight_kg', type: 'number', label: 'Weight (kg)', min: 1, max: 300 },
    { id: 'symptoms', type: 'multi_choice', label: 'Symptoms', choices: [{ label: 'Fever' }, { label: 'Cough', aliases: ['khansi'] }, { code: 'rash', label: 'Rash' }] },
    { id: 'visit_date', type: 'date', label: 'Date of visit' },
    { id: 'notes', type: 'long_text', label: { en: 'Notes', hi: 'टिप्पणी' } },
    { id: 'voice_note', type: 'audio', label: 'Anything else?' },
  ],
}

test('a new account sees its copy of the sample form with counts', async () => {
  const a = await account('forms_a')
  const { status, body } = await a.json('GET', '/forms')
  assert.equal(status, 200)
  assert.equal(body.length, 6, 'the sample plus the five default forms')
  const own = body.find((f: { questionCount: number }) => f.questionCount === 15)
  assert.equal(own.responseCount, 0)
  assert.equal(own.lastResponseAt, null)
  const sample = (await a.json('GET', `/forms/${own.id}`)).body
  const choice = sample.questions.find((q: Question) => q.id === 'main_income_source').choices[0]
  assert.deepEqual(choice.label, { en: 'Farming', hi: 'खेती' }, "the sample's old choice shape is normalised")
})

test('create, read, update (version +1), duplicate, delete', async () => {
  const a = await account('forms_b')
  const created = await a.json('POST', '/forms', myForm)
  assert.equal(created.status, 201)
  const f = created.body
  assert.equal(f.version, 1)
  assert.deepEqual(f.title, { en: 'Clinic visit' }, 'a plain-string label becomes { [language]: … }')
  assert.match(f.questions[0].id, /^q_[0-9a-f]{6}$/, 'missing ids are generated')
  assert.deepEqual(f.questions[2].choices.map((c: { code: string }) => c.code), ['fever', 'cough', 'rash'], 'missing codes come from the label')

  assert.equal((await a.json('GET', `/forms/${f.id}`)).body.id, f.id)

  const upd = await a.json('PUT', `/forms/${f.id}`, { ...myForm, title: 'Clinic visit v2' })
  assert.equal(upd.status, 200)
  assert.equal(upd.body.version, 2)
  assert.equal(upd.body.id, f.id)

  const list = (await a.json('GET', '/forms')).body
  assert.equal(list[0].id, f.id, 'newest updatedAt first')

  const dup = await a.json('POST', `/forms/${f.id}/duplicate`)
  assert.equal(dup.status, 201)
  assert.notEqual(dup.body.id, f.id)
  assert.deepEqual(dup.body.title, { en: 'Clinic visit v2 (copy)' })
  assert.equal(dup.body.version, 1)

  assert.equal((await a.call('DELETE', `/forms/${dup.body.id}`)).status, 204)
  assert.equal((await a.call('GET', `/forms/${dup.body.id}`)).status, 404)
})

test('validation errors are 400 bad_form', async () => {
  const a = await account('forms_c')
  const bad = async (body: unknown) => {
    const r = await a.json('POST', '/forms', body)
    assert.equal(r.status, 400, JSON.stringify(body))
    assert.equal(r.body.error.code, 'bad_form')
  }
  await bad({ ...myForm, language: 'English' })
  await bad({ ...myForm, title: '' })
  await bad({ ...myForm, questions: [{ type: 'nope', label: 'x' }] })
  await bad({ ...myForm, questions: [{ id: 'Bad Id', type: 'text', label: 'x' }] })
  await bad({ ...myForm, questions: [{ id: 'a', type: 'text', label: 'x' }, { id: 'a', type: 'text', label: 'y' }] })
  await bad({ ...myForm, questions: [{ type: 'choice', label: 'x', choices: [] }] })
  await bad({ ...myForm, questions: [{ type: 'int', label: 'x', min: 10, max: 1 }] })
  await bad({ ...myForm, questions: [{ type: 'text', label: 'x', showIf: 'process.exit()' }] })
})

test("forms are private: no login is 401, someone else's form is 404", async () => {
  const a = await account('forms_d')
  const b = await account('forms_e')
  const f = (await a.json('POST', '/forms', myForm)).body
  assert.equal((await fetch(`${base}/forms`)).status, 401)
  assert.equal((await fetch(`${base}/forms/${f.id}`)).status, 401)
  for (const [m, u] of [['GET', `/forms/${f.id}`], ['PUT', `/forms/${f.id}`], ['DELETE', `/forms/${f.id}`], ['POST', `/forms/${f.id}/duplicate`]])
    assert.equal((await b.call(m, u, m === 'PUT' ? myForm : undefined)).status, 404, `${m} ${u}`)
  assert.ok(!(await b.json('GET', '/forms')).body.some((s: { id: string }) => s.id === f.id))
})

test('sessions run on a user form; others cannot see them; deleting the form deletes them and their clips', async () => {
  const a = await account('forms_f')
  const b = await account('forms_g')
  const f = (await a.json('POST', '/forms', myForm)).body

  assert.equal((await fetch(`${base}/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ formId: f.id, consent: true }) })).status, 401)
  assert.equal((await b.json('POST', '/sessions', { formId: f.id, consent: true })).status, 404)

  const s = await a.json('POST', '/sessions', { formId: f.id, consent: true, interviewer: 'Asha', respondent: 'Sunita Devi' })
  assert.equal(s.status, 201)
  assert.equal(s.body.formId, f.id)
  assert.equal(s.body.interviewer, 'Asha')
  assert.equal(s.body.respondent, 'Sunita Devi')
  assert.ok(s.body.prompts.some((p: { questionId?: string }) => p.questionId === f.questions[0].id), 'rules engine reads the user form')

  // new types through manual edits
  const patch = (qid: string, value: unknown) => a.json('PATCH', `/sessions/${s.body.id}/answers/${qid}`, { value })
  assert.equal((await patch('weight_kg', '62.5')).body.answers.weight_kg.value, 62.5)
  assert.deepEqual((await patch('symptoms', 'khansi, rash')).body.answers.symptoms.value, ['cough', 'rash'])
  assert.equal((await patch('visit_date', '05/11/2026')).body.answers.visit_date.value, '2026-11-05')
  assert.equal((await patch('visit_date', '31/02/2026')).status, 400, 'impossible dates are rejected')

  assert.equal((await a.voiceTurn(s.body.id, 'hello', '')).status, 401, 'turns on an owned session need the owner')
  assert.equal((await a.voiceTurn(s.body.id, 'hello', b.cookie)).status, 404)

  assert.equal((await b.call('GET', `/sessions/${s.body.id}`)).status, 404)
  assert.equal((await fetch(`${base}/sessions/${s.body.id}`)).status, 401)
  assert.equal((await a.json('GET', '/forms')).body.find((x: { id: string }) => x.id === f.id).responseCount, 1)

  assert.equal((await a.call('DELETE', `/forms/${f.id}`)).status, 204)
  assert.equal((await a.call('GET', `/sessions/${s.body.id}`)).status, 404, 'responses go with the form')
})

test('clips of a user interview: only the owner can play them, and deleting the form removes the files', async () => {
  const a = await account('forms_h')
  const b = await account('forms_i')
  const f = (await a.json('POST', '/forms', myForm)).body
  const s = (await a.json('POST', '/sessions', { formId: f.id, consent: true })).body
  const before = readdirSync(path.join(dir, 'clips')).length
  const turn = await a.voiceTurn(s.id, 'mera naam Sunita hai')
  assert.equal(turn.status, 200)
  assert.equal(readdirSync(path.join(dir, 'clips')).length, before + 1)
  const clipId = store.clipIdsOf(s.id)[0]
  assert.ok(clipId)
  assert.equal((await a.call('GET', `/clips/${clipId}`)).status, 200)
  assert.equal((await b.call('GET', `/clips/${clipId}`)).status, 404)
  assert.equal((await fetch(`${base}/clips/${clipId}`)).status, 401)
  assert.equal((await a.call('DELETE', `/forms/${f.id}`)).status, 204)
  assert.equal(readdirSync(path.join(dir, 'clips')).length, before)
})

test('coerce handles every v2 type', () => {
  const q = (type: Question['type'], extra: Partial<Question> = {}): Question => ({ id: 'x', type, label: { en: 'x' }, required: false, ...extra })
  assert.deepEqual(coerce(q('number'), '1,250.5'), { value: 1250.5 })
  assert.deepEqual(coerce(q('int'), '41.6'), { value: 42 })
  assert.deepEqual(coerce(q('long_text'), '  a long note  '), { value: 'a long note' })
  assert.deepEqual(coerce(q('audio'), 'मेरे घर में पानी की दिक्कत है'), { value: 'मेरे घर में पानी की दिक्कत है' })
  assert.deepEqual(coerce(q('date'), '2026-11-30'), { value: '2026-11-30' })
  assert.equal(coerce(q('date'), 'kal'), null)
  const mc = q('multi_choice', { choices: [{ code: 'gas', label: { en: 'Gas', hi: 'गैस' }, aliases: ['lpg'] }, { code: 'wood', label: { en: 'Wood' }, aliases: ['lakdi'] }] })
  assert.deepEqual(coerce(mc, ['wood', 'lpg', 'gas']), { value: ['gas', 'wood'] }, 'form order, no repeats')
  assert.deepEqual(coerce(mc, 'गैस और lakdi'), { value: ['gas', 'wood'] })
  assert.equal(coerce(mc, 'kerosene'), null)
  const ch = q('choice', { choices: [{ code: 'own', label: { hi: 'अपना' }, aliases: [] }] })
  assert.deepEqual(coerce(ch, 'अपना'), { value: 'own', code: 'own' }, 'choice matches a v2 label in any language')
})

test('readFormInput keeps showIf only when it parses', () => {
  const f = readFormInput({ title: { hi: 'सर्वे' }, language: 'hi', questions: [{ id: 'a', type: 'yes_no', label: 'x' }, { id: 'b', type: 'text', label: 'y', showIf: 'answers.a == true' }] })
  assert.equal(f.questions[1].showIf, 'answers.a == true')
  assert.deepEqual(f.title, { hi: 'सर्वे' })
})

test('a share link lets anyone give an interview, saved to the owner, and only that interview', async () => {
  const owner = await account('share_owner')
  const form = (await owner.json('POST', '/forms', myForm)).body
  const post = (url: string, body: unknown, cookie = '') =>
    fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) })

  assert.equal((await post('/sessions', { formId: form.id, consent: true, language: 'en' })).status, 401, 'no link, no login: refused')
  const { token } = (await owner.json('POST', `/forms/${form.id}/share`)).body
  assert.equal((await owner.json('POST', `/forms/${form.id}/share`)).body.token, token, 'same link when asked again')

  const open = await (await fetch(`${base}/share/${token}`)).json()
  assert.equal(open.id, form.id)
  assert.equal(open.ownerId, undefined, 'the public form hides its owner')

  assert.equal((await post('/sessions', { formId: form.id, shareToken: token, consent: true, language: 'en' })).status, 400, 'a share-link interview needs a name')
  const r = await post('/sessions', { formId: form.id, shareToken: token, consent: true, language: 'en', respondent: 'Meera' })
  assert.equal(r.status, 201)
  const respondent = (r.headers.get('set-cookie') ?? '').split(';')[0]
  const s = await r.json()
  assert.equal(s.viaLink, true)
  assert.equal((await fetch(`${base}/sessions/${s.id}`, { headers: { cookie: respondent } })).status, 200, 'the respondent reaches their interview')
  assert.equal((await owner.voiceTurn(s.id, 'hello', respondent)).status, 200, 'and can answer by voice')
  assert.equal((await owner.json('GET', `/forms/${form.id}/responses`)).body.length, 1, "it is in the owner's responses")

  const mine = (await owner.json('POST', '/sessions', { formId: form.id, consent: true, language: 'en' })).body
  assert.equal((await fetch(`${base}/sessions/${mine.id}`, { headers: { cookie: respondent } })).status, 401, "the respondent can't open other interviews")
  assert.equal((await fetch(`${base}/share/nope`)).status, 404)

  assert.equal((await owner.json('DELETE', `/forms/${form.id}/share`)).status, 204)
  assert.equal((await fetch(`${base}/share/${token}`)).status, 404, 'a stopped link stops working')
  assert.equal((await post('/sessions', { formId: form.id, shareToken: token, consent: true, language: 'en', respondent: 'Meera' })).status, 401)
})
