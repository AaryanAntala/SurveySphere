import { randomBytes, randomUUID } from 'node:crypto'
import { compile } from './rules/expr.js'
import { ApiError, type Form, type Question, type QuestionType, type Text } from './types.js'

// Forms (docs/V2.md §1). Every new account starts with its own copy of the sample health form, so the
// dashboard isn't empty and the sample can be edited without touching the shared demo survey.

export const SAMPLE_FORM_ID = 'health_household_v1'

const TYPES: QuestionType[] = ['text', 'long_text', 'int', 'number', 'choice', 'multi_choice', 'yes_no', 'date', 'audio']
const LANG = /^[a-z]{2,3}$/
const QID = /^[a-z][a-z0-9_]{0,63}$/
const CODE = /^[a-z0-9_]{1,40}$/

/**
 * The shape clients see (§1). The sample file's old choices `{ code, en, hi, aliases }` get
 * `label: { en, hi }`; the old fields stay too so extraction code written for the sample keeps working.
 */
export function normalizeForm(f: any): Form {
  return {
    ...f,
    language: f.language ?? 'en',
    consistency: f.consistency ?? [],
    questions: (f.questions ?? []).map((q: any) => ({
      ...q,
      ...(q.choices
        ? {
            choices: q.choices.map((c: any) => ({
              ...c,
              label: c.label ?? Object.fromEntries(Object.entries({ en: c.en, hi: c.hi }).filter(([, v]) => v)),
              aliases: c.aliases ?? [],
            })),
          }
        : {}),
    })),
  }
}

export function sampleCopy(sample: any, ownerId: string): Form {
  const now = new Date().toISOString()
  return normalizeForm({ ...structuredClone(sample), id: randomUUID(), language: sample.language ?? 'en', version: 1, ownerId, createdAt: now, updatedAt: now })
}

/** Label in the wanted language, falling back to the form language, then any label. */
export function textIn(t: Text | undefined, ...langs: (string | undefined)[]): string {
  if (!t) return ''
  for (const l of langs) if (l && t[l]) return t[l]
  return Object.values(t).find(Boolean) ?? ''
}

// --- validation of { title, language, questions } from the builder ---

const bad = (message: string) => new ApiError(400, 'bad_form', message)

function readText(v: unknown, what: string, required = true): Text | undefined {
  if (v === undefined || v === null) {
    if (required) throw bad(`${what} is required`)
    return undefined
  }
  if (typeof v === 'string') v = { _: v } // a plain string becomes a one-language label below
  if (typeof v !== 'object' || Array.isArray(v)) throw bad(`${what} must be text in one or more languages`)
  const out: Text = {}
  for (const [k, s] of Object.entries(v as object)) {
    if (typeof s !== 'string') throw bad(`${what}: every language must be a string`)
    if (!s.trim()) continue
    if (s.length > 1000) throw bad(`${what} is too long`)
    out[k] = s.trim()
  }
  if (required && !Object.keys(out).length) throw bad(`${what} can't be empty`)
  return Object.keys(out).length ? out : undefined
}

const fixLang = (t: Text | undefined, language: string): Text | undefined =>
  t && '_' in t ? { [language]: t._ } : t

const newQuestionId = (taken: Set<string>) => {
  let id
  do id = `q_${randomBytes(4).toString('hex').slice(0, 6)}`
  while (taken.has(id))
  return id
}

export function readFormInput(body: any): Pick<Form, 'title' | 'language' | 'questions'> {
  const language = typeof body?.language === 'string' ? body.language.trim().toLowerCase() : ''
  if (!LANG.test(language)) throw bad('language must be a language code like "hi" or "en"')
  const title = fixLang(readText(body?.title, 'Title'), language)!
  if (!Array.isArray(body?.questions)) throw bad('questions must be a list')
  if (body.questions.length > 200) throw bad('A form can have at most 200 questions')

  const taken = new Set<string>(body.questions.map((q: any) => q?.id).filter((id: unknown) => typeof id === 'string'))
  const seen = new Set<string>()
  const questions: Question[] = body.questions.map((raw: any, i: number) => {
    const where = `Question ${i + 1}`
    if (!raw || typeof raw !== 'object') throw bad(`${where} is not valid`)
    const id = raw.id === undefined || raw.id === '' ? newQuestionId(taken) : raw.id
    if (typeof id !== 'string' || !QID.test(id)) throw bad(`${where}: id must be snake_case`)
    if (seen.has(id)) throw bad(`${where}: id "${id}" is used twice`)
    seen.add(id)
    taken.add(id)
    if (!TYPES.includes(raw.type)) throw bad(`${where}: type must be one of ${TYPES.join(', ')}`)
    const q: Question = {
      id,
      type: raw.type,
      label: fixLang(readText(raw.label, `${where} label`), language)!,
      required: raw.required === true,
    }
    const help = fixLang(readText(raw.help, `${where} help`, false), language)
    if (help) q.help = help
    if (q.type === 'int' || q.type === 'number') {
      for (const k of ['min', 'max'] as const) {
        if (raw[k] === undefined || raw[k] === null || raw[k] === '') continue
        const n = Number(raw[k])
        if (!Number.isFinite(n)) throw bad(`${where}: ${k} must be a number`)
        q[k] = q.type === 'int' ? Math.round(n) : n
      }
      if (q.min !== undefined && q.max !== undefined && q.min > q.max) throw bad(`${where}: min is above max`)
    }
    if (q.type === 'choice' || q.type === 'multi_choice') {
      if (!Array.isArray(raw.choices) || !raw.choices.length) throw bad(`${where}: add at least one option`)
      if (raw.choices.length > 100) throw bad(`${where}: at most 100 options`)
      const codes = new Set<string>()
      q.choices = raw.choices.map((c: any, j: number) => {
        const label = fixLang(readText(c?.label ?? (c?.en || c?.hi ? { en: c.en, hi: c.hi } : undefined), `${where} option ${j + 1}`), language)!
        let code = typeof c?.code === 'string' && c.code ? c.code : slug(textIn(label, language)) || `opt_${j + 1}`
        if (!CODE.test(code)) throw bad(`${where} option ${j + 1}: code must be lowercase letters, digits or _`)
        while (codes.has(code)) code = `${code}_${j + 1}`
        codes.add(code)
        const aliases = Array.isArray(c?.aliases) ? c.aliases.filter((a: unknown) => typeof a === 'string' && a.trim()).slice(0, 20) : []
        return { code, label, aliases }
      })
    }
    if (raw.showIf !== undefined && raw.showIf !== null && raw.showIf !== '') {
      if (typeof raw.showIf !== 'string') throw bad(`${where}: showIf must be text`)
      try {
        compile(raw.showIf)
      } catch {
        throw bad(`${where}: showIf is not a valid condition`)
      }
      q.showIf = raw.showIf
    }
    return q
  })
  return { title, language, questions }
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
}
