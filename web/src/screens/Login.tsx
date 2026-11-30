import { useEffect, useState, type FormEvent } from 'react'
import { Logo, useTitle } from '../components/Header'
import { api, type ApiErr } from '../lib/api'
import { signedIn } from '../lib/auth'
import { Link, navigate } from '../lib/router'

// The shared demo login (its starting forms are locked on the server: DEMO_USERNAME).
const DEMO = { username: 'Aaryan', password: 'demo123' }

export function Login({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup'
  useTitle(signup ? 'Create account' : 'Log in')
  const prefill = !signup && new URLSearchParams(location.search).get('demo') === '1'
  const [username, setUsername] = useState(prefill ? DEMO.username : '')
  const [password, setPassword] = useState(prefill ? DEMO.password : '')
  useEffect(() => {
    // Arriving from sign-up's demo link: the page stays mounted, so fill in here too.
    if (prefill) (setUsername(DEMO.username), setPassword(DEMO.password))
  }, [prefill])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const next = new URLSearchParams(location.search).get('next') || '/'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const user = await (signup ? api.signup : api.login)(username.trim().toLowerCase(), password)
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
    <main className="auth">
      <div className="auth-brand">
        <div className="auth-mark">
          <Logo size={40} />
          <span>SurveySphere</span>
        </div>
        <h1>{signup ? 'Create your account' : 'Welcome back'}</h1>
        <p>
          A voice-first survey app. Talk with the respondent in any Indian language, and the form fills itself, with their own words and audio kept as proof.
        </p>
      </div>
      <section className="auth-demo-box" aria-label="Demo account">
        <b>Trying it out? Use the demo account</b>
        <dl>
          <div>
            <dt>Username</dt>
            <dd>{DEMO.username}</dd>
          </div>
          <div>
            <dt>Password</dt>
            <dd>{DEMO.password}</dd>
          </div>
        </dl>
        {signup ? (
          <Link to="/login?demo=1" className="btn btn-quiet btn-sm btn-block">
            Log in with the demo account
          </Link>
        ) : (
          <button
            type="button"
            className="btn btn-quiet btn-sm btn-block"
            onClick={() => {
              setUsername(DEMO.username)
              setPassword(DEMO.password)
              setError('')
            }}
          >
            Fill in the demo account
          </button>
        )}
      </section>
      <form className="auth-card" onSubmit={submit}>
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
            autoFocus={!prefill}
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
        <p className="auth-switch">
          {signup ? 'Already have an account? ' : 'New here? '}
          <Link to={(signup ? '/login' : '/signup') + location.search.replace(/[?&]demo=1/, '')} replace>
            {signup ? 'Log in' : 'Create an account'}
          </Link>
        </p>
      </form>
      <Link to="/demo" className="link auth-demo">
        Or watch a demo interview, no account needed
      </Link>
      <Link to="/about" className="link auth-demo">
        What is SurveySphere?
      </Link>
    </main>
  )
}
