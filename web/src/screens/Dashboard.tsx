import { useEffect, useMemo, useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { Menu } from '../components/Menu'
import { api } from '../lib/api'
import { signOut, useAuth } from '../lib/auth'
import { langName } from '../lib/languages'
import { Link, navigate } from '../lib/router'
import { tr, type FormSummary, type ResponseSummary } from '../lib/types'

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
export function ago(iso: string | null): string {
  if (!iso) return 'No responses yet'
  const s = (new Date(iso).getTime() - Date.now()) / 1000
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [[60, 'second'], [60, 'minute'], [24, 'hour'], [7, 'day'], [4.35, 'week'], [12, 'month']]
  let v = s
  for (const [n, unit] of steps) {
    if (Math.abs(v) < n) return rtf.format(Math.round(v), unit)
    v /= n
  }
  return rtf.format(Math.round(v), 'year')
}

type Row = ResponseSummary & { formId: string; formTitle: string }
type Data = { forms: FormSummary[]; responses: Row[] }

// Forms, then every form's responses in parallel. Before the forms API exists, the sample survey is the one form.
async function loadAll(): Promise<Data> {
  let forms: FormSummary[]
  try {
    forms = await api.forms()
  } catch (e) {
    if ((e as { status?: number }).status !== 404) throw e
    const f = await api.survey('health_household_v1')
    return { forms: [{ id: f.id, title: f.title, language: f.language, questionCount: f.questions.length, responseCount: 0, lastResponseAt: null, updatedAt: '' }], responses: [] }
  }
  const lists = await Promise.all(forms.map((f) => api.responses(f.id).catch(() => [] as ResponseSummary[])))
  const responses = lists.flatMap((l, i) => l.map((r) => ({ ...r, formId: forms[i].id, formTitle: tr(forms[i].title, forms[i].language) })))
  responses.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { forms, responses }
}

const DAY = 86_400_000
const dayKey = (d: Date) => d.toISOString().slice(0, 10)
const greeting = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}
const pct = (n: number) => `${Math.round(n * 100)}%`

function useStats(rs: Row[]) {
  return useMemo(() => {
    const now = Date.now()
    const inLast = (days: number, offset = 0) => rs.filter((r) => {
      const t = new Date(r.createdAt).getTime()
      return t > now - (days + offset) * DAY && t <= now - offset * DAY
    }).length
    const days = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(now - (13 - i) * DAY)
      const key = dayKey(d)
      return { key, d, n: rs.filter((r) => r.createdAt.slice(0, 10) === key).length }
    })
    const count = (pick: (r: Row) => string | undefined) => {
      const m = new Map<string, number>()
      for (const r of rs) {
        const k = pick(r)
        if (k) m.set(k, (m.get(k) ?? 0) + 1)
      }
      return [...m].sort((a, b) => b[1] - a[1])
    }
    const done = rs.filter((r) => r.status === 'confirmed').length
    const coverage = rs.length ? rs.reduce((s, r) => s + (r.total ? r.answered / r.total : 0), 0) / rs.length : 0
    return {
      total: rs.length,
      week: inLast(7),
      lastWeek: inLast(7, 7),
      done,
      completion: rs.length ? done / rs.length : 0,
      coverage,
      days,
      languages: count((r) => r.language),
      interviewers: count((r) => r.interviewer),
    }
  }, [rs])
}

export function Dashboard({ onSettings }: { onSettings: () => void }) {
  useTitle('Home')
  const auth = useAuth()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const reload = () => loadAll().then(setData, (e) => setError(e.message || 'Could not load your forms.'))
  useEffect(() => {
    reload()
  }, [])
  const user = auth.status === 'in' && auth.user.id !== 'guest' ? auth.user : null
  const stats = useStats(data?.responses ?? [])

  const remove = async (f: FormSummary) => {
    const n = f.responseCount
    if (!confirm(`Delete “${tr(f.title, f.language)}”${n ? ` and its ${n} response${n === 1 ? '' : 's'}, with their recordings` : ''}? This can’t be undone.`)) return
    await api.deleteForm(f.id).catch((e) => alert(e.message))
    reload()
  }
  const duplicate = async (f: FormSummary) => {
    const copy = await api.duplicateForm(f.id).catch((e) => (alert(e.message), null))
    if (copy) navigate(`/forms/${copy.id}/edit`)
  }

  const hasData = (data?.responses.length ?? 0) > 0
  const peak = Math.max(1, ...stats.days.map((d) => d.n))
  const trend = stats.week - stats.lastWeek

  return (
    <>
      <Header
        actions={
          <>
            <button className="icon-btn" onClick={onSettings} aria-label="Settings">
              <Icon name="gear" />
            </button>
            {user && (
              <Menu
                label="Account"
                trigger={({ open, toggle, id }) => (
                  <button className="avatar" onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={`Account: ${user.username}`}>
                    {user.username.slice(0, 1).toUpperCase()}
                  </button>
                )}
              >
                <p className="menu-who">
                  Signed in as <b>{user.username}</b>
                </p>
                <button role="menuitem" onClick={() => signOut().then(() => navigate('/login', { replace: true }))}>
                  <Icon name="logout" size={18} /> Log out
                </button>
              </Menu>
            )}
          </>
        }
      />
      <main className="page dash">
        <section className="dash-hero">
          <div>
            <h1 className="display">
              {greeting()}
              {user ? `, ${user.username}` : ''}.
            </h1>
            <p className="page-sub">
              {hasData
                ? `${stats.week} interview${stats.week === 1 ? '' : 's'} this week across ${data!.forms.length} form${data!.forms.length === 1 ? '' : 's'}.`
                : 'Build a form, start talking, and the answers fill themselves.'}
            </p>
          </div>
          <div className="dash-hero-actions">
            <Link to="/demo" className="btn btn-quiet">
              <Icon name="play" size={14} />
              Watch demo
            </Link>
            <Link to="/forms/new" className="btn btn-primary">
              <Icon name="plus" size={18} />
              New form
            </Link>
          </div>
        </section>

        {error && (
          <p className="banner" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </p>
        )}
        {!data && !error && <div className="dash-skeleton" aria-busy="true" />}

        {data && (
          <>
            <dl className="kpis" aria-label="Summary">
              <div>
                <dt>Interviews</dt>
                <dd className="num">{stats.total}</dd>
                <p>all time</p>
              </div>
              <div>
                <dt>This week</dt>
                <dd className="num">{stats.week}</dd>
                <p data-trend={trend > 0 ? 'up' : trend < 0 ? 'down' : 'flat'}>
                  {trend === 0 ? 'same as last week' : `${trend > 0 ? '+' : '−'}${Math.abs(trend)} vs last week`}
                </p>
              </div>
              <div>
                <dt>Completed</dt>
                <dd className="num">{hasData ? pct(stats.completion) : '—'}</dd>
                <p>
                  {stats.done} of {stats.total} confirmed
                </p>
              </div>
              <div>
                <dt>Questions answered</dt>
                <dd className="num">{hasData ? pct(stats.coverage) : '—'}</dd>
                <p>average per interview</p>
              </div>
            </dl>

            <div className="dash-grid">
              <section className="panel-card chart-card" aria-labelledby="ch-days">
                <div className="card-head">
                  <h2 id="ch-days">Interviews per day</h2>
                  <span className="muted">Last 14 days</span>
                </div>
                <div className="bars" role="img" aria-label={`Interviews per day: ${stats.days.map((d) => `${d.d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ${d.n}`).join(', ')}`}>
                  {stats.days.map((d, i) => (
                    <div key={d.key} className="bar-col" data-today={i === 13}>
                      <span className="bar-tip" role="presentation">
                        <b>{d.n}</b> {d.d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                      </span>
                      <span className="bar" style={{ height: `${(d.n / peak) * 100}%` }} data-zero={d.n === 0} />
                      <span className="bar-x">{i % 2 === 1 || i === 13 ? (i === 13 ? 'Today' : d.d.getDate()) : ''}</span>
                    </div>
                  ))}
                </div>
                {!hasData && <p className="chart-empty">Your interviews will show up here.</p>}
              </section>

              <section className="panel-card" aria-labelledby="ch-lang">
                <div className="card-head">
                  <h2 id="ch-lang">Languages spoken</h2>
                </div>
                {stats.languages.length ? (
                  <ul className="hbars">
                    {stats.languages.slice(0, 5).map(([code, n]) => (
                      <li key={code}>
                        <span className="hb-label">{langName(code)}</span>
                        <span className="hb-track">
                          <span className="hb-fill" style={{ width: `${(n / stats.languages[0][1]) * 100}%` }} />
                        </span>
                        <span className="num hb-n">{n}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">No interviews yet. Respondents can answer in 100+ languages.</p>
                )}
                {stats.interviewers.length > 0 && (
                  <>
                    <div className="card-head sub">
                      <h2>Interviewers</h2>
                    </div>
                    <ul className="people">
                      {stats.interviewers.slice(0, 4).map(([name, n]) => (
                        <li key={name}>
                          <span className="person-dot" aria-hidden>
                            {name.slice(0, 1).toUpperCase()}
                          </span>
                          <span className="grow">{name}</span>
                          <span className="num muted">{n}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            </div>

            <section className="dash-section" aria-labelledby="forms-h">
              <div className="section-head">
                <h2 id="forms-h">Forms</h2>
                <Link to="/forms/new" className="link small">
                  New form
                </Link>
              </div>
              {data.forms.length === 0 ? (
                <div className="empty">
                  <h2>No forms yet</h2>
                  <p>Build one like you would in Google Forms, or describe it out loud and let the app draft it.</p>
                  <Link to="/forms/new" className="btn btn-primary">
                    <Icon name="plus" size={18} />
                    New form
                  </Link>
                </div>
              ) : (
                <ul className="form-rows">
                  {data.forms.map((f) => {
                    const title = tr(f.title, f.language)
                    const mine = data.responses.filter((r) => r.formId === f.id)
                    const confirmed = mine.filter((r) => r.status === 'confirmed').length
                    return (
                      <li key={f.id} className="form-row">
                        <Link to={`/forms/${f.id}/responses`} className="fr-main">
                          <span className="fr-title">{title}</span>
                          <span className="fr-meta">
                            {f.questionCount} questions · {langName(f.language)} · {f.lastResponseAt ? `last ${ago(f.lastResponseAt)}` : 'no responses yet'}
                          </span>
                        </Link>
                        <Link to={`/forms/${f.id}/responses`} className="fr-count" aria-label={`${f.responseCount} responses`}>
                          <span className="num">{f.responseCount}</span>
                          <span>{confirmed ? `${confirmed} confirmed` : 'responses'}</span>
                        </Link>
                        <div className="fr-actions">
                          <Link to={`/forms/${f.id}/start`} className="btn btn-primary btn-sm">
                            <Icon name="mic" size={16} />
                            Interview
                          </Link>
                          <Link to={`/forms/${f.id}/edit`} className="btn btn-quiet btn-sm hide-sm">
                            Edit
                          </Link>
                          <Menu
                            label={`Actions for ${title}`}
                            trigger={({ open, toggle, id }) => (
                              <button className="icon-btn" onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={`More actions for ${title}`}>
                                <Icon name="more" />
                              </button>
                            )}
                          >
                            <Link to={`/forms/${f.id}/edit`} role="menuitem">
                              <Icon name="pencil" size={18} /> Edit
                            </Link>
                            <button role="menuitem" onClick={() => duplicate(f)}>
                              <Icon name="copy" size={18} /> Duplicate
                            </button>
                            <a role="menuitem" href={api.exportUrl(f.id, 'csv')} download>
                              <Icon name="download" size={18} /> Download CSV
                            </a>
                            <a role="menuitem" href={api.exportUrl(f.id, 'zip')} download>
                              <Icon name="download" size={18} /> CSV + recordings (ZIP)
                            </a>
                            <hr />
                            <button role="menuitem" className="danger" onClick={() => remove(f)}>
                              <Icon name="trash" size={18} /> Delete form
                            </button>
                          </Menu>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            {hasData && (
              <section className="dash-section" aria-labelledby="recent-h">
                <div className="section-head">
                  <h2 id="recent-h">Recent interviews</h2>
                </div>
                <ul className="recent">
                  {data.responses.slice(0, 6).map((r) => (
                    <li key={r.id}>
                      <Link to={`/forms/${r.formId}/responses/${r.id}`}>
                        <span className="person-dot" aria-hidden>
                          {(r.respondent ?? '?').slice(0, 1).toUpperCase()}
                        </span>
                        <span className="grow">
                          <b>{r.respondent || 'Unnamed respondent'}</b>
                          <span className="muted">
                            {r.formTitle} · {langName(r.language)}
                            {r.interviewer ? ` · by ${r.interviewer}` : ''}
                          </span>
                        </span>
                        <span className="rc-cover num">
                          {r.answered}/{r.total}
                        </span>
                        <span className="status-pill" data-status={r.status}>
                          {r.status === 'confirmed' ? 'Confirmed' : r.status === 'review' ? 'In review' : 'In progress'}
                        </span>
                        <span className="muted rc-when">{ago(r.createdAt)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
    </>
  )
}
