import { randomUUID } from 'node:crypto'
import { normalizeForm } from './forms.js'
import type { Form, Question } from './types.js'

// Ready-made forms every account starts with (next to the sample health survey), so a new user can
// try an interview in their own field straight away. `seed` marks them. Each account gets them once
// (users.defaults_added), so deleted ones stay deleted, even all four.

type Q = Partial<Question> & { id: string; type: Question['type'] }
const q = (id: string, type: Question['type'], en: string, hi: string, extra: Partial<Q> = {}): Q => ({
  id,
  type,
  required: true,
  label: { en, hi },
  ...extra,
})
// English-only questions (forms built in the app have one language).
const en = (id: string, type: Question['type'], label: string, extra: Partial<Q> = {}): Q => ({ id, type, required: true, label: { en: label }, ...extra })
const enOpts = (...c: [code: string, label: string][]) => c.map(([code, label]) => ({ code, label: { en: label }, aliases: [] as string[] }))
const opts = (...c: [code: string, en: string, hi: string, aliases?: string[]][]) =>
  c.map(([code, en, hi, aliases = []]) => ({ code, label: { en, hi }, aliases }))

const DEFAULTS: { seed: string; title: { en: string; hi: string }; questions: Q[] }[] = [
  {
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
  },
  {
    seed: 'phd_field_interview',
    title: { en: 'PhD field interview: work and livelihoods', hi: 'पीएचडी फ़ील्ड साक्षात्कार: काम और आजीविका' },
    questions: [
      q('informed_consent', 'yes_no', 'Did the participant give informed consent?', 'क्या प्रतिभागी ने सूचित सहमति दी?'),
      q('participant_age', 'int', 'Participant age', 'प्रतिभागी की उम्र', { min: 18, max: 100 }),
      q('education_level', 'choice', 'Highest education', 'सबसे ऊँची पढ़ाई', {
        choices: opts(
          ['none', 'No schooling', 'पढ़ाई नहीं', ['nahi padhe', 'anpadh']],
          ['primary', 'Primary', 'प्राथमिक', ['primary', 'paanchvi']],
          ['secondary', 'Secondary', 'माध्यमिक', ['dasvi', 'barahvi', 'high school']],
          ['graduate', 'Graduate', 'स्नातक', ['graduate', 'BA', 'BSc', 'BCom']],
          ['postgraduate', 'Postgraduate', 'स्नातकोत्तर', ['MA', 'MSc', 'post graduate']],
        ),
      }),
      q('occupation', 'text', 'Current occupation', 'वर्तमान काम'),
      q('years_in_occupation', 'int', 'Years in this occupation', 'इस काम में कितने साल', { min: 0, max: 80 }),
      q('change_in_work', 'long_text', 'In your own words, how has your work changed in the last five years?', 'अपने शब्दों में, पिछले पाँच सालों में आपका काम कैसे बदला है?'),
    ],
  },
  {
    // mikal's form, as built in the app.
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
  },
  {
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
      q('uses_ai_daily', 'yes_no', 'Do you use an AI tool every day?', 'क्या आप रोज़ कोई AI टूल इस्तेमाल करते हैं?'),
      q('tools', 'multi_choice', 'Which AI tools do you use?', 'आप कौन से AI टूल इस्तेमाल करते हैं?', {
        choices: opts(
          ['chatgpt', 'ChatGPT', 'ChatGPT', ['chatgpt', 'chat gpt', 'openai']],
          ['claude', 'Claude', 'Claude', ['claude']],
          ['gemini', 'Gemini', 'Gemini', ['gemini', 'google']],
          ['copilot', 'Copilot', 'Copilot', ['copilot', 'github']],
          ['voice_assistant', 'Voice assistant', 'वॉइस असिस्टेंट', ['alexa', 'siri', 'assistant']],
          ['other', 'Other', 'अन्य', ['other']],
        ),
      }),
      q('hours_per_day', 'number', 'About how many hours a day?', 'दिन में लगभग कितने घंटे?', { min: 0, max: 24 }),
      q('main_use', 'choice', 'What do you use it for most?', 'सबसे ज़्यादा किस काम के लिए?', {
        choices: opts(
          ['studying', 'Studying', 'पढ़ाई', ['study', 'padhai', 'homework', 'exam']],
          ['writing', 'Writing', 'लिखना', ['writing', 'email', 'likhna']],
          ['coding', 'Coding', 'कोडिंग', ['code', 'coding', 'programming']],
          ['research', 'Research', 'शोध', ['research', 'papers']],
          ['other', 'Other', 'अन्य', ['other']],
        ),
      }),
      q('concern', 'long_text', 'What worries you about using AI?', 'AI के इस्तेमाल में आपको किस बात की चिंता है?', { required: false }),
    ],
  },
]

/** Gives an account the default forms, once. */
export function addDefaultForms(
  store: { hasDefaults(id: string): boolean; markDefaultsAdded(id: string): void; createForm(f: Form): void },
  ownerId: string,
) {
  if (store.hasDefaults(ownerId)) return
  const now = new Date().toISOString()
  for (const d of DEFAULTS)
    store.createForm(normalizeForm({ ...structuredClone(d), id: randomUUID(), language: 'en', version: 1, consistency: [], ownerId, createdAt: now, updatedAt: now }))
  store.markDefaultsAdded(ownerId)
}
