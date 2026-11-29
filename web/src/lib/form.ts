import type { Answer, L10n, Prompt, Question, Session, Survey } from './types'

// ---- Tiny safe expression evaluator for showIf / consistency (never eval) ----
// Supports: answers.<id>, numbers, 'strings', true/false, + - * /, == != > < >= <=, && ||, parentheses.
type Tok = { t: 'num' | 'str' | 'id' | 'op' | 'bool'; v: string }
function lex(src: string): Tok[] {
  const out: Tok[] = []
  const re = /\s*(?:(\d+(?:\.\d+)?)|'([^']*)'|(true|false)\b|(answers\.[a-z0-9_]+)|(==|!=|>=|<=|&&|\|\||[-+*/()<>]))/gy
  let m: RegExpExecArray | null
  let i = 0
  while (i < src.length && (m = re.exec(src))) {
    i = re.lastIndex
    if (m[1]) out.push({ t: 'num', v: m[1] })
    else if (m[2] !== undefined) out.push({ t: 'str', v: m[2] })
    else if (m[3]) out.push({ t: 'bool', v: m[3] })
    else if (m[4]) out.push({ t: 'id', v: m[4].slice(8) })
    else if (m[5]) out.push({ t: 'op', v: m[5] })
  }
  if (src.slice(i).trim()) throw new Error(`Bad expression: ${src}`)
  return out
}

type Val = number | string | boolean | undefined
const MISSING = Symbol('missing')

/** Evaluates `expr`. Returns undefined when any referenced answer is missing (rule can't fire yet). */
export function evaluate(expr: string, answers: Record<string, Answer>): boolean | undefined {
  const toks = lex(expr)
  let p = 0
  const peek = () => toks[p]?.v
  const eat = () => toks[p++]
  const prec: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '>': 4, '<': 4, '>=': 4, '<=': 4, '+': 5, '-': 5, '*': 6, '/': 6 }
  function primary(): Val | typeof MISSING {
    const k = eat()
    if (!k) throw new Error('Unexpected end')
    if (k.v === '(') {
      const v = binary(0)
      eat()
      return v
    }
    if (k.t === 'num') return Number(k.v)
    if (k.t === 'str') return k.v
    if (k.t === 'bool') return k.v === 'true'
    if (k.t === 'id') {
      const a = answers[k.v]
      return a ? (a.code ?? a.value) : MISSING
    }
    throw new Error(`Unexpected ${k.v}`)
  }
  function binary(min: number): Val | typeof MISSING {
    let left = primary()
    while (peek() && prec[peek()!] !== undefined && prec[peek()!] >= min) {
      const op = eat().v
      const right = binary(prec[op] + 1)
      if (left === MISSING || right === MISSING) {
        left = MISSING
        continue
      }
      const l = left as any
      const r = right as any
      left = ({
        '||': () => l || r, '&&': () => l && r, '==': () => l == r, '!=': () => l != r,
        '>': () => l > r, '<': () => l < r, '>=': () => l >= r, '<=': () => l <= r,
        '+': () => l + r, '-': () => l - r, '*': () => l * r, '/': () => l / r,
      } as Record<string, () => Val>)[op]()
    }
    return left
  }
  const v = binary(0)
  return v === MISSING ? undefined : Boolean(v)
}

// ---- Form state derived from survey + session ----
export type FieldStatus = 'empty' | 'filled' | 'unsure' | 'conflict'

export function visibleQuestions(survey: Survey, answers: Record<string, Answer>): Question[] {
  // A follow-up question appears only once its condition is known to be true.
  return survey.questions.filter((q) => !q.showIf || evaluate(q.showIf, answers) === true)
}

export function conflicts(survey: Survey, answers: Record<string, Answer>) {
  return survey.consistency
    .filter((c) => evaluate(c.when, answers) === true)
    .map((c) => ({ ...c, questionIds: [...c.when.matchAll(/answers\.([a-z0-9_]+)/g)].map((m) => m[1]) }))
}

export function statusOf(q: Question, s: Session, conflictIds: Set<string>): FieldStatus {
  const a = s.answers[q.id]
  if (!a) return 'empty'
  if (conflictIds.has(q.id)) return 'conflict'
  if (a.confidence < 0.6) return 'unsure'
  return 'filled'
}

export function missingRequired(survey: Survey, answers: Record<string, Answer>) {
  return visibleQuestions(survey, answers).filter((q) => q.required && !answers[q.id])
}

export function displayValue(q: Question, a: Answer | undefined, lang: 'en' | 'hi' = 'en'): string {
  if (!a) return ''
  if (q.type === 'choice') {
    const c = q.choices?.find((c) => c.code === (a.code ?? a.value))
    return c ? c[lang] : String(a.value)
  }
  if (q.type === 'yes_no') return a.value === true ? (lang === 'hi' ? 'हाँ' : 'Yes') : lang === 'hi' ? 'नहीं' : 'No'
  if (q.id.endsWith('_inr') && typeof a.value === 'number') return `₹${a.value.toLocaleString('en-IN')}`
  return String(a.value)
}

/** Parse a hand-typed edit into the answer value for this question type. */
export function parseEdit(q: Question, raw: string): Answer['value'] | null {
  const t = raw.trim()
  if (!t) return null
  if (q.type === 'int') {
    const n = Number(t.replace(/[₹,\s]/g, ''))
    return Number.isFinite(n) ? Math.round(n) : null
  }
  if (q.type === 'yes_no') return /^(y|yes|haan|ha|हाँ|true)/i.test(t)
  return t
}

export const promptText = (p: Prompt | { text: L10n }, lang: 'en' | 'hi') => p.text[lang]

export function toCSV(survey: Survey, s: Session): string {
  const qs = survey.questions
  const head = ['session_id', 'language', 'status', 'created_at', ...qs.flatMap((q) => [q.id, `${q.id}_evidence`, `${q.id}_source`])]
  const esc = (v: unknown) => {
    const str = v === undefined || v === null ? '' : String(v)
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
  }
  const row = [s.id, s.language, s.status, s.createdAt, ...qs.flatMap((q) => {
    const a = s.answers[q.id]
    return [a ? (a.code ?? a.value) : '', a?.evidence ?? '', a?.source ?? '']
  })]
  return [head, row].map((r) => r.map(esc).join(',')).join('\n')
}
