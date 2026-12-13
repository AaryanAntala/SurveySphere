import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { loadForm } from '../App'
import { Header, useTitle } from '../components/Header'
import { Icon, type IconName } from '../components/Icon'
import { Menu } from '../components/Menu'
import { LanguageSheet } from '../components/Sheets'
import { api } from '../lib/api'
import { langName } from '../lib/languages'
import { Link, navigate } from '../lib/router'
import { tr, type Form, type Question, type QuestionType } from '../lib/types'

export const TYPES: { type: QuestionType; name: string; icon: IconName; hint: string }[] = [
  { type: 'text', name: 'Short answer', icon: 'pencil', hint: 'A name, a village, a few words' },
  { type: 'long_text', name: 'Paragraph', icon: 'list', hint: 'A longer answer in their own words' },
  { type: 'int', name: 'Whole number', icon: 'hash', hint: 'Age, people, children' },
  { type: 'number', name: 'Decimal number', icon: 'hash', hint: 'Weight, land in acres' },
  { type: 'choice', name: 'One choice', icon: 'radio', hint: 'Pick one option' },
  { type: 'multi_choice', name: 'Several choices', icon: 'checks', hint: 'Pick all that apply' },
  { type: 'yes_no', name: 'Yes / No', icon: 'check', hint: 'Haan or nahi' },
  { type: 'date', name: 'Date', icon: 'calendar', hint: 'Day, month and year' },
  { type: 'audio', name: 'Voice note', icon: 'mic', hint: 'Keep the recording and its words' },
]
const typeInfo = (t: QuestionType) => TYPES.find((x) => x.type === t) ?? TYPES[0]
const hasChoices = (t: QuestionType) => t === 'choice' || t === 'multi_choice'
const rid = () => Math.random().toString(36).slice(2, 8)

type Draft = { id?: string; title: string; language: string; questions: Question[] }

function newQuestion(type: QuestionType, lang: string): Question {
  return {
    id: `q_${rid()}`,
    type,
    label: { [lang]: '' },
    required: true,
    ...(hasChoices(type) ? { choices: [{ code: '', label: { [lang]: '' } }] } : {}),
  }
}

// Choice codes are the stable values stored in answers and CSV. New options get one from their label.
function withCodes(qs: Question[], lang: string): Question[] {
  return qs.map((q) => {
    if (!q.choices) return q
    const used = new Set(q.choices.map((c) => c.code).filter(Boolean))
    const choices = q.choices
      .filter((c) => tr(c.label, lang).trim())
      .map((c, i) => {
        if (c.code) return c
        let code = tr(c.label, lang).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || `opt_${i + 1}`
        while (used.has(code)) code += '_'
        used.add(code)
        return { ...c, code }
      })
    return { ...q, choices }
  })
}

export function FormEditor({ formId }: { formId?: string }) {
  const [form, setForm] = useState<Draft | null>(formId ? null : { title: '', language: localStorage.getItem('sb.formLang') ?? 'en', questions: [] })
  const [active, setActive] = useState<string | null>(null)
  const [save, setSave] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [saveError, setSaveError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [picking, setPicking] = useState<'lang' | null>(null)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef(form)
  latest.current = form
  useTitle(form?.title || (formId ? 'Edit form' : 'New form'))

  useEffect(() => {
    if (!formId) return
    loadForm(formId).then(
      (f: Form) => setForm({ id: f.id, title: tr(f.title, f.language), language: f.language, questions: f.questions }),
      (e) => setError(e.status === 404 ? 'This form doesn’t exist, or isn’t yours.' : e.message),
    )
  }, [formId])

  // ---- Autosave: 700 ms after the last change ----
  const persist = async () => {
    const f = latest.current
    if (!f || !dirty.current) return
    if (!f.title.trim() && !f.questions.some((q) => tr(q.label, f.language).trim())) return // nothing worth saving yet
    dirty.current = false
    setSave('saving')
    const body = {
      title: { [f.language]: f.title.trim() || 'Untitled form' },
      language: f.language,
      questions: withCodes(
        f.questions.filter((q) => tr(q.label, f.language).trim()),
        f.language,
      ),
    }
    try {
      const saved = f.id ? await api.saveForm(f.id, body) : await api.createForm(body)
      if (!f.id) {
        setForm((cur) => (cur ? { ...cur, id: saved.id } : cur))
        history.replaceState(history.state, '', `/forms/${saved.id}/edit`) // keep this editor mounted
      }
      // Adopt generated choice codes without disturbing what's being typed.
      setForm((cur) =>
        cur && {
          ...cur,
          id: saved.id,
          questions: cur.questions.map((q) => {
            const s = saved.questions.find((x) => x.id === q.id)
            if (!s?.choices || !q.choices) return q
            return { ...q, choices: q.choices.map((c) => (c.code ? c : { ...c, code: s.choices!.find((sc) => tr(sc.label, cur.language) === tr(c.label, cur.language))?.code ?? '' })) }
          }),
        },
      )
      setSave(dirty.current ? 'saving' : 'saved')
      setSaveError('')
    } catch (e) {
      dirty.current = true
      setSave('error')
      setSaveError((e as { status?: number }).status === 404 ? 'Saving forms needs the server update (#58).' : (e as Error).message)
    }
  }
  const change = (fn: (d: Draft) => Draft) => {
    setForm((f) => (f ? fn(f) : f))
    dirty.current = true
    setSave('saving')
    clearTimeout(timer.current)
    timer.current = setTimeout(persist, 700)
  }
  useEffect(() => {
    const flush = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        persist()
        e.preventDefault()
      }
    }
    window.addEventListener('beforeunload', flush)
    return () => {
      window.removeEventListener('beforeunload', flush)
      clearTimeout(timer.current)
      persist() // leaving the page in-app: save what's pending
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!form)
    return (
      <>
        <Header backTo="/" title="Edit form" />
        <main className="page">{error ? <p className="banner">{error}</p> : <div className="page-loading" aria-busy="true" />}</main>
      </>
    )

  const L = form.language
  const setQ = (id: string, fn: (q: Question) => Question) => change((f) => ({ ...f, questions: f.questions.map((q) => (q.id === id ? fn(q) : q)) }))
  // From the composer: the question is typed already. Choice questions open so options can be typed next.
  const add = (type: QuestionType, text: string) => {
    const q = { ...newQuestion(type, L), label: { [L]: text } }
    change((f) => ({ ...f, questions: [...f.questions, q] }))
    setActive(hasChoices(type) ? q.id : null)
    return q.id
  }
  const move = (id: string, by: -1 | 1) =>
    change((f) => {
      const qs = [...f.questions]
      const i = qs.findIndex((q) => q.id === id)
      const j = i + by
      if (j < 0 || j >= qs.length) return f
      ;[qs[i], qs[j]] = [qs[j], qs[i]]
      return { ...f, questions: qs }
    })
  const duplicate = (id: string) => {
    const src = form.questions.find((q) => q.id === id)!
    const copy: Question = { ...structuredClone(src), id: `q_${rid()}` }
    change((f) => {
      const i = f.questions.findIndex((q) => q.id === id) + 1
      return { ...f, questions: [...f.questions.slice(0, i), copy, ...f.questions.slice(i)] }
    })
    setActive(copy.id)
  }
  const remove = (id: string) => {
    const i = form.questions.findIndex((q) => q.id === id)
    // A skip rule reading the deleted question could never be true again: drop it, so those questions always show.
    const uses = (q: Question) => !!q.showIf?.match(/answers\.[a-z0-9_]+/g)?.includes(`answers.${id}`)
    const freed = form.questions.filter(uses).map((q) => `“${tr(q.label, L).trim() || 'Untitled question'}”`)
    change((f) => ({ ...f, questions: f.questions.filter((q) => q.id !== id).map((q) => (uses(q) ? { ...q, showIf: undefined } : q)) }))
    setNotice(freed.length ? `${freed.join(', ')} ${freed.length === 1 ? 'was' : 'were'} only asked depending on the deleted question, and will now always be asked.` : '')
    setActive(form.questions[i + 1]?.id ?? form.questions[i - 1]?.id ?? null)
  }

  const startInterview = async () => {
    clearTimeout(timer.current)
    await persist()
    const id = latest.current?.id
    if (id) navigate(`/forms/${id}/start`)
  }

  const saveLabel = { idle: '', saving: 'Saving…', saved: 'Saved', error: 'Not saved' }[save]
  const ready = form.questions.some((q) => tr(q.label, L).trim())

  return (
    <>
      <Header
        backTo="/"
        title={formId ? 'Edit form' : 'New form'}
        actions={
          <>
            <span className="save-state" data-state={save} role="status" title={saveError || undefined}>
              {saveLabel}
            </span>
            {form.id && (
              <Link to={`/forms/${form.id}/responses`} className="btn btn-quiet btn-sm hide-sm">
                Responses
              </Link>
            )}
            <button className="btn btn-primary btn-sm" onClick={startInterview} disabled={!ready}>
              <Icon name="mic" size={16} />
              <span className="hide-sm">Start interview</span>
              <span className="sr-only show-sm">Start</span>
            </button>
          </>
        }
      />
      <main className="page editor">
        {save === 'error' && (
          <p className="banner" role="alert">
            <Icon name="alert" size={18} />
            Couldn’t save: {saveError} Your changes are kept on this page; they’ll save on the next edit.
          </p>
        )}
        {notice && (
          <p className="banner" role="status">
            <Icon name="alert" size={18} />
            {notice}
          </p>
        )}

        <section className="ed-head">
          <label className="sr-only" htmlFor="form-title">
            Form title
          </label>
          <textarea
            id="form-title"
            className="ed-title"
            rows={1}
            placeholder="Untitled form"
            value={form.title}
            onChange={(e) => change((f) => ({ ...f, title: e.target.value.replace(/\n/g, ' ') }))}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            autoFocus={!formId}
          />
          <button className="ed-lang" onClick={() => setPicking('lang')}>
            <span className="k">Form language</span>
            <span className="v">
              {langName(L)}
              <Icon name="down" size={16} />
            </span>
          </button>
          <p className="ed-help">
            Write the questions in this language. Answers are saved in it too, whatever language the respondent speaks.
          </p>
        </section>

        <AiDraft
          language={L}
          open={false}
          onDraft={(title, qs) =>
            change((f) => ({ ...f, title: f.title || title, questions: [...f.questions.filter((q) => tr(q.label, L).trim()), ...qs] }))
          }
        />

        <ol className="ed-list">
          {form.questions.map((q, i) => (
            <QuestionCard
              key={q.id}
              q={q}
              n={i + 1}
              lang={L}
              open={active === q.id}
              first={i === 0}
              last={i === form.questions.length - 1}
              onOpen={() => setActive(q.id)}
              onChange={(fn) => setQ(q.id, fn)}
              onMove={(by) => move(q.id, by)}
              onDuplicate={() => duplicate(q.id)}
              onRemove={() => remove(q.id)}
            />
          ))}
        </ol>

        {form.questions.length === 0 && (
          <p className="ed-empty">Type your first question below and press Enter. Pick its answer type beside it.</p>
        )}
        <Composer onAdd={add} first={form.questions.length === 0} />
      </main>

      {picking === 'lang' && (
        <LanguageSheet
          title="Form language"
          value={L}
          onClose={() => setPicking(null)}
          onPick={(c) => {
            setPicking(null)
            if (c === L) return
            localStorage.setItem('sb.formLang', c)
            // Move every label to the new language key, so what's typed stays.
            const mv = (t: Record<string, string> | undefined) => (t ? { [c]: tr(t, L) } : t)
            change((f) => ({
              ...f,
              language: c,
              questions: f.questions.map((q) => ({
                ...q,
                label: mv(q.label)!,
                help: mv(q.help),
                choices: q.choices?.map((ch) => ({ ...ch, label: mv(ch.label)! })),
              })),
            }))
          }}
        />
      )}
    </>
  )
}

// Guess the answer type from how the question is phrased (English, Hindi, Hinglish). The interviewer can override.
function guessType(text: string): QuestionType | null {
  const t = text.toLowerCase()
  if (/\b(how many|how old|age|number of|kitne|kitni|umar|उम्र|कितने|कितनी)\b/.test(t)) return 'int'
  if (/\b(when|date|kab|tarikh|कब|तारीख)\b/.test(t)) return 'date'
  if (/\b(which of|select all|kaun kaun|कौन कौन)\b/.test(t)) return 'multi_choice'
  if (/\b(how much|income|kitna|amount|rupees|कितना)\b/.test(t)) return 'number'
  if (/\b(describe|explain|tell us|batayein|बताइए|बताएं)\b/.test(t)) return 'long_text'
  if (/^(do|does|is|are|have|has|did|was|were|can)\b|\b(kya|क्या)\b.*\?$/.test(t)) return 'yes_no'
  return null
}

function TypePicker({ value, onPick, compact }: { value: QuestionType; onPick: (t: QuestionType) => void; compact?: boolean }) {
  const info = typeInfo(value)
  return (
    <Menu
      align="right"
      label="Answer type"
      className="type-menu"
      trigger={({ open, toggle, id }) => (
        <button type="button" className="type-chip" onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={`Answer type: ${info.name}`}>
          <Icon name={info.icon} size={16} />
          <span className={compact ? 'hide-sm' : ''}>{info.name}</span>
          <Icon name="down" size={14} />
        </button>
      )}
    >
      {TYPES.map((t) => (
        <button key={t.type} role="menuitemradio" aria-checked={t.type === value} onClick={() => onPick(t.type)}>
          <Icon name={t.icon} size={18} />
          <span className="type-text">
            {t.name}
            <span className="type-hint">{t.hint}</span>
          </span>
          {t.type === value && <Icon name="check" size={16} />}
        </button>
      ))}
    </Menu>
  )
}

/** Pinned to the bottom: type the question, pick its answer type beside it, press Enter. */
function Composer({ onAdd, first }: { onAdd: (t: QuestionType, text: string) => string; first: boolean }) {
  const [text, setText] = useState('')
  const [type, setType] = useState<QuestionType>('text')
  const [picked, setPicked] = useState(false) // a hand-picked type beats the guess
  const input = useRef<HTMLInputElement>(null)
  const shown = picked ? type : (guessType(text) ?? type)
  const submit = () => {
    const t = text.trim()
    if (!t) return input.current?.focus()
    onAdd(shown, t)
    setText('')
    setPicked(false)
    setType('text')
    if (!hasChoices(shown)) input.current?.focus()
  }
  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <Icon name="plus" size={20} />
      <label className="grow">
        <span className="sr-only">New question</span>
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={first ? 'Type a question, e.g. How many people live in your house?' : 'Add a question…'} autoFocus={first} />
      </label>
      <TypePicker
        compact
        value={shown}
        onPick={(t) => {
          setType(t)
          setPicked(true)
          input.current?.focus()
        }}
      />
      <button className="btn btn-primary btn-sm" disabled={!text.trim()}>
        Add
        <kbd className="hide-sm">↵</kbd>
      </button>
    </form>
  )
}

function QuestionCard({
  q,
  n,
  lang,
  open,
  first,
  last,
  onOpen,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
}: {
  q: Question
  n: number
  lang: string
  open: boolean
  first: boolean
  last: boolean
  onOpen: () => void
  onChange: (fn: (q: Question) => Question) => void
  onMove: (by: -1 | 1) => void
  onDuplicate: () => void
  onRemove: () => void
}) {
  const info = typeInfo(q.type)
  const label = tr(q.label, lang)
  const optRefs = useRef<(HTMLInputElement | null)[]>([])
  // Just added from the composer with its text typed: go straight to the first option.
  const freshChoice = !!label && !!q.choices && q.choices.length === 1 && !tr(q.choices[0].label, lang)
  const focusOpt = useRef<number | null>(freshChoice ? 0 : null)
  useEffect(() => {
    if (focusOpt.current !== null) {
      optRefs.current[focusOpt.current]?.focus()
      focusOpt.current = null
    }
  })

  if (!open)
    return (
      <li className="ed-q" data-open="false">
        <button className="ed-q-summary" onClick={onOpen} aria-label={`Edit question ${n}: ${label || 'untitled'}`}>
          <span className="badge num">{n}</span>
          <span className="grow">
            <span className={label ? '' : 'muted'}>{label || 'Untitled question'}</span>
            <span className="ed-q-meta">
              <Icon name={info.icon} size={14} /> {info.name}
              {q.choices?.length ? ` · ${q.choices.filter((c) => tr(c.label, lang)).length} options` : ''}
              {q.required ? '' : ' · optional'}
              {q.showIf ? ' · conditional' : ''}
            </span>
            {q.choices && q.choices.some((c) => tr(c.label, lang)) && (
              <span className="ed-q-opts">
                {q.choices
                  .filter((c) => tr(c.label, lang))
                  .slice(0, 6)
                  .map((c) => (
                    <span key={c.code || tr(c.label, lang)}>{tr(c.label, lang)}</span>
                  ))}
                {q.choices.length > 6 && <span>+{q.choices.length - 6}</span>}
              </span>
            )}
          </span>
          <Icon name="pencil" size={16} />
        </button>
      </li>
    )

  // Editing text in the form language drops that text's other languages: they'd be stale translations.
  const setChoice = (i: number, text: string) =>
    onChange((q) => ({ ...q, choices: q.choices!.map((c, j) => (j === i ? { ...c, label: { [lang]: text } } : c)) }))
  const addChoice = (at: number) => {
    focusOpt.current = at
    onChange((q) => ({ ...q, choices: [...q.choices!.slice(0, at), { code: '', label: { [lang]: '' } }, ...q.choices!.slice(at)] }))
  }
  const removeChoice = (i: number) => {
    focusOpt.current = Math.max(0, i - 1)
    onChange((q) => ({ ...q, choices: q.choices!.filter((_, j) => j !== i) }))
  }
  const optKey = (i: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      addChoice(i + 1)
    } else if (e.key === 'Backspace' && !e.currentTarget.value && q.choices!.length > 1) {
      e.preventDefault()
      removeChoice(i)
    }
  }
  const setType = (type: QuestionType) =>
    onChange((q) => ({
      ...q,
      type,
      choices: hasChoices(type) ? (q.choices?.length ? q.choices : [{ code: '', label: { [lang]: '' } }]) : undefined,
      min: type === 'int' || type === 'number' ? q.min : undefined,
      max: type === 'int' || type === 'number' ? q.max : undefined,
    }))
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v))

  return (
    <li className="ed-q" data-open="true">
      <div className="ed-q-row">
        <span className="badge num" aria-hidden>
          {n}
        </span>
        <label className="grow">
          <span className="sr-only">Question {n}</span>
          <input
            className="ed-q-label"
            placeholder="Type the question"
            value={label}
            onChange={(e) => onChange((q) => ({ ...q, label: { [lang]: e.target.value } }))}
            autoFocus={!freshChoice}
          />
        </label>
        <TypePicker value={q.type} onPick={setType} />
      </div>

      <input
        className="ed-q-help"
        placeholder="Hint for the interviewer (optional)"
        value={tr(q.help, lang)}
        onChange={(e) => onChange((q) => ({ ...q, help: e.target.value ? { [lang]: e.target.value } : undefined }))}
      />

      {hasChoices(q.type) && (
        <ol className="ed-opts">
          {q.choices!.map((c, i) => (
            <li key={i}>
              <span className={q.type === 'choice' ? 'opt-dot' : 'opt-box'} aria-hidden />
              <input
                ref={(el) => {
                  optRefs.current[i] = el
                }}
                placeholder={`Option ${i + 1}`}
                aria-label={`Option ${i + 1}`}
                value={tr(c.label, lang)}
                onChange={(e) => setChoice(i, e.target.value)}
                onKeyDown={optKey(i)}
              />
              {q.choices!.length > 1 && (
                <button className="icon-btn" onClick={() => removeChoice(i)} aria-label={`Remove option ${i + 1}`}>
                  <Icon name="close" size={16} />
                </button>
              )}
            </li>
          ))}
          <li>
            <span className={q.type === 'choice' ? 'opt-dot' : 'opt-box'} aria-hidden />
            <button className="link ed-add-opt" onClick={() => addChoice(q.choices!.length)}>
              Add option
            </button>
            <span className="muted ed-tip">or press Enter</span>
          </li>
        </ol>
      )}

      {(q.type === 'int' || q.type === 'number') && (
        <div className="ed-range">
          <label>
            Lowest
            <input className="input" inputMode="decimal" value={q.min ?? ''} onChange={(e) => onChange((q) => ({ ...q, min: num(e.target.value) }))} placeholder="Any" />
          </label>
          <label>
            Highest
            <input className="input" inputMode="decimal" value={q.max ?? ''} onChange={(e) => onChange((q) => ({ ...q, max: num(e.target.value) }))} placeholder="Any" />
          </label>
        </div>
      )}
      {q.type === 'audio' && <p className="ed-note">The app keeps the respondent’s recording and writes down their words.</p>}
      {q.showIf && <p className="ed-note">Shown only when: <code>{q.showIf}</code></p>}

      <div className="ed-q-foot">
        <label className="switch">
          <input type="checkbox" checked={q.required} onChange={(e) => onChange((q) => ({ ...q, required: e.target.checked }))} />
          <span aria-hidden />
          Required
        </label>
        <span className="grow" />
        <button className="icon-btn" onClick={() => onMove(-1)} disabled={first} aria-label="Move up">
          <Icon name="up" />
        </button>
        <button className="icon-btn" onClick={() => onMove(1)} disabled={last} aria-label="Move down">
          <Icon name="down" />
        </button>
        <button className="icon-btn" onClick={onDuplicate} aria-label="Duplicate question">
          <Icon name="copy" />
        </button>
        <button className="icon-btn" onClick={onRemove} aria-label="Delete question">
          <Icon name="trash" />
        </button>
      </div>
    </li>
  )
}

// Describe the form, typed or spoken, and the AI drafts the questions (POST /api/forms/draft).
// Speech goes through our own speech-to-text (the same Sarvam/Scribe chain as interviews): Chrome's built-in
// recogniser failed silently whenever it couldn't reach Google, so the words never arrived.
function AiDraft({ language, open: startOpen, onDraft }: { language: string; open: boolean; onDraft: (title: string, qs: Question[]) => void }) {
  const [open, setOpen] = useState(startOpen)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [mic, setMic] = useState<'idle' | 'recording' | 'transcribing'>('idle')
  const rec = useRef<MediaRecorder | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => () => rec.current?.stream.getTracks().forEach((t) => t.stop()), [])

  const dictate = async () => {
    if (mic === 'recording') return rec.current?.stop()
    setErr('')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch {
      return setErr('Microphone blocked. Allow it in the browser’s site settings, or type instead.')
    }
    const chunks: Blob[] = []
    const r = (rec.current = new MediaRecorder(stream))
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      setMic('transcribing')
      const t = chunks.length ? await api.stt(new Blob(chunks, { type: r.mimeType || 'audio/webm' }), language).catch(() => null) : null
      setMic('idle')
      if (t?.text) {
        setText((prev) => (prev.trim() ? `${prev.trim()} ${t.text}` : t.text))
        requestAnimationFrame(() => box.current?.focus())
      } else setErr('Couldn’t hear that. Try again a little closer to the mic, or type it.')
    }
    r.start()
    setMic('recording')
  }

  const draft = async () => {
    setBusy(true)
    setErr('')
    try {
      const d = await api.draft(text.trim(), language)
      onDraft(tr(d.title, language), d.questions.map((q) => ({ ...q, id: q.id || `q_${rid()}` })))
      setText('')
      setOpen(false)
    } catch (e) {
      setErr((e as Error).message || 'Couldn’t draft the questions. Add them by hand below.')
    } finally {
      setBusy(false)
    }
  }

  if (!open)
    return (
      <button className="ai-bar" onClick={() => setOpen(true)}>
        <Icon name="sparkle" size={18} />
        <span className="grow">
          <b>Describe your form</b>
          <span className="muted"> and the app writes the questions. Speak or type.</span>
        </span>
        <Icon name="chevron" size={16} />
      </button>
    )
  return (
    <section className="ai-draft" aria-label="Describe your form">
      <div className="ai-row">
        <textarea
          ref={box}
          className="ai-input"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={mic === 'recording' ? 'Listening… tap Stop when done' : 'e.g. Ask the name, age, how many children, whether they have a ration card, and which of these they own: TV, fridge, bike.'}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim().length >= 8) draft()
            if (e.key === 'Escape') setOpen(false)
          }}
        />
        <div className="ai-actions">
          <button className={`btn btn-quiet btn-sm ${mic === 'recording' ? 'is-live' : ''}`} onClick={dictate} disabled={mic === 'transcribing' || busy}>
            <Icon name={mic === 'recording' ? 'stop' : 'mic'} size={16} />
            {mic === 'recording' ? 'Stop' : mic === 'transcribing' ? 'Writing…' : 'Speak'}
          </button>
          <button className="btn btn-primary btn-sm" onClick={draft} disabled={busy || mic !== 'idle' || text.trim().length < 8}>
            {busy ? 'Drafting…' : 'Draft questions'}
          </button>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </div>
      </div>
      {err && <p className="form-error">{err}</p>}
    </section>
  )
}
