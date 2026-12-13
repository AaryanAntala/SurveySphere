import { randomUUID } from 'node:crypto'
import { normalizeForm, sampleCopy, SAMPLE_FORM_ID } from './forms.js'
import type { Form, Question } from './types.js'

// Ready-made forms every account starts with, so a new user can try an interview in their own
// field straight away. `seed` marks them. Each account gets them once (users.defaults_added), so deleted
// ones stay deleted, even all of them. The list shows newest first: the ration check, then the sample
// household health survey (a `starter` copy, made at signup only), then ASHA, NGO, hostel grievance and AI daily use.

type Q = Partial<Question> & { id: string; type: Question['type'] }
const q = (id: string, type: Question['type'], en: string, hi: string, extra: Partial<Q> = {}): Q => ({
  id,
  type,
  required: true,
  label: { en, hi },
  ...extra,
})
const opts = (...c: [code: string, en: string, hi: string, aliases?: string[]][]) =>
  c.map(([code, en, hi, aliases = []]) => ({ code, label: { en, hi }, aliases }))
// English-only questions (forms built in the app have one language).
const en = (id: string, type: Question['type'], label: string, extra: Partial<Q> = {}): Q => ({ id, type, required: true, label: { en: label }, ...extra })
const enOpts = (...c: [code: string, label: string][]) => c.map(([code, label]) => ({ code, label: { en: label }, aliases: [] as string[] }))

// The ration (PDS) check is survey/ration_pds_check_v1.json, the same form the public demo plays.
const RATION = { file: 'ration_pds_check_v1', seed: 'ration_pds_check' }

// Copied from web/src/lib/templates.ts (asha_newborn_visit): the server build can't import web code
// (tsconfig rootDir is src, and the Docker server stage has no web/). Keep the two in step.
const ASHA = {
  seed: 'asha_newborn_visit',
  title: { en: 'ASHA newborn home visit', hi: 'आशा नवजात गृह भ्रमण' },
  questions: [
    q('mother_name', 'text', "Mother's name", 'माँ का नाम'),
    q('visit_day', 'choice', 'Which home visit is this?', 'यह कौन सा गृह भ्रमण है?', {
      choices: opts(
        ['day_1', 'Day of birth (home delivery)', 'जन्म का दिन (घर पर प्रसव)'],
        ['day_3', 'Day 3', 'तीसरा दिन', ['teesra din']],
        ['day_7', 'Day 7', 'सातवाँ दिन', ['saatvan din']],
        ['day_14', 'Day 14', '14वाँ दिन'],
        ['day_21', 'Day 21', '21वाँ दिन'],
        ['day_28', 'Day 28', '28वाँ दिन'],
        ['day_42', 'Day 42', '42वाँ दिन'],
      ),
    }),
    q('exclusive_breastfeeding', 'yes_no', 'Is the baby being given only breast milk (no water, honey or other milk)?', 'क्या बच्चे को सिर्फ माँ का दूध दिया जा रहा है (पानी, शहद या दूसरा दूध नहीं)?'),
    q('baby_danger_signs', 'multi_choice', 'Does the baby have any of these danger signs?', 'क्या बच्चे में इनमें से कोई खतरे का लक्षण है?', {
      choices: opts(
        ['not_feeding', 'Not feeding well', 'ठीक से दूध नहीं पी रहा', ['doodh nahi peeta']],
        ['fast_breathing', 'Fast or difficult breathing', 'तेज़ या मुश्किल से साँस', ['saans tez']],
        ['fever_or_cold', 'Fever or body too cold', 'बुखार या शरीर ठंडा', ['bukhar', 'thanda']],
        ['jaundice', 'Yellow skin or eyes', 'त्वचा या आँखें पीली', ['peeliya', 'jaundice']],
        ['lethargic', 'Very sleepy / not moving', 'बहुत सुस्त / हिल नहीं रहा', ['sust']],
        ['convulsions', 'Fits / convulsions', 'दौरे / झटके', ['daure']],
        ['none', 'None', 'कोई नहीं', ['kuch nahi', 'theek hai']],
      ),
    }),
    q('mother_danger_signs', 'multi_choice', 'Does the mother have any of these problems?', 'क्या माँ को इनमें से कोई परेशानी है?', {
      choices: opts(
        ['bleeding', 'Heavy bleeding', 'ज़्यादा खून बहना', ['khoon']],
        ['fever', 'Fever', 'बुखार', ['bukhar']],
        ['foul_discharge', 'Foul-smelling discharge', 'बदबूदार स्राव'],
        ['breast_pain', 'Painful or cracked breasts', 'स्तन में दर्द या दरार'],
        ['none', 'None', 'कोई नहीं', ['kuch nahi']],
      ),
    }),
    q('baby_weight_kg', 'number', "Baby's weight (kg), if weighed", 'बच्चे का वज़न (किलो), अगर तौला गया', { required: false, min: 0.5, max: 8 }),
    q('referred', 'yes_no', 'Were the baby or mother referred to a health facility?', 'क्या बच्चे या माँ को स्वास्थ्य केंद्र भेजा गया?'),
    q('advice_notes', 'long_text', 'Advice given and anything to follow up', 'दी गई सलाह और आगे क्या देखना है', { required: false }),
  ],
}

const NGO = {
  seed: 'ngo_beneficiary_followup',
  title: { en: 'NGO beneficiary follow-up', hi: 'एनजीओ लाभार्थी फ़ॉलो-अप' },
  questions: [
    q('beneficiary_name', 'text', 'Beneficiary name', 'लाभार्थी का नाम'),
    q('village', 'text', 'Village or ward', 'गाँव या वार्ड'),
    q('support_received', 'choice', 'Which support did the family receive?', 'परिवार को कौन सी मदद मिली?', {
      choices: opts(
        ['ration', 'Ration kit', 'राशन किट', ['ration', 'rashan', 'anaj']],
        ['scholarship', 'Scholarship', 'छात्रवृत्ति', ['scholarship', 'vazifa']],
        ['health_camp', 'Health camp', 'स्वास्थ्य शिविर', ['camp', 'doctor', 'checkup']],
        ['skill_training', 'Skill training', 'कौशल प्रशिक्षण', ['training', 'silai', 'course']],
        ['other', 'Other', 'अन्य', ['other', 'aur']],
      ),
    }),
    q('received_on_time', 'yes_no', 'Did it arrive on time?', 'क्या मदद समय पर मिली?'),
    q('monthly_income_inr', 'int', 'Monthly household income (₹)', 'घर की महीने की कमाई (₹)', { min: 0, max: 500000 }),
    q('biggest_need', 'long_text', 'What does the family need most right now?', 'परिवार को अभी सबसे ज़्यादा किस चीज़ की ज़रूरत है?', { required: false }),
  ],
}

// mikal's form, as built in the app.
const HOSTEL = {
  seed: 'hostel_grievance',
  title: { en: 'Hostel and Academic Building Grievance Form', hi: 'छात्रावास और शैक्षणिक भवन शिकायत फ़ॉर्म' },
  questions: [
    en('full_name_of_the_complainant', 'text', 'Full name of the complainant'),
    en('student_or_staff_id_number', 'text', 'Student or staff ID number'),
    en('contact_phone_number', 'text', 'Contact phone number'),
    en('which_location_does_the_grievanc', 'choice', 'Which location does the grievance relate to?', {
      choices: enOpts(['hostel', 'Hostel'], ['academic_building', 'Academic building'], ['mess_or_dining_hall', 'Mess or dining hall'], ['library', 'Library'], ['other_campus_area', 'Other campus area']),
    }),
    en('specific_hostel_block_building_n', 'text', 'Specific hostel block, building name, or room number'),
    en('which_department_should_handle_t', 'choice', 'Which department should handle this grievance?', {
      choices: enOpts(
        ['hostel_warden_office', 'Hostel warden office'],
        ['estate_or_maintenance_department', 'Estate or maintenance department'],
        ['academic_administration', 'Academic administration'],
        ['mess_committee', 'Mess committee'],
        ['security_office', 'Security office'],
        ['medical_or_health_centre', 'Medical or health centre'],
        ['other', 'Other'],
      ),
    }),
    en('category_of_the_problem', 'multi_choice', 'Category of the problem', {
      choices: enOpts(
        ['electrical', 'Electrical'],
        ['plumbing_or_water', 'Plumbing or water'],
        ['cleanliness_and_sanitation', 'Cleanliness and sanitation'],
        ['furniture_or_fixtures', 'Furniture or fixtures'],
        ['internet_or_wi_fi', 'Internet or Wi-Fi'],
        ['food_quality', 'Food quality'],
        ['safety_or_security', 'Safety or security'],
        ['harassment_or_misconduct', 'Harassment or misconduct'],
        ['other', 'Other'],
      ),
    }),
    en('describe_the_problem_in_detail', 'long_text', 'Describe the problem in detail'),
    en('date_the_problem_first_occurred', 'date', 'Date the problem first occurred'),
    en('has_this_problem_been_reported_b', 'yes_no', 'Has this problem been reported before?'),
    en('do_you_have_a_voice_note_describ', 'audio', 'Do you have a voice note describing the problem?', { required: false }),
  ],
}

// One options question; the rest are open answers, so the respondent talks in their own words.
const AI_DAILY = {
  seed: 'ai_daily_use',
  title: { en: 'How do you use AI daily?', hi: 'आप रोज़ AI का इस्तेमाल कैसे करते हैं?' },
  questions: [
    q('occupation', 'choice', 'What do you do?', 'आप क्या करते हैं?', {
      choices: opts(
        ['student', 'Student', 'छात्र', ['student', 'padhai', 'college']],
        ['professional', 'Working professional', 'नौकरीपेशा', ['job', 'naukri', 'office']],
        ['researcher', 'Researcher', 'शोधकर्ता', ['research', 'phd']],
        ['teacher', 'Teacher', 'शिक्षक', ['teacher', 'professor', 'padhata']],
        ['other', 'Other', 'अन्य', ['other', 'business']],
      ),
    }),
    q('tools', 'long_text', 'Which AI tools do you use, and how often?', 'आप कौन से AI टूल इस्तेमाल करते हैं, और कितनी बार?'),
    q('main_use', 'long_text', 'What do you mostly use AI for? Walk us through a typical day.', 'आप AI का सबसे ज़्यादा किस काम के लिए इस्तेमाल करते हैं? अपना एक आम दिन बताइए।'),
    q('helped', 'long_text', 'Tell us about a time AI really helped you.', 'कोई ऐसा समय बताइए जब AI से आपको सच में मदद मिली।'),
    q('concern', 'long_text', 'What worries you about using AI?', 'AI के इस्तेमाल में आपको किस बात की चिंता है?', { required: false }),
  ],
}

/**
 * Gives an account the default forms, once. `withSample` (signup only) also makes the account's copy of
 * the sample health survey, placed second in the list.
 */
export function addDefaultForms(
  store: { hasDefaults(id: string): boolean; markDefaultsAdded(id: string): void; createForm(f: Form): void },
  ownerId: string,
  surveys: Record<string, any>,
  withSample = false,
) {
  if (store.hasDefaults(ownerId)) return
  const ration = surveys[RATION.file]
  const sample = withSample ? surveys[SAMPLE_FORM_ID] : undefined
  const forms: Form[] = [
    ...(ration ? [normalizeForm({ ...structuredClone(ration), seed: RATION.seed })] : []),
    ...(sample ? [sampleCopy(sample, ownerId)] : []),
    ...[ASHA, NGO, HOSTEL, AI_DAILY].map((d) => normalizeForm(structuredClone(d))),
  ]
  // Forms list newest first: one millisecond apart, so the order above is the order shown.
  const now = Date.now()
  forms.forEach((f, i) => {
    const at = new Date(now - i).toISOString()
    store.createForm({ ...f, id: randomUUID(), language: f.language ?? 'en', version: 1, consistency: f.consistency ?? [], ownerId, createdAt: at, updatedAt: at })
  })
  store.markDefaultsAdded(ownerId)
}
