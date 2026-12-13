import { Header, useTitle } from '../components/Header'
import { useAuth } from '../lib/auth'
import { clock, discardOffline, syncOutbox, useOnline, useOutbox, type Pending } from '../lib/offline'
import { Link } from '../lib/router'

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** Interviews recorded offline, until the server has them. */
export function Outbox() {
  useTitle('Outbox')
  const auth = useAuth()
  const uid = auth.status === 'in' ? auth.user.id : ''
  const online = useOnline()
  const { items, syncing, synced, waiting } = useOutbox()
  const mine = items.filter((p) => p.userId === uid).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  const others = items.length - mine.length
  const ready = mine.filter((p) => p.finished).length
  const sync = () => void syncOutbox(uid, true)

  const state = (p: Pending) => {
    if (!p.finished)
      return (
        <>
          Recording stopped before Finish · <Link to={`/offline/${p.id}`}>Continue or finish</Link>
        </>
      )
    if (syncing?.id === p.id) return <b>Syncing {syncing.at} of {syncing.of}…</b>
    if (p.error)
      return (
        <span className="outbox-error">
          Not uploaded: {p.error}.{' '}
          <button className="link" onClick={sync} disabled={!online || !!syncing}>
            Retry
          </button>
        </span>
      )
    return 'Saved on this phone · will sync'
  }

  return (
    <>
      <Header backTo="/" title="Outbox" />
      <main className="page outbox">
        <div className="page-head">
          <div>
            <h1>Outbox</h1>
            <p className="muted">Interviews recorded with no network wait here. Each one uploads once, and the form fills from its recording.</p>
          </div>
          <button className="btn btn-primary" onClick={sync} disabled={!online || !!syncing || !ready}>
            {syncing ? `Syncing ${syncing.at} of ${syncing.of}` : 'Sync now'}
          </button>
        </div>
        {!online && (
          <p className="banner" role="status">
            No network. Everything here is saved on this phone and uploads when the network is back.
          </p>
        )}
        {online && waiting && !syncing && (
          <p className="banner" role="status">
            Couldn’t reach the server. It tries again every 30 seconds, or tap Sync now.
          </p>
        )}
        {mine.length + synced.length > 0 ? (
          <ul className="outbox-list">
            {mine.map((p) => (
              <li key={p.id} className="outbox-row" data-state={!p.finished ? 'open' : syncing?.id === p.id ? 'syncing' : p.error ? 'error' : 'saved'}>
                <b>{p.formTitle}</b>
                <span className="muted">
                  {p.respondent || 'Respondent'} · {when(p.startedAt)} · {clock(p.ms)}
                </span>
                <span className="outbox-state">{state(p)}</span>
                {syncing?.id !== p.id && (
                  <button
                    className="link outbox-delete"
                    onClick={() => confirm('Delete this interview and its recording from this phone? This can’t be undone.') && discardOffline(p.id)}
                  >
                    Delete
                  </button>
                )}
              </li>
            ))}
            {synced.map((s) => (
              <li key={s.id} className="outbox-row" data-state="synced">
                <b>{s.formTitle}</b>
                <span className="muted">{s.respondent || 'Respondent'}</span>
                <span className="outbox-state outbox-ok">
                  Synced ✓ · <Link to={`/forms/${s.formId}/responses/${s.id}`}>Open the response</Link>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted outbox-empty">Nothing waiting to upload.</p>
        )}
        {others > 0 && (
          <p className="muted">
            {others === 1 ? 'One interview' : `${others} interviews`} recorded by another account on this phone will upload when that account logs in.
          </p>
        )}
      </main>
    </>
  )
}
