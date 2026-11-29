import { useEffect, useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { api } from '../lib/api'
import { signOut, useAuth } from '../lib/auth'
import { langName } from '../lib/languages'
import { Link, navigate } from '../lib/router'
import { tr, type FormSummary } from '../lib/types'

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

// Before the forms API exists (or without accounts), the sample survey is the one form.
async function loadForms(): Promise<FormSummary[]> {
  try {
    return await api.forms()
  } catch (e) {
    if ((e as { status?: number }).status !== 404) throw e
    const f = await api.survey('health_household_v1')
    return [{ id: f.id, title: f.title, language: f.language, questionCount: f.questions.length, responseCount: 0, lastResponseAt: null, updatedAt: '' }]
  }
}

export function Dashboard({ onSettings }: { onSettings: () => void }) {
  useTitle('Your forms')
  const auth = useAuth()
  const [forms, setForms] = useState<FormSummary[] | null>(null)
  const [error, setError] = useState('')

  const reload = () =>
    loadForms()
      .then(setForms)
      .catch((e) => setError(e.message || 'Could not load your forms.'))
  useEffect(() => {
    reload()
  }, [])

  const user = auth.status === 'in' ? auth.user : null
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

  return (
    <>
      <Header
        actions={
          <>
            <button className="icon-btn" onClick={onSettings} aria-label="Settings">
              <Icon name="gear" />
            </button>
            {user && user.id !== 'guest' && (
              <div className="menu">
                <button className="avatar" popoverTarget="account-menu" aria-label={`Account: ${user.username}`}>
                  {user.username.slice(0, 1).toUpperCase()}
                </button>
                <div id="account-menu" popover="auto" className="menu-pop menu-pop-right">
                  <p className="menu-who">{user.username}</p>
                  <button onClick={() => signOut().then(() => navigate('/login', { replace: true }))}>Log out</button>
                </div>
              </div>
            )}
          </>
        }
      />
      <main className="page">
        <div className="page-head">
          <div>
            <h1>Your forms</h1>
            <p className="page-sub">Pick a form and start talking. Answers fill in as the respondent speaks.</p>
          </div>
          <Link to="/forms/new" className="btn btn-primary">
            <Icon name="plus" size={18} />
            New form
          </Link>
        </div>

        {error && (
          <p className="banner" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </p>
        )}

        {!forms && !error && (
          <div className="form-grid" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="form-card skeleton" />
            ))}
          </div>
        )}

        {forms?.length === 0 && (
          <div className="empty">
            <h2>No forms yet</h2>
            <p>Build one like you would in Google Forms, or describe it out loud and let the app draft it.</p>
            <Link to="/forms/new" className="btn btn-primary">
              <Icon name="plus" size={18} />
              New form
            </Link>
          </div>
        )}

        {forms && forms.length > 0 && (
          <ul className="form-grid">
            {forms.map((f) => {
              const title = tr(f.title, f.language)
              return (
                <li key={f.id} className="form-card">
                  <div className="form-card-top">
                    <Link to={`/forms/${f.id}/responses`} className="form-card-title">
                      {title}
                    </Link>
                    <div className="menu">
                      <button className="icon-btn" popoverTarget={`m-${f.id}`} aria-label={`More actions for ${title}`}>
                        <Icon name="more" />
                      </button>
                      <div id={`m-${f.id}`} popover="auto" className="menu-pop menu-pop-right">
                        <Link to={`/forms/${f.id}/edit`}>
                          <Icon name="pencil" size={18} /> Edit
                        </Link>
                        <button onClick={() => duplicate(f)}>
                          <Icon name="copy" size={18} /> Duplicate
                        </button>
                        <a href={api.exportUrl(f.id, 'csv')} download>
                          <Icon name="download" size={18} /> Download CSV
                        </a>
                        <a href={api.exportUrl(f.id, 'zip')} download>
                          <Icon name="download" size={18} /> Download CSV + recordings
                        </a>
                        <button className="danger" onClick={() => remove(f)}>
                          <Icon name="trash" size={18} /> Delete
                        </button>
                      </div>
                    </div>
                  </div>
                  <p className="form-card-meta">
                    {f.questionCount} questions · {langName(f.language)}
                  </p>
                  <Link to={`/forms/${f.id}/responses`} className="form-card-stat">
                    <span className="num">{f.responseCount}</span>
                    <span>
                      response{f.responseCount === 1 ? '' : 's'}
                      <br />
                      <span className="muted">{f.lastResponseAt ? `Last ${ago(f.lastResponseAt)}` : 'None yet'}</span>
                    </span>
                  </Link>
                  <div className="form-card-actions">
                    <Link to={`/forms/${f.id}/start`} className="btn btn-primary btn-sm">
                      <Icon name="mic" size={16} />
                      Start interview
                    </Link>
                    <Link to={`/forms/${f.id}/edit`} className="btn btn-quiet btn-sm">
                      Edit
                    </Link>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <p className="page-foot">
          <Link to="/demo" className="link">
            Watch a demo interview
          </Link>
        </p>
      </main>
    </>
  )
}
