import { Icon } from '../components/Icon'
import { missingRequired, toCSV, visibleQuestions } from '../lib/form'
import type { Session, Survey } from '../lib/types'

export function Done({ survey, session, onNew }: { survey: Survey; session: Session; onNew: () => void }) {
  const qs = visibleQuestions(survey, session.answers)
  const answered = qs.filter((q) => session.answers[q.id]).length
  const missing = missingRequired(survey, session.answers).length
  const name = session.answers.respondent_name?.value

  const download = () => {
    const blob = new Blob([toCSV(survey, session)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${survey.id}_${session.id}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <main className="done">
      <div className="done-mark">
        <Icon name="check" size={40} />
      </div>
      <h1>Interview saved</h1>
      <p>
        {name ? `${name} · ` : ''}
        <span className="num">{answered} of {qs.length}</span> answered
        {missing > 0 ? ` · ${missing} left blank` : ''}
      </p>
      <div className="done-actions">
        <button className="btn btn-primary" onClick={download}>
          <Icon name="download" size={18} />
          Download CSV
        </button>
        <button className="btn btn-quiet" onClick={onNew}>New interview</button>
      </div>
    </main>
  )
}
