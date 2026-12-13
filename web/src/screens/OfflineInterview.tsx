import { useEffect, useRef, useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { useAuth } from '../lib/auth'
import { clock, finishOffline, getPending, recordPart, syncOutbox, type Pending } from '../lib/offline'
import { loadForm } from '../lib/responses'
import { Link, navigate } from '../lib/router'
import { tr, type Form } from '../lib/types'

/**
 * An interview with no network: the whole conversation is recorded on this phone (lib/offline.ts) and
 * nothing calls the server. After a reload the saved audio stays and the interviewer continues or finishes.
 */
export function OfflineInterview({ id }: { id: string }) {
  useTitle('Offline interview')
  const auth = useAuth()
  const [item, setItem] = useState<Pending | null | undefined>(undefined) // null: not on this phone
  const [form, setForm] = useState<Form | null>(null)
  const [rec, setRec] = useState<{ began: number; stop: () => Promise<Pending> } | null>(null)
  const recRef = useRef(rec)
  recRef.current = rec
  const started = useRef(false)
  const here = useRef(true) // false once the page is left
  const [now, setNow] = useState(() => Date.now())
  const [level, setLevel] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const begin = async (p: Pending) => {
    setError('')
    setBusy(true)
    const r = await recordPart(p, {
      onLevel: setLevel,
      onError: () => setError('This phone’s storage is full, so the last seconds may not be saved. Finish now.'),
    })
    setBusy(false)
    if (!r) return setError('Couldn’t start recording. Allow the microphone in the browser’s site settings, then tap Continue recording.')
    if (!here.current) return void r.stop() // left while the mic was starting: don't record in the background
    setItem({ ...p, parts: p.parts + 1 })
    setNow(Date.now())
    setRec(r)
  }

  useEffect(() => {
    here.current = true
    getPending(id).then(
      (p) => {
        setItem(p ?? null)
        if (p) loadForm(p.formId).then(setForm, () => {})
        if (p?.finished) navigate('/outbox', { replace: true })
        // Straight from Start: record at once. After a reload: wait for a tap (Continue or Finish).
        else if (p && p.parts === 0 && !started.current) {
          started.current = true
          void begin(p)
        }
      },
      () => setItem(null),
    )
    return () => {
      here.current = false
      void recRef.current?.stop() // leaving mid-interview: what was said stays saved
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // While recording: the timer, a warning before closing the tab, and the screen kept on.
  useEffect(() => {
    if (!rec) return
    const t = setInterval(() => setNow(Date.now()), 500)
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    let lock: WakeLockSentinel | undefined
    navigator.wakeLock?.request('screen').then((l) => (lock = l), () => {})
    return () => {
      clearInterval(t)
      window.removeEventListener('beforeunload', warn)
      void lock?.release()
    }
  }, [rec])

  const finish = async () => {
    if (!item) return
    setBusy(true)
    const r = recRef.current
    recRef.current = null
    const saved = r ? await r.stop() : item
    setRec(null)
    await finishOffline(saved)
    if (auth.status === 'in') void syncOutbox(auth.user.id) // uploads now if the network is back
    navigate('/outbox', { replace: true })
  }

  if (item === undefined) return <div className="page-loading" aria-busy="true" />
  if (item === null)
    return (
      <>
        <Header backTo="/" title="Offline interview" />
        <main className="page empty">
          <h1>Not on this phone</h1>
          <p>This interview has already been uploaded, or it was recorded on another phone.</p>
          <Link to="/outbox" className="btn btn-primary">
            Open the outbox
          </Link>
        </main>
      </>
    )

  const elapsed = item.ms + (rec ? Math.max(0, now - rec.began) : 0)
  return (
    <>
      <Header backTo="/" title={item.formTitle} />
      <main className="page offline-rec">
        <section className="offline-card" aria-live="polite">
          <p className="offline-state" data-on={!!rec}>
            <span className="rec-dot" aria-hidden />
            {rec ? 'Recording on this phone' : busy ? 'Starting the microphone…' : item.parts ? 'Recording stopped' : 'Not recording yet'}
          </p>
          <p className="offline-timer" role="timer" aria-label="Recorded">
            {clock(elapsed)}
          </p>
          <span className="offline-level" aria-hidden>
            <span style={{ transform: `scaleX(${level})` }} />
          </span>
          {item.parts > 0 && (
            <p className="offline-saved">
              <Icon name="check" size={16} /> Saved on this phone · will sync
            </p>
          )}
          {!rec && item.parts > 0 && !busy && <p className="muted">The page was closed or reloaded. Everything recorded so far is kept.</p>}
          {error && (
            <p className="banner" role="alert">
              {error}
            </p>
          )}
          <div className="offline-actions">
            {!rec && (
              <button className={item.parts ? 'btn btn-quiet' : 'btn btn-primary'} onClick={() => begin(item)} disabled={busy}>
                <Icon name="mic" size={18} /> {item.parts ? 'Continue recording' : 'Start recording'}
              </button>
            )}
            {(rec || item.parts > 0) && (
              <button className="btn btn-primary" onClick={finish} disabled={busy}>
                <Icon name="check" size={18} /> Finish interview
              </button>
            )}
          </div>
          <p className="muted offline-who">
            {[item.respondent, item.interviewer && `by ${item.interviewer}`].filter(Boolean).join(' ') || 'Respondent'} · started{' '}
            {new Date(item.startedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
          </p>
        </section>
        {form && (
          <section className="offline-questions" aria-labelledby="oq-h">
            <h2 id="oq-h">Questions to ask</h2>
            <p className="muted">Ask them as usual. The form fills from the recording once it uploads.</p>
            <ol>
              {form.questions.map((q) => (
                <li key={q.id}>{tr(q.label, form.language)}</li>
              ))}
            </ol>
          </section>
        )}
      </main>
    </>
  )
}
