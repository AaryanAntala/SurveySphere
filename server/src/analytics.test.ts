import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analytics } from './analytics.js'

const form: any = {
  id: 'f',
  language: 'en',
  title: { en: 'Ration check' },
  questions: [
    { id: 'card', type: 'yes_no', label: { en: 'Has a ration card?' }, required: true },
    { id: 'kg', type: 'number', label: { en: 'Grain received (kg)' }, required: true },
    { id: 'type', type: 'choice', label: { en: 'Card type' }, required: false, choices: [{ code: 'aay', label: { en: 'AAY' } }, { code: 'phh', label: { en: 'PHH' } }] },
  ],
}
const a = (value: unknown, extra: object = {}) => ({ value, evidence: 'x', confidence: 0.9, turn: 1, source: 'voice', ...extra })
const sessions: any[] = [
  { id: '1', createdAt: new Date().toISOString(), status: 'confirmed', language: 'hi', interviewer: 'Asha', answers: { card: a(true), kg: a(20), type: a('aay', { code: 'aay' }) }, log: [] },
  { id: '2', createdAt: new Date().toISOString(), status: 'review', language: 'ta', interviewer: 'Asha', answers: { card: a(false), kg: a(10, { confidence: 0.4 }) }, log: [] },
  { id: '3', createdAt: new Date().toISOString(), status: 'active', language: 'hi', interviewer: 'Ravi', answers: { card: a(true, { source: 'manual' }) }, log: [] },
]

test('analytics: totals, interviewers, question quality and answer breakdown', () => {
  const all: any = analytics([form], () => sessions)
  assert.equal(all.totals.interviews, 3)
  assert.equal(all.totals.thisWeek, 3)
  assert.equal(all.totals.confirmedPct, 33.3)
  assert.equal(all.totals.unsure, 1)
  assert.deepEqual(all.capture, { voice: 5, transcript: 0, typed: 1 })
  assert.deepEqual(all.languages[0], { key: 'hi', n: 2 })
  assert.equal(all.interviewers[0].name, 'Asha')
  assert.equal(all.interviewers[0].interviews, 2)
  assert.equal(all.days.length, 30)
  const dated = [['old', '2026-01-01'], ['new', '2026-02-01'], ['mid', '2026-01-15']].map(([id, day], i) => ({ ...sessions[i], id, createdAt: `${day}T00:00:00.000Z` }))
  assert.deepEqual((analytics([form], () => dated) as any).last, { id: 'new', formId: 'f', form: 'Ration check', at: '2026-02-01T00:00:00.000Z' }, 'the newest interview')
  assert.equal((analytics([form], () => []) as any).last, null)

  const one: any = analytics([form], () => sessions, 'f')
  const card = one.questions.find((q: any) => q.id === 'card')
  assert.deepEqual(card.breakdown.map((b: any) => [b.label, b.n]), [['Yes', 2], ['No', 1]])
  assert.equal(card.typedPct, 33.3)
  const kg = one.questions.find((q: any) => q.id === 'kg')
  assert.deepEqual(kg.numbers, { n: 2, median: 15, min: 10, max: 20 })
  assert.equal(kg.unsurePct, 50)
})

test('analytics: counts interviews the interview check flagged for review', () => {
  const typed = (value: unknown) => a(value, { evidence: '', source: 'manual' }) // nothing to replay
  const flagged = { id: '4', createdAt: new Date().toISOString(), status: 'confirmed', language: 'hi', answers: { card: typed(true), kg: typed(5), type: typed('phh') }, log: [] }
  assert.equal((analytics([form], () => sessions) as any).totals.review, 0)
  assert.equal((analytics([form], () => [...sessions, flagged]) as any).totals.review, 1)
  assert.equal((analytics([form], () => [...sessions, flagged], 'f') as any).totals.review, 1)
})
