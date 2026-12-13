import { useEffect, useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { PlayButton } from '../components/PlayButton'
import { Transcript, useTranscriptPolling } from '../components/Transcript'
import { api } from '../lib/api'
import { displayValue, visibleQuestions } from '../lib/form'
import { langName } from '../lib/languages'
import { navigate } from '../lib/router'
import { tr, type Form, type Session } from '../lib/types'
import { loadForm, STATUS } from '../lib/responses'
import './responses.css'


export function ResponseDetail({ formId, sessionId }: { formId: string; sessionId: string }) {
  const [form, setForm] = useState<Form | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  useTitle(session?.respondent ? `Response · ${session.respondent}` : 'Response')
  useTranscriptPolling(session, setSession)

  useEffect(() => {
    Promise.all([loadForm(formId), api.session(sessionId)])
      .then(([f, s]) => (setForm(f), setSession(s)))
      .catch((e) => setError(e.status === 404 ? 'This response was deleted, or it isn’t yours.' : e.message || 'Could not load the response.'))
  }, [formId, sessionId])

  const remove = async () => {
    if (!confirm('Delete this response? Its answers, the conversation and every recording are removed for good. Use this when the respondent withdraws consent.')) return
    setDeleting(true)
    try {
      await api.deleteSession(sessionId)
      navigate(`/forms/${formId}/responses`, { replace: true })
    } catch (e) {
      setDeleting(false)
      alert((e as Error).message || 'Could not delete the response.')
    }
  }

  const lang = form?.language ?? 'en'
  const questions = form && session ? visibleQuestions(form, session.answers) : []
  const answered = questions.filter((q) => session?.answers[q.id]).length
  const log = session?.log ?? []

  return (
    <>
      <Header backTo={`/forms/${formId}/responses`} title="Response" />
      <main className="page">
        {error && (
          <p className="banner" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </p>
        )}
        {!error && (!form || !session) && <div className="resp-table skeleton" aria-busy="true" />}

        {form && session && (
          <>
            <div className="page-head">
              <div>
                <h1>{session.respondent || 'Unnamed respondent'}</h1>
                <p className="page-sub">
                  <span className="status-pill" data-status={session.status}>
                    {STATUS[session.status]}
                  </span>{' '}
                  {tr(form.title, lang)} · {answered}/{questions.length} answered · spoken in {langName(session.language)}
                  {session.interviewer && ` · by ${session.interviewer}`} · {new Date(session.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
              </div>
              <button className="btn btn-quiet btn-sm danger" onClick={remove} disabled={deleting}>
                <Icon name="trash" size={16} /> {deleting ? 'Deleting…' : 'Delete response'}
              </button>
            </div>

            {session.integrity && (
              <section className="resp-check" data-check={session.integrity.status} aria-labelledby="check-h">
                <h2 id="check-h">
                  Interview check: <span className="check-badge" data-check={session.integrity.status}>
                    <Icon name={session.integrity.status === 'ok' ? 'check' : 'alert'} size={14} />
                    {session.integrity.status === 'ok' ? 'OK' : 'Back-check'}
                  </span>
                </h2>
                {session.integrity.status === 'ok' ? (
                  <p className="muted">No signs of a made-up interview in the recording, the conversation or the timings.</p>
                ) : (
                  <>
                    <p className="muted">Call or visit the respondent to confirm a few answers before using this response.</p>
                    <ul>
                      {session.integrity.reasons.map((r) => (
                        <li key={r.code}>
                          <p>{r.text}</p>
                          {r.questionIds.map((id) => {
                            const q = form.questions.find((q) => q.id === id)
                            const a = session.answers[id]
                            if (!q || !a) return null
                            return (
                              <p key={id} className="evidence">
                                {a.clipId && <PlayButton id={`clip-${a.clipId}`} url={api.clipUrl(a.clipId)} size={14} label={`Play the answer to “${tr(q.label, lang)}”`} />}
                                <span>
                                  <b>{tr(q.label, lang)}:</b> {a.evidence ? <q>{a.evidence}</q> : displayValue(q, a, lang)}
                                </span>
                              </p>
                            )
                          })}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            )}

            <div className="resp-detail">
              <section aria-labelledby="answers-h">
                <h2 id="answers-h">Answers</h2>
                <ol className="resp-answers">
                  {questions.map((q) => {
                    const a = session.answers[q.id]
                    const original = a && typeof a.value === 'string' && a.translation && a.translation !== a.value ? a.value : null
                    return (
                      <li key={q.id} data-empty={!a}>
                        <p className="ra-label">
                          {tr(q.label, lang)}
                          {q.required && !a && <span className="ra-missing">Required, not answered</span>}
                        </p>
                        {a ? (
                          <>
                            <p className="ra-value">{displayValue(q, a, lang)}</p>
                            {original && <p className="ra-original">Said: {original}</p>}
                            <p className="evidence">
                              {a.clipId && (
                                <PlayButton id={`clip-${a.clipId}`} url={api.clipUrl(a.clipId!)} size={14} label={`Play the answer to “${tr(q.label, lang)}”`} />
                              )}
                              {a.source === 'manual' ? <span className="src">Typed in by the interviewer</span> : <q>{a.evidence}</q>}
                              {a.source === 'voice' && a.confidence < 0.6 && <span className="src">· unsure</span>}
                            </p>
                          </>
                        ) : (
                          <p className="ra-value muted">No answer</p>
                        )}
                      </li>
                    )
                  })}
                </ol>
              </section>

              <section aria-labelledby="log-h" className="resp-log">
                <h2 id="log-h">Conversation</h2>
                {(session.recordings?.length ?? 0) > 0 ? (
                  // Made after the interview from the whole recording: voices separated, Q → A.
                  <Transcript form={form} session={session} />
                ) : log.length === 0 ? (
                  <p className="muted">No conversation log for this response.</p>
                ) : (
                  <ol>
                    {log.map((e) => (
                      <li key={e.id} data-speaker={e.speaker}>
                        <span className="who">
                          {e.speaker === 'interviewer' ? session.interviewer || 'Interviewer' : session.respondent || 'Respondent'}
                          <time dateTime={e.at}> · {new Date(e.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</time>
                        </span>
                        <span className="bubble">
                          {e.text}
                          {e.translation && <span className="translation">{e.translation}</span>}
                          {e.clipId && (
                            <PlayButton id={`clip-${e.clipId}`} url={api.clipUrl(e.clipId!)} size={14} label="Play this part of the conversation" />
                          )}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </>
  )
}
