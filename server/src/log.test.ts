import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createApp } from './app.js'
import type { Extractor } from './extract/index.js'
import { createStore } from './store/db.js'
import { groupBySpeaker, providers, toLang2, type SttResult } from './stt/index.js'

// --- STT pieces ---

test('Scribe words are grouped into speaker turns; audio events and stray spaces are dropped', () => {
  const words = [
    { text: 'Ghar', type: 'word', speaker_id: 'speaker_0' },
    { text: ' ', type: 'spacing', speaker_id: 'speaker_0' },
    { text: 'mein?', type: 'word', speaker_id: 'speaker_0' },
    { text: ' ', type: 'spacing', speaker_id: null },
    { text: '(cough)', type: 'audio_event', speaker_id: 'speaker_1' },
    { text: 'Paanch', type: 'word', speaker_id: 'speaker_1' },
    { text: ' ', type: 'spacing', speaker_id: 'speaker_1' },
    { text: 'log', type: 'word', speaker_id: 'speaker_1' },
  ]
  assert.deepEqual(groupBySpeaker(words), [
    { speaker: 'speaker_0', text: 'Ghar mein?' },
    { speaker: 'speaker_1', text: 'Paanch log' },
  ])
  assert.equal(groupBySpeaker([]), undefined)
})

test('language codes come back as 2 letters', () => {
  assert.equal(toLang2('hin'), 'hi')
  assert.equal(toLang2('hi'), 'hi')
  assert.equal(toLang2('tam'), 'ta')
  assert.equal(toLang2('en-IN'), 'en')
  assert.equal(toLang2(''), undefined)
})

test('the ElevenLabs call asks for speakers, and only sends a language when one was picked', async () => {
  const el = providers.find((p) => p.name === 'elevenlabs')!
  const realFetch = globalThis.fetch
  const forms: FormData[] = []
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    forms.push(init!.body as FormData)
    return new Response(JSON.stringify({ text: 'haan', language_code: 'hin', words: [{ text: 'haan', type: 'word', speaker_id: 'speaker_1' }] }))
  }) as typeof fetch
  process.env.ELEVENLABS_API_KEY = 'k'
  try {
    const auto = await el.run(Buffer.from('x'), 'audio/webm', undefined, new AbortController().signal)
    const hinted = await el.run(Buffer.from('x'), 'audio/webm', 'ta', new AbortController().signal)
    assert.deepEqual(auto, { text: 'haan', language: 'hi', utterances: [{ speaker: 'speaker_1', text: 'haan' }] })
    assert.equal(forms[0].get('diarize'), 'true')
    assert.equal(forms[0].get('language_code'), null, 'auto: no language_code')
    assert.equal(forms[1].get('language_code'), 'ta')
    assert.ok(hinted)
  } finally {
    globalThis.fetch = realFetch
    delete process.env.ELEVENLABS_API_KEY
  }
})

// --- sessions + log through the API ---

const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
const store = createStore(dir)
let nextStt: SttResult | null = null
let nextExtract: Awaited<ReturnType<Extractor>> = null
let lastExtractInput: any = null
const transcribe = async () => nextStt
const extract: Extractor = async (input) => {
  lastExtractInput = input
  return nextExtract
}
const server = createApp({ store, transcribe, extract }).listen(0)
const base = `http://localhost:${(server.address() as { port: number }).port}/api`
after(() => {
  server.close()
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

const json = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, body: r.status === 204 ? null : await r.json() }
}
const audioTurn = async (id: string) => {
  const fd = new FormData()
  fd.set('audio', new Blob([Buffer.from('opus')], { type: 'audio/webm' }), 't.webm')
  return (await fetch(`${base}/sessions/${id}/turns`, { method: 'POST', body: fd })).json()
}

test('Scribe speakers become interviewer/respondent lines, stay consistent, and carry what they filled', async () => {
  const s = (await json('POST', '/sessions', { surveyId: 'health_household_v1', consent: true })).body
  assert.equal(s.languagePicked, false)

  nextStt = {
    provider: 'elevenlabs',
    text: 'Ghar mein kitne log rehte hain? Hum paanch log hain.',
    language: 'hi',
    utterances: [
      { speaker: 'speaker_0', text: 'Ghar mein kitne log rehte hain?' },
      { speaker: 'speaker_1', text: 'Hum paanch log hain.' },
    ],
  }
  nextExtract = { updates: [{ questionId: 'household_size', value: 5, evidence: 'paanch log', confidence: 0.9 }], command: null, unrelated: false, provider: 'fake' }
  const r1 = await audioTurn(s.id)
  assert.deepEqual(r1.log.map((e: { speaker: string; text: string }) => [e.speaker, e.text]), [
    ['interviewer', 'Ghar mein kitne log rehte hain?'],
    ['respondent', 'Hum paanch log hain.'],
  ])
  assert.deepEqual(r1.log[1].filled, ['household_size'])
  assert.equal(r1.log[1].language, 'hi')
  assert.ok(r1.log[1].clipId)
  assert.equal(r1.session.answers.household_size.language, 'hi')
  assert.deepEqual(lastExtractInput.utterances, nextStt.utterances, 'the extractor gets Scribe speaker turns')
  assert.equal(lastExtractInput.formLanguage, 'en')

  // next turn: same Scribe ids, no "?" anywhere → roles stay as decided
  nextStt = { provider: 'elevenlabs', text: 'Aur kamai. Kheti karte hain.', utterances: [{ speaker: 'speaker_0', text: 'Aur kamai.' }, { speaker: 'speaker_1', text: 'Kheti karte hain.' }] }
  nextExtract = { updates: [], command: null, unrelated: false, provider: 'fake' }
  const r2 = await audioTurn(s.id)
  assert.deepEqual(r2.log.map((e: { speaker: string }) => e.speaker), ['interviewer', 'respondent'])
  assert.equal(lastExtractInput.context.length, 2, 'the last 2 log lines go to the extractor as context')
  assert.equal(r2.session.log.length, 4)
})

test("the extractor's labelled utterances win, with translations; a detected language updates the session", async () => {
  const s = (await json('POST', '/sessions', { surveyId: 'health_household_v1', consent: true })).body
  nextStt = { provider: 'elevenlabs', text: 'Unga per enna? En per Meena.', language: 'ta' }
  nextExtract = {
    utterances: [
      { speaker: 'interviewer', text: 'Unga per enna?', translation: 'What is your name?' },
      { speaker: 'respondent', text: 'En per Meena.', translation: 'My name is Meena.' },
    ],
    updates: [{ questionId: 'respondent_name', value: 'Meena', evidence: 'Meena', confidence: 0.95, translation: 'Meena' }],
    command: null,
    unrelated: false,
    provider: 'fake',
  }
  const r = await audioTurn(s.id)
  assert.equal(r.log[0].translation, 'What is your name?')
  assert.deepEqual(r.log[1].filled, ['respondent_name'])
  assert.equal(r.session.language, 'ta', 'auto-detected language replaces the starting value')
  assert.equal(r.session.answers.respondent_name.translation, 'Meena')
})

test('no speaker info: the shape of the line decides; a picked language is never overwritten', async () => {
  const s = (await json('POST', '/sessions', { surveyId: 'health_household_v1', consent: true, language: 'hi' })).body
  nextStt = { provider: 'local-gpu', text: 'Ayushman card hai kya?', language: 'en' }
  nextExtract = { updates: [], command: null, unrelated: false, provider: 'fake' }
  const r = await audioTurn(s.id)
  assert.equal(r.log.length, 1)
  assert.equal(r.log[0].speaker, 'interviewer')
  assert.equal(r.session.language, 'hi', 'the pick stays')

  // browser transcript, plain answer → respondent
  const t = await json('POST', `/sessions/${s.id}/turns`, { transcript: 'haan ji card hai' })
  assert.equal(t.body.log[0].speaker, 'respondent')
})

test('PATCH a log line speaker flips the label, records the edit, and changes nothing else', async () => {
  const s = (await json('POST', '/sessions', { surveyId: 'health_household_v1', consent: true })).body
  nextExtract = { updates: [], command: null, unrelated: false, provider: 'fake' }
  const t = await json('POST', `/sessions/${s.id}/turns`, { transcript: 'meri umar chalis saal' })
  const entry = t.body.log[0]
  assert.equal(entry.speaker, 'respondent')
  const flipped = await json('PATCH', `/sessions/${s.id}/log/${entry.id}`, { speaker: 'interviewer' })
  assert.equal(flipped.status, 200)
  assert.equal(flipped.body.log.find((e: { id: string }) => e.id === entry.id).speaker, 'interviewer')
  // Every relabel is recorded on the session (the interview check reads it); setting the same label again is not one.
  await json('PATCH', `/sessions/${s.id}/log/${entry.id}`, { speaker: 'interviewer' })
  const edits = (await json('GET', `/sessions/${s.id}`)).body.speakerEdits
  assert.deepEqual(edits.map(({ entryId, from, to }: Record<string, string>) => ({ entryId, from, to })), [{ entryId: entry.id, from: 'respondent', to: 'interviewer' }])
  assert.ok(Date.parse(edits[0].at))
  assert.equal((await json('PATCH', `/sessions/${s.id}/log/${entry.id}`, { speaker: 'robot' })).status, 400)
  assert.equal((await json('PATCH', `/sessions/${s.id}/log/nope`, { speaker: 'interviewer' })).status, 404)
})

test('a bare voice command is logged as the interviewer', async () => {
  const s = (await json('POST', '/sessions', { surveyId: 'health_household_v1', consent: true })).body
  const r = await json('POST', `/sessions/${s.id}/turns`, { transcript: 'बस, खत्म करो' })
  assert.equal(r.body.command, 'finish')
  assert.deepEqual(r.body.log.map((e: { speaker: string }) => e.speaker), ['interviewer'])
})
