import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createApp } from './app.js'
import { detectCommand } from './commands.js'
import type { Extractor } from './extract/index.js'
import { createStore } from './store/db.js'

test('whole-utterance commands in Hinglish, Hindi and English', () => {
  assert.equal(detectCommand('Agla sawaal.', 'active'), 'next')
  assert.equal(detectCommand('अगला सवाल', 'active'), 'next')
  assert.equal(detectCommand('next please', 'active'), 'next')
  assert.equal(detectCommand('bas, khatam karo', 'active'), 'finish')
  assert.equal(detectCommand('बस, खत्म करो', 'active'), 'finish')
  assert.equal(detectCommand('हाँ, सही है', 'review'), 'confirm')
  assert.equal(detectCommand('agla sawaal, khatam karo', 'active'), null, 'two different commands stay with the LLM')
  assert.equal(detectCommand('khatam karo', 'active'), 'finish')
  assert.equal(detectCommand('ख़त्म करो', 'active'), 'finish')
  assert.equal(detectCommand('galat ho gaya', 'active'), 'undo')
})

test('commands in Tamil, Telugu, Bengali, Marathi, Kannada, Gujarati and Punjabi', () => {
  for (const t of ['அடுத்த கேள்வி', 'తర్వాతి ప్రశ్న', 'পরের প্রশ্ন', 'पुढचा प्रश्न', 'ಮುಂದಿನ ಪ್ರಶ್ನೆ', 'આગળનો પ્રશ્ન', 'ਅਗਲਾ ਸਵਾਲ', 'adutha kelvi'])
    assert.equal(detectCommand(t, 'active'), 'next', t)
  for (const t of ['இவ்வளவுதான்', 'అయిపోయింది', 'শেষ করো', 'बस झालं', 'ಮುಗಿಯಿತು', 'બસ આટલું જ', 'ਖ਼ਤਮ ਕਰੋ', 'ਖਤਮ ਕਰੋ'])
    assert.equal(detectCommand(t, 'active'), 'finish', t)
  for (const t of ['தப்பு', 'తప్పు', 'ভুল হয়েছে', 'चूक झाली', 'ತಪ್ಪು', 'ખોટું', 'ਗਲਤ'])
    assert.equal(detectCommand(t, 'active'), 'undo', t)
  for (const t of ['ஆமாம்', 'అవును', 'হ্যাঁ, ঠিক আছে', 'हो, बरोबर आहे', 'ಹೌದು', 'હા', 'ਹਾਂ ਜੀ', 'sari'])
    assert.equal(detectCommand(t, 'review'), 'confirm', t)
  // "yes" words are answers mid-interview; "enough" and romanised "bhul" (Hindi: forgot) are never commands.
  for (const t of ['ஆமாம்', 'అవును', 'হ্যাঁ', 'हो', 'ಹೌದು', 'હા', 'ਹਾਂ', 'போதும்', 'చాలు', 'ಸಾಕು', 'bhul gaya', 'bhul'])
    assert.equal(detectCommand(t, 'active'), null, t)
  assert.equal(detectCommand('அடுத்த வருஷம் வருவோம்', 'active'), null, 'a sentence that starts with "next" is an answer')
})

test('answers that contain command words are not commands', () => {
  assert.equal(detectCommand('haan, agla saal bhi aayenge', 'active'), null)
  assert.equal(detectCommand('ghar mein bas do log hain', 'active'), null)
  assert.equal(detectCommand('meri umar 34 hai aur aage padhai ki', 'active'), null)
})

test('"haan" confirms only on Review', () => {
  assert.equal(detectCommand('haan', 'active'), null)
  assert.equal(detectCommand('Haan ji', 'review'), 'confirm')
  assert.equal(detectCommand('सही है', 'review'), 'confirm')
  assert.equal(detectCommand('haan', 'confirmed'), null)
})

test('end to end: correction overwrites, commands skip the LLM, haan confirms on review', async () => {
  let llmCalls = 0
  const llm: Extractor = async ({ transcript }) => {
    llmCalls++
    const m = transcript.match(/income (\d+) hazaar/)
    return {
      updates: m ? [{ questionId: 'monthly_income_inr', value: String(Number(m[1]) * 1000), evidence: m[0], confidence: 0.9 }] : [],
      command: null,
      unrelated: !m,
      provider: 'fake',
    }
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
  const store = createStore(dir)
  const server = createApp({ store, extract: llm }).listen(0)
  const base = `http://localhost:${(server.address() as { port: number }).port}/api`
  after(() => {
    server.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const post = async (url: string, body: unknown) =>
    (await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()

  const s = await post('/sessions', { surveyId: 'health_household_v1', consent: true })
  await post(`/sessions/${s.id}/turns`, { transcript: 'income 8 hazaar hai' })
  const fix = await post(`/sessions/${s.id}/turns`, { transcript: 'nahi, income 12 hazaar karo' })
  assert.equal(fix.session.answers.monthly_income_inr.value, 12000)
  assert.equal(fix.session.answers.monthly_income_inr.evidence, 'income 12 hazaar')

  const calls = llmCalls
  const next = await post(`/sessions/${s.id}/turns`, { transcript: 'agla sawaal' })
  assert.equal(next.command, 'next')
  assert.equal(next.llmProvider, 'commands')
  assert.equal(llmCalls, calls, 'no LLM call for a bare command')

  const early = await post(`/sessions/${s.id}/turns`, { transcript: 'haan' })
  assert.equal(early.session.status, 'active', '"haan" mid-interview is not a confirm')

  assert.equal((await post(`/sessions/${s.id}/turns`, { transcript: 'khatam karo' })).session.status, 'review')
  const done = await post(`/sessions/${s.id}/turns`, { transcript: 'haan ji' })
  assert.equal(done.command, 'confirm')
  assert.equal(done.session.status, 'confirmed')
})

test('review flag: "haan" confirms after a tapped Finish; review: false reopens a spoken finish', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
  const store = createStore(dir)
  const server = createApp({ store, extract: async () => ({ updates: [], command: null, unrelated: true, provider: 'fake' }) }).listen(0)
  const base = `http://localhost:${(server.address() as { port: number }).port}/api`
  after(() => {
    server.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const post = async (url: string, body: unknown) =>
    (await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()
  const s = await post('/sessions', { surveyId: 'health_household_v1', consent: true })
  const wrong = await post(`/sessions/${s.id}/turns`, { transcript: 'galat', review: true })
  assert.equal(wrong.command, null, '"galat" on the read-back is not an undo of the last answer')
  const read = await post(`/sessions/${s.id}/turns`, { transcript: 'nahi', review: true })
  assert.equal(read.command, null)
  assert.equal(read.session.status, 'active', 'a read-back reply that is not a confirm leaves the interview open')
  assert.equal((await post(`/sessions/${s.id}/turns`, { transcript: 'ஆமாம்' })).session.status, 'active', 'no flag: "yes" is an answer')
  // After a spoken finish, "Continue interview" (review: false) reopens it: "haan" is an answer again.
  assert.equal((await post(`/sessions/${s.id}/turns`, { transcript: 'bas, khatam karo' })).session.status, 'review')
  const again = await post(`/sessions/${s.id}/turns`, { transcript: 'haan', review: false })
  assert.equal(again.command, null)
  assert.equal(again.session.status, 'active')
  const ok = await post(`/sessions/${s.id}/turns`, { transcript: 'ஆமாம்', review: true })
  assert.equal(ok.command, 'confirm')
  assert.equal(ok.session.status, 'confirmed')
})
