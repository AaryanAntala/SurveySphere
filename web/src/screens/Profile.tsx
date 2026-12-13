import { useEffect, useState, type FormEvent } from 'react'
import { Choice } from '../components/Choice'
import { Header, initial, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { ThemeSwitch } from '../components/Sheets'
import { api, type ApiErr } from '../lib/api'
import { signedIn, signOut, useAuth } from '../lib/auth'
import { LANGUAGES, langName } from '../lib/languages'
import { Link, navigate } from '../lib/router'
import type { Prefs, User } from '../lib/types'
import { ago } from './Dashboard'

// The logged-in user's own page, opened from the avatar menu: who they are, the defaults the Start screen
// pre-fills (saved on the account), a small look at their own interviews, and password + log out.

type Status = { ok: boolean; text: string } | null
type Work = {
  totals: { interviews: number; thisWeek: number }
  languages: { key: string; n: number }[]
  last: { id: string; formId: string; form: string; at: string } | null
}

const date = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
const sorted = [...LANGUAGES].sort((x, y) => x.name.localeCompare(y.name))

export function Profile() {
  useTitle('Profile')
  const auth = useAuth()
  if (auth.status !== 'in') return null // the route waits for the login
  const user = auth.user
  const demo = !!user.demo
  return (
    <>
      <Header backTo="/" title="Profile" />
      <main className="page pf">
        <aside className="pf-aside">
          <div className="pf-id">
            <span className="pf-avatar" aria-hidden>
              {initial(user)}
            </span>
            <div className="pf-who">
              <h1>{user.prefs?.displayName || user.username}</h1>
              <p>@{user.username}</p>
              {user.createdAt && <p className="muted">Member since {date(user.createdAt)}</p>}
              {demo && <span className="pf-badge">Shared demo account</span>}
            </div>
          </div>
          <YourWork />
        </aside>

        <div className="pf-main">
          <Defaults user={user} />

          <section id="profile-appearance" className="pf-section" aria-labelledby="pf-appearance-h">
            <h2 id="pf-appearance-h">Appearance</h2>
            <div className="pf-card pf-row">
              <p>
                <b>Theme</b>
                <span className="muted">System follows this device’s light or dark setting. Kept in this browser, not on your account.</span>
              </p>
              <ThemeSwitch />
            </div>
          </section>

          <Security user={user} />
        </div>
      </main>
    </>
  )
}

/** Small and personal, from the same request as the Analytics page. */
function YourWork() {
  const [work, setWork] = useState<Work | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    api.analytics().then(setWork, () => setFailed(true))
  }, [])
  const t = work?.totals
  return (
    <section className="pf-section" aria-labelledby="pf-work-h">
      <div className="pf-head">
        <h2 id="pf-work-h">Your work</h2>
        {!!t?.interviews && (
          <Link to="/analytics" className="link">
            Analytics
          </Link>
        )}
      </div>
      {failed ? (
        <p className="muted">Couldn’t load your interviews. Reload the page to try again.</p>
      ) : !work || !t ? (
        <div className="pf-skeleton" aria-busy="true" aria-label="Loading your interviews" />
      ) : t.interviews === 0 ? (
        <div className="panel pf-empty">
          <p>No interviews yet. Your count, languages and latest interview show up here after the first one.</p>
          <Link to="/" className="btn btn-sm pf-btn-light">
            Open your forms
          </Link>
        </div>
      ) : (
        <div className="panel">
          <dl className="panel-row pf-stats">
            <div>
              <dt>Interviews</dt>
              <dd className="num">{t.interviews}</dd>
            </div>
            <div>
              <dt>This week</dt>
              <dd className="num">{t.thisWeek}</dd>
            </div>
          </dl>
          <div className="panel-row">
            <span className="grow">
              <span className="k">Languages you’ve interviewed in</span>
              <ul className="pf-langs">
                {work.languages.map((l) => (
                  <li key={l.key}>
                    {langName(l.key)} <span className="num">{l.n}</span>
                  </li>
                ))}
              </ul>
            </span>
          </div>
          {work.last && (
            <Link to={`/forms/${work.last.formId}/responses/${work.last.id}`} className="panel-row pf-last">
              <span className="grow">
                <span className="k">Last interview · {ago(work.last.at)}</span>
                <span className="v">{work.last.form}</span>
              </span>
              <Icon name="chevron" />
            </Link>
          )}
        </div>
      )}
    </section>
  )
}

function Defaults({ user }: { user: User }) {
  const p = user.prefs ?? {}
  const demo = !!user.demo
  // Before anything is saved, show what the Start screen uses today, so saving holds no surprise.
  const [name, setName] = useState(p.displayName ?? user.username)
  const [language, setLanguage] = useState(p.language ?? '')
  const [ask, setAsk] = useState<NonNullable<Prefs['ask']>>(p.ask ?? (localStorage.getItem('sb.ask') === 'app' ? 'app' : 'me'))
  const [fill, setFill] = useState<NonNullable<Prefs['fill']>>(p.fill ?? (localStorage.getItem('sb.fill') === 'after' ? 'after' : 'live'))
  const [nameError, setNameError] = useState('')
  const [status, setStatus] = useState<Status>(null)
  const [busy, setBusy] = useState(false)
  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setStatus(null)
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!demo && !name.trim()) {
      setNameError('Enter the name to show on your interviews.')
      setStatus({ ok: false, text: 'Not saved: your display name is empty.' })
      document.getElementById('pf-name')?.focus()
      return
    }
    setBusy(true)
    try {
      // The demo account's name is locked; an unset language stays unset (the Start screen then uses the form's).
      const u = await api.updateMe({ ...(demo ? {} : { displayName: name.trim() }), ...(language ? { language } : {}), ask, fill })
      signedIn(u)
      setName(u.prefs?.displayName ?? u.username)
      setStatus({ ok: true, text: 'Saved. Your next interview starts with these.' })
    } catch (err) {
      const { code, message } = err as ApiErr
      if (code === 'bad_display_name') setNameError(message)
      setStatus({ ok: false, text: `Not saved: ${message || 'something went wrong. Try again.'}` })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="pf-section" aria-labelledby="pf-defaults-h">
      <h2 id="pf-defaults-h">Interviewer defaults</h2>
      <p className="pf-sub">The Start interview screen opens with these. You can still change them for any one interview.</p>
      <form className="pf-card" onSubmit={save} noValidate>
        <div className="field-label">
          <label htmlFor="pf-name">Display name</label>
          <input
            id="pf-name"
            className="input"
            value={name}
            maxLength={60}
            autoComplete="name"
            disabled={demo}
            aria-invalid={!!nameError || undefined}
            aria-describedby={nameError ? 'pf-name-hint pf-name-err' : 'pf-name-hint'}
            onChange={(e) => {
              setName(e.target.value)
              setNameError('')
              setStatus(null)
            }}
          />
          <span className="hint" id="pf-name-hint">
            {demo ? 'The shared demo account’s name can’t be changed, because many people use it at once.' : 'Filled in as the Interviewer on each interview you start.'}
          </span>
          {nameError && (
            <span className="form-error" id="pf-name-err">
              {nameError}
            </span>
          )}
        </div>

        <div className="field-label">
          <label htmlFor="pf-lang">Respondent’s language</label>
          <span className="pf-select">
            <select id="pf-lang" value={language} onChange={(e) => edit(setLanguage)(e.target.value)} aria-describedby="pf-lang-hint">
              {!p.language && <option value="">Not set</option>}
              {sorted.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
            <Icon name="down" size={16} />
          </span>
          <span className="hint" id="pf-lang-hint">
            {p.language || language ? 'Picked for you when you start an interview.' : 'Not set: an interview starts in the last language you picked, else the form’s own.'}
          </span>
        </div>

        <Choice
          legend="Who asks the questions?"
          name="pf-ask"
          value={ask}
          onChange={edit(setAsk)}
          options={[
            ['me', 'I ask', 'You ask; the app listens to both of you'],
            ['app', 'The app asks', 'Reads each question aloud in the respondent’s language'],
          ]}
        />
        <Choice
          legend="When does the form fill?"
          name="pf-fill"
          value={fill}
          onChange={edit(setFill)}
          options={[
            ['live', 'Live', 'Answers appear as they’re spoken'],
            ['after', 'After the interview', 'Just record; the whole conversation fills the form at the end'],
          ]}
        />

        <div className="pf-actions">
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save defaults'}
          </button>
          <StatusLine status={status} />
        </div>
      </form>
    </section>
  )
}

type PwField = 'current' | 'next' | 'confirm'

function Security({ user }: { user: User }) {
  const demo = !!user.demo
  const [values, setValues] = useState<Record<PwField, string>>({ current: '', next: '', confirm: '' })
  const [errors, setErrors] = useState<Partial<Record<PwField, string>>>({})
  const [show, setShow] = useState(false)
  const [status, setStatus] = useState<Status>(null)
  const [busy, setBusy] = useState(false)

  const fail = (errs: Partial<Record<PwField, string>>, message?: string) => {
    setErrors(errs)
    const first = (['current', 'next', 'confirm'] as const).find((k) => errs[k])
    setStatus({ ok: false, text: first ? 'Password not changed: check the highlighted field.' : `Password not changed: ${message || 'something went wrong. Try again.'}` })
    if (first) document.getElementById(`pf-${first}`)?.focus()
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const { current, next, confirm } = values
    const errs: Partial<Record<PwField, string>> = {}
    if (!current) errs.current = 'Enter your current password.'
    if (next.length < 6) errs.next = 'Use at least 6 characters.'
    else if (next.length > 200) errs.next = 'Use at most 200 characters.'
    else if (confirm !== next) errs.confirm = 'This doesn’t match the new password.'
    if (Object.keys(errs).length) return fail(errs)
    setBusy(true)
    try {
      await api.changePassword(current, next)
      setValues({ current: '', next: '', confirm: '' })
      setErrors({})
      setStatus({ ok: true, text: 'Password changed. Other devices were logged out; this one stays logged in.' })
    } catch (err) {
      const { code, message } = err as ApiErr
      fail(code === 'wrong_password' ? { current: 'That isn’t your current password.' } : code === 'bad_password' ? { next: message } : {}, message)
    } finally {
      setBusy(false)
    }
  }

  const field = (key: PwField, label: string, autoComplete: string, hint?: string) => (
    <div className="field-label">
      <label htmlFor={`pf-${key}`}>{label}</label>
      <input
        id={`pf-${key}`}
        className="input"
        type={show ? 'text' : 'password'}
        autoComplete={autoComplete}
        value={values[key]}
        aria-invalid={!!errors[key] || undefined}
        aria-describedby={[hint && `pf-${key}-hint`, errors[key] && `pf-${key}-err`].filter(Boolean).join(' ') || undefined}
        onChange={(e) => {
          setValues((v) => ({ ...v, [key]: e.target.value }))
          setErrors((x) => ({ ...x, [key]: undefined }))
          setStatus(null)
        }}
      />
      {hint && (
        <span className="hint" id={`pf-${key}-hint`}>
          {hint}
        </span>
      )}
      {errors[key] && (
        <span className="form-error" id={`pf-${key}-err`}>
          {errors[key]}
        </span>
      )}
    </div>
  )

  return (
    <section className="pf-section" aria-labelledby="pf-security-h">
      <h2 id="pf-security-h">Security</h2>
      <form className="pf-card" onSubmit={submit} noValidate aria-labelledby="pf-pw-h">
        <h3 id="pf-pw-h">Change password</h3>
        {demo && (
          <p className="pf-locked">
            <Icon name="info" size={16} />
            The shared demo account’s password can’t be changed, because many people use it at once. Create your own account to set one.
          </p>
        )}
        {/* Lets password managers save the new password against this account. */}
        <input type="text" autoComplete="username" value={user.username} readOnly hidden />
        <fieldset className="pf-fields" disabled={demo}>
          {field('current', 'Current password', 'current-password')}
          {field('next', 'New password', 'new-password', 'At least 6 characters')}
          {field('confirm', 'Confirm new password', 'new-password')}
          <label className="pf-check">
            <input type="checkbox" className="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
            Show passwords
          </label>
          <div className="pf-actions">
            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Changing…' : 'Change password'}
            </button>
            <StatusLine status={status} />
          </div>
        </fieldset>
      </form>

      <div className="pf-card pf-row">
        <p>
          <b>Log out</b>
          <span className="muted">Ends your session on this device.</span>
        </p>
        <button className="btn pf-btn-light" onClick={() => signOut().then(() => navigate('/login', { replace: true }))}>
          <Icon name="logout" size={18} />
          Log out
        </button>
      </div>
    </section>
  )
}

/** Always in the page, so screen readers announce what appears in it. */
function StatusLine({ status }: { status: Status }) {
  return (
    <p role="status" className="pf-status" data-ok={status ? status.ok : undefined}>
      {status && <Icon name={status.ok ? 'check' : 'alert'} size={18} />}
      {status?.text}
    </p>
  )
}
