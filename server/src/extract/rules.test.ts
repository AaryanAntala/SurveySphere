import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { normalizeForm } from '../forms.js'
import { test as when } from '../rules/expr.js'
import { extractRules, type Extraction, type Survey } from './rules.js'

const root = path.resolve(import.meta.dirname, '../../..')
const survey: Survey = JSON.parse(readFileSync(path.join(root, 'survey/health_household_v1.json'), 'utf8'))
const testset = JSON.parse(readFileSync(path.join(root, 'eval/testset.json'), 'utf8'))

const values = (r: Extraction) => Object.fromEntries(r.updates.map((u) => [u.questionId, u.value]))
const run = (t: string, asked: string | null = null) => {
  const r = extractRules(survey, t, asked)
  for (const u of r.updates) assert.ok(t.includes(u.evidence) && u.evidence, `evidence "${u.evidence}" not in "${t}"`)
  return r
}
const matches = (got: unknown, want: unknown) =>
  Array.isArray(want) ? typeof got === 'string' && want.some((w) => got.toLowerCase().includes(w)) : got === want

test('Hindi and Hinglish test-set answers fill exactly the expected fields', () => {
  for (const it of testset.items.filter((i: any) => i.lang === 'hi')) {
    const got = values(run(it.text, it.asked))
    assert.deepEqual(Object.keys(got).sort(), Object.keys(it.expect).sort(), `${it.id}: ${JSON.stringify(got)}`)
    for (const [q, want] of Object.entries(it.expect)) assert.ok(matches(got[q], want), `${it.id} ${q}: got ${got[q]}`)
  }
})

test('Kannada and Tamil answers never fill a wrong value', () => {
  for (const it of testset.items.filter((i: any) => i.lang !== 'hi')) {
    for (const [q, v] of Object.entries(values(run(it.text, it.asked))))
      assert.ok(q in it.expect && matches(v, it.expect[q]), `${it.id} ${q}: got ${v}`)
  }
})

test('Whisper-style transcripts: digits, ranges, English words written in Devanagari', () => {
  assert.deepEqual(values(run('हम खेती करते हैं, महीने में 8-10 हजार की कमाई हो जाती हैं.', 'main_income_source')),
    { main_income_source: 'farming', monthly_income_inr: 9000 })
  assert.deepEqual(values(run('मैं फैक्ट्री में जॉब करता हूँ सैलरी 12,000 पर मंथ मिलती है', 'main_income_source')),
    { main_income_source: 'salaried', monthly_income_inr: 12000 })
  assert.deepEqual(values(run('நான் தினக்கூலி வேலை செய்கிறேன் மாதம் 8000 ரூபாய் கிடைக்கும்', 'monthly_income_inr')), { monthly_income_inr: 8000 })
  assert.deepEqual(values(run('अरे बैठिये, बैठिये, चाय पीएंगे आप?')), {})
  // Real large-v3 output for hg-02, hg-13 and hg-07: English words come back in Devanagari.
  assert.deepEqual(values(run('टोटल सेवन मेंबर्स है फैमिली में और टू किट्स अंदर फाइव है', 'household_size')),
    { household_size: 7, children_under_5: 2 })
  assert.deepEqual(values(run('डेली वेज लेबर करता हूँ दिहाडी पर महीने का रफली 6-8,000', 'main_income_source')),
    { main_income_source: 'daily_wage', monthly_income_inr: 7000 })
  assert.equal(values(run('महीने का सिक्स टू एट थाउजेंड', 'monthly_income_inr')).monthly_income_inr, 7000)
  assert.equal(values(run('येस, लास्ट वीक मेरी वाइफ को टाइफॉइड हुआ था.', 'illness_last_30_days')).illness_last_30_days, true)
  // Tamil "one child under five": the 5 is part of the question, not an answer.
  assert.deepEqual(values(run('ஐந்து வயதுக்குக்கு ஒரு குழந்தை இருக்கிறது.', 'children_under_5')), { children_under_5: 1 })
  assert.deepEqual(values(run('ஐந்து வயதிற்கு ஒரு குழந்தை இருக்கினது.', 'children_under_5')), { children_under_5: 1 })
  assert.equal(values(run('என் பெயர் முழுகன் எனக்கு 50 வயதே', 'respondent_name')).respondent_name, 'முழுகன்')
})

test('romanized Hinglish, as browser speech or the demo script gives it', () => {
  assert.deepEqual(values(run('ghar mein chhe log hain, do bacche paanch saal se chhote', 'household_size')),
    { household_size: 6, children_under_5: 2 })
  assert.deepEqual(values(run('mahine ka aath se das hazaar ho jata hai', 'monthly_income_inr')), { monthly_income_inr: 9000 })
  assert.deepEqual(values(run('income 12 hazaar karo')), { monthly_income_inr: 12000 }) // a correction overwrites
  assert.deepEqual(values(run('haan ji, ayushman card hai', 'health_insurance')), { health_insurance: true })
  assert.deepEqual(values(run('nahi', 'illness_last_30_days')), { illness_last_30_days: false })
  assert.deepEqual(values(run('khana gas pe banta hai, cylinder hai', 'cooking_fuel')), { cooking_fuel: 'lpg' })
})

test('a hedged yes/no answer fills nothing, so the app asks again ("nahi" in "pata nahi" is not a no)', () => {
  for (const t of ['pata nahi, shayad hai', 'पता नहीं, शायद है', 'maalum nahi', 'nahi pata', "I don't know, maybe", 'not sure', 'தெரியாது', 'ಗೊತ್ತಿಲ್ಲ'])
    assert.deepEqual(values(run(t, 'health_insurance')), {}, t)
  assert.deepEqual(values(run('nahi, koi bima nahi hai', 'health_insurance')), { health_insurance: false })
  assert.deepEqual(values(run('haan, mujhe pata hai', 'health_insurance')), { health_insurance: true })
})

test('number words map to the right digits', () => {
  const age = (w: string) => values(run(`meri umar ${w} saal hai`)).respondent_age
  for (const [w, v] of [['बयालीस', 42], ['पैंसठ', 65], ['अस्सी', 80], ['निन्यानबे', 99], ['bayalis', 42], ['painsath', 65],
    ['assi', 80], ['ninyanve', 99], ['thirty five', 35], ['seventy-two', 72], ['पाँच', 5], ['chhe', 6], ['उन्नीस', 19]] as const)
    assert.equal(age(w), v, w)
})

test('everyday words do not fill unrelated fields or fire commands', () => {
  assert.deepEqual(values(run('haan, pichhle mahine 3 baar bukhar aaya', 'illness_last_30_days')),
    { illness_last_30_days: true, illness_details: 'pichhle mahine 3 baar bukhar aaya' }) // not income ₹3
  assert.equal(values(run('2023 mein operation hua tha', 'illness_details')).monthly_income_inr, undefined)
  const gas = run('pet mein gas ki problem thi', 'illness_details')
  assert.equal(values(gas).illness_details, 'pet mein gas ki problem thi') // not cooking fuel = LPG
  assert.equal(gas.updates.find((u) => u.questionId === 'cooking_fuel')?.confidence ?? 0, 0)
  assert.equal(run('next month se salary badhegi').command, null)
  assert.equal(run('beti ne school finish kiya').command, null)
  const t0 = performance.now()
  run(`5${' '.repeat(20000)}x`, 'children_under_5')
  assert.ok(performance.now() - t0 < 200, 'padded input must stay fast')
})

test('commands, confirm and chatter', () => {
  assert.equal(run('agla sawaal').command, 'next')
  assert.equal(run('ठीक है, ख़त्म करो').command, 'finish')
  assert.equal(run('haan').command, 'confirm')
  assert.equal(run('haan', 'health_insurance').command, null) // a yes/no answer, not a confirm
  assert.equal(run('दवाई खतम हो गई', 'illness_details').command, null)
  const chatter = run('One minute, मेरा phone बज रहा है।')
  assert.deepEqual([chatter.updates, chatter.unrelated], [[], true])
})

test('demo script plays end to end with no keys', () => {
  const demo = JSON.parse(readFileSync(path.join(root, 'survey/demo_script.json'), 'utf8'))
  const form: Survey = normalizeForm(JSON.parse(readFileSync(path.join(root, `survey/${demo.surveyId}.json`), 'utf8')))
  const daysAgo = (n: number) => new Date(Date.now() + 5.5 * 3600_000 - n * 86_400_000).toISOString().slice(0, 10)
  const dates: Record<string, string> = { yesterday: daysAgo(1), last_week: daysAgo(7) }
  const answers: Record<string, unknown> = {}
  const flagged = () => (form as any).consistency.some((c: { when: string }) => when(c.when, answers))
  let asked: string | null = null
  for (const turn of demo.turns) {
    if (turn.kind === 'ask') {
      asked = turn.questionId
      continue
    }
    const r = extractRules(form, turn.text, turn.kind === 'answer' ? asked : (turn.questionId ?? null))
    const want = Object.fromEntries(Object.entries(turn.expect ?? {}).map(([k, v]) => [k, dates[v as string] ?? v]))
    assert.deepEqual(values(r), want, turn.text)
    assert.equal(r.command, turn.command ?? null, turn.text)
    // The interviewer's closing correction settles a contradiction the app flagged.
    if (turn.kind === 'command' && turn.questionId) assert.ok(flagged(), `"${turn.text}" settles a flagged contradiction`)
    Object.assign(answers, values(r))
  }
  assert.ok(!flagged(), 'no contradiction left at the end')
  const required = form.questions.filter((q) => q.required).map((q) => q.id)
  assert.deepEqual(required.filter((q) => !(q in answers)), [], 'every required question is answered')
})

test('v2: interviewer lines are split off and never fill a field', () => {
  const r = run('घर में कितने लोग रहते हैं? हम पाँच लोग हैं।', 'household_size')
  assert.deepEqual(r.utterances, [
    { speaker: 'interviewer', text: 'घर में कितने लोग रहते हैं?' },
    { speaker: 'respondent', text: 'हम पाँच लोग हैं।' },
  ])
  assert.deepEqual(values(r), { household_size: 5 })
  // The question alone fills nothing, even with a number in it.
  assert.deepEqual(values(run('पाँच साल से छोटे कितने बच्चे हैं?', 'children_under_5')), {})
  // An answer that is part of a question label is still the respondent ("कोई स्वास्थ्य बीमा (जैसे आयुष्मान कार्ड)?").
  assert.deepEqual(run('आयुष्मान कार्ड', 'health_insurance').utterances, [{ speaker: 'respondent', text: 'आयुष्मान कार्ड' }])
  // STT sometimes ends an answer with "?": it still fills, but amber (below 0.6).
  const q = run('हमारे घर में गैस सिलेंडर है?', 'cooking_fuel')
  assert.deepEqual(values(q), { cooking_fuel: 'lpg' })
  assert.ok(q.updates[0].confidence < 0.6)
  // A plain answer stays one respondent utterance, exactly as before.
  assert.deepEqual(run('हम पाँच लोग हैं', 'household_size').utterances, [{ speaker: 'respondent', text: 'हम पाँच लोग हैं' }])
})

test('v2 form shapes: label maps, number, multi_choice, long_text', () => {
  const form: Survey = {
    id: 'f',
    questions: [
      { id: 'fuel', type: 'multi_choice', label: { en: 'Cooking fuel' }, required: false,
        choices: [{ code: 'lpg', label: { en: 'Gas', hi: 'गैस' } }, { code: 'wood', label: { en: 'Wood', hi: 'लकड़ी' } }, { code: 'kerosene', label: { en: 'Kerosene' } }] },
      { id: 'land', type: 'number', label: { en: 'Land in acres' }, required: false },
      { id: 'notes', type: 'long_text', label: { en: 'Anything else' }, required: false },
    ],
  }
  const go = (t: string, asked: string) => {
    const r = extractRules(form, t, asked)
    for (const u of r.updates) assert.ok(t.includes(u.evidence), u.evidence)
    return values(r)
  }
  assert.deepEqual(go('गैस भी है और लकड़ी भी', 'fuel'), { fuel: ['lpg', 'wood'] })
  assert.deepEqual(go('do acre zameen hai', 'land'), { land: 2 })
  assert.deepEqual(go('पानी की बहुत दिक्कत है गर्मी में', 'notes'), { notes: 'पानी की बहुत दिक्कत है गर्मी में' })
})

test('a self-introduction fills the form name field, not the text question asked (NGO default form)', () => {
  const form: Survey = {
    id: 'ngo',
    questions: [
      { id: 'beneficiary_name', type: 'text', label: { en: 'Beneficiary name', hi: 'लाभार्थी का नाम' }, required: true },
      { id: 'village', type: 'text', label: { en: 'Village or ward', hi: 'गाँव या वार्ड' }, required: true },
    ],
  }
  assert.deepEqual(values(extractRules(form, 'mera naam Sunita hai', 'village')), { beneficiary_name: 'Sunita' })
  assert.deepEqual(values(extractRules(form, 'मेरा नाम सुनीता देवी है', 'village')), { beneficiary_name: 'सुनीता देवी' })
  // A real village answer still lands in the asked field.
  assert.deepEqual(values(extractRules(form, 'Rampur gaon', 'village')), { village: 'Rampur gaon' })
})

test('with no model, the asked number or yes/no is still read in any language', async () => {
  const { extractRules } = await import('./rules.js')
  const survey = { id: 's', questions: [{ id: 'people', type: 'int', label: { en: 'People' }, required: true }, { id: 'card', type: 'yes_no', label: { en: 'Card?' }, required: true }] } as any
  assert.equal(extractRules(survey, 'हमारे घर में 6 लोग रहते हैं।', 'people').updates.find((u: any) => u.questionId === 'people')?.value, 6)
  assert.equal(extractRules(survey, 'ஆம், எங்களிடம் ரேஷன் கார்டு இருக்கிறது.', 'card').updates.find((u: any) => u.questionId === 'card')?.value, true)
  assert.equal(extractRules(survey, 'ਨਹੀਂ ਜੀ', 'card').updates.find((u: any) => u.questionId === 'card')?.value, false)
  assert.equal(extractRules(survey, 'हो, आमच्याकडे ration card आहे.', 'card').updates.find((u: any) => u.questionId === 'card')?.value, true)
})

test('with no model, "yesterday" in any language fills an asked date', async () => {
  const { extractRules } = await import('./rules.js')
  const survey = { id: 's', questions: [{ id: 'visit', type: 'date', label: { en: 'Last doctor visit?' }, required: true }] } as any
  const yday = new Date(Date.now() + 5.5 * 3600_000 - 86_400_000).toISOString().slice(0, 10)
  for (const t of ['I visited the doctor yesterday.', 'मैं कल डॉक्टर के पास गया था', 'நேற்று டாக்டரிடம் போனேன்', 'ગઈકાલે ડૉક્ટર પાસે ગયો'])
    assert.equal(extractRules(survey, t, 'visit').updates.find((u: any) => u.questionId === 'visit')?.value, yday, t)
})
