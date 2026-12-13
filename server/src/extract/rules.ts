// No-key rule extractor: the last fallback after Claude, Groq and Gemini (docs/ARCHITECTURE.md §5).
// Handles Hindi (Devanagari and romanized), English and digits; Kannada/Tamil only through digits and a few words.
// Every update's evidence is an exact substring of the transcript.

// Both label shapes: the v1 sample ({ en, hi } on choices) and v2 forms (label: { <lang>: text }).
export type Choice = { code: string; en?: string; hi?: string; label?: Record<string, string>; aliases?: string[] }
export type Question = {
  id: string
  type: 'int' | 'number' | 'text' | 'long_text' | 'audio' | 'choice' | 'multi_choice' | 'yes_no' | 'date'
  label: Record<string, string>
  required: boolean
  min?: number
  max?: number
  choices?: Choice[]
  showIf?: string
}
export type Survey = { id: string; questions: Question[] }
export type Update = { questionId: string; value: string | number | boolean | string[]; code?: string; evidence: string; confidence: number }
export type Utterance = { speaker: 'interviewer' | 'respondent'; text: string }
export type Extraction = { utterances?: Utterance[]; updates: Update[]; command: 'next' | 'finish' | 'confirm' | 'undo' | null; unrelated: boolean }

// ---------- normalisation with an index map back to the original transcript ----------

type Norm = { text: string; map: number[] } // map[i] = index in the original of normalised char i

// Lowercase, drop the Devanagari nukta (ज़ = ज), chandrabindu becomes anusvara (हाँ = हां),
// and any whitespace run becomes one space (keeps the regexes below linear on padded input).
function normalize(s: string): Norm {
  let text = ''
  const map: number[] = []
  for (let i = 0; i < s.length; i++) {
    for (let c of s[i].normalize('NFD').toLowerCase()) {
      if (c === '़') continue
      if (/\s/.test(c)) {
        if (text.endsWith(' ')) continue
        c = ' '
      }
      text += c === 'ँ' ? 'ं' : c
      map.push(i)
    }
  }
  return { text, map }
}
const norm = (s: string) => normalize(s).text
const original = (src: string, n: Norm, start: number, end: number) => src.slice(n.map[start], n.map[end - 1] + 1)

const L = '[\\p{L}\\p{M}\\p{N}]' // a letter, vowel sign or digit: what counts as "inside a word"
const AGGLUTINATIVE = /[஀-௿ಀ-೿]/u // Tamil and Kannada glue suffixes on (ವರ್ಷಾ, ಜನೆಯಿದ್ದಾರೆ): match as prefixes
const words = (list: string[]) =>
  list.map(norm).sort((a, b) => b.length - a.length).map((w) => escape(w) + (AGGLUTINATIVE.test(w) ? '' : `(?!${L})`)).join('|')
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const wordRe = (list: string[], flags = 'gu') => new RegExp(`(?<!${L})(?:${words(list)})`, flags)

// ---------- number words ----------

const HI_DEVANAGARI =
  'शून्य एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस ' +
  'इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस ' +
  'इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ ' +
  'इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी ' +
  'इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानबे बानबे तिरानबे चौरानबे पंचानबे छियानबे सत्तानबे अट्ठानबे निन्यानबे सौ'
const HI_ROMAN =
  'shunya ek do teen char paanch chhe saat aath nau das gyarah barah terah chaudah pandrah solah satrah atharah unnis bees ' +
  'ikkis baais teis chaubis pachchis chhabbis sattais athais untis tees iktis battis taintis chauntis paintis chhattis saintis adtis untalis chalis ' +
  'iktalis bayalis taintalis chavalis paintalis chhiyalis saintalis adtalis unchas pachas ikyavan baavan tirpan chauvan pachpan chhappan sattavan athavan unsath saath ' +
  'iksath basath tirsath chausath painsath chhiyasath sadsath adsath unhattar sattar ikhattar bahattar tihattar chauhattar pachhattar chhihattar satattar athattar unasi assi ' +
  'ikyasi bayasi tirasi chaurasi pachasi chhiyasi sattasi athasi navasi nabbe ikyanve baanve tiranve chauranve pachanve chhiyanve sattanve athanve ninyanve sau'
const EN_UNITS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
// English number words as Whisper writes them in Devanagari ("टोटल सेवन मेंबर्स").
const EN_UNITS_DEVANAGARI = 'ज़ीरो वन टू थ्री फोर फाइव सिक्स सेवन एट नाइन टेन इलेवन ट्वेल्व थर्टीन फोर्टीन फिफ्टीन सिक्सटीन सेवनटीन एटीन नाइनटीन'
const TENS: Record<string, number> = Object.fromEntries(
  Object.entries({ twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, ट्वेंटी: 20, थर्टी: 30,
    फोर्टी: 40, फिफ्टी: 50, सिक्सटी: 60, सेवेंटी: 70, एटी: 80, नाइंटी: 90 }).map(([w, v]) => [norm(w), v]),
)
const KN = 'ಸೊನ್ನೆ ಒಂದು ಎರಡು ಮೂರು ನಾಲ್ಕು ಐದು ಆರು ಏಳು ಎಂಟು ಒಂಬತ್ತು ಹತ್ತು'
const TA = 'பூஜ்யம் ஒன்று இரண்டு மூன்று நான்கு ஐந்து ஆறு ஏழு எட்டு ஒன்பது பத்து'
const KN_TA_TENS: Record<string, number> = { ಇಪ್ಪತ್ತು: 20, ಮೂವತ್ತು: 30, ನಲವತ್ತು: 40, ಐವತ್ತು: 50, ಅರವತ್ತು: 60, ಎಪ್ಪತ್ತು: 70, ಎಂಬತ್ತು: 80,
  ತೊಂಬತ್ತು: 90, ஒரு: 1, இருபது: 20, முப்பது: 30, நாற்பது: 40, ஐம்பது: 50, அறுபது: 60, எழுபது: 70, எண்பது: 80, தொண்ணூறு: 90 }
const VARIANTS: Record<string, number> = {
  पाँच: 5, छः: 6, छै: 6, छे: 6, panch: 5, chhah: 6, chah: 6, che: 6, chhai: 6, tin: 3, chaar: 4, sat: 7, ath: 8, dus: 10,
  barah: 12, baarah: 12, bis: 20, tis: 30, chaalis: 40, pachaas: 50, sath: 60, chaudha: 14, pandra: 15, solah: 16, ikis: 21,
}
const NUMBER_WORDS = new Map<string, number>()
HI_DEVANAGARI.split(' ').forEach((w, i) => NUMBER_WORDS.set(norm(w), i === 100 ? 100 : i))
HI_ROMAN.split(' ').forEach((w, i) => NUMBER_WORDS.set(w, i))
for (const list of [EN_UNITS, EN_UNITS_DEVANAGARI, KN, TA]) list.split(' ').forEach((w, i) => NUMBER_WORDS.set(norm(w), i))
for (const [w, v] of Object.entries({ ...TENS, ...KN_TA_TENS, ...VARIANTS })) NUMBER_WORDS.set(norm(w), v)

const MULTIPLIERS = new Map<string, number>(
  Object.entries({ hazaar: 1000, hazar: 1000, hajar: 1000, hajaar: 1000, हज़ार: 1000, thousand: 1000, k: 1000, ಸಾವಿರ: 1000, ஆயிரம்: 1000,
    lakh: 100000, lac: 100000, लाख: 100000, hundred: 100, सौ: 100, sau: 100, थाउजेंड: 1000, हंड्रेड: 100 }).map(([w, v]) => [norm(w), v]),
)
const RANGE_JOINERS = new Set(['-', 'se', 'से', 'to', 'टू', 'ya', 'या', 'or'])

type Tok = { t: string; start: number; end: number }
type Num = { value: number; start: number; end: number; range: boolean }

function tokens(text: string, from: number, to: number): Tok[] {
  const out: Tok[] = []
  for (const m of text.slice(from, to).matchAll(/\d+(?:,\d+)*(?:\.\d+)?|[\p{L}\p{M}]+|-/gu))
    out.push({ t: m[0], start: from + m.index!, end: from + m.index! + m[0].length })
  return out
}

function atom(toks: Tok[], i: number): { value: number; next: number } | null {
  const t = toks[i]?.t
  if (t === undefined) return null
  if (/^\d/.test(t)) return { value: Number(t.replace(/,/g, '')), next: i + 1 }
  if (t in TENS) {
    const u = NUMBER_WORDS.get(toks[i + 1]?.t === '-' ? toks[i + 2]?.t : toks[i + 1]?.t)
    const skip = toks[i + 1]?.t === '-' ? 3 : 2
    return u !== undefined && u > 0 && u < 10 ? { value: TENS[t] + u, next: i + skip } : { value: TENS[t], next: i + 1 }
  }
  const v = NUMBER_WORDS.get(t)
  return v === undefined || t === 'sau' || t === norm('सौ') ? null : { value: v, next: i + 1 }
}

// "आठ-दस हज़ार" -> 9000, "six to eight thousand" -> 7000, "12,000" -> 12000, "ek sau" -> 100
function numbers(toks: Tok[]): Num[] {
  const out: Num[] = []
  for (let i = 0; i < toks.length; ) {
    const a = atom(toks, i)
    if (!a) {
      i++
      continue
    }
    let value = a.value
    let next = a.next
    let range = false
    if (RANGE_JOINERS.has(toks[next]?.t)) {
      const b = atom(toks, next + 1)
      if (b && b.value > a.value) {
        let low = a.value
        if (b.value >= 1000 && low < 100) while (low * 10 <= b.value) low *= 10 // Whisper writes "six to eight thousand" as "6-8,000"
        value = (low + b.value) / 2
        next = b.next
        range = true
      }
    }
    while (MULTIPLIERS.has(toks[next]?.t)) value *= MULTIPLIERS.get(toks[next++].t)!
    out.push({ value: Math.round(value), start: toks[i].start, end: toks[next - 1].end, range })
    i = next
  }
  return out
}

// ---------- field keywords (romanized, Devanagari and transliterated English) ----------

const KW = {
  school: wordRe(['school', 'स्कूल', 'padhte', 'padhai', 'पढ़ते', 'पढ़ाई', 'vidyalay', 'विद्यालय', 'ಶಾಲೆ', 'பள்ளி']),
  under5: new RegExp(
    `(?<!${L})(?:(?:5|five|${words(['paanch', 'panch', 'पांच', 'पाँच', 'फाइव'])})\\s*(?:${words(['saal', 'sal', 'साल', 'years', 'year', 'वर्ष'])})?\\s*` +
      `(?:${words(['se', 'से', 'ke', 'के', 'की'])})?\\s*(?:${words(['chhote', 'chote', 'kam', 'छोटे', 'छोटा', 'कम', 'नीचे', 'neeche', 'under', 'below'])})` +
      `|(?:${words(['under', 'below', 'अंडर', 'अंदर'])})\\s*(?:5|five|${words(['फाइव', 'पांच'])}))(?!${L})` +
      // Tamil/Kannada "ஐந்து வயதுக்கு (கீழ்)", "ಐದು ವರ್ಷದೊಳಗಿನ": five + a suffixed "years" word
      `|(?<!${L})(?:5|ஐந்து|ಐದು)\\s*(?:வயத|ವರ್ಷ)[\\p{L}\\p{M}]*(?:\\s*(?:கீழ்|குறைவ|ಕಡಿಮೆ|ಒಳಗ)[\\p{L}\\p{M}]*)?`,
    'gu',
  ),
  eldest: wordRe(['bada', 'badi', 'bade', 'बड़ा', 'बड़ी', 'बड़े', 'sabse', 'सबसे', 'eldest', 'oldest', 'elder', 'ಹಿರಿಯ', 'மூத்த']),
  income: wordRe(['income', 'इनकम', 'kamai', 'कमाई', 'kamata', 'kamate', 'salary', 'सैलरी', 'सैनरी', 'tankhwah', 'तनख्वाह', 'rupaye', 'rupees', 'rupay',
    'रुपये', 'रुपए', 'rs', 'ರೂಪಾಯಿ', 'ரூபாய்', 'ಸಂಬಳ', 'சம்பளம்']),
  month: wordRe(['mahina', 'mahine', 'महीना', 'महीने', 'month', 'मंथ', 'monthly', 'मंथली', 'ತಿಂಗಳ', 'மாதம்']), // income only with a sum ≥ 100
  household: wordRe(['log', 'लोग', 'members', 'member', 'मेंबर', 'मेंबर्स', 'sadasya', 'सदस्य', 'family', 'फैमिली', 'parivar', 'परिवार', 'people', 'jan',
    'जन', 'ಜನ', 'பேர்']),
  age: wordRe(['saal', 'sal', 'साल', 'years', 'year', 'age', 'एज', 'umar', 'umr', 'उम्र', 'उमर', 'varsh', 'वर्ष', 'ವರ್ಷ', 'வயது', 'ईयर्स']),
  children: wordRe(['bacche', 'bachche', 'bachcha', 'bacha', 'बच्चे', 'बच्चा', 'बच्ची', 'kids', 'kid', 'child', 'children', 'किड्स', 'किट्स', 'चिल्ड्रन', 'ಮಕ್ಕಳು', 'ಮಗು', 'குழந்தை']),
  none: wordRe(['nahi', 'nahin', 'नहीं', 'नही', 'no', 'none', 'zero', 'koi nahi', 'कोई नहीं', 'ಇಲ್ಲ', 'இல்லை']),
}
const YES = wordRe(['haan', 'han', 'haa', 'हां', 'हाँ', 'हा', 'yes', 'येस', 'यस', 'ji haan', 'जी हां', 'bilkul', 'बिल्कुल', 'ಹೌದು', 'ஆமாம்', 'ஆம்', 'ஆமா'], 'u')
const NO = wordRe(['nahi', 'nahin', 'nhi', 'no', 'na', 'नहीं', 'नही', 'ना', 'नो', 'ಇಲ್ಲ', 'இல்லை'], 'u')
// "Don't know / maybe": a yes/no answer with one of these is left blank so the app asks again ("pata nahi" is not a no).
const UNSURE = wordRe(['pata nahi', 'pata nahin', 'pata nhi', 'nahi pata', 'nahin pata', 'maalum nahi', 'malum nahi', 'maloom nahi', 'maalum nahin',
  'पता नहीं', 'पता नही', 'नहीं पता', 'मालूम नहीं', 'मालूम नही', 'shayad', 'shaayad', 'शायद', 'pakka nahi', 'पक्का नहीं', "don't know", 'don’t know',
  'dont know', 'do not know', 'not sure', 'maybe', 'माहित नाही', 'ਪਤਾ ਨਹੀਂ', 'জানি না', 'ખબર નથી', 'தெரியாது', 'ಗೊತ್ತಿಲ್ಲ', 'తెలియదు', 'അറിയില്ല'], 'u')
const COMMANDS: [Extraction['command'], RegExp][] = [
  ['next', wordRe(['agla sawal', 'agla sawaal', 'अगला सवाल', 'next question', 'next sawaal', 'agla question'], 'u')],
  ['finish', wordRe(['khatam karo', 'ख़त्म करो', 'खत्म करो', 'खतम करो', 'finish karo', 'interview khatam', 'interview finish'], 'u')],
  ['undo', wordRe(['undo', 'wapas lo', 'वापस लो'], 'u')],
]
const CONFIRM_ONLY = new RegExp(`^(?:\\s|[,.!।]|${words(['haan', 'han', 'हां', 'yes', 'ji', 'जी', 'sahi hai', 'सही है', 'theek hai', 'ठीक है', 'confirm', 'ok'])})+$`, 'u')
const NAME_KW = new RegExp(`(?<!${L})(?:${words(['naam', 'नाम', 'name is', 'name', 'ಹೆಸರು', 'பெயர்'])})(?!${L})\\s*(?:${words(['hai', 'है', 'is'])}\\s+)?`, 'gu')
const NAME_STOP = new Set(['hai', 'है', 'aur', 'और', 'and', 'ji', 'जी', 'hoon', 'हूं'].map(norm))

// Generic words that also appear as choice aliases; matched only when that question was asked.
const WEAK_ALIASES = new Set(['aur', 'other', 'apna', 'bahar', 'open', 'hai par', 'nahi hai', 'ghar mein', 'ghar pe hai', 'supply', 'अन्य', 'घर में', 'well', 'ro', 'gas', 'tap', 'seen', 'filter', 'boring', 'bijli', 'electric', 'बिजली', 'गैस'].map(norm))
// Hindi spellings STT returns for the survey's romanized aliases (the survey file stays the contract).
const EXTRA_ALIASES: Record<string, string[]> = {
  'main_income_source:salaried': ['जॉब', 'सैलरी', 'नौकरी', 'factory', 'फैक्ट्री', 'office', 'ऑफिस'],
  'main_income_source:own_business': ['दुकान', 'kirana', 'किराना', 'store', 'स्टोर', 'shop', 'शॉप', 'धंधा'],
  'main_income_source:daily_wage': ['मजदूरी', 'मज़दूरी', 'दिहाड़ी', 'daily wage', 'डेली वेज', 'mazdoor', 'मजदूर', 'கூலி', 'ಕೂಲಿ'],
  'main_income_source:farming': ['खेती', 'किसानी', 'किसान', 'kisan', 'ವ್ಯವಸಾಯ', 'ಕೃಷಿ', 'விவசாயம்'],
  'drinking_water_source:piped': ['नल', 'टैप', 'municipality', 'म्युनिसिपैलिटी'],
  'drinking_water_source:handpump': ['हैंडपंप', 'हैंड पंप', 'हेंड पंप', 'हैंडपम्प', 'हैंड पम्प', 'हेंड पम्प', 'बोरिंग', 'ट्यूबवेल'],
  'drinking_water_source:well': ['कुआं', 'कुएं', 'कुएँ', 'ಬಾವಿ', 'கிணறு'],
  'drinking_water_source:bottled': ['आरओ', 'बोतल', 'जार', 'jar', 'r.o.'],
  'toilet_facility:own': ['अपना toilet', 'अपना टॉयलेट', 'अपना शौचालय', 'घर में'],
  'toilet_facility:open': ['खुले में'],
  'toilet_facility:shared': ['सार्वजनिक', 'सामुदायिक', 'पब्लिक', 'public', 'பொது'],
  'cooking_fuel:lpg': ['गैस', 'सिलेंडर', 'सिलिंडर', 'एलपीजी', 'उज्ज्वला', 'ಗ್ಯಾಸ್', 'ಸಿಲಿಂಡರ್', 'கேஸ்', 'சிலிண்டர்'],
  'cooking_fuel:wood': ['लकड़ी', 'चूल्हे', 'चूल्हा', 'firewood'],
  'child_vaccination_card:seen': ['दिखा दिया', 'दिखाया', 'देख लिया', 'ye dekhiye', 'ये देखिए'],
  'child_vaccination_card:not_seen': ['दिखाया नहीं', 'नहीं दिखाया', 'घर पे है', 'घर पर है'],
  'child_vaccination_card:none': ['कार्ड नहीं', 'कोई कार्ड नहीं', 'card nahi'],
}

// ---------- the extractor ----------

const TEXT_TYPES = ['text', 'long_text', 'audio']

const NAME_LABEL = /\bname\b|\bnaam\b|नाम|பெயர்|పేరు|ਨਾਮ|নাম|નામ|ಹೆಸರು|പേര്|ନାମ/i
/** The question that asks the respondent's own name (sample: respondent_name; built forms: by label). */
export function isNameQuestion(q: { id: string; type: string; label?: Record<string, string> } | undefined): boolean {
  if (!q || (q.type !== 'text' && q.type !== 'long_text')) return false
  return q.id === 'respondent_name' || Object.values(q.label ?? {}).some((l) => NAME_LABEL.test(String(l)) && !/village|गाँव|gaon|father|पिता|husband|पति/i.test(String(l)))
}
const labelParts = (c: Choice) => Object.values(c.label ?? { en: c.en ?? '', hi: c.hi ?? '' }).flatMap((s) => s.split('/').map((x) => x.trim()))

// Speaker guess: a sentence ending in "?" or reading out a question label is the interviewer,
// the rest is the respondent. Only respondent words fill fields; the question asked just before is context.
function splitSpeakers(survey: Survey, transcript: string): (Utterance & { asks?: string })[] {
  const labels = survey.questions.flatMap((q) => Object.values(q.label ?? {}).map((l) => [q.id, norm(l)] as const)).filter(([, l]) => l.length >= 6)
  return (transcript.match(/[^?？]*[?？]+|[^?？]+$/gu) ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .map((text) => {
      const t = norm(text.replace(/[?？]+$/u, ''))
      // Reading out (most of) a label; a short answer that happens to sit inside a label stays the respondent's.
      const asks = labels.find(([, l]) => t.includes(l) || (l.includes(t) && t.length >= 0.8 * l.length))?.[0]
      return { speaker: /[?？]$/u.test(text) || asks ? 'interviewer' : 'respondent', text, ...(asks ? { asks } : {}) }
    })
}

export function extractRules(survey: Survey, transcript: string, askedQuestionId?: string | null): Extraction {
  return answerAsked(survey, transcript, askedQuestionId, extractRulesCore(survey, transcript, askedQuestionId))
}

// When no model is reachable: the question just asked still gets its answer if it's a plain number or a
// yes/no. Speech-to-text writes numbers as digits in every language (Sarvam v4), so "हमारे घर में 6 लोग" → 6.
const ASK_YES = /(^|[\s,.।!])(yes|yeah|haan|han|ha|haanji|हाँ|हां|हा|हो|ஆம்|ஆமா|అవును|ਹਾਂ|ਹਾਂਜੀ|হ্যাঁ|হ্যা|હા|ಹೌದು|അതെ|ହଁ)(?=$|[\s,.।!])/iu
// Dates asked about are in the past, so "kal" is yesterday here.
const ASK_YESTERDAY = /yesterday|\bkal\b|कल|நேற்று|నిన్న|ਕੱਲ੍ਹ|গতকাল|ગઈકાલે|કાલે|ನಿನ್ನೆ|ഇന്നലെ|ଗତକାଲି|काल/iu
const ASK_LAST_WEEK = /pich+le hafte|pichhla hafta|पिछले हफ्ते|पिछले हफ़्ते|पिछले सप्ताह|last week|लास्ट वीक/iu
const ASK_TODAY = /\btoday\b|\baaj\b|आज|இன்று|ఈరోజు|ਅੱਜ|আজ|આજે|ಇಂದು|ഇന്ന്|ଆଜି/iu
const ASK_NO = /(^|[\s,.।!])(no|nahi|nahin|नहीं|नाही|இல்லை|లేదు|ਨਹੀਂ|না|ના|ಇಲ್ಲ|ഇല്ല|ନାହିଁ)(?=$|[\s,.।!])/iu
function answerAsked(survey: Survey, transcript: string, askedQuestionId: string | null | undefined, r: Extraction): Extraction {
  const q = survey.questions.find((x) => x.id === askedQuestionId)
  if (!q || r.updates.some((u) => u.questionId === q.id)) return r
  let value: Update['value'] | undefined
  let evidence = ''
  if (q.type === 'int' || q.type === 'number') {
    const nums = [...new Set(transcript.match(/\d+(?:\.\d+)?/g) ?? [])]
    if (nums.length === 1) [value, evidence] = [q.type === 'int' ? Math.round(Number(nums[0])) : Number(nums[0]), nums[0]]
  } else if (q.type === 'date') {
    const day = (ago: number) => new Date(Date.now() + 5.5 * 3600_000 - ago * 86_400_000).toISOString().slice(0, 10)
    const today = transcript.match(ASK_TODAY), yday = transcript.match(ASK_YESTERDAY), week = transcript.match(ASK_LAST_WEEK)
    if (week) [value, evidence] = [day(7), week[0].trim()] // shortcut: "last week" is always 7 days ago; parse weekday names ("mangal ko") if the exact day matters
    else if (yday) [value, evidence] = [day(1), yday[0].trim()]
    else if (today) [value, evidence] = [day(0), today[0].trim()]
  } else if (q.type === 'yes_no' && !UNSURE.test(norm(transcript))) {
    const yes = transcript.match(ASK_YES), no = transcript.match(ASK_NO)
    if (yes && !no) [value, evidence] = [true, yes[2]]
    else if (no && !yes) [value, evidence] = [false, no[2]]
  }
  if (value === undefined) return r
  return { ...r, unrelated: false, updates: [...r.updates, { questionId: q.id, value, evidence, confidence: 0.7 }] }
}

function extractRulesCore(survey: Survey, transcript: string, askedQuestionId?: string | null): Extraction {
  const parts = splitSpeakers(survey, transcript)
  const utterances = parts.map(({ speaker, text }) => ({ speaker, text }))
  if (!parts.some((p) => p.speaker === 'interviewer')) return { utterances, ...extractTurn(survey, transcript, askedQuestionId) }
  // Only question-like lines: either the interviewer asking, or STT put a "?" on an answer ("ಸಿಲಿಂಡರ್ ಇದೆ?").
  // Read it anyway, but below 0.6, so the app shows it amber and re-asks instead of trusting it.
  if (!parts.some((p) => p.speaker === 'respondent')) {
    const r = extractTurn(survey, transcript, askedQuestionId)
    return { ...r, utterances, updates: r.updates.map((u) => ({ ...u, confidence: Math.min(u.confidence, 0.55) })) }
  }
  const updates = new Map<string, Update>()
  let command: Extraction['command'] = null
  let asked = askedQuestionId
  for (const p of parts) {
    const r = extractTurn(survey, p.text, p.speaker === 'interviewer' ? null : asked)
    command ??= r.command
    if (p.speaker === 'interviewer') asked = p.asks ?? asked
    else for (const u of r.updates) updates.set(u.questionId, u) // a later answer wins
  }
  const list = [...updates.values()]
  return { utterances, updates: list, command, unrelated: !list.length && !command }
}

function extractTurn(survey: Survey, transcript: string, askedQuestionId?: string | null): Extraction {
  const n = normalize(transcript)
  const asked = survey.questions.find((q) => q.id === askedQuestionId)
  const updates = new Map<string, Update>()
  const add = (q: Question, value: Update['value'], start: number, end: number, confidence: number, code?: string) => {
    if (updates.has(q.id) || end <= start) return
    updates.set(q.id, { questionId: q.id, value, ...(code ? { code } : {}), evidence: original(transcript, n, start, end).trim(), confidence })
  }
  const byId = (id: string) => survey.questions.find((q) => q.id === id)

  // Commands first: "agla sawaal", "khatam karo", or a bare "haan" when no yes/no question is open.
  let command: Extraction['command'] = null
  for (const [c, re] of COMMANDS) if (re.test(n.text)) command ??= c
  if (!command && asked?.type !== 'yes_no' && CONFIRM_ONLY.test(n.text)) command = 'confirm'

  // Name: the one or two words after "naam / नाम / name is", into the form's name question whatever its id.
  const nameQ = survey.questions.find(isNameQuestion)
  if (nameQ) {
    for (const m of n.text.matchAll(NAME_KW)) {
      const after = tokens(n.text, m.index! + m[0].length, n.text.length)
      const picked: Tok[] = []
      for (const t of after) {
        // Two words for "सुनीता देवी"; one in Tamil/Kannada, where the next word is often "எனக்கு" (to me) with no comma.
        if (NAME_STOP.has(t.t) || picked.length === (AGGLUTINATIVE.test(t.t) ? 1 : 2) || /\d|-/.test(t.t)) break
        if (picked.length && n.text.slice(picked[picked.length - 1].end, t.start).trim()) break // punctuation ends the name
        picked.push(t)
      }
      if (picked.length) add(nameQ, original(transcript, n, picked[0].start, picked[picked.length - 1].end), picked[0].start, picked[picked.length - 1].end, 0.75)
    }
  }

  // Choices: the asked question with all aliases, other questions with distinctive aliases only.
  const choiceQs = survey.questions.filter((q) => q.type === 'choice' || q.type === 'multi_choice').sort((a, b) => Number(b.id === asked?.id) - Number(a.id === asked?.id))
  const taken: [number, number][] = []
  for (const q of choiceQs) {
    let best: { c: Choice; start: number; end: number } | null = null
    const all: { c: Choice; start: number; end: number }[] = [] // multi_choice: the longest match of every choice
    for (const c of q.choices ?? []) {
      let mine: { c: Choice; start: number; end: number } | null = null
      const list = [...(c.aliases ?? []), ...labelParts(c), ...(EXTRA_ALIASES[`${q.id}:${c.code}`] ?? [])]
      const usable = list.map(norm).filter((a) => a && (q.id === asked?.id || !WEAK_ALIASES.has(a)))
      if (!usable.length) continue
      for (const m of n.text.matchAll(wordRe(usable))) {
        const [start, end] = [m.index!, m.index! + m[0].length]
        if (taken.some(([s, e]) => start < e && end > s)) continue
        if (!best || end - start > best.end - best.start) best = { c, start, end }
        if (!mine || end - start > mine.end - mine.start) mine = { c, start, end }
      }
      if (mine) all.push(mine)
    }
    if (q.type === 'multi_choice' && all.length) {
      const [start, end] = [Math.min(...all.map((m) => m.start)), Math.max(...all.map((m) => m.end))]
      add(q, all.sort((a, b) => a.start - b.start).map((m) => m.c.code), start, end, q.id === asked?.id ? 0.75 : 0.55)
      taken.push([start, end])
    } else if (best) {
      // A choice for a question nobody asked stays below 0.6, so the UI shows it amber and re-asks.
      add(q, best.c.code, best.start, best.end, q.id === asked?.id ? 0.75 : 0.55, best.c.code)
      taken.push([best.start, best.end])
    }
  }

  // Yes/no: only for the asked question; the first yes or no word decides.
  if (asked?.type === 'yes_no' && !UNSURE.test(n.text)) {
    const y = n.text.search(YES)
    const no = n.text.search(NO)
    const first = [y, no].filter((i) => i >= 0).sort((a, b) => a - b)[0]
    if (first !== undefined) {
      const isYes = first === y
      const m = (isYes ? YES : NO).exec(n.text.slice(first))!
      add(asked, isYes, first, first + m[0].length, 0.75)
      // "हाँ, पिछले महीने बेटे को बुखार" also answers the follow-up text question.
      const rest = n.text.slice(first + m[0].length).replace(/^[\s,.!।]+/u, '')
      const details = survey.questions.find((q) => TEXT_TYPES.includes(q.type) && q.showIf?.includes(`answers.${asked.id} == true`))
      if (isYes && details && rest.length > 3) add(details, original(transcript, n, n.text.length - rest.length, n.text.length).trim(), n.text.length - rest.length, n.text.length, 0.6)
    }
  }

  // Numbers, clause by clause: the clause's keywords decide which field a number belongs to.
  const clauses: [number, number][] = []
  let from = 0
  for (const m of n.text.matchAll(new RegExp(`(?:[,.](?!\\d)|[।?!;|])+|\\s(?:${words(['aur', 'और', 'and', 'ಮತ್ತು', 'மற்றும்'])})(?!${L})`, 'gu'))) {
    clauses.push([from, m.index!])
    from = m.index! + m[0].length
  }
  clauses.push([from, n.text.length])
  for (const [cs, ce] of clauses) {
    const text = n.text.slice(cs, ce)
    if (!text.trim()) continue
    const has = (re: RegExp) => {
      re.lastIndex = 0
      return re.test(text)
    }
    const marker = [...text.matchAll(KW.under5)].map((m) => [cs + m.index!, cs + m.index! + m[0].length])
    const nums = numbers(tokens(n.text, cs, ce)).filter((x) => !marker.some(([s, e]) => x.start >= s && x.end <= e))
    const isYear = (v: number) => v >= 1900 && v <= 2100 // "2023 mein bimar hua" is a year, not income
    const big = nums.some((x) => x.value >= 1000 && !isYear(x.value)) || (has(KW.month) && nums.some((x) => x.value >= 100))
    const target = has(KW.school) ? 'children_in_school'
      : marker.length ? 'children_under_5'
      : has(KW.eldest) && nums.length ? 'eldest_child_age'
      : has(KW.income) || big ? 'monthly_income_inr'
      : has(KW.household) ? 'household_size'
      : has(KW.age) && nums.length && !has(KW.children) ? 'respondent_age' // "बच्चे की उम्र 5 साल" is not the respondent's age
      : has(KW.children) && asked && ['children_under_5', 'children_in_school'].includes(asked.id) ? asked.id
      : asked?.type === 'int' || asked?.type === 'number' ? asked.id
      : null
    const q = target ? byId(target) : undefined
    if (!q) continue
    const confidence = target === asked?.id && !has(KW.income) && !has(KW.age) ? 0.65 : 0.7
    if (nums.length) add(q, nums[0].value, cs, ce, nums[0].range ? 0.65 : confidence)
    else if (['children_in_school', 'children_under_5', 'household_size'].includes(q.id) && (marker.length || has(KW.children)) && has(KW.none))
      add(q, 0, cs, ce, 0.7) // "under five koi bachcha nahi" -> 0
  }

  // A text question that was asked and nothing confident claimed: keep the whole answer.
  if (asked && TEXT_TYPES.includes(asked.type) && ![...updates.values()].some((u) => u.confidence >= 0.6) && !command && transcript.trim()) add(asked, transcript.trim(), 0, n.text.length, 0.6)

  const list = [...updates.values()]
  return { updates: list, command, unrelated: !list.length && !command }
}
