import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { displayValue, parseEdit, type FieldStatus } from '../lib/form'
import type { Answer, Question } from '../lib/types'
import { Icon } from './Icon'

/** One question of the form: label, value, the respondent's own words, and replay. Tap to edit. */
export function FieldRow({
  index,
  q,
  answer,
  status,
  conflict,
  fresh,
  lead,
  onEdit,
}: {
  index: number
  q: Question
  answer?: Answer
  status: FieldStatus
  conflict?: string
  fresh: boolean
  /** First of the fields that just filled: scroll it into view. */
  lead?: boolean
  onEdit: (value: Answer['value'], code?: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (fresh && lead) row.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [fresh, lead])
  const [draft, setDraft] = useState('')
  useEffect(() => {
    if (editing) setDraft(answer ? String(answer.code ?? answer.value) : '')
  }, [editing, answer])

  const save = () => {
    if (q.type === 'choice') {
      if (draft) onEdit(draft, draft)
    } else {
      const v = parseEdit(q, draft)
      if (v !== null) onEdit(v)
    }
    setEditing(false)
  }

  const value = displayValue(q, answer)
  return (
    <li ref={row} className="field" data-status={status} data-fresh={fresh} style={{ scrollMarginTop: 120 }}>
      <span className="badge num" aria-hidden>
        {status === 'filled' ? <Icon name="check" size={14} /> : index}
      </span>
      <div>
        <div className="f-label">{q.label.en}</div>
        <div className="f-alt" lang="hi">{q.label.hi}</div>
      </div>
      <button className="f-value f-edit" onClick={() => setEditing((e) => !e)} aria-label={`Edit ${q.label.en}`}>
        <Icon name="pencil" size={16} />
        <span>{value || '—'}</span>
      </button>

      {answer && answer.evidence && (
        <div className="evidence">
          {answer.clipId && (
            <button className="play" onClick={() => new Audio(api.clipUrl(answer.clipId!)).play()} aria-label="Play the respondent’s answer">
              <Icon name="play" size={12} />
            </button>
          )}
          <q lang="hi">{answer.evidence}</q>
        </div>
      )}
      {answer?.source === 'manual' && <div className="evidence"><span className="src">Edited by interviewer</span></div>}

      {status === 'conflict' && conflict && (
        <div className="flag" data-kind="conflict" role="note">
          <Icon name="alert" size={16} />
          <span>{conflict}</span>
        </div>
      )}
      {status === 'unsure' && (
        <div className="flag" data-kind="unsure" role="note">
          <Icon name="alert" size={16} />
          <span>Not sure about this one. Confirm with the respondent, or tap the value to fix it.</span>
        </div>
      )}

      {editing && (
        <form
          className="edit-row"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          {q.type === 'choice' ? (
            <select className="input" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus>
              <option value="">Choose…</option>
              {q.choices!.map((c) => (
                <option key={c.code} value={c.code}>{c.en} · {c.hi}</option>
              ))}
            </select>
          ) : q.type === 'yes_no' ? (
            <select className="input" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus>
              <option value="">Choose…</option>
              <option value="yes">Yes · हाँ</option>
              <option value="no">No · नहीं</option>
            </select>
          ) : (
            <input
              className="input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              inputMode={q.type === 'int' ? 'numeric' : 'text'}
              placeholder={q.type === 'int' ? 'Number' : 'Type the answer'}
              autoFocus
            />
          )}
          <button className="btn btn-primary" type="submit">Save</button>
        </form>
      )}
    </li>
  )
}
