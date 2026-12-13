import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { displayValue, parseEdit, type FieldStatus } from '../lib/form'
import { tr, type Answer, type Question, type Text } from '../lib/types'
import { Icon } from './Icon'
import { PlayButton } from './PlayButton'

/** One question of the form: label, value, the respondent's own words, and replay. Tap to edit. */
export function FieldRow({
  index,
  q,
  lang = 'en',
  answer,
  status,
  conflict,
  fresh,
  lead,
  onEdit,
  onSpeak,
}: {
  index: number
  q: Question
  /** Form language: labels and values are shown in it. */
  lang?: string
  answer?: Answer
  status: FieldStatus
  conflict?: string
  fresh: boolean
  /** First of the fields that just filled: scroll it into view. */
  lead?: boolean
  onEdit: (value: Answer['value'], code?: string) => void
  /** Read the question aloud in the respondent's language. */
  onSpeak?: () => void
}) {
  const [editing, setEditing] = useState(false)
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (fresh && lead) row.current?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [fresh, lead])
  const [draft, setDraft] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  useEffect(() => {
    if (!editing) return
    setDraft(answer && !Array.isArray(answer.value) ? String(answer.code ?? (q.type === 'yes_no' ? (answer.value ? 'yes' : 'no') : answer.value)) : '')
    setPicked(Array.isArray(answer?.value) ? answer.value : [])
  }, [editing, answer, q.type])

  const save = () => {
    if (q.type === 'choice') {
      if (draft) onEdit(draft, draft)
    } else {
      const v = parseEdit(q, q.type === 'multi_choice' ? picked : draft)
      if (v !== null) onEdit(v)
    }
    setEditing(false)
  }

  const label = tr(q.label, lang)
  const value = displayValue(q, answer, lang)
  // The language each text is actually shown in (tr falls back to English or any language there is).
  const langOf = (t?: Text) => t && (t[lang] ? lang : t.en ? 'en' : Object.keys(t)[0])
  const indic = /[\u0900-\u0DFF]/ // Devanagari … Malayalam
  return (
    <li ref={row} id={`f-${q.id}`} className="field" data-status={status} data-fresh={fresh} style={{ scrollMarginTop: 120 }}>
      <span className="badge num" aria-hidden>
        {status === 'filled' ? <Icon name="check" size={14} /> : index}
      </span>
      <div>
        <div className="f-label">
          <span lang={langOf(q.label)}>{label}</span>
          {q.required ? '' : <span className="f-opt"> · optional</span>}
          {onSpeak && (
            <button className="f-speak" onClick={onSpeak} aria-label={`Read “${label}” aloud to the respondent`} title="Read aloud to the respondent">
              <Icon name="speaker" size={15} />
            </button>
          )}
        </div>
        {q.help && (
          <div className="f-alt" lang={langOf(q.help)}>
            {tr(q.help, lang)}
          </div>
        )}
      </div>
      <button className="f-value f-edit" onClick={() => setEditing((e) => !e)} aria-label={`Edit ${label}`}>
        <Icon name="pencil" size={16} />
        {/* Values are in the form's language; a name kept in the respondent's script gets their language. */}
        <span lang={indic.test(value) && !indic.test(label) ? answer?.language : lang}>{value || '—'}</span>
      </button>

      {answer && answer.evidence && (
        <div className="evidence">
          {answer.clipId && (
            <PlayButton id={`clip-${answer.clipId}`} url={api.clipUrl(answer.clipId!)} label="Play the respondent’s answer" />
          )}
          <q lang={answer.language}>{answer.evidence}</q>
          {answer.translation && answer.translation !== answer.evidence && (
            <span className="src" lang={lang}>
              · {answer.translation}
            </span>
          )}
        </div>
      )}
      {answer?.source === 'manual' && <div className="evidence"><span className="src">Edited by interviewer</span></div>}
      {answer?.fromTranscript && (
        <div className="evidence">
          <span className="src">Filled after the interview, from the full conversation</span>
        </div>
      )}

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
          data-kind={q.type === 'choice' || q.type === 'yes_no' || q.type === 'multi_choice' ? 'chips' : 'text'}
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
          onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
        >
          {q.type === 'choice' || q.type === 'yes_no' ? (
            // One tap saves.
            <div className="pick" role="radiogroup" aria-label={label}>
              {(q.type === 'yes_no' ? [{ code: 'yes', label: { en: 'Yes', hi: 'हाँ' } }, { code: 'no', label: { en: 'No', hi: 'नहीं' } }] : q.choices!).map((c, i) => (
                <button
                  key={c.code}
                  type="button"
                  role="radio"
                  aria-checked={draft === c.code}
                  autoFocus={i === 0}
                  onClick={() => {
                    if (q.type === 'yes_no') onEdit(c.code === 'yes')
                    else onEdit(c.code, c.code)
                    setEditing(false)
                  }}
                >
                  {tr(c.label, lang)}
                </button>
              ))}
            </div>
          ) : q.type === 'multi_choice' ? (
            <div className="pick" role="group" aria-label={label}>
              {q.choices!.map((c, i) => (
                <button
                  key={c.code}
                  type="button"
                  aria-pressed={picked.includes(c.code)}
                  autoFocus={i === 0}
                  onClick={() => setPicked((p) => (p.includes(c.code) ? p.filter((x) => x !== c.code) : [...p, c.code]))}
                >
                  {picked.includes(c.code) && <Icon name="check" size={14} />}
                  {tr(c.label, lang)}
                </button>
              ))}
            </div>
          ) : q.type === 'long_text' || q.type === 'audio' ? (
            <textarea className="input" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Type the answer" autoFocus />
          ) : (
            <input
              className="input"
              type={q.type === 'date' ? 'date' : 'text'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              inputMode={q.type === 'int' ? 'numeric' : q.type === 'number' ? 'decimal' : 'text'}
              placeholder={q.type === 'int' || q.type === 'number' ? 'Number' : 'Type the answer'}
              autoFocus
            />
          )}
          {q.type !== 'choice' && q.type !== 'yes_no' && (
            <div className="edit-actions">
              <button className="btn btn-quiet btn-sm" type="button" onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button className="btn btn-primary btn-sm" type="submit">
                Save
              </button>
            </div>
          )}
        </form>
      )}
    </li>
  )
}
