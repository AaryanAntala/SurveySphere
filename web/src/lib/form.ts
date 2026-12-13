import { tr, type Answer, type Prompt, type Question, type Session, type Survey, type Text } from './types'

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
// A missing number answer whose question has a `min` (same rule as server/src/rules/expr.ts).
class AtLeast {
  readonly lo: number
  constructor(lo: number) {
    this.lo = lo
  }
}
const lo = (v: unknown) => (v instanceof AtLeast ? v.lo : Number(v))
const hi = (v: unknown) => (v instanceof AtLeast ? Infinity : Number(v))

/** Evaluates `expr`. Returns undefined when any referenced answer is missing (rule can't fire yet),
 *  except that a missing number in `mins` counts as "at least min" through `+` and < <= > >=. */
export function evaluate(expr: string, answers: Record<string, Answer>, mins: Record<string, number> = {}): boolean | undefined {
  const toks = lex(expr)
  let p = 0
  const peek = () => toks[p]?.v
  const eat = () => toks[p++]
  const prec: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '>': 4, '<': 4, '>=': 4, '<=': 4, '+': 5, '-': 5, '*': 6, '/': 6 }
  function primary(): Val | AtLeast | typeof MISSING {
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
      return a ? (a.code ?? (Array.isArray(a.value) ? a.value.join(",") : a.value)) : mins[k.v] !== undefined ? new AtLeast(mins[k.v]) : MISSING
    }
    throw new Error(`Unexpected ${k.v}`)
  }
  function binary(min: number): Val | AtLeast | typeof MISSING {
    let left = primary()
    while (peek() && prec[peek()!] !== undefined && prec[peek()!] >= min) {
      const op = eat().v
      const right = binary(prec[op] + 1)
      if (left === MISSING || right === MISSING) {
        left = MISSING
        continue
      }
      if (left instanceof AtLeast || right instanceof AtLeast) {
        const proven = ({ '>': lo(left) > hi(right), '>=': lo(left) >= hi(right), '<': hi(left) < lo(right), '<=': hi(left) <= lo(right) } as Record<string, boolean>)[op]
        left = op === '+' && !Number.isNaN(lo(left) + lo(right)) ? new AtLeast(lo(left) + lo(right)) : proven ? true : MISSING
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
  return v === MISSING || v instanceof AtLeast ? undefined : Boolean(v)
}

// ---- Form state derived from survey + session ----
export type FieldStatus = 'empty' | 'filled' | 'unsure' | 'conflict'

export function visibleQuestions(survey: Survey, answers: Record<string, Answer>): Question[] {
  // A follow-up question appears only once its condition is known to be true.
  return survey.questions.filter((q) => !q.showIf || evaluate(q.showIf, answers) === true)
}

export function conflicts(survey: Survey, answers: Record<string, Answer>) {
  const mins = Object.fromEntries(survey.questions.filter((q) => (q.type === 'int' || q.type === 'number') && q.min !== undefined).map((q) => [q.id, q.min!]))
  return survey.consistency
    .filter((c) => evaluate(c.when, answers, mins) === true)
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

const YES: Text = { en: 'Yes', hi: 'हाँ' }
const NO: Text = { en: 'No', hi: 'नहीं' }

export function displayValue(q: Question, a: Answer | undefined, lang = 'en'): string {
  if (!a) return ''
  const choice = (code: unknown) => {
    const c = q.choices?.find((c) => c.code === code)
    return c ? tr(c.label, lang) : String(code)
  }
  if (q.type === 'choice') return choice(a.code ?? a.value)
  if (q.type === 'multi_choice') return (Array.isArray(a.value) ? a.value : [a.value]).map(choice).join(', ')
  if (q.type === 'yes_no') return tr(a.value === true ? YES : NO, lang)
  if (q.type === 'date' && typeof a.value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.value))
    return new Date(a.value + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  if (q.id.endsWith('_inr') && typeof a.value === 'number') return `₹${a.value.toLocaleString('en-IN')}`
  if (typeof a.value === 'number') return a.value.toLocaleString('en-IN')
  return a.translation && a.translation !== a.value ? `${a.translation}` : String(a.value)
}

/** Parse a hand-typed edit into the answer value for this question type. */
export function parseEdit(q: Question, raw: string | string[]): Answer['value'] | null {
  if (Array.isArray(raw)) return raw.length ? raw : null
  const t = raw.trim()
  if (!t) return null
  if (q.type === 'int' || q.type === 'number') {
    const n = Number(t.replace(/[₹,\s]/g, ''))
    if (!Number.isFinite(n)) return null
    return q.type === 'int' ? Math.round(n) : n
  }
  if (q.type === 'yes_no') return /^(y|yes|haan|ha|हाँ|true)/i.test(t)
  return t
}

export const promptText = (p: Prompt | { text: Text }, lang: string) => tr(p.text, lang)

export function toCSV(survey: Survey, s: Session): string {
  const qs = survey.questions
  const head = ['session_id', 'language', 'status', 'created_at', ...qs.flatMap((q) => [q.id, `${q.id}_evidence`, `${q.id}_source`])]
  const esc = (v: unknown) => {
    const str = v === undefined || v === null ? '' : String(v)
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
  }
  const row = [s.id, s.language, s.status, s.createdAt, ...qs.flatMap((q) => {
    const a = s.answers[q.id]
    return [a ? (Array.isArray(a.value) ? a.value.join('; ') : (a.code ?? a.value)) : '', a?.evidence ?? '', a?.source ?? '']
  })]
  return [head, row].map((r) => r.map(esc).join(',')).join('\n')
}
