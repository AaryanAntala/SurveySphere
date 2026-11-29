import type { Session, Survey } from './types.js'
import { textIn } from './forms.js'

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
