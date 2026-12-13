import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { crc32 } from 'node:zlib'
import { createApp } from './app.js'
import type { Extractor } from './extract/index.js'
import { createStore } from './store/db.js'
import { zip } from './zip.js'

const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
const store = createStore(dir)
// "naam X" fills the name; "khansi" ticks cough.
const extract: Extractor = async ({ transcript }) => {
  const updates = []
  const n = transcript.match(/naam (\S+)/)
  if (n) updates.push({ questionId: 'patient', value: n[1], evidence: n[0], confidence: 0.9 })
  if (transcript.includes('khansi')) updates.push({ questionId: 'symptoms', value: ['cough'], evidence: 'khansi', confidence: 0.9 })
  return { updates, command: null, unrelated: false, provider: 'fake' }
}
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
  const voice = (id: string, text: string) => {
    const fd = new FormData()
    fd.set('audio', new Blob([Buffer.from(`opus:${text}`)], { type: 'audio/webm' }), 't.webm')
    fd.set('transcript', text)
    return fetch(`${base}/sessions/${id}/turns`, { method: 'POST', body: fd, headers: { cookie } })
  }
  return { call, voice, cookie }
}

const clinic = {
  title: { en: 'Clinic, visit "A"' },
  language: 'en',
  questions: [
    { id: 'patient', type: 'text', label: 'Patient', required: true },
    { id: 'symptoms', type: 'multi_choice', label: 'Symptoms', choices: [{ code: 'fever', label: 'Fever' }, { code: 'cough', label: 'Cough' }] },
    { id: 'insured', type: 'yes_no', label: 'Insured' },
  ],
}

// Minimal ZIP reader for the test: walks the central directory and checks every CRC.
function unzip(buf: Buffer): Record<string, Buffer> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  assert.ok(end >= 0, 'end of central directory')
  const count = buf.readUInt16LE(end + 10)
  let p = buf.readUInt32LE(end + 16)
  const out: Record<string, Buffer> = {}
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50)
    const crc = buf.readUInt32LE(p + 16)
    const size = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(dataStart, dataStart + size)
    assert.equal(crc32(data) >>> 0, crc, `crc of ${name}`)
    out[name] = data
    p += 46 + nameLen
  }
  return out
}

test('zip round-trips names (incl. UTF-8) and bytes', () => {
  const files = unzip(zip([{ name: 'a.txt', data: Buffer.from('hello') }, { name: 'हिंदी/b.bin', data: Buffer.from([0, 1, 2, 255]) }, { name: 'empty', data: Buffer.alloc(0) }]))
  assert.deepEqual(Object.keys(files), ['a.txt', 'हिंदी/b.bin', 'empty'])
  assert.equal(files['a.txt'].toString(), 'hello')
  assert.deepEqual([...files['हिंदी/b.bin']], [0, 1, 2, 255])
})

test('responses list, CSV and ZIP for the owner; 404 for others; 401 without login', async () => {
  const a = await account('resp_a')
  const b = await account('resp_b')
  const f = await (await a.call('POST', '/forms', clinic)).json()

  const s1 = await (await a.call('POST', '/sessions', { formId: f.id, consent: true, interviewer: 'Asha', respondent: 'Ravi' })).json()
  assert.equal((await a.voice(s1.id, 'mera naam Ravi hai, thodi khansi hai')).status, 200)
  await a.call('PATCH', `/sessions/${s1.id}/answers/insured`, { value: true })
  await new Promise((r) => setTimeout(r, 5))
  const s2 = await (await a.call('POST', '/sessions', { formId: f.id, consent: true })).json()

  // responses list: newest first, counts of shown questions
  const list = await (await a.call('GET', `/forms/${f.id}/responses`)).json()
  assert.deepEqual(list.map((r: { id: string }) => r.id), [s2.id, s1.id])
  assert.deepEqual(
    { answered: list[1].answered, total: list[1].total, interviewer: list[1].interviewer, respondent: list[1].respondent, status: list[1].status },
    { answered: 3, total: 3, interviewer: 'Asha', respondent: 'Ravi', status: 'active' },
  )
  assert.equal(list[0].answered, 0)
  // Interview check: 3 answers within milliseconds is too fast; an empty interview is not judged.
  assert.deepEqual(list[1].integrity.reasons.map((r: { code: string }) => r.code), ['too_fast'])
  assert.equal(list[1].integrity.status, 'review')
  assert.deepEqual(list[0].integrity, { status: 'ok', reasons: [] })
  assert.equal((await (await a.call('GET', `/sessions/${s1.id}`)).json()).integrity.status, 'review', 'session JSON has the check too')
  const summary = (await (await a.call('GET', '/forms')).json()).find((x: { id: string }) => x.id === f.id)
  assert.equal(summary.responseCount, 2)
  assert.equal(summary.lastResponseAt, s2.createdAt)

  // CSV: <id>, <id>__original, <id>__clip in the form language
  const csvRes = await a.call('GET', `/forms/${f.id}/export.csv`)
  assert.match(csvRes.headers.get('content-disposition') ?? '', /clinic-visit-a-responses\.csv/)
  const lines = (await csvRes.text()).replace(/^﻿/, '').trim().split('\r\n')
  const cols = lines[0].split(',')
  assert.deepEqual(cols.slice(0, 6), ['session_id', 'created_at', 'status', 'language', 'interviewer', 'respondent'])
  assert.deepEqual(cols.slice(-2), ['interview_check', 'interview_check_reasons'])
  assert.deepEqual(cols.slice(6, -2), ['patient', 'patient__original', 'patient__clip', 'symptoms', 'symptoms__original', 'symptoms__clip', 'insured', 'insured__original', 'insured__clip'])
  const row = lines.find((l) => l.startsWith(s1.id))!.split(',')
  const get = (c: string) => row[cols.indexOf(c)]
  assert.equal(get('patient'), 'Ravi')
  assert.equal(get('patient__original'), 'naam Ravi')
  assert.match(get('patient__clip'), /^http:\/\/localhost:\d+\/api\/clips\/[0-9a-f-]{36}$/)
  assert.equal(get('symptoms'), 'Cough', 'choice codes become labels in the form language')
  assert.equal(get('insured'), 'yes')
  assert.equal(get('interviewer'), 'Asha')
  assert.equal(get('interview_check'), 'review')
  assert.match(get('interview_check_reasons'), /^3 answers in 0 s/)
  assert.equal(lines.find((l) => l.startsWith(s2.id))!.split(',')[cols.indexOf('interview_check')], 'ok')

  // ZIP: responses.csv + conversations.json + every clip of every response
  const zipRes = await a.call('GET', `/forms/${f.id}/export.zip`)
  assert.equal(zipRes.headers.get('content-type'), 'application/zip')
  const files = unzip(Buffer.from(await zipRes.arrayBuffer()))
  assert.ok(files['responses.csv'].toString().includes('naam Ravi'))
  const convo = JSON.parse(files['conversations.json'].toString())
  assert.deepEqual(convo.map((c: { sessionId: string }) => c.sessionId), [s2.id, s1.id])
  const clips = Object.keys(files).filter((n) => n.startsWith('clips/'))
  assert.equal(clips.length, 1)
  assert.match(clips[0], new RegExp(`^clips/${s1.id}/[0-9a-f-]{36}\\.webm$`))
  assert.equal(files[clips[0]].toString(), 'opus:mera naam Ravi hai, thodi khansi hai')

  // privacy
  for (const u of [`/forms/${f.id}/responses`, `/forms/${f.id}/export.csv`, `/forms/${f.id}/export.zip`]) {
    assert.equal((await b.call('GET', u)).status, 404, u)
    assert.equal((await fetch(base + u)).status, 401, u)
  }
})
