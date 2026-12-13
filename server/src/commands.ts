import type { Command, Session } from './types.js'

// Short interviewer commands are matched in plain code, so they are instant and work with no keys.
// Only a whole utterance counts ("agla sawaal"), never a word inside an answer ("haan, agla saal bhi").
// "haan" means confirm only on the Review screen; during the interview it is an answer.

const PHRASES: Record<Command, string[]> = {
  next: ['agla sawaal', 'agla sawal', 'agla question', 'agla', 'next', 'next question', 'aage badho', 'aage chalo', 'aage', 'अगला सवाल', 'अगला', 'आगे'],
  finish: ['khatam karo', 'khatam', 'khatm karo', 'bas', 'bas itna hi', 'interview khatam', 'finish', 'done', 'end interview', 'ख़त्म करो', 'खत्म करो', 'खत्म', 'बस'],
  undo: ['undo', 'wapas', 'wapas karo', 'galat ho gaya', 'galat', 'pichla hatao', 'cancel', 'वापस', 'गलत हो गया', 'ग़लत'],
  confirm: ['haan', 'han', 'ha', 'haa', 'haan ji', 'ji haan', 'ji', 'sahi hai', 'sab sahi hai', 'theek hai', 'thik hai', 'ok', 'okay', 'yes', 'confirm', 'हाँ', 'हां', 'हाँ जी', 'जी हाँ', 'सही है', 'ठीक है'],
}

// Other Indian languages, native script (what speech-to-text returns) plus common romanised spellings.
// Only phrases nobody gives as a whole answer: "next question", "it's over", "that's all", "wrong".
// Bare "enough" words (podhum, chaalu, saaku) are left out: "is your income enough?" → "enough".
const MORE: Record<Command, string[]> = {
  next: [
    'அடுத்த கேள்வி', 'அடுத்தது', 'adutha kelvi', 'aduththa kelvi', // Tamil
    'తర్వాతి ప్రశ్న', 'తరువాతి ప్రశ్న', 'తర్వాత', 'tarvati prashna', // Telugu
    'পরের প্রশ্ন', 'পরেরটা', 'porer proshno', // Bengali
    'पुढचा प्रश्न', 'पुढे', 'pudhcha prashna', 'pudhe', // Marathi
    'ಮುಂದಿನ ಪ್ರಶ್ನೆ', 'ಮುಂದೆ', 'mundina prashne', // Kannada
    'આગળનો પ્રશ્ન', 'આગળ', 'aagal', // Gujarati
    'ਅਗਲਾ ਸਵਾਲ', 'ਅਗਲਾ', 'ਅੱਗੇ', // Punjabi
  ],
  finish: [
    'முடிஞ்சது', 'முடிந்தது', 'இவ்வளவுதான்', 'mudinjathu', // Tamil
    'అయిపోయింది', 'ఇంతే', 'aipoyindi', // Telugu
    'শেষ', 'শেষ করো', 'শেষ করুন', 'shesh', // Bengali
    'संपलं', 'संपले', 'बस झालं', 'इतकंच', 'sampla', // Marathi
    'ಮುಗಿಯಿತು', 'ಮುಗೀತು', 'ಇಷ್ಟೇ', 'mugiyitu', // Kannada
    'પૂરું થયું', 'બસ', 'બસ આટલું જ', // Gujarati
    'ਬੱਸ', 'ਖ਼ਤਮ', 'ਖ਼ਤਮ ਕਰੋ', // Punjabi
  ],
  undo: [
    'தப்பு', 'தவறு', 'thappu', // Tamil
    'తప్పు', 'tappu', // Telugu (and Kannada spelling)
    'ভুল', 'ভুল হয়েছে', // Bengali (not romanised "bhul": Hindi "bhool" = "I forgot", a real answer)
    'चुकलं', 'चूक झाली', 'chukla', // Marathi
    'ತಪ್ಪು', // Kannada
    'ખોટું', 'khotu', // Gujarati
    'ਗਲਤ', 'ਗ਼ਲਤ', 'ਵਾਪਸ', // Punjabi
  ],
  // Review only, so a bare "yes" word is safe here.
  confirm: [
    'ஆமா', 'ஆமாம்', 'சரி', 'சரியா இருக்கு', 'aama', 'aamaam', 'sari', // Tamil
    'అవును', 'ఔను', 'సరే', 'సరిగ్గా ఉంది', 'avunu', 'sare', // Telugu
    'হ্যাঁ', 'হাঁ', 'ঠিক আছে', 'ঠিক', 'thik ache', // Bengali
    'हो', 'बरोबर', 'बरोबर आहे', 'ठीक आहे', 'barobar', // Marathi
    'ಹೌದು', 'ಸರಿ', 'ಸರಿ ಇದೆ', 'haudu', // Kannada
    'હા', 'હાં', 'બરાબર', 'બરાબર છે', 'barabar', // Gujarati
    'ਹਾਂ', 'ਹਾਂ ਜੀ', 'ਠੀਕ ਹੈ', 'ਸਹੀ ਹੈ', // Punjabi
  ],
}

const FILLERS = /\b(please|plz|ji|na|bhai|madam|sir|toh|to)\b/g

const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFC')
    .replace(/[\u093C\u09BC\u0A3C\u0ABC\u0CBC]/g, '') // nukta: ख़ = ख, ਖ਼ = ਖ
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const LOOKUP = new Map<string, Command>()
for (const table of [PHRASES, MORE])
  for (const [cmd, list] of Object.entries(table) as [Command, string[]][])
    for (const p of list) {
      const was = LOOKUP.get(clean(p))
      if (was && was !== cmd) throw new Error(`"${p}" is both ${was} and ${cmd}`)
      LOOKUP.set(clean(p), cmd)
    }

// One phrase, or two phrases of the same command said together ("bas, khatam karo", "haan, sahi hai").
function match(t: string): Command | null {
  const one = LOOKUP.get(t)
  if (one) return one
  const w = t.split(' ')
  for (let i = 1; i < w.length; i++) {
    const a = LOOKUP.get(w.slice(0, i).join(' '))
    if (a && a === LOOKUP.get(w.slice(i).join(' '))) return a
  }
  return null
}

export function detectCommand(transcript: string, status: Session['status']): Command | null {
  const t = clean(transcript)
  if (!t || t.split(' ').length > 5) return null
  const cmd = match(t) ?? match(t.replace(FILLERS, ' ').replace(/\s+/g, ' ').trim())
  if (!cmd) return null
  if (cmd === 'confirm' && status !== 'review') return null
  return cmd
}
