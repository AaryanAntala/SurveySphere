import { lazy, Suspense, useState, type FormEvent } from 'react'
import { Logo, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { ThemeSwitch } from '../components/Sheets'
import { api, type ApiErr } from '../lib/api'
import { signedIn } from '../lib/auth'
import { Link, navigate } from '../lib/router'

// The shared demo login (its starting forms are locked on the server: DEMO_USERNAME).
const DEMO = { username: 'Aaryan', password: 'demo123' }

// The story and its animation load in their own chunk after the form: the login works before they arrive.
const Story = lazy(() => import('./Landing'))

// "Hello" in five Indian scripts; CSS cycles them (v2.css .greet).
const GREETINGS = [
  ['hi', 'नमस्ते'],
  ['ta', 'வணக்கம்'],
  ['bn', 'নমস্কার'],
  ['te', 'నమస్కారం'],
  ['kn', 'ನಮಸ್ಕಾರ'],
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
    <main className="landing">
      <header className="land-hero">
        <div className="auth-mark">
          <Logo size={36} />
          <span>SurveySphere</span>
        </div>
        <p className="greet">
          {GREETINGS.map(([lang, word]) => (
            <span key={lang} lang={lang}>
              {word}
            </span>
          ))}
        </p>
        <h1 className="land-title">
          <span>Talk to the respondent.</span> <span>The form fills itself.</span>
        </h1>
      </header>
      <div className="land-side">
        <form className="auth-card" onSubmit={submit} aria-labelledby="auth-title">
          <h2 id="auth-title">{signup ? 'Create your account' : 'Log in'}</h2>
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
          <button type="button" className="btn btn-quiet btn-block auth-demo-login" disabled={busy} onClick={() => go('login', DEMO.username, DEMO.password)}>
            Log in with the demo account
          </button>
          <p className="auth-switch">
            {signup ? 'Already have an account? ' : 'New here? '}
            <Link to={(signup ? '/login' : '/signup') + location.search} replace>
              {signup ? 'Log in' : 'Create an account'}
            </Link>
          </p>
        </form>
        <nav className="auth-links" aria-label="Without an account">
          <Link to="/about" className="link">
            What is SurveySphere?
          </Link>
        </nav>
        {/* Settings and Profile need an account, so logged-out visitors pick the theme here. */}
        <div className="auth-theme">
          Theme
          <ThemeSwitch />
        </div>
      </div>
      <div className="land-lead">
        <p>
          A voice-first survey app for field interviews. Speak in any Indian language; every answer keeps the respondent’s own words and audio as proof.
        </p>
        <Link to="/demo" className="btn btn-quiet auth-cta">
          <Icon name="play" size={18} />
          Watch a demo interview
        </Link>
        <span className="hint">No account needed · plays in your browser</span>
      </div>
      <Suspense fallback={null}>
        <Story />
      </Suspense>
    </main>
  )
}
