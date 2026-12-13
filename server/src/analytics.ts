import { visibleQuestionIds } from './rules/engine.js'
import { checkInterview } from './integrity.js'
import type { Answer, Form, Session } from './types.js'

// The analytics page: numbers a survey lead actually uses. All computed here from the user's interviews,
// so the page is one request. With a form picked, it adds per-question quality and the answers themselves.

const DAY = 86_400_000
const istDay = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10)
const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null)
const label = (t: Record<string, string> | undefined, lang: string) => (t ? (t[lang] ?? Object.values(t)[0] ?? '') : '')

/** How long the conversation ran: the recording's last turn, else first to last log line (seconds). */
function duration(s: Session): number | null {
  const rec = (s.recordings ?? []).reduce((sum, r) => sum + (r.turns?.length ? r.turns[r.turns.length - 1].end : 0), 0)
  if (rec > 0) return Math.round(rec)
  const log = s.log ?? []
  if (log.length < 2) return null
  const d = (new Date(log[log.length - 1].at).getTime() - new Date(log[0].at).getTime()) / 1000
  return d > 0 && d < 4 * 3600 ? Math.round(d) : null
}

const isUnsure = (a: Answer) => a.source === 'voice' && a.confidence < 0.6

export function analytics(forms: Form[], sessionsOf: (formId: string) => Session[], formId?: string) {
  const picked = formId ? forms.find((f) => f.id === formId) : undefined
  const scope = picked ? [picked] : forms
  const rows = scope.flatMap((f) => sessionsOf(f.id).map((s) => ({ f, s, shown: visibleQuestionIds(f, s.answers) })))
  const now = Date.now()

  // Headline numbers
  const answeredShare = rows.map(({ s, shown }) => (shown.size ? [...shown].filter((id) => s.answers[id]).length / shown.size : 0))
  const answers = rows.flatMap(({ s }) => Object.values(s.answers))
  const durations = rows.map(({ s }) => duration(s)).filter((d): d is number => d !== null)
  const inLast = (from: number, to: number) => rows.filter(({ s }) => {
    const t = new Date(s.createdAt).getTime()
    return t > now - from * DAY && t <= now - to * DAY
  }).length
  const totals = {
    interviews: rows.length,
    thisWeek: inLast(7, 0),
    lastWeek: inLast(14, 7),
    confirmedPct: pct(rows.filter(({ s }) => s.status === 'confirmed').length, rows.length),
    answeredPct: answeredShare.length ? Math.round((answeredShare.reduce((a, b) => a + b, 0) / answeredShare.length) * 1000) / 10 : null,
    medianMinutes: durations.length ? Math.round((median(durations)! / 60) * 10) / 10 : null,
    unsure: answers.filter(isUnsure).length,
    review: rows.filter(({ f, s }) => checkInterview(f, s).status === 'review').length, // the interview check flagged it for a back-check
  }

  // How the answers were captured: the respondent's voice (live or from the after-interview transcript) vs typed
  const capture = {
    voice: answers.filter((a) => a.source === 'voice' && !a.fromTranscript).length,
    transcript: answers.filter((a) => a.fromTranscript).length,
    typed: answers.filter((a) => a.source === 'manual').length,
  }

  // Interviews per day, last 30 days (IST)
  const perDay = new Map<string, number>()
  for (const { s } of rows) perDay.set(istDay(s.createdAt), (perDay.get(istDay(s.createdAt)) ?? 0) + 1)
  const days = Array.from({ length: 30 }, (_, i) => {
    const d = istDay(new Date(now - (29 - i) * DAY).toISOString())
    return { day: d, interviews: perDay.get(d) ?? 0 }
  })

  const count = (pick: (r: (typeof rows)[number]) => string | undefined) => {
    const m = new Map<string, number>()
    for (const r of rows) {
      const k = pick(r)
      if (k) m.set(k, (m.get(k) ?? 0) + 1)
    }
    return [...m].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, n }))
  }
  const languages = count(({ s }) => s.language)
  // The newest interview, for the profile's "last interview" link
  const newest = rows.reduce<(typeof rows)[number] | undefined>((a, r) => (!a || r.s.createdAt > a.s.createdAt ? r : a), undefined)
  const last = newest ? { id: newest.s.id, formId: newest.f.id, form: label(newest.f.title, newest.f.language), at: newest.s.createdAt } : null

  // Interviewers: what a supervisor checks
  const byPerson = new Map<string, typeof rows>()
  for (const r of rows) {
    const k = r.s.interviewer?.trim() || 'Not named'
    byPerson.set(k, [...(byPerson.get(k) ?? []), r])
  }
  const interviewers = [...byPerson].map(([name, rs]) => {
    const ds = rs.map(({ s }) => duration(s)).filter((d): d is number => d !== null)
    const shares = rs.map(({ s, shown }) => (shown.size ? [...shown].filter((id) => s.answers[id]).length / shown.size : 0))
    return {
      name,
      interviews: rs.length,
      confirmedPct: pct(rs.filter(({ s }) => s.status === 'confirmed').length, rs.length),
      answeredPct: Math.round((shares.reduce((a, b) => a + b, 0) / rs.length) * 1000) / 10,
      unsurePerInterview: Math.round((rs.reduce((n, { s }) => n + Object.values(s.answers).filter(isUnsure).length, 0) / rs.length) * 10) / 10,
      medianMinutes: ds.length ? Math.round((median(ds)! / 60) * 10) / 10 : null,
      last: rs.map(({ s }) => s.createdAt).sort().at(-1)!,
    }
  }).sort((a, b) => b.interviews - a.interviews)

  const forms_ = forms.map((f) => {
    const ss = sessionsOf(f.id)
    return { id: f.id, title: label(f.title, f.language), interviews: ss.length }
  })

  if (!picked) return { scope: 'all' as const, forms: forms_, totals, capture, days, languages, interviewers, last }

  // One form: question quality (worst first) and the answers themselves
  const lang = picked.language
  const questions = picked.questions.map((q) => {
    const asked = rows.filter(({ shown }) => shown.has(q.id))
    const got = asked.map(({ s }) => s.answers[q.id]).filter(Boolean)
    const base = {
      id: q.id,
      label: label(q.label, lang),
      type: q.type,
      required: q.required,
      shown: asked.length,
      answeredPct: pct(got.length, asked.length),
      unsurePct: pct(got.filter(isUnsure).length, got.length),
      typedPct: pct(got.filter((a) => a.source === 'manual').length, got.length),
    }
    if (q.type === 'choice' || q.type === 'multi_choice' || q.type === 'yes_no') {
      const opts =
        q.type === 'yes_no'
          ? [
              { code: 'true', label: 'Yes' },
              { code: 'false', label: 'No' },
            ]
          : (q.choices ?? []).map((c) => ({ code: c.code, label: label(c.label, lang) }))
      const n = new Map<string, number>()
      for (const a of got) for (const v of Array.isArray(a.value) ? a.value : [a.code ?? a.value]) n.set(String(v), (n.get(String(v)) ?? 0) + 1)
      return { ...base, breakdown: opts.map((o) => ({ ...o, n: n.get(o.code) ?? 0 })).sort((a, b) => b.n - a.n) }
    }
    if (q.type === 'int' || q.type === 'number') {
      const xs = got.map((a) => Number(a.value)).filter(Number.isFinite)
      return { ...base, numbers: xs.length ? { n: xs.length, median: median(xs), min: Math.min(...xs), max: Math.max(...xs) } : null }
    }
    return base
  })

  return { scope: 'form' as const, form: { id: picked.id, title: label(picked.title, lang) }, forms: forms_, totals, capture, days, languages, interviewers, last, questions }
}
