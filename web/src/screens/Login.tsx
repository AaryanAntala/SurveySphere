import { useEffect, useState, type FormEvent } from 'react'
import { Logo, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { api, type ApiErr } from '../lib/api'
import { signedIn } from '../lib/auth'
import { Link, navigate } from '../lib/router'

// The shared demo login, shown on the page for judges and first-time visitors (its starting forms are
// locked on the server: DEMO_USERNAME).
const DEMO = { username: 'Aaryan', password: 'demo123' }

// The introduction's one moment: an answer in the respondent's language becomes a filled field.
const SCENES = [
  { lang: 'Hindi', said: 'हम छह लोग हैं, दो बच्चे स्कूल जाते हैं।', field: 'People in the household', value: '6', quote: 'हम छह लोग हैं' },
  { lang: 'Tamil', said: 'என் பெயர் லக்ஷ்மி.', field: 'Respondent’s name', value: 'Lakshmi', quote: 'லக்ஷ்மி' },
  { lang: 'Bengali', said: 'হ্যাঁ, আমাদের রেশন কার্ড আছে।', field: 'Has a ration card', value: 'Yes', quote: 'রেশন কার্ড আছে' },
  { lang: 'Hinglish', said: 'Pichhle hafte doctor ke paas gayi thi.', field: 'Last doctor visit', value: '23 Nov 2026', quote: 'pichhle hafte' },
]
const WORD_MS = 230

function Scene() {
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const [i, setI] = useState(0)
  const [shown, setShown] = useState(still ? 99 : 0)
  const s = SCENES[i]
  const words = s.said.split(' ')
  const speaking = shown < words.length
  useEffect(() => {
    if (still) {
      const t = setTimeout(() => setI((i + 1) % SCENES.length), 4200)
      return () => clearTimeout(t)
    }
    // Words arrive at speaking pace, the field fills, it holds, then the next language.
    const t = speaking ? setTimeout(() => setShown(shown + 1), WORD_MS) : setTimeout(() => (setShown(0), setI((i + 1) % SCENES.length)), 3200)
    return () => clearTimeout(t)
  }, [i, shown, speaking, still])
  return (
    <div className="lp-scene" aria-hidden>
      <div className="lp-said" key={`said-${i}`}>
        <div className="lp-said-head">
          <span>Respondent · {s.lang}</span>
          <span className="lp-wave" data-on={speaking}>
            {[0, 1, 2, 3, 4].map((b) => (
              <i key={b} style={{ animationDelay: `${b * 110}ms` }} />
            ))}
          </span>
        </div>
        <p>
          {words.slice(0, shown).join(' ')}
          {speaking && <span className="lp-caret" />}
        </p>
      </div>
      <div className="lp-field" data-filled={!speaking} key={`field-${i}`}>
        <span className="lp-check">
          <Icon name="check" size={14} />
        </span>
        <span className="lp-field-label">{s.field}</span>
        <b className="lp-field-value">{!speaking ? s.value : ''}</b>
        <span className="lp-field-quote">“{s.quote}”</span>
      </div>
      <div className="lp-dots">
        {SCENES.map((_, n) => (
          <i key={n} data-on={n === i} />
        ))}
      </div>
    </div>
  )
}

export function Login({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup'
  useTitle(signup ? 'Create account' : 'Log in')
  const params = new URLSearchParams(location.search)
  const prefill = !signup && params.get('demo') === '1'
  const [username, setUsername] = useState(prefill ? DEMO.username : '')
  const [password, setPassword] = useState(prefill ? DEMO.password : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const next = params.get('next') || '/'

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
    <main className="lp">
      <section className="lp-intro">
        <div className="lp-brand">
          <Logo size={32} />
          <span>SurveySphere</span>
        </div>
        <h1>
          Talk with the respondent.
          <br />
          <em>The form fills itself.</em>
        </h1>
        <p className="lp-lede">
          Ask in your language, hear the answer in theirs. Every field keeps the respondent’s own words and the audio as proof, in any Indian language.
        </p>
        <Scene />
        <p className="lp-who">For NGOs, government surveys, hospitals and health workers, colleges, and research scholars in the field.</p>
      </section>

      <section className="lp-side">
        <form className="lp-card" onSubmit={submit}>
          <h2>{signup ? 'Create your account' : 'Log in'}</h2>
          <div className="lp-demo">
            <Icon name="info" size={16} />
            <p>
              For the demo, log in with username <b>{DEMO.username}</b> and password <b>{DEMO.password}</b>.
            </p>
            {signup ? (
              <Link to="/login?demo=1" className="btn btn-quiet btn-sm">
                Use demo login
              </Link>
            ) : (
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => {
                  setUsername(DEMO.username)
                  setPassword(DEMO.password)
                  setError('')
                }}
              >
                Use demo login
              </button>
            )}
          </div>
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
          <button className="btn btn-primary btn-block" disabled={busy} autoFocus={prefill}>
            {busy ? 'Please wait…' : signup ? 'Create account' : 'Log in'}
          </button>
          <p className="auth-switch">
            {signup ? 'Already have an account? ' : 'New here? '}
            <Link to={(signup ? '/login' : '/signup') + location.search.replace(/[?&]demo=1/, '')} replace>
              {signup ? 'Log in' : 'Create an account'}
            </Link>
          </p>
        </form>
        <nav className="lp-links" aria-label="Without an account">
          <Link to="/demo" className="link">
            <Icon name="play" size={14} />
            Watch a demo interview, no account needed
          </Link>
          <Link to="/about" className="link">
            What is SurveySphere?
          </Link>
        </nav>
      </section>
    </main>
  )
}
