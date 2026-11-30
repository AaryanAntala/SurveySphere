import { useState } from 'react'
import { api } from '../lib/api'
import { navigate } from '../lib/router'
import { TEMPLATES, type Template } from '../lib/templates'
import { TYPES } from '../screens/FormEditor'
import { Icon } from './Icon'

/** Ready-made forms for the people we build for. One tap makes an editable copy in your account. */
export function Templates({ bare }: { bare?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const use = async (t: Template) => {
    setBusy(t.id)
    setError('')
    try {
      const f = await api.createForm({ title: t.title, language: 'en', questions: t.questions })
      navigate(`/forms/${f.id}/edit`)
    } catch (e) {
      setError((e as Error).message || 'Couldn’t create the form.')
      setBusy(null)
    }
  }
  return (
    <section className="tpl-section" aria-label="Templates">
      {bare ? (
        <p className="muted small tpl-lead">Ready-made forms based on real survey instruments, in English and Hindi. Pick one and edit anything after.</p>
      ) : (
        <div className="section-head">
          <h2>Start from a template</h2>
          <span className="muted small">Ready to use in English and Hindi. Edit anything after.</span>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <ul className="tpl-grid">
        {TEMPLATES.map((t) => (
          <li key={t.id} className="tpl">
            <h3>{t.title.en}</h3>
            <p className="tpl-for">{t.forWho}</p>
            <ol className="tpl-qs" aria-label="First questions">
              {t.questions.slice(1, 4).map((q) => (
                <li key={q.id}>
                  <Icon name={TYPES.find((x) => x.type === q.type)?.icon ?? 'pencil'} size={14} />
                  <span>{q.label.en}</span>
                </li>
              ))}
            </ol>
            <p className="tpl-basis">{t.basis}</p>
            <div className="tpl-foot">
              <span className="muted small">{t.questions.length} questions</span>
              <button className="btn btn-quiet btn-sm" onClick={() => use(t)} disabled={!!busy}>
                {busy === t.id ? 'Creating…' : 'Use template'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
