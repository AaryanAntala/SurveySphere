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
    seed: 'hostel_grievance',
    title: { en: 'Hostel and academic building grievance', hi: 'छात्रावास और शैक्षणिक भवन शिकायत' },
    questions: [
      q('complainant_name', 'text', 'Full name of the complainant', 'शिकायतकर्ता का पूरा नाम'),
      q('student_or_staff_id', 'text', 'Student or staff ID number', 'छात्र या स्टाफ़ आईडी नंबर'),
      q('location', 'choice', 'Where is the problem?', 'समस्या कहाँ है?', {
        choices: opts(
          ['hostel', 'Hostel', 'छात्रावास', ['hostel', 'room']],
          ['academic_building', 'Academic building', 'शैक्षणिक भवन', ['class', 'classroom', 'lab', 'department']],
          ['mess', 'Mess or dining hall', 'मेस', ['mess', 'canteen', 'khana']],
          ['library', 'Library', 'पुस्तकालय', ['library']],
          ['other', 'Other campus area', 'कैंपस में और कहीं', ['other', 'campus']],
        ),
      }),
      q('category', 'multi_choice', 'What kind of problem is it?', 'समस्या किस तरह की है?', {
        choices: opts(
          ['electrical', 'Electrical', 'बिजली', ['light', 'fan', 'bijli', 'switch']],
          ['water', 'Plumbing or water', 'पानी या प्लंबिंग', ['pani', 'tap', 'leak', 'nal']],
          ['cleanliness', 'Cleanliness', 'सफ़ाई', ['safai', 'dirty', 'ganda', 'washroom']],
          ['wifi', 'Internet or Wi-Fi', 'इंटरनेट या वाई-फ़ाई', ['wifi', 'internet', 'network']],
          ['food', 'Food quality', 'खाने की गुणवत्ता', ['food', 'khana']],
          ['safety', 'Safety or security', 'सुरक्षा', ['security', 'safety', 'suraksha']],
        ),
      }),
      q('details', 'long_text', 'Describe the problem', 'समस्या बताइए'),
      q('reported_before', 'yes_no', 'Has it been reported before?', 'क्या पहले भी शिकायत की गई है?'),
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
