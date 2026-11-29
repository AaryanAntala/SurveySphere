import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSurveys } from '../surveys.js'
import { cleanDraft, draftForm, translateForm, type AnyForm } from './forms-ai.js'

const fake = (answer: (user: string) => unknown) => {
  const calls: string[] = []
  return { calls, chain: [{ name: 'fake', ready: () => true, json: async (_s: string, user: string) => (calls.push(user), answer(user)) }] }
}
const sample = loadSurveys().health_household_v1 as unknown as AnyForm

test('translate: labels the form already has need no LLM call', async () => {
  const f = fake(() => { throw new Error('should not be called') })
  const t = await translateForm(sample, 'hi', f.chain)
  assert.equal(f.calls.length, 0)
  assert.equal(t.language, 'hi')
  assert.equal(t.questions.household_size.label, sample.questions.find((q) => q.id === 'household_size')!.label.hi)
  assert.ok(t.questions.cooking_fuel.choices && Object.keys(t.questions.cooking_fuel.choices).length >= 2)
})

test('translate: missing languages go to the LLM once, then come from the cache', async () => {
  const form: AnyForm = { id: 'f1', version: 1, language: 'en', questions: [
    { id: 'age', type: 'int', label: { en: 'Your age?' } },
    { id: 'fuel', type: 'choice', label: { en: 'Cooking fuel?' }, choices: [{ code: 'lpg', label: { en: 'Gas' } }, { code: 'wood', label: { en: 'Wood' } }] },
  ] }
  const f = fake(() => ({ questions: [
    { id: 'age', label: 'உங்கள் வயது?', choices: [] },
    { id: 'fuel', label: 'சமையல் எரிபொருள்?', choices: [{ code: 'lpg', label: 'கேஸ்' }, { code: 'wood', label: 'விறகு' }] },
    { id: 'made_up', label: 'x', choices: [] },
  ] }))
  const t = await translateForm(form, 'ta', f.chain)
  assert.deepEqual(t, { language: 'ta', questions: {
    age: { label: 'உங்கள் வயது?' },
    fuel: { label: 'சமையல் எரிபொருள்?', choices: { lpg: 'கேஸ்', wood: 'விறகு' } },
  } })
  await translateForm(form, 'ta', f.chain)
  assert.equal(f.calls.length, 1, 'second request is cached')
  await translateForm({ ...form, version: 2 }, 'ta', f.chain)
  assert.equal(f.calls.length, 2, 'a new form version is translated again')
})

test('translate: no LLM falls back to the form language and is not cached', async () => {
  const form: AnyForm = { id: 'f2', version: 1, language: 'en', questions: [{ id: 'age', type: 'int', label: { en: 'Your age?' } }] }
  assert.deepEqual((await translateForm(form, 'kn', [])).questions.age, { label: 'Your age?' })
  const f = fake(() => ({ questions: [{ id: 'age', label: 'ನಿಮ್ಮ ವಯಸ್ಸು?', choices: [] }] }))
  assert.equal((await translateForm(form, 'kn', f.chain)).questions.age.label, 'ನಿಮ್ಮ ವಯಸ್ಸು?')
})

test('draft: the model output is cleaned into a valid V2 form', async () => {
  const d = cleanDraft({ title: 'Ration survey', questions: [
    { label: 'Family name', type: 'text', required: true, choices: [] },
    { label: 'Ration card type', type: 'choice', required: true, choices: ['APL', 'BPL', 'Antyodaya', 'BPL'] },
    { label: 'Which shop?', type: 'choice', required: false, choices: [] }, // no options → text
    { label: 'family name', type: 'int', required: false, choices: [] }, // duplicate id
    { label: '', type: 'text', required: false, choices: [] },
    { label: 'x', type: 'spreadsheet', required: false, choices: [] },
  ] }, 'en')
  assert.deepEqual(d.title, { en: 'Ration survey' })
  assert.deepEqual(d.questions.map((q) => q.type), ['text', 'choice', 'text', 'int'])
  assert.equal(new Set(d.questions.map((q) => q.id)).size, 4)
  assert.equal(d.questions[0].id, 'family_name')
  assert.match(d.questions[3].id, /^q_[a-z0-9]{6}$/)
  assert.deepEqual(d.questions[1].choices!.map((c) => c.code), ['apl', 'bpl', 'antyodaya', 'bpl_4'])
  assert.equal(d.questions[2].choices, undefined)
  // Hindi labels have no Latin letters, so they get q_ ids.
  assert.match(cleanDraft({ title: 'x', questions: [{ label: 'परिवार का नाम', type: 'text', required: true, choices: [] }] }, 'hi').questions[0].id, /^q_/)
})

test('draft: no LLM gives null', async () => {
  assert.equal(await draftForm('a survey about ration cards', 'en', []), null)
})

test('routes: draft needs a login; translate works on the public sample and on your own forms only', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const path = await import('node:path')
  const { createApp } = await import('../app.js')
  const { createStore } = await import('../store/db.js')
  for (const k of ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY']) delete process.env[k]
  const dir = mkdtempSync(path.join(tmpdir(), 'forms-ai-'))
  const store = createStore(dir)
  const server = createApp({ store }).listen(0)
  const base = `http://localhost:${(server.address() as { port: number }).port}/api`
  const post = (url: string, body: unknown, cookie = '') =>
    fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) })
  try {
    assert.equal((await post('/forms/draft', { description: 'ration survey', language: 'en' })).status, 401)
    const sample = await post('/forms/health_household_v1/translate', { language: 'hi' })
    assert.equal(sample.status, 200)
    assert.equal((await sample.json()).language, 'hi')
    assert.equal((await post('/forms/health_household_v1/translate', { language: 'नहीं' })).status, 400)
    const signup = async (u: string) =>
      ((await post('/auth/signup', { username: u, password: 'pass1234' })).headers.get('set-cookie') ?? '').split(';')[0]
    const a = await signup('ann_ai')
    const b = await signup('bob_ai')
    const form = await (await post('/forms', { title: { en: 'Mine' }, language: 'en', questions: [{ type: 'int', label: { en: 'Age?' }, required: true }] }, a)).json()
    assert.equal((await post(`/forms/${form.id}/translate`, { language: 'en' }, a)).status, 200)
    assert.equal((await post(`/forms/${form.id}/translate`, { language: 'en' }, b)).status, 404, "someone else's form")
    assert.equal((await post(`/forms/${form.id}/translate`, { language: 'en' })).status, 401)
    assert.equal((await post('/forms/draft', { description: 'ration survey', language: 'en' }, a)).status, 503, 'no LLM key')
  } finally {
    server.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
