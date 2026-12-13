import { useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { Transcript, useTranscriptPolling } from '../components/Transcript'
import { Icon } from '../components/Icon'
import { missingRequired, toCSV, visibleQuestions } from '../lib/form'
import { Link } from '../lib/router'
import type { Form, Session } from '../lib/types'

/** `linkToken`: the interview came through a share link; the respondent gets a thank-you, not the owner's tools. */
export function Done({ form, session: initial, linkToken }: { form: Form; session: Session; linkToken?: string | null }) {
  useTitle('Interview saved')
  const [session, setSession] = useState(initial)
  useTranscriptPolling(session, setSession)
  const qs = visibleQuestions(form, session.answers)
  const answered = qs.filter((q) => session.answers[q.id]).length
  const missing = missingRequired(form, session.answers).length
  const name = session.respondent ?? session.answers.respondent_name?.value
  const demo = form.id === 'ration_pds_check_v1' // the public demo survey (App.tsx DEMO_SURVEY)

  const download = () => {
    const blob = new Blob([toCSV(form, session)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${form.id}_${session.id}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <>
      <Header backTo={linkToken ? undefined : '/'} title="Interview saved" />
      <main className="done">
        <div className="done-mark">
          <Icon name="check" size={40} />
        </div>
        <h1>{linkToken ? 'Thank you! Your answers are saved' : 'Interview saved'}</h1>
        <p>
          {name ? `${name} · ` : ''}
          <span className="num">
            {answered} of {qs.length}
          </span>{' '}
          answered
          {missing > 0 ? ` · ${missing} left blank` : ''}
        </p>
        <div className="done-actions">
          <button className="btn btn-primary" onClick={download}>
            <Icon name="download" size={18} />
            Download CSV
          </button>
          {linkToken ? (
            <Link to={`/s/${linkToken}`} className="btn btn-quiet" replace>
              Give another interview
            </Link>
          ) : demo ? (
            <Link to="/" className="btn btn-quiet">
              Go to your forms
            </Link>
          ) : (
            <>
              <Link to={`/forms/${form.id}/start`} className="btn btn-quiet" replace>
                New interview
              </Link>
              <Link to={`/forms/${form.id}/responses`} className="btn btn-quiet">
                All responses
              </Link>
            </>
          )}
        </div>
        {(session.recordings?.length ?? 0) > 0 && (
          <section className="done-transcript" aria-label="Transcript">
            <h2>The conversation</h2>
            <Transcript form={form} session={session} />
          </section>
        )}
      </main>
    </>
  )
}
