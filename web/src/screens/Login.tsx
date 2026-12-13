import { lazy, Suspense, useState, type FormEvent } from 'react'
import { Logo, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { ThemeSwitch } from '../components/Sheets'
import { api, type ApiErr } from '../lib/api'
import { signedIn } from '../lib/auth'
import { Link, navigate } from '../lib/router'
import '../styles/landing.css'

// The shared demo login (its starting forms are locked on the server: DEMO_USERNAME).
const DEMO = { username: 'Aaryan', password: 'demo123' }

// The story and its animation load in their own chunk after the form: the login works before they arrive.
const Story = lazy(() => import('./Landing'))

// The problem and our answer, in as few words as an interviewer reads at a glance.
const COMPARE = [
  ['Translated on the spot', 'Asked and saved in their language'],
  ['Typed answers, easy to fake', 'Every answer keeps its audio as proof'],
  ['One home at a time', 'One link, many respondents'],
] as const

export function Login({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup'
  useTitle(signup ? 'Create account' : 'Log in')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const next = new URLSearchParams(location.search).get('next') || '/'

  const submit = (e: FormEvent) => {
    e.preventDefault()
    go(signup ? 'signup' : 'login', username, password)
  }
  const go = async (how: 'login' | 'signup', name: string, pass: string) => {
    setError('')
    setBusy(true)
    try {
      const user = await (how === 'signup' ? api.signup : api.login)(name.trim().toLowerCase(), pass)
      signedIn(user)
      navigate(next.startsWith('/') ? next : '/', { replace: true })
    } catch (err) {
      const { code } = err as ApiErr
      setError(
        code === 'username_taken'
          ? 'That username is taken. Try another, or log in.'
          : code === 'bad_login'
            ? 'Wrong username or password.'
            : (err as Error).message || 'Something went wrong. Try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="lp">
      <section className="lp-main">
        <header className="lp-bar">
          <span className="lp-brand">
            <Logo size={32} />
            SurveySphere
          </span>
          <nav className="lp-nav" aria-label="Without an account">
            <Link to="/demo">Watch a demo</Link>
            <Link to="/about">About</Link>
          </nav>
        </header>

        <div className="lp-hero">
          <div className="lp-copy">
            <h1 className="lp-title">
              Talk to the respondent.
              <br />
              The form fills itself.
            </h1>
            <p className="lp-lede">A voice-first survey app for field interviews, in any Indian language.</p>
            <Link to="/demo" className="btn btn-quiet lp-demo">
              <Icon name="play" size={16} />
              Watch a 2-minute demo
            </Link>
          </div>
          <div className="lp-stage">
            <Suspense fallback={null}>
              <Story />
            </Suspense>
          </div>
        </div>

        <table className="lp-compare">
          <caption className="lp-sr">The problem with field surveys today, and how SurveySphere solves it</caption>
          <thead>
            <tr>
              <th scope="col">The problem</th>
              <th scope="col">Our solution</th>
            </tr>
          </thead>
          <tbody>
            {COMPARE.map(([was, now]) => (
              <tr key={was}>
                <td>{was}</td>
                <td>
                  <Icon name="check" size={18} />
                  {now}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <aside className="lp-side">
        <form className="lp-form" onSubmit={submit} aria-labelledby="auth-title">
          <h2 id="auth-title">{signup ? 'Create your account' : 'Welcome back'}</h2>
          <p className="lp-form-sub">{signup ? 'Make forms, run interviews, share links.' : 'Log in to run interviews and review answers.'}</p>
          <label className="field-label">
            Username
            <input
              className="input"
              autoComplete="username"
              autoCapitalize="none"
              required
              minLength={3}
              maxLength={32}
              pattern="[A-Za-z0-9_.\-]+"
              title="Letters, numbers, dot, dash or underscore"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoFocus
            />
          </label>
          <label className="field-label">
            Password
            <input
              className="input"
              type="password"
              autoComplete={signup ? 'new-password' : 'current-password'}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {signup && <span className="hint">At least 6 characters</span>}
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Please wait…' : signup ? 'Create account' : 'Log in'}
          </button>
          <div className="lp-or" aria-hidden="true">
            or
          </div>
          <button type="button" className="btn btn-quiet btn-block lp-demo-login" disabled={busy} onClick={() => go('login', DEMO.username, DEMO.password)}>
            Try the demo account
          </button>
          <p className="auth-switch">
            {signup ? 'Already have an account? ' : 'New here? '}
            <Link to={(signup ? '/login' : '/signup') + location.search} replace>
              {signup ? 'Log in' : 'Create an account'}
            </Link>
          </p>
        </form>
        <footer className="lp-side-foot">
          <p>
            <Icon name="shield" size={16} />
            Got a share link? Just open it. No account needed.
          </p>
          {/* Settings and Profile need an account, so logged-out visitors pick the theme here. */}
          <div className="auth-theme">
            Theme
            <ThemeSwitch />
          </div>
        </footer>
      </aside>
    </main>
  )
}
