import { useEffect, useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { api } from '../lib/api'
import { LANGUAGES, langName } from '../lib/languages'
import { Link } from '../lib/router'
import { ago } from './Dashboard'

// Numbers a survey lead actually uses: how much was collected, how good it is, who collected it, which
// questions are hard to answer, and (for one form) the answers themselves. One request: GET /api/analytics.

type Totals = { interviews: number; thisWeek: number; lastWeek: number; confirmedPct: number | null; answeredPct: number | null; medianMinutes: number | null; unsure: number; review: number }
type Person = { name: string; interviews: number; confirmedPct: number | null; answeredPct: number; unsurePerInterview: number; medianMinutes: number | null; last: string }
type Q = {
  id: string
  label: string
  type: string
  required: boolean
  shown: number
  answeredPct: number | null
  unsurePct: number | null
  typedPct: number | null
  breakdown?: { code: string; label: string; n: number }[]
  numbers?: { n: number; median: number | null; min: number; max: number } | null
}
type Data = {
  scope: 'all' | 'form'
  form?: { id: string; title: string }
  forms: { id: string; title: string; interviews: number }[]
  totals: Totals
  capture: { voice: number; transcript: number; typed: number }
  days: { day: string; interviews: number }[]
  languages: { key: string; n: number }[]
  interviewers: Person[]
  questions?: Q[]
}

const fmt = (n: number | null | undefined, unit = '') => (n === null || n === undefined ? '—' : `${n}${unit}`)
const minutes = (m: number | null) => (m === null ? '—' : m < 1 ? `${Math.max(1, Math.round(m * 60))} s` : `${m} min`)
const native = (code: string) => LANGUAGES.find((l) => l.code === code)?.native

export function Analytics() {
  useTitle('Analytics')
  const [formId, setFormId] = useState(() => new URLSearchParams(location.search).get('form') ?? '')
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    setData(null)
    history.replaceState(history.state, '', formId ? `/analytics?form=${formId}` : '/analytics')
    api.analytics(formId || undefined).then(setData, (e) => setError(e.message || 'Could not load analytics.'))
  }, [formId])

  const t = data?.totals
  const trend = t ? t.thisWeek - t.lastWeek : 0
  const capTotal = data ? data.capture.voice + data.capture.transcript + data.capture.typed : 0
  const peak = Math.max(1, ...(data?.days.map((d) => d.interviews) ?? [1]))

  return (
    <>
      <Header />
      <main className="page an">
        <div className="an-head">
          <div>
            <h1>Analytics</h1>
            <p className="page-sub">{data?.form ? `One form: ${data.form.title}` : 'All your forms and interviews'}</p>
          </div>
          <label className="an-scope">
            <span className="sr-only">Show</span>
            <select value={formId} onChange={(e) => setFormId(e.target.value)}>
              <option value="">All forms</option>
              {data?.forms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title} ({f.interviews})
                </option>
              ))}
            </select>
            <Icon name="down" size={16} />
          </label>
        </div>

        {error && <p className="banner">{error}</p>}
        {!data && !error && <div className="dash-skeleton" aria-busy="true" />}

        {data && t && (
          <>
            <dl className="an-kpis">
              <div>
                <dt>Interviews</dt>
                <dd className="num">{t.interviews}</dd>
                <dd className="an-kpi-note" data-trend={trend > 0 ? 'up' : trend < 0 ? 'down' : 'flat'}>
                  {t.thisWeek} this week{trend ? ` · ${trend > 0 ? '+' : '−'}${Math.abs(trend)} vs last` : ''}
                </dd>
              </div>
              <div>
                <dt>Confirmed</dt>
                <dd className="num">{fmt(t.confirmedPct, '%')}</dd>
                <dd className="an-kpi-note">checked and saved by the interviewer</dd>
              </div>
              <div>
                <dt>Questions answered</dt>
                <dd className="num">{fmt(t.answeredPct, '%')}</dd>
                <dd className="an-kpi-note">average per interview</dd>
              </div>
              <div>
                <dt>Typical length</dt>
                <dd className="num">{minutes(t.medianMinutes)}</dd>
                <dd className="an-kpi-note">median interview</dd>
              </div>
            </dl>
            {t.interviews > 0 && (
              // A line, not a fifth tile: five tiles leave an orphan in both the 4-column and the 2-column (mobile) grid.
              <p className="an-review" data-warn={t.review > 0}>
                <b className="num">{t.review}</b> of {t.interviews} {t.interviews === 1 ? 'interview' : 'interviews'} flagged for a back-check by the interview check
                {t.review > 0 && data.form ? (
                  <>
                    {' · '}
                    <Link to={`/forms/${data.form.id}/responses`}>see why in Responses</Link>
                  </>
                ) : t.review > 0 ? (
                  ' · pick a form, then open its Responses to see why'
                ) : (
                  ''
                )}
              </p>
            )}

            <div className="an-grid">
              <section className="an-card" aria-labelledby="an-days">
                <div className="card-head">
                  <h2 id="an-days">Interviews per day</h2>
                  <span className="muted">Last 30 days</span>
                </div>
                <div className="an-bars" role="img" aria-label={`Interviews per day, last 30 days. Busiest day: ${peak}.`}>
                  {data.days.map((d, i) => (
                    <div key={d.day} className="an-bar-col" title={`${d.interviews} on ${new Date(d.day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}>
                      <span className="an-bar" data-zero={d.interviews === 0} style={{ height: `${(d.interviews / peak) * 100}%` }} />
                      {(i % 7 === 1 || i === 29) && <span className="an-x">{i === 29 ? 'Today' : new Date(d.day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>}
                    </div>
                  ))}
                </div>
              </section>

              <section className="an-card" aria-labelledby="an-cap">
                <div className="card-head">
                  <h2 id="an-cap">How answers were captured</h2>
                </div>
                {capTotal ? (
                  <>
                    <div className="an-stack" role="img" aria-label={`Voice ${data.capture.voice}, from transcript ${data.capture.transcript}, typed ${data.capture.typed}`}>
                      <span style={{ flexGrow: data.capture.voice }} data-k="voice" />
                      <span style={{ flexGrow: data.capture.transcript }} data-k="transcript" />
                      <span style={{ flexGrow: data.capture.typed }} data-k="typed" />
                    </div>
                    <ul className="an-legend">
                      {(
                        [
                          ['voice', 'Respondent’s voice, live', data.capture.voice],
                          ['transcript', 'From the full recording, after', data.capture.transcript],
                          ['typed', 'Typed by the interviewer', data.capture.typed],
                        ] as const
                      ).map(([k, name, n]) => (
                        <li key={k}>
                          <i data-k={k} aria-hidden />
                          <span className="grow">{name}</span>
                          <b className="num">{Math.round((n / capTotal) * 100)}%</b>
                        </li>
                      ))}
                    </ul>
                    <p className="an-note">Every voice answer keeps the respondent’s words and audio as evidence.</p>
                  </>
                ) : (
                  <p className="muted small">No answers yet.</p>
                )}
                <div className="card-head sub">
                  <h2>Languages spoken</h2>
                </div>
                {data.languages.length ? (
                  <ul className="hbars">
                    {data.languages.slice(0, 6).map(({ key, n }) => (
                      <li key={key}>
                        <span className="hb-label" title={langName(key)}>
                          {native(key) ?? langName(key)}
                        </span>
                        <span className="hb-track">
                          <span className="hb-fill" style={{ width: `${(n / data.languages[0].n) * 100}%` }} />
                        </span>
                        <span className="num hb-n">{n}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">No interviews yet.</p>
                )}
              </section>
            </div>

            <section className="an-card" aria-labelledby="an-people">
              <div className="card-head">
                <h2 id="an-people">Interviewers</h2>
                <span className="muted">Who collected what, and how complete it is</span>
              </div>
              {data.interviewers.length ? (
                <div className="an-table-wrap" role="region" aria-label="Interviewers table" tabIndex={0}>
                  <table className="an-table">
                    <thead>
                      <tr>
                        <th>Interviewer</th>
                        <th className="num">Interviews</th>
                        <th className="num">Confirmed</th>
                        <th className="num">Answered</th>
                        <th className="num">Typical length</th>
                        <th>Last</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.interviewers.map((p) => (
                        <tr key={p.name}>
                          <td>
                            <span className="an-who">
                              <span className="person-dot" aria-hidden>
                                {p.name.slice(0, 1).toUpperCase()}
                              </span>
                              {p.name}
                            </span>
                          </td>
                          <td className="num">{p.interviews}</td>
                          <td className="num">{fmt(p.confirmedPct, '%')}</td>
                          <td className="num">
                            <Meter value={p.answeredPct} />
                          </td>
                          <td className="num">{minutes(p.medianMinutes)}</td>
                          <td className="muted">{ago(p.last)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted small">No interviews yet.</p>
              )}
            </section>

            {data.questions ? (
              <>
                <section className="an-card" aria-labelledby="an-q">
                  <div className="card-head">
                    <h2 id="an-q">Question quality</h2>
                    <span className="muted">Hardest first: these are the ones to reword or ask differently</span>
                  </div>
                  <div className="an-table-wrap" role="region" aria-label="Question quality table" tabIndex={0}>
                    <table className="an-table">
                      <thead>
                        <tr>
                          <th>Question</th>
                          <th className="num">Answered</th>
                          <th className="num">Unsure</th>
                          <th className="num">Typed by hand</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...data.questions]
                          .sort((a, b) => (a.answeredPct ?? 101) - (b.answeredPct ?? 101) || (b.unsurePct ?? 0) - (a.unsurePct ?? 0))
                          .map((q) => {
                            const flag = (q.answeredPct !== null && q.answeredPct < 60 && q.required) || (q.unsurePct ?? 0) >= 25
                            return (
                              <tr key={q.id}>
                                <td>
                                  <span className="an-who">
                                    {q.label}
                                    {flag && <span className="an-flag">Worth a look</span>}
                                  </span>
                                </td>
                                <td className="num">
                                  <Meter value={q.answeredPct} />
                                </td>
                                <td className="num" data-warn={(q.unsurePct ?? 0) >= 25}>
                                  {fmt(q.unsurePct, '%')}
                                </td>
                                <td className="num">{fmt(q.typedPct, '%')}</td>
                              </tr>
                            )
                          })}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section aria-labelledby="an-answers" className="an-answers">
                  <div className="section-head">
                    <h2 id="an-answers">What people answered</h2>
                  </div>
                  <ul className="an-answer-grid">
                    {data.questions
                      .filter((q) => q.breakdown || q.numbers)
                      .map((q) => {
                        const total = q.breakdown?.reduce((n, b) => n + b.n, 0) ?? 0
                        return (
                          <li key={q.id} className="an-card an-answer">
                            <h3>{q.label}</h3>
                            {q.breakdown && total > 0 && (
                              <ul className="hbars">
                                {q.breakdown.map((b) => (
                                  <li key={b.code}>
                                    <span className="hb-label" title={b.label}>
                                      {b.label}
                                    </span>
                                    <span className="hb-track">
                                      <span className="hb-fill" style={{ width: `${(b.n / total) * 100}%` }} />
                                    </span>
                                    <span className="num hb-n">{Math.round((b.n / total) * 100)}%</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                            {q.numbers && (
                              <dl className="an-nums">
                                <div>
                                  <dt>Median</dt>
                                  <dd className="num">{q.numbers.median}</dd>
                                </div>
                                <div>
                                  <dt>Range</dt>
                                  <dd className="num">
                                    {q.numbers.min}–{q.numbers.max}
                                  </dd>
                                </div>
                                <div>
                                  <dt>Answers</dt>
                                  <dd className="num">{q.numbers.n}</dd>
                                </div>
                              </dl>
                            )}
                            {((q.breakdown && !total) || q.numbers === null) && <p className="muted small">No answers yet.</p>}
                            <p className="an-n">{q.breakdown ? `${total} answers` : ''}</p>
                          </li>
                        )
                      })}
                  </ul>
                </section>
              </>
            ) : (
              <p className="an-hint">
                <Icon name="list" size={16} /> Pick one form above to see which questions are hard to answer and what people said.
              </p>
            )}
          </>
        )}
      </main>
    </>
  )
}

function Meter({ value }: { value: number | null }) {
  if (value === null) return <>—</>
  return (
    <span className="an-meter">
      <span className="an-meter-track" aria-hidden>
        <span style={{ width: `${value}%` }} />
      </span>
      {value}%
    </span>
  )
}
