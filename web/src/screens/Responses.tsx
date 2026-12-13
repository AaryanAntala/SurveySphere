import { useEffect, useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { api } from '../lib/api'
import { langName } from '../lib/languages'
import { Link, navigate } from '../lib/router'
import { loadForm, STATUS } from '../lib/responses'
import { tr, type Form, type ResponseSummary } from '../lib/types'
import { ago } from './Dashboard'
import './responses.css'

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export function Responses({ formId }: { formId: string }) {
  const [form, setForm] = useState<Form | null>(null)
  const [rows, setRows] = useState<ResponseSummary[] | null>(null)
  const [error, setError] = useState('')
  const title = form ? tr(form.title, form.language) : 'Responses'
  useTitle(`Responses · ${title}`)

  useEffect(() => {
    loadForm(formId)
      .then(setForm)
      .catch((e) => setError(e.status === 404 ? 'This form doesn’t exist, or it isn’t yours.' : e.message || 'Could not load the form.'))
    api
      .responses(formId)
      .then(setRows)
      // No responses API yet (#59) reads as "no responses", not as an error.
      .catch((e) => (e.status === 404 ? setRows([]) : setError(e.message || 'Could not load the responses.')))
  }, [formId])

  return (
    <>
      <Header backTo="/" title="Responses" />
      <main className="page">
        <div className="page-head">
          <div>
            <h1>{title}</h1>
            <p className="page-sub">
              {rows ? `${rows.length} response${rows.length === 1 ? '' : 's'}` : 'Loading…'}
              {form && ` · ${form.questions.length} questions · ${langName(form.language)}`}
            </p>
          </div>
          <div className="resp-downloads">
            <a href={api.exportUrl(formId, 'csv')} download className="btn btn-quiet btn-sm" aria-disabled={!rows?.length}>
              <Icon name="download" size={16} /> CSV
            </a>
            <a href={api.exportUrl(formId, 'zip')} download className="btn btn-quiet btn-sm" aria-disabled={!rows?.length}>
              <Icon name="download" size={16} /> CSV + recordings
            </a>
          </div>
        </div>

        {error && (
          <p className="banner" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </p>
        )}

        {!rows && !error && <div className="resp-table skeleton" aria-busy="true" />}

        {rows?.length === 0 && !error && (
          <div className="empty">
            <h2>No responses yet</h2>
            <p>Each interview you run with this form shows up here, with its answers, recordings and the conversation.</p>
            <Link to={`/forms/${formId}/start`} className="btn btn-primary">
              <Icon name="mic" size={18} />
              Start interview
            </Link>
          </div>
        )}

        {rows && rows.length > 0 && (
          <table className="resp-table">
            <thead>
              <tr>
                <th scope="col">Respondent</th>
                <th scope="col">Interviewer</th>
                <th scope="col">Status</th>
                <th scope="col">Check</th>
                <th scope="col">Answered</th>
                <th scope="col">Language</th>
                <th scope="col">Date</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const href = `/forms/${formId}/responses/${r.id}`
                return (
                  // The whole row opens the response; the link in the first cell is what keyboards and screen readers use.
                  <tr key={r.id} onClick={() => navigate(href)}>
                    <td data-label="Respondent">
                      <Link to={href} className="resp-name" onClick={(e) => e.stopPropagation()}>
                        {r.respondent || <span className="muted">Not named</span>}
                      </Link>
                    </td>
                    <td data-label="Interviewer">{r.interviewer || <span className="muted">—</span>}</td>
                    <td data-label="Status">
                      <span className="status-pill" data-status={r.status}>
                        {STATUS[r.status]}
                      </span>
                    </td>
                    <td data-label="Check">
                      {r.integrity && (
                        <span className="check-badge" data-check={r.integrity.status} title={r.integrity.reasons.map((x) => x.text).join('\n') || undefined}>
                          <Icon name={r.integrity.status === 'ok' ? 'check' : 'alert'} size={14} />
                          {r.integrity.status === 'ok' ? 'OK' : `Back-check · ${r.integrity.reasons.length}`}
                        </span>
                      )}
                    </td>
                    <td data-label="Answered">
                      <span className="resp-count">
                        {r.answered}/{r.total}
                      </span>
                      <span className="resp-bar" aria-hidden="true">
                        <span style={{ width: `${r.total ? Math.round((100 * r.answered) / r.total) : 0}%` }} />
                      </span>
                    </td>
                    <td data-label="Language">{langName(r.language)}</td>
                    <td data-label="Date" title={new Date(r.createdAt).toLocaleString('en-IN')}>
                      {day(r.createdAt)} <span className="muted">· {ago(r.createdAt)}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </main>
    </>
  )
}
