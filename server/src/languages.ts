// Language codes alone confuse models ("pa" came back in Bengali). Prompts name the language and script.
const NAMES: Record<string, string> = {
  hi: 'Hindi (Devanagari script)',
  bn: 'Bengali (Bengali script)',
  ta: 'Tamil (Tamil script)',
  te: 'Telugu (Telugu script)',
  mr: 'Marathi (Devanagari script)',
  gu: 'Gujarati (Gujarati script)',
  kn: 'Kannada (Kannada script)',
  ml: 'Malayalam (Malayalam script)',
  pa: 'Punjabi (Gurmukhi script, ਪੰਜਾਬੀ)',
  or: 'Odia (Odia script)',
  as: 'Assamese (Assamese script)',
  ur: 'Urdu (Perso-Arabic script)',
  ne: 'Nepali (Devanagari script)',
  sa: 'Sanskrit (Devanagari script)',
  sd: 'Sindhi',
  ks: 'Kashmiri',
  kok: 'Konkani (Devanagari script)',
  mai: 'Maithili (Devanagari script)',
  en: 'English',
}

export function languageName(code: string): string {
  const c = code.split('-')[0].toLowerCase()
  if (NAMES[c]) return NAMES[c]
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(c) ?? c
  } catch {
    return c
  }
}

const known = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' })
/** A language this server can name: one of NAMES, or any code Intl knows (the web app's list includes French, Swahili, …). */
export const isLanguage = (code: unknown): code is string =>
  typeof code === 'string' && /^[a-z]{2,3}$/.test(code) && (!!NAMES[code] || !!known.of(code))

// The letters each form language is written in. A free-text answer with none of them (a Tamil-script
// name in an English form) is shown in the form's script instead (see sessions.ts inFormScript).
const SCRIPTS: Record<string, RegExp> = {
  en: /[A-Za-z]/,
  hi: /[ऀ-ॿ]/,
  mr: /[ऀ-ॿ]/,
  ne: /[ऀ-ॿ]/,
  bn: /[ঀ-৿]/,
  as: /[ঀ-৿]/,
  pa: /[਀-੿]/,
  gu: /[઀-૿]/,
  or: /[଀-୿]/,
  ta: /[஀-௿]/,
  te: /[ఀ-౿]/,
  kn: /[ಀ-೿]/,
  ml: /[ഀ-ൿ]/,
  ur: /[؀-ۿ]/,
}
/** True if the text uses the language's own script, has no letters at all (a phone number, an ID), or the
 *  language isn't one we know the script of. */
export const inScriptOf = (text: string, lang: string) => !SCRIPTS[lang] || !/\p{L}/u.test(text) || SCRIPTS[lang].test(text)
