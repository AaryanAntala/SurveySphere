import { useEffect, useState, type ReactNode } from 'react'
import { Header, useTitle } from './components/Header'
import { SettingsSheet } from './components/Sheets'
import { api } from './lib/api'
import { stopPlayback } from './lib/player'
import { stopSpeaking } from './lib/speak'
import { loadUser, useAuth } from './lib/auth'
import { refreshOutbox, startOffline, syncOutbox, useOnline } from './lib/offline'
import { back, Link, match, navigate, usePath } from './lib/router'
import { tr, type Form, type Health, type Session } from './lib/types'
import { About } from './screens/About'
import { Analytics } from './screens/Analytics'
import { Dashboard } from './screens/Dashboard'
import { Done } from './screens/Done'
import { FormEditor } from './screens/FormEditor'
import { Interview } from './screens/Interview'
import { Login } from './screens/Login'
import { OfflineInterview } from './screens/OfflineInterview'
import { Outbox } from './screens/Outbox'
import { Profile } from './screens/Profile'
import { ResponseDetail } from './screens/ResponseDetail'
import { Responses } from './screens/Responses'
import { Start } from './screens/Start'
import './styles/app.css'
import './styles/pages.css'
import './styles/v2.css'

export const PRODUCT_NAME = 'SurveySphere'

// Sessions made without a server (local-…) can't be fetched again, so keep them for the next route.
export const sessionCache = new Map<string, Session>()

export default function App() {
  const path = usePath()
  const auth = useAuth()
  const [health, setHealth] = useState<Health | null>(null)
  const [offline, setOffline] = useState(false) // online, but the server doesn't answer
  const online = useOnline()

  // Leaving a page silences it: no question or consent keeps talking over the next screen.
  useEffect(() => {
    stopSpeaking()
    stopPlayback()
  }, [path])

  useEffect(() => {
    loadUser()
  }, [])
  useEffect(() => {
    if (online)
      api.health().then(
        (h) => (setHealth(h), setOffline(false)),
        () => setOffline(true),
      )
  }, [online])

  // Interviews recorded offline upload at load or login (ones refused before are tried again once), when
  // the network comes back, and every 30 s (a phone on 2G often says it's online while nothing gets through).
  const uid = auth.status === 'in' ? auth.user.id : null
  useEffect(() => {
    void refreshOutbox()
    if (!uid) return
    const sync = () => void syncOutbox(uid)
    void syncOutbox(uid, true)
    window.addEventListener('online', sync)
    const t = setInterval(sync, 30_000)
    return () => {
      window.removeEventListener('online', sync)
      clearInterval(t)
    }
  }, [uid])

  const settings = <SettingsPage />
  const page = route(path, health, settings)
  const needsLogin = page.auth && auth.status === 'out'
  useEffect(() => {
    if (needsLogin) navigate(`/login?next=${encodeURIComponent(path)}`, { replace: true })
    if (page.guestOnly && auth.status === 'in' && auth.user.id !== 'guest') navigate('/', { replace: true })
  }, [needsLogin, page.guestOnly, auth, path])

  return (
    <div className="shell">
      {!online ? (
        <p className="banner banner-top" role="status">
          Offline. Interviews are saved on this phone and sync when the network is back.
        </p>
      ) : (
        offline && (
          <p className="banner banner-top" role="alert">
            Can’t reach the server. Check the connection, then reload.
          </p>
        )
      )}
      {page.auth && auth.status !== 'in' ? <div className="page-loading" aria-busy="true" /> : page.el}
    </div>
  )
}

type Page = { el: ReactNode; auth?: boolean; guestOnly?: boolean }

function route(path: string, health: Health | null, settings: ReactNode): Page {
  let m: Record<string, string> | null
  if (match('/login', path)) return { el: <Login mode="login" />, guestOnly: true }
  if (match('/signup', path)) return { el: <Login mode="signup" />, guestOnly: true }
  if (match('/demo', path)) return { el: <DemoRoute health={health} /> }
  if ((m = match('/s/:token', path))) return { el: <ShareRoute key={m.token} token={m.token} health={health} /> }
  if (match('/', path)) return { el: <Dashboard />, auth: true }
  if (match('/settings', path)) return { el: settings, auth: true }
  if (match('/analytics', path)) return { el: <Analytics />, auth: true }
  if (match('/profile', path)) return { el: <Profile />, auth: true }
  if (match('/about', path)) return { el: <About /> }
  if (match('/outbox', path)) return { el: <Outbox />, auth: true }
  if ((m = match('/offline/:id', path))) return { el: <OfflineInterview key={m.id} id={m.id} />, auth: true }
  if (match('/forms/new', path)) return { el: <FormEditor key="new" />, auth: true }
  if ((m = match('/forms/:id/edit', path))) return { el: <FormEditor key={m.id} formId={m.id} />, auth: true }
  if ((m = match('/forms/:id/responses', path))) return { el: <Responses formId={m.id} />, auth: true }
  if ((m = match('/forms/:id/responses/:sessionId', path))) return { el: <ResponseDetail formId={m.id} sessionId={m.sessionId} />, auth: true }
  if ((m = match('/forms/:id/start', path))) return { el: <StartRoute key={m.id} formId={m.id} health={health} />, auth: true }
  // A share-link respondent has no account: their interview needs no login (the server checks their cookie).
  if ((m = match('/interview/:sid', path))) return { el: <SessionRoute key={m.sid} sid={m.sid} health={health} view="live" />, auth: !linkOf(m.sid) }
  if ((m = match('/interview/:sid/review', path))) return { el: <SessionRoute key={m.sid} sid={m.sid} health={health} view="review" />, auth: !linkOf(m.sid) }
  if ((m = match('/interview/:sid/done', path))) return { el: <SessionRoute key={m.sid} sid={m.sid} health={health} view="done" /> }
  return { el: <NotFound /> }
}

/** Form by id, falling back to the sample survey route before the forms API exists. */
export async function loadForm(id: string): Promise<Form> {
  try {
    return await api.form(id)
  } catch (e) {
    // Built-in surveys (the public demo, the sample) are served without a login; account forms are not.
    const status = (e as { status?: number }).status
    if (status === 404 || status === 401) return api.survey(id).catch(() => Promise.reject(e))
    throw e
  }
}

function Loading({ error, backTo = '/' }: { error?: string; backTo?: string }) {
  return (
    <>
      <Header backTo={backTo} />
      <main className="page">{error ? <p className="banner" role="alert">{error}</p> : <div className="page-loading" aria-busy="true" />}</main>
    </>
  )
}

function StartRoute({ formId, health }: { formId: string; health: Health | null }) {
  const auth = useAuth()
  const [form, setForm] = useState<Form | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    loadForm(formId).then(setForm, (e) => setError(e.status === 404 ? 'This form doesn’t exist, or isn’t yours.' : e.message))
  }, [formId])
  if (!form) return <Loading error={error} />
  return (
    <Start
      form={form}
      health={health}
      onStart={async (input) => {
        const { ask, fill, ...rest } = input
        const s = await api.createSession({ formId: form.id, ...rest })
        sessionCache.set(s.id, s)
        navigate(`/interview/${s.id}?ask=${ask}&fill=${fill}`, { replace: true })
      }}
      onOffline={async ({ language, interviewer, respondent }) => {
        if (auth.status !== 'in') return
        const p = await startOffline({ userId: auth.user.id, formId: form.id, formTitle: tr(form.title, form.language), language, interviewer, respondent })
        navigate(`/offline/${p.id}`, { replace: true })
      }}
    />
  )
}

// Interviews given through a share link, in this tab: session id -> the link's token.
const linkOf = (sid: string) => sessionStorage.getItem(`ss.link.${sid}`)

// The share link: the respondent answers alone. The app asks each question aloud and the form fills live.
function ShareRoute({ token, health }: { token: string; health: Health | null }) {
  const [form, setForm] = useState<Form | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api.sharedForm(token).then(setForm, (e) => setError(e.status === 404 ? 'This link isn’t shared any more. Ask whoever sent it for a new one.' : e.message))
  }, [token])
  if (!form) return <Loading error={error} />
  return (
    <Start
      form={form}
      health={health}
      selfServe
      onStart={async ({ language, respondent }) => {
        const s = await api.createSession({ formId: form.id, shareToken: token, language, respondent, interviewer: 'Shared link' })
        sessionStorage.setItem(`ss.link.${s.id}`, token)
        sessionCache.set(s.id, s)
        navigate(`/interview/${s.id}?ask=app&fill=live`, { replace: true })
      }}
    />
  )
}

function SessionRoute({ sid, health, view }: { sid: string; health: Health | null; view: 'live' | 'review' | 'done' }) {
  const [data, setData] = useState<{ session: Session; form: Form } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const cached = sessionCache.get(sid)
    ;(cached ? Promise.resolve(cached) : api.session(sid))
      .then(async (session) => {
        const token = linkOf(sid)
        return { session, form: await (token ? api.sharedForm(token) : loadForm(session.formId ?? session.surveyId)) }
      })
      .then(setData, (e) => setError(e.status === 404 ? 'This interview doesn’t exist any more.' : e.message))
  }, [sid])
  if (!data) return <Loading error={error} />
  const { session, form } = data
  const toDone = (s: Session) => {
    sessionCache.set(s.id, s)
    navigate(`/interview/${s.id}/done`, { replace: true })
  }
  if (view === 'done' || session.status === 'confirmed') return <Done form={form} session={session} linkToken={linkOf(sid)} />
  const q = new URLSearchParams(location.search)
  return (
    <Interview
      key={view}
      form={form}
      initial={session}
      health={health}
      demo={false}
      review={view === 'review'}
      ask={q.get('ask') === 'app' ? 'app' : 'me'}
      fill={q.get('fill') === 'after' ? 'after' : 'live'}
      onDone={toDone}
    />
  )
}

// The public demo: a field worker's ration (PDS) check with a household, in Hindi (survey/demo_script.json).
export const DEMO_SURVEY = 'ration_pds_check_v1'

function DemoRoute({ health }: { health: Health | null }) {
  useTitle('Demo interview')
  const [data, setData] = useState<{ session: Session; form: Form } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api
      .survey(DEMO_SURVEY)
      .then(async (form) => ({ form, session: await api.createSession({ surveyId: form.id, language: 'hi' }) })) // the demo script is Hindi
      .then(setData, (e) => setError(e.message))
  }, [])
  if (!data) return <Loading error={error} />
  return (
    <Interview
      form={data.form}
      initial={data.session}
      health={health}
      demo
      onDone={(s) => {
        sessionCache.set(s.id, s)
        navigate(`/interview/${s.id}/done`, { replace: true })
      }}
    />
  )
}

// A direct link to /settings: the sheet over the forms page. The gear in the app bar opens it in place.
function SettingsPage() {
  useTitle('Settings')
  return (
    <>
      <Dashboard />
      <SettingsSheet onClose={() => back('/')} />
    </>
  )
}

function NotFound() {
  useTitle('Page not found')
  return (
    <>
      <Header backTo="/" />
      <main className="page empty">
        <h1>Page not found</h1>
        <p>The link may be old, or the form was deleted.</p>
        <Link to="/" className="btn btn-primary">
          Go to your forms
        </Link>
      </main>
    </>
  )
}
