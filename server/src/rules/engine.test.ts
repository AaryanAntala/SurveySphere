import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSurveys } from '../surveys.js'
import type { Answer } from '../types.js'
import { evaluate, visibleQuestionIds } from './engine.js'
import { test as check } from './expr.js'

const survey = loadSurveys().health_household_v1

const voice = (questionId: string, value: Answer['value'], confidence = 0.9): Answer => ({
  questionId,
  value,
  evidence: String(value),
  confidence,
  turn: 1,
  source: 'voice',
})
const answers = (...list: Answer[]) => Object.fromEntries(list.map((a) => [a.questionId, a]))
const kinds = (ps: { kind: string; questionId?: string; ruleId?: string }[]) => ps.map((p) => `${p.kind}:${p.questionId ?? p.ruleId ?? ''}`)

test('expressions: arithmetic, comparisons, logic, strings', () => {
  assert.equal(check('answers.a + answers.b >= answers.c', { a: 2, b: 3, c: 5 }), true)
  assert.equal(check('answers.a - answers.b < 12', { a: 30, b: 10 }), false)
  assert.equal(check("answers.s == 'salaried' && answers.n == 0", { s: 'salaried', n: 0 }), true)
  assert.equal(check('!(answers.x > 1) || answers.y', { x: 0, y: false }), true)
  assert.equal(check('(1 + 2) * 3 == 9', {}), true)
  assert.equal(check('answers.flag == true', { flag: true }), true)
})

test('expressions: unknown answers give undefined, false short-circuits', () => {
  assert.equal(check('answers.a + answers.b >= 3', { a: 2 }), undefined)
  assert.equal(check("answers.s == 'x' && answers.n == 0", { s: 'y' }), false)
  assert.equal(check('answers.a > 1 || answers.b > 1', { b: 5 }), true)
})

test('expressions: anything outside the grammar is rejected', () => {
  assert.throws(() => check('process.exit()', {}))
  assert.throws(() => check('answers.a = 1', {}))
  assert.throws(() => check('answers.constructor.constructor', {}))
  assert.throws(() => check('(answers.a', {}))
})

test('skip logic hides questions until their condition holds', () => {
  assert.ok(!visibleQuestionIds(survey, {}).has('illness_details'))
  assert.ok(visibleQuestionIds(survey, answers(voice('illness_last_30_days', true))).has('illness_details'))
  assert.ok(!visibleQuestionIds(survey, answers(voice('children_under_5', 0))).has('child_vaccination_card'))
  assert.ok(visibleQuestionIds(survey, answers(voice('children_under_5', 2))).has('child_vaccination_card'))
})

test('empty session: every visible required question is missing, in survey order', () => {
  const p = evaluate(survey, {})
  assert.ok(p.every((x) => x.kind === 'missing'))
  assert.equal(p[0].questionId, 'respondent_name')
  assert.ok(!p.some((x) => x.questionId === 'illness_details' || x.questionId === 'eldest_child_age'))
  assert.match(p[0].text.hi, /बाकी है/)
})

test('contradictions come first, then range and unclear, then missing', () => {
  const p = evaluate(
    survey,
    answers(
      voice('household_size', 3),
      voice('children_under_5', 2),
      voice('children_in_school', 1),
      voice('respondent_age', 120),
      voice('monthly_income_inr', 8000, 0.4),
    ),
  )
  const k = kinds(p)
  assert.equal(k[0], 'contradiction:kids_exceed_household')
  assert.ok(k.includes('range:respondent_age'))
  assert.ok(k.includes('unclear:monthly_income_inr'))
  assert.ok(k.indexOf('unclear:monthly_income_inr') < k.indexOf('missing:respondent_name'))
})

test('all three survey rules fire on their cases and stay quiet otherwise', () => {
  const fired = (...list: Answer[]) => evaluate(survey, answers(...list)).filter((p) => p.kind === 'contradiction').map((p) => p.ruleId)
  assert.deepEqual(fired(voice('respondent_age', 30), voice('eldest_child_age', 25)), ['eldest_child_vs_age'])
  assert.deepEqual(fired(voice('respondent_age', 40), voice('eldest_child_age', 18)), [])
  assert.deepEqual(fired(voice('main_income_source', 'salaried'), voice('monthly_income_inr', 0)), ['salaried_zero_income'])
  assert.deepEqual(fired(voice('main_income_source', 'farming'), voice('monthly_income_inr', 0)), [])
  assert.deepEqual(fired(voice('household_size', 6), voice('children_under_5', 1), voice('children_in_school', 2)), [])
})

test('a rule fires on a half-filled form only when the known answers already prove it', () => {
  const fired = (...list: Answer[]) => evaluate(survey, answers(...list)).filter((p) => p.kind === 'contradiction').map((p) => p.ruleId)
  // 5 under-5s in a 4-person house is wrong whatever "children in school" turns out to be (it is at least 0).
  assert.deepEqual(fired(voice('household_size', 4), voice('children_under_5', 5)), ['kids_exceed_household'])
  assert.deepEqual(fired(voice('household_size', 4), voice('children_under_5', 2)), [])
  assert.deepEqual(fired(voice('children_under_5', 2), voice('children_in_school', 1)), []) // household_size blank: could be large
  assert.deepEqual(fired(voice('respondent_age', 20)), []) // eldest child blank: a minus is never guessed
})

test('expressions: a blank number with a known minimum only proves sums that exceed', () => {
  const mins = { b: 0, c: 1 }
  assert.equal(check('answers.a + answers.b >= answers.c', { a: 5, c: 4 }, mins), true)
  assert.equal(check('answers.c <= answers.a + answers.b', { a: 5, c: 4 }, mins), true)
  assert.equal(check('answers.a + answers.b >= answers.c', { a: 3, c: 4 }, mins), undefined)
  assert.equal(check('answers.a + answers.b < answers.c', { a: 1, c: 4 }, mins), undefined) // 0 would wrongly fire
  assert.equal(check('answers.a - answers.b < 3', { a: 1 }, mins), undefined)
  assert.equal(check('answers.a + answers.b >= 3', { a: 5 }), undefined) // no minimum known: stays silent
  assert.equal(check('answers.b && answers.a > 1', { a: 5 }, mins), undefined) // a bound is not "true"
})

test('manual answers are never flagged as unclear', () => {
  const a = { ...voice('respondent_age', 40, 0.1), source: 'manual' as const }
  assert.ok(!kinds(evaluate(survey, answers(a))).includes('unclear:respondent_age'))
})

test('a complete, consistent interview gets a single confirm prompt', () => {
  const full = answers(
    voice('respondent_name', 'Sunita Devi'),
    voice('respondent_age', 34),
    voice('household_size', 5),
    voice('children_under_5', 1),
    voice('children_in_school', 2),
    voice('main_income_source', 'farming'),
    voice('monthly_income_inr', 9000),
    voice('drinking_water_source', 'handpump'),
    voice('toilet_facility', 'own'),
    voice('cooking_fuel', 'lpg'),
    voice('illness_last_30_days', false),
    voice('child_vaccination_card', 'seen'),
    voice('health_insurance', true),
  )
  assert.deepEqual(kinds(evaluate(survey, full)), ['confirm:'])
})
