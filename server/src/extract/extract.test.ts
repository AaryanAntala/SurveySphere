import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSurveys } from '../surveys.js'
import { verifyUpdates } from '../sessions.js'
import { extract, extractionSchema, extractWith, parseExtraction, systemPrompt, type ExtractInput } from './index.js'

const survey = loadSurveys().health_household_v1
const input = { survey, answers: {}, transcript: 'meri umar chauntis saal hai', language: 'hi' }
const llm = (name: string, ready: boolean, run: (signal: AbortSignal) => Promise<any>) => ({
  name,
  ready: () => ready,
  run: (_i: unknown, signal: AbortSignal) => run(signal),
})

test('schema is strict-mode shaped and lists every question id', () => {
  const s = extractionSchema(survey)
  assert.equal(s.additionalProperties, false)
  assert.deepEqual(s.properties.updates.items.properties.questionId.enum, survey.questions.map((q) => q.id))
  assert.deepEqual([...s.properties.updates.items.required].sort(), Object.keys(s.properties.updates.items.properties).sort())
})

test('system prompt carries the questionnaire and the evidence rule', () => {
  const p = systemPrompt(survey)
  for (const q of survey.questions) assert.ok(p.includes(q.id))
  assert.match(p, /copied exactly/)
  assert.match(p, /RESPONDENT/)
})

test('parse tolerates junk and maps "none" to no command', () => {
  assert.deepEqual(parseExtraction('{"updates":[{"questionId":"respondent_age","value":"34","evidence":"34","confidence":0.9}],"command":"none","unrelated":false}'), {
    utterances: [],
    updates: [{ questionId: 'respondent_age', value: '34', evidence: '34', confidence: 0.9 }],
    command: null,
    unrelated: false,
  })
  assert.deepEqual(parseExtraction({ updates: [null, { questionId: 3 }], command: 'rm -rf' }), { utterances: [], updates: [], command: null, unrelated: false })
  assert.throws(() => parseExtraction('not json'))
})

test('falls through errors and timeouts to the next provider', async () => {
  const hang = (signal: AbortSignal) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  const r = await extractWith(
    [
      llm('claude', true, async () => Promise.reject(new Error('529'))),
      llm('gemini', true, hang),
      llm('groq', true, async () => parseExtraction('{"updates":[],"command":"finish","unrelated":false}')),
    ],
    input,
    50,
  )
  assert.equal(r.provider, 'groq')
  assert.equal(r.backup, true)
  assert.equal(r.command, 'finish')
})

test('model output still has to pass server evidence checks', () => {
  const fromModel = parseExtraction({
    updates: [
      { questionId: 'respondent_age', value: '34', evidence: 'chauntis saal', confidence: 0.9 },
      { questionId: 'household_size', value: '5', evidence: 'paanch log', confidence: 0.9 },
    ],
    command: 'none',
    unrelated: false,
  })
  const kept = verifyUpdates(survey, input.transcript, fromModel.updates)
  assert.deepEqual(kept.map((u) => [u.questionId, u.value]), [['respondent_age', 34]])
})

test('no keys: no network, ends at the rule extractor or an empty result', async () => {
  for (const k of ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY']) delete process.env[k]
  const r = await extract(input)
  assert.ok(r)
  assert.ok(r.provider === 'rules' || r.provider === null)
  assert.ok(Array.isArray(r.updates))
})

test('ID numbers reach the model only as placeholders; its answers come back real and pass the evidence check', async () => {
  const form = { ...survey, questions: [{ id: 'aadhaar', type: 'text', label: { en: 'Aadhaar number' }, required: false }] } as any
  const transcript = 'mera aadhaar 1234 5678 9012 hai aur phone 98765 43210'
  let seen = ''
  const fake = {
    name: 'fake',
    ready: () => true,
    run: async (i: ExtractInput) => {
      seen = JSON.stringify({ ...i, survey: undefined })
      return parseExtraction({
        utterances: [{ speaker: 'respondent', text: 'mera aadhaar [ID-1] hai aur phone [PHONE-1]', translation: 'my Aadhaar is [ID-1]' }],
        updates: [{ questionId: 'aadhaar', value: '[ID-1]', evidence: 'aadhaar [ID-1] hai', confidence: 0.9 }],
        command: 'none',
        unrelated: false,
      })
    },
  }
  const r = await extractWith([fake], {
    ...input,
    survey: form,
    transcript,
    utterances: [{ speaker: 'speaker_1', text: transcript }],
    context: [{ speaker: 'respondent', text: 'pehle wala number 9123456780 tha' }],
    answers: { phone: { questionId: 'phone', value: '9123456780', evidence: '9123456780', confidence: 1, turn: 1, source: 'voice' } },
  })
  assert.doesNotMatch(seen, /1234|5678|9012|98765|43210|9123456780/)
  for (const p of ['[ID-1]', '[PHONE-1]', '[PHONE-2]']) assert.ok(seen.includes(p), p)
  assert.deepEqual(r.utterances, [{ speaker: 'respondent', text: transcript, translation: 'my Aadhaar is 1234 5678 9012' }])
  assert.deepEqual(r.updates, [{ questionId: 'aadhaar', value: '1234 5678 9012', evidence: 'aadhaar 1234 5678 9012 hai', confidence: 0.9 }])
  assert.deepEqual(verifyUpdates(form, transcript, r.updates).map((u) => u.value), ['1234 5678 9012'])
  assert.match(systemPrompt(form), /\[ID-1\], \[PHONE-1\], \[PAN-1\]/)
})

test('v2 output: speakers, translations, multi_choice codes', async () => {
  const raw = {
    utterances: [
      { speaker: 'interviewer', text: 'खाना किस पर बनता है?', translation: 'What do you cook on?' },
      { speaker: 'respondent', text: 'गैस और लकड़ी दोनों', translation: '' },
      { speaker: 'robot', text: 'x', translation: '' },
    ],
    updates: [{ questionId: 'fuel', value: 'lpg, wood', evidence: 'गैस और लकड़ी', confidence: 0.9, translation: 'gas and wood' }],
    command: 'none',
    unrelated: false,
  }
  const form = { ...survey, questions: [{ id: 'fuel', type: 'multi_choice', label: { hi: 'ईंधन' }, required: false, choices: [] }] } as any
  const r = await extractWith([llm('fake', true, async () => parseExtraction(raw))], { ...input, survey: form })
  assert.equal(r.backup, undefined, 'the first ready provider answering is not a backup')
  assert.deepEqual(r.utterances, [
    { speaker: 'interviewer', text: 'खाना किस पर बनता है?', translation: 'What do you cook on?' },
    { speaker: 'respondent', text: 'गैस और लकड़ी दोनों' },
  ])
  assert.deepEqual(r.updates, [{ questionId: 'fuel', value: ['lpg', 'wood'], evidence: 'गैस और लकड़ी', confidence: 0.9 }])
  const schema = extractionSchema(form)
  assert.deepEqual(schema.required, ['utterances', 'updates', 'command', 'unrelated'])
  assert.ok(systemPrompt(form).includes('fuel (multi_choice): ईंधन'))
})
