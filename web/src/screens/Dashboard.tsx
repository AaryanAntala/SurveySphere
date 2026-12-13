import { useEffect, useMemo, useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { Menu } from '../components/Menu'
import { Sheet } from '../components/Sheets'
import { Templates } from '../components/Templates'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { langName } from '../lib/languages'
import { Link, navigate } from '../lib/router'
import { tr, type FormSummary, type ResponseSummary } from '../lib/types'

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
export function ago(iso: string | null): string {
  if (!iso) return 'No responses yet'
  const s = (new Date(iso).getTime() - Date.now()) / 1000
  if (s > -5) return 'just now' // the server's clock can run a little ahead: never "in 1 second"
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
const greeting = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

function useStats(rs: Row[]) {
  return useMemo(() => {
    const now = Date.now()
    const inLast = (days: number, offset = 0) => rs.filter((r) => {
      const t = new Date(r.createdAt).getTime()
      return t > now - (days + offset) * DAY && t <= now - offset * DAY
    }).length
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
      languages: count((r) => r.language),
    }
  }, [rs])
}

export function Dashboard() {
  useTitle('Home')
  const auth = useAuth()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [picking, setPicking] = useState(false)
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
  // The share link: anyone who opens it gives their own interview on this form, saved here.
  const share = async (f: FormSummary) => {
    const r = await api.shareForm(f.id).catch((e) => (alert(e.message), null))
    if (!r) return
    const url = `${location.origin}/s/${r.token}`
    const title = tr(f.title, f.language)
    if (navigator.share) return navigator.share({ title, text: `Answer “${title}” by voice:`, url }).catch(() => {})
    await navigator.clipboard?.writeText(url).catch(() => {})
    prompt('Link copied. Anyone with it can give an interview on this form:', url)
  }
  // One click on desktop: copy the share link. ClipboardItem with a promise keeps Safari's click permission across the request.
  const [copied, setCopied] = useState<string | null>(null)
  const copyLink = async (f: FormSummary) => {
    const url = api.shareForm(f.id).then((r) => `${location.origin}/s/${r.token}`)
    try {
      if (typeof ClipboardItem !== 'undefined') await navigator.clipboard.write([new ClipboardItem({ 'text/plain': url.then((u) => new Blob([u], { type: 'text/plain' })) })])
      else await navigator.clipboard.writeText(await url)
      setCopied(f.id)
      setTimeout(() => setCopied((c) => (c === f.id ? null : c)), 2000)
    } catch {
      const u = await url.catch((e) => (alert(e.message), null))
      if (u) prompt('Copy this link. Anyone with it can give an interview on this form:', u)
    }
  }
  const duplicate = async (f: FormSummary) => {
    const copy = await api.duplicateForm(f.id).catch((e) => (alert(e.message), null))
    if (copy) navigate(`/forms/${copy.id}/edit`)
  }

  const hasData = (data?.responses.length ?? 0) > 0

  return (
    <>
      <Header />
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
                : data?.forms.length
                  ? 'Tap Interview on a form to start talking. The answers fill in as you speak.'
                  : 'Build a form, start talking, and the answers fill themselves.'}
            </p>
          </div>
          <div className="dash-hero-actions">
            <button className="btn btn-quiet" onClick={() => setPicking(true)}>
              <Icon name="copy" size={16} />
              Templates
            </button>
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
            <div className="dash-layout dash-layout-full">
            <section className="dash-section dash-forms" aria-labelledby="forms-h">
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
                          <Link to={`/forms/${f.id}/start`} className="btn btn-primary btn-sm" aria-label={`Interview: ${title}`}>
                            <Icon name="mic" size={16} />
                            Interview
                          </Link>
                          <button className="btn btn-quiet btn-sm fr-share fr-icon" onClick={() => copyLink(f)} aria-label={copied === f.id ? 'Link copied' : `Copy share link for ${title}`} title="Copy share link">
                            <Icon name={copied === f.id ? 'check' : 'copy'} size={16} />
                            <span className="fr-label" aria-live="polite">{copied === f.id ? 'Copied' : 'Share'}</span>
                          </button>
                          <Link to={`/forms/${f.id}/edit`} className="btn btn-quiet btn-sm fr-icon" aria-label={`Edit ${title}`} title="Edit form">
                            <Icon name="pencil" size={16} />
                            <span className="fr-label">Edit</span>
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
                            <button role="menuitem" onClick={() => share(f)}>
                              <Icon name="globe" size={18} /> Share interview link
                            </button>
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

            </div>
          </>
        )}
      </main>
      {picking && (
        <Sheet title="Start from a template" onClose={() => setPicking(false)} wide>
          <Templates bare />
        </Sheet>
      )}
    </>
  )
}
