import type { Answer, Form, Question, Session, Survey } from './types.js'
import { textIn } from './forms.js'
import { checkInterview } from './integrity.js'

// CSV export: one row per session. For each question: the value (code for choices),
// its English label, the evidence words, confidence, source and a link to the audio clip.

const cell = (v: unknown): string => {
  if (v === undefined || v === null) return ''
  let s = String(v)
  // Spreadsheet formula injection: a respondent's words must never run as a formula.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function csvColumns(survey: Survey): string[] {
  const cols = ['session_id', 'survey_id', 'survey_version', 'language', 'status', 'created_at', 'turns']
  for (const q of survey.questions) {
    cols.push(q.id)
    if (q.type === 'choice') cols.push(`${q.id}_label`)
    cols.push(`${q.id}_evidence`, `${q.id}_confidence`, `${q.id}_source`, `${q.id}_clip_url`)
  }
  return cols
}

export function toCsv(survey: Survey, sessions: Session[], clipUrl: (clipId: string) => string): string {
  const rows = [csvColumns(survey).join(',')]
  for (const s of sessions) {
    const row: unknown[] = [s.id, survey.id, survey.version, s.language, s.status, s.createdAt, s.turns]
    for (const q of survey.questions) {
      const a = s.answers[q.id]
      const value = a ? (q.type === 'yes_no' ? (a.value ? 'yes' : 'no') : (a.code ?? a.value)) : ''
      row.push(value)
      if (q.type === 'choice') {
        const c = a ? q.choices?.find((c) => c.code === (a.code ?? a.value)) : undefined
        row.push(c ? textIn(c.label, 'en', survey.language) || c.en || '' : '')
      }
      row.push(a?.evidence ?? '', a ? a.confidence.toFixed(2) : '', a?.source ?? '', a?.clipId ? clipUrl(a.clipId) : '')
    }
    rows.push(row.map(cell).join(','))
  }
  // BOM so Excel opens Hindi text as UTF-8.
  return '﻿' + rows.join('\r\n') + '\r\n'
}

// --- v2: per-form CSV. Values in the form language, the exact words, and a clip link. ---

function formValue(q: Question, a: Answer, lang: string): string {
  const label = (code: string) => {
    const c = q.choices?.find((c) => c.code === code)
    return c ? textIn(c.label, lang) || c.en || code : code
  }
  switch (q.type) {
    case 'choice':
      return label(String(a.code ?? a.value))
    case 'multi_choice':
      return (Array.isArray(a.value) ? a.value : [String(a.value)]).map(label).join('; ')
    case 'yes_no':
      return a.value === true ? 'yes' : a.value === false ? 'no' : String(a.value)
    case 'text':
    case 'long_text':
    case 'audio':
      return a.translation ?? String(a.value) // free text: translated into the form language when spoken in another
    default:
      return String(a.value)
  }
}

export function formCsvColumns(form: Form): string[] {
  const cols = ['session_id', 'created_at', 'status', 'language', 'interviewer', 'respondent']
  for (const q of form.questions) cols.push(q.id, `${q.id}__original`, `${q.id}__clip`)
  return [...cols, 'interview_check', 'interview_check_reasons'] // last, so column positions from before stay put
}

export function formCsv(form: Form, sessions: Session[], clipUrl: (clipId: string) => string): string {
  const rows = [formCsvColumns(form).join(',')]
  for (const s of sessions) {
    const check = checkInterview(form, s)
    const reasons = check.reasons.map((r) => (r.questionIds.length ? `${r.text} (${r.questionIds.join(', ')})` : r.text)).join(' | ')
    const row: unknown[] = [s.id, s.createdAt, s.status, s.language, s.interviewer ?? '', s.respondent ?? '']
    for (const q of form.questions) {
      const a = s.answers[q.id]
      if (!a) {
        row.push('', '', '')
        continue
      }
      const original = a.evidence || (typeof a.value === 'string' ? a.value : '')
      row.push(formValue(q, a, form.language), original, a.clipId ? clipUrl(a.clipId) : '')
    }
    row.push(check.status, reasons)
    rows.push(row.map(cell).join(','))
  }
  return '﻿' + rows.join('\r\n') + '\r\n'
}
