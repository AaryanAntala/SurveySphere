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
