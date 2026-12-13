// ID numbers a respondent says never reach the language model that fills the form (India's DPDP Act):
// each becomes a placeholder like [PHONE-1] going in, and the exact words come back out.
// Spoken digit words ("nau aath saat...") are not masked: out of scope.
// shortcut: ASCII digits only, so numbers in Indian-script digits (९८७६...) pass through; use \p{Nd} if speech-to-text writes them.
const PATTERNS: [kind: string, re: RegExp][] = [
  ['ID', /(?<![\d+])\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/g], // Aadhaar-like: 12 digits, maybe "1234 5678 9012" or with hyphens
  // Indian mobile: maybe +91 or 0, then 10 digits from 6-9, spaces allowed. No hyphens: "60000-70000" is an income range.
  ['PHONE', /(?<![\d+])(?:\+?91[ -]?|0)?[6-9](?: ?\d){9}(?!\d)/g],
  ['PAN', /\b[A-Z]{5}\d{4}[A-Z]\b/gi],
]

/** Masks every ID number in a string, or in every string inside an object, with one table: the same words always
 * get the same placeholder. restore() puts the exact words back into every string of whatever the model returned. */
export function mask<T>(value: T) {
  const real = new Map<string, string>() // placeholder → the exact words
  const placeholder = new Map<string, string>() // the exact words → placeholder
  const count: Record<string, number> = {}
  const hide = (text: string) =>
    PATTERNS.reduce(
      (t, [kind, re]) =>
        t.replace(re, (words) => {
          let p = placeholder.get(words)
          if (!p) {
            p = `[${kind}-${(count[kind] = (count[kind] ?? 0) + 1)}]`
            placeholder.set(words, p)
            real.set(p, words)
          }
          return p
        }),
      text,
    )
  const show = (text: string) => text.replace(/\[(?:ID|PHONE|PAN)-\d+\]/g, (p) => real.get(p) ?? p)
  return { masked: everyString(value, hide) as T, restore: <R>(x: R): R => everyString(x, show) }
}

// Numbers count as text too (an ID saved as a number); a number turns into text only when it was masked.
function everyString(x: any, f: (s: string) => string): any {
  if (typeof x === 'number') {
    const s = f(String(x))
    return s === String(x) ? x : s
  }
  if (typeof x === 'string') return f(x)
  if (Array.isArray(x)) return x.map((v) => everyString(v, f))
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, everyString(v, f)]))
  return x
}
