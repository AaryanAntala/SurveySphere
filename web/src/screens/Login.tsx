import { useState, type FormEvent } from 'react'
import { Logo, useTitle } from '../components/Header'
import { api, type ApiErr } from '../lib/api'
import { signedIn } from '../lib/auth'
import { Link, navigate } from '../lib/router'

// The shared demo login (its starting forms are locked on the server: DEMO_USERNAME).
const DEMO = { username: 'Aaryan', password: 'demo123' }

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
    <main className="auth">
      <div className="auth-brand">
        <div className="auth-mark">
          <Logo size={40} />
          <span>SurveySphere</span>
        </div>
        <h1>{signup ? 'Create your account' : 'Welcome'}</h1>
        <p>
          SurveySphere is a voice-first survey app. Talk with the respondent in any Indian language, and the form fills itself, with their own words and audio kept as proof.
        </p>
      </div>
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
          Click to login via demo account
        </button>
        <p className="auth-switch">
          {signup ? 'Already have an account? ' : 'New here? '}
          <Link to={(signup ? '/login' : '/signup') + location.search} replace>
            {signup ? 'Log in' : 'Create an account'}
          </Link>
        </p>
      </form>
      <nav className="auth-links" aria-label="Without an account">
        <Link to="/demo" className="link">
          Watch a demo interview, no account needed
        </Link>
        <Link to="/about" className="link">
          What is SurveySphere?
        </Link>
      </nav>
    </main>
  )
}
