import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createApp } from './app.js'
import { csvColumns, toCsv } from './export.js'
import { createStore } from './store/db.js'
import { loadSurveys } from './surveys.js'
import type { Session } from './types.js'

const survey = loadSurveys().health_household_v1

const session: Session = {
  id: 's1',
  surveyId: survey.id,
  language: 'hi',
  status: 'confirmed',
  createdAt: '2026-11-29T10:00:00.000Z',
  turns: 2,
  prompts: [],
  answers: {
    respondent_name: { questionId: 'respondent_name', value: '=HYPERLINK("x")', evidence: 'naam "Sunita", ji', confidence: 0.9, turn: 1, source: 'voice', clipId: 'c1' },
    main_income_source: { questionId: 'main_income_source', value: 'farming', code: 'farming', evidence: 'खेती करते हैं', confidence: 0.8, turn: 1, source: 'voice' },
    health_insurance: { questionId: 'health_insurance', value: true, evidence: '', confidence: 1, turn: 2, source: 'manual' },
  },
}

const parse = (line: string) => {
  // Minimal CSV line parser for the test (handles quotes and doubled quotes).
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q && c === '"' && line[i + 1] === '"') (cur += '"'), i++
    else if (c === '"') q = !q
    else if (c === ',' && !q) out.push(cur), (cur = '')
    else cur += c
  }
  return [...out, cur]
}

test('csv has one column group per question and escapes safely', () => {
  const csv = toCsv(survey, [session], (id) => `https://app/api/clips/${id}`)
  assert.ok(csv.startsWith('﻿'))
  const [head, row] = csv.slice(1).trim().split('\r\n')
  const cols = parse(head)
  assert.deepEqual(cols, csvColumns(survey))
  const get = (name: string) => parse(row)[cols.indexOf(name)]
  assert.equal(get('respondent_name'), `'=HYPERLINK("x")`, 'formulas are neutralised')
  assert.equal(get('respondent_name_evidence'), 'naam "Sunita", ji')
  assert.equal(get('respondent_name_clip_url'), 'https://app/api/clips/c1')
  assert.equal(get('main_income_source'), 'farming')
  assert.equal(get('main_income_source_label'), 'Farming')
  assert.equal(get('main_income_source_evidence'), 'खेती करते हैं')
  assert.equal(get('health_insurance'), 'yes')
  assert.equal(get('health_insurance_source'), 'manual')
  assert.equal(get('respondent_age'), '')
})

test('export routes return csv and json for one and all sessions', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
  const store = createStore(dir)
  const server = createApp({ store }).listen(0)
  const base = `http://localhost:${(server.address() as { port: number }).port}/api`
  after(() => {
    server.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const s = await (
    await fetch(`${base}/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ surveyId: survey.id, consent: true }) })
  ).json()
  await fetch(`${base}/sessions/${s.id}/answers/respondent_age`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"value":41}' })

  const one = await fetch(`${base}/sessions/${s.id}/export.csv`)
  assert.match(one.headers.get('content-type') ?? '', /text\/csv/)
  assert.match(one.headers.get('content-disposition') ?? '', /attachment/)
  assert.match(await one.text(), new RegExp(`${s.id},health_household_v1,1,hi,active`))

  // All-sessions export is locked unless EXPORT_TOKEN is set and sent.
  delete process.env.EXPORT_TOKEN
  assert.equal((await fetch(`${base}/export.csv`)).status, 403)
  process.env.EXPORT_TOKEN = 'team-secret'
  try {
    assert.equal((await fetch(`${base}/export.json`)).status, 403, 'no header')
    assert.equal((await fetch(`${base}/export.json`, { headers: { 'X-Export-Token': 'wrong-secret' } })).status, 403)
    // Same character count, more bytes (latin1 é): must be a 403, not a 500 from timingSafeEqual.
    assert.equal((await fetch(`${base}/export.json`, { headers: { 'X-Export-Token': 'é'.repeat('team-secret'.length) } })).status, 403)
    const h = { headers: { 'X-Export-Token': 'team-secret' } }
    const all = (await (await fetch(`${base}/export.csv`, h)).text()).trim().split('\r\n')
    assert.equal(all.length, 2)
    const json = await (await fetch(`${base}/export.json`, h)).json()
    assert.equal(json.sessions[0].answers.respondent_age.value, 41)
    assert.equal((await fetch(`${base}/export.csv?surveyId=nope`, h)).status, 404)
  } finally {
    delete process.env.EXPORT_TOKEN
  }
  assert.equal((await fetch(`${base}/sessions/${s.id}/export.json`)).status, 200, 'per-session export stays open')
})
