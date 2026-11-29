import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FieldRow } from '../components/FieldRow'
import { Header, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { ListenBar } from '../components/ListenBar'
import { api, applyLocal, PipelineUnavailable } from '../lib/api'
import { conflicts, missingRequired, statusOf, visibleQuestions } from '../lib/form'
import { langName } from '../lib/languages'
import { Listener } from '../lib/listener'
import { speak, stopSpeaking } from '../lib/speak'
import { tr, type Answer, type Form, type Health, type LogEntry, type Question, type Session, type TurnResult } from '../lib/types'

type Toast = { id: number; text: string }
// survey/demo_script.json (Kanav, #38): ask = interviewer question, answer = respondent, command = interviewer command.
type DemoTurn = { kind: 'ask' | 'answer' | 'command'; text: string; en?: string; questionId?: string }
type Translated = Record<string, { label: string; choices?: Record<string, string> }>

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let localIds = 0
const localEntry = (speaker: LogEntry['speaker'], text: string, extra: Partial<LogEntry> = {}): LogEntry => ({
  id: `local-${++localIds}`,
  turn: 0,
  at: new Date().toISOString(),
  speaker,
  text,
  filled: [],
  ...extra,
})

/**
 * The live interview. While recording nothing is spoken and nothing pops up: unsure and conflicting
 * answers are only marked in the form. Finish opens "Before you finish", which says what was missed
 * and lets the interviewer continue or save.
 */
export function Interview({
  form,
  initial,
  health,
  demo,
  review = false,
  ask = 'me',
  fill = 'live',
  onDone,
}: {
  form: Form
  initial: Session
  health: Health | null
  demo: boolean
  review?: boolean
  /** 'app': the app reads each question aloud in the respondent's language and waits for the answer. */
  ask?: 'me' | 'app'
  /** 'after': nothing fills while talking; the recording is processed when the interview finishes. */
  fill?: 'live' | 'after'
  onDone: (s: Session) => void
}) {
  const formLang = form.language
  const L = useCallback((t: Record<string, string> | undefined) => tr(t, formLang), [formLang])
  useTitle(demo ? 'Demo interview' : L(form.title))
  const [session, setSession] = useState(initial)
  const [mode, setMode] = useState<'listen' | 'review'>(review || initial.status === 'review' ? 'review' : 'listen')
  const [tab, setTab] = useState<'form' | 'log'>('form')
  const [paused, setPaused] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [busy, setBusy] = useState(0)
  const [log, setLog] = useState<LogEntry[]>(initial.log ?? [])
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [toasts, setToasts] = useState<Toast[]>([])
  const [checklist, setChecklist] = useState<string[]>([]) // missed questions, after "Continue interview"
  const [translated, setTranslated] = useState<Translated | null>(null)
  const listener = useRef<Listener | null>(null)
  const logEl = useRef<HTMLOListElement>(null)
  const toastId = useRef(0)
  const demoStopped = useRef(false)
  const warnedPipeline = useRef(false)
  const onCommand = useRef<(c: TurnResult['command']) => void>(() => {})
  const sessionRef = useRef(session)
  sessionRef.current = session
  const guided = ask === 'app' && !demo
  const later = fill === 'after' && !demo
  const queue = useRef<{ audio?: Blob; transcript?: string; askedQuestionId?: string }[]>([])
  const [recorded, setRecorded] = useState(0)
  const [filling, setFilling] = useState<{ done: number; total: number } | null>(null)
  const [asking, setAsking] = useState<{ id: string; phase: 'speaking' | 'listening' } | null>(null)
  const askingRef = useRef<string | null>(null)
  const tries = useRef(new Map<string, number>())
  const skipped = useRef(new Set<string>())

  // System problems only (mic, network). Never spoken.
  const toast = useCallback((text: string) => {
    const id = ++toastId.current
    setToasts((t) => [...t.slice(-1), { id, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5200)
  }, [])

  const markFresh = (ids: string[]) => {
    setFresh(new Set(ids))
    setTimeout(() => setFresh(new Set()), 1100)
  }

  // ---- Read a question aloud in the respondent's language ----
  const respLang = session.language
  useEffect(() => {
    if (demo || respLang === formLang || form.questions.every((q) => q.label[respLang])) return
    api
      .translate(form.id, respLang)
      .then((r) => setTranslated(r.questions))
      .catch(() => {})
  }, [demo, form, formLang, respLang])
  const spoken = (q: Question) => {
    const own = q.label[respLang] ?? translated?.[q.id]?.label
    let text = own ?? L(q.label)
    if (q.choices?.length && (q.type === 'choice' || q.type === 'multi_choice')) {
      const opts = q.choices.map((c) => c.label[respLang] ?? translated?.[q.id]?.choices?.[c.code] ?? L(c.label))
      text += ` ${opts.join(', ')}?`
    }
    return { text, lang: own ? respLang : formLang, translatedLabel: own }
  }
  const readAloud = (q: Question) => {
    const { text, lang } = spoken(q)
    return speak(text, lang)
  }

  const addTurn = useCallback((r: TurnResult, fallbackText?: string) => {
    setSession(r.session)
    if (r.updates.length) markFresh(r.updates.map((u) => u.questionId))
    if (r.log?.length) setLog((l) => [...l, ...r.log!])
    else if (r.transcript || fallbackText)
      setLog((l) => [
        ...l,
        localEntry('respondent', r.transcript || fallbackText!, { filled: r.updates.map((u) => u.questionId), clipId: r.updates[0]?.clipId, turn: r.session.turns }),
      ])
    onCommand.current(r.command)
  }, [])

  // ---- Live (real mic) pipeline ----
  const onSegment = useCallback(
    async (seg: { audio?: Blob; transcript?: string }) => {
      const askedQuestionId = askingRef.current ?? undefined
      if (later) {
        // Fill after the interview: keep the part, show it in the log, process at Finish.
        queue.current.push({ ...seg, askedQuestionId })
        setRecorded(queue.current.length)
        setLog((l) => [...l, localEntry('respondent', seg.transcript ?? `Recorded part ${queue.current.length} · ${Math.max(1, Math.round((seg as { ms?: number }).ms ?? 0) / 1000).toFixed(0)} s`, { language: 'rec' })])
        if (guided) afterAnswer.current(false)
        return
      }
      setBusy((b) => b + 1)
      try {
        const r = await api.turn(sessionRef.current, { ...seg, askedQuestionId })
        addTurn(r, seg.transcript)
        if (guided) afterAnswer.current(!!askedQuestionId && !!r.session.answers[askedQuestionId])
      } catch (e) {
        if (seg.transcript) setLog((l) => [...l, localEntry('respondent', seg.transcript!)])
        if (e instanceof PipelineUnavailable) {
          if (!warnedPipeline.current) toast('Answer filling isn’t connected. Tap a value to type it.')
          warnedPipeline.current = true
        } else toast('Couldn’t process that part. It was skipped; carry on.')
      } finally {
        setBusy((b) => b - 1)
      }
    },
    [addTurn, toast, later, guided],
  )

  // ---- The app asks: speak a question, listen for the answer, move on ----
  const nextToAsk = (): Question | undefined => {
    const s = sessionRef.current
    const open = visibleQuestions(form, s.answers).filter((q) => !s.answers[q.id] && !skipped.current.has(q.id))
    return open.find((q) => q.required) ?? open[0]
  }
  const askQuestion = async (q: Question | undefined) => {
    if (!q) {
      askingRef.current = null
      setAsking(null)
      await speak(respLang === 'hi' ? 'बस, सारे सवाल हो गए। धन्यवाद!' : 'That was the last question. Thank you!', respLang === 'hi' ? 'hi' : formLang)
      finishRef.current(false)
      return
    }
    askingRef.current = q.id
    setAsking({ id: q.id, phase: 'speaking' })
    listener.current?.pause() // don't record our own voice
    await readAloud(q)
    if (askingRef.current !== q.id) return // skipped or finished meanwhile
    setAsking({ id: q.id, phase: 'listening' })
    listener.current?.resume()
  }
  // After each answer: filled → next question; not filled → ask once more, then skip.
  const afterAnswer = useRef<(filled: boolean) => void>(() => {})
  afterAnswer.current = (filled) => {
    const id = askingRef.current
    if (!id) return
    if (later || filled) return void askQuestion(nextToAsk())
    const n = (tries.current.get(id) ?? 0) + 1
    tries.current.set(id, n)
    if (n >= 2) skipped.current.add(id)
    askQuestion(n >= 2 ? nextToAsk() : form.questions.find((q) => q.id === id))
  }
  const finishRef = useRef<(byHand?: boolean) => void>(() => {})

  // ---- Demo: plays survey/demo_script.json through the real server pipeline (no mic, no keys) ----
  const runDemo = useCallback(
    async (cancelled: () => boolean) => {
      const script = await api.demoScript(form.id).catch(() => null)
      if (!script) return toast('No demo script found.')
      let asked: string | undefined
      for (const t of script.turns as DemoTurn[]) {
        const talkMs = Math.min(4200, 900 + t.text.length * 38)
        const start = performance.now()
        while (performance.now() - start < talkMs) {
          if (cancelled()) return
          setLevel(0.25 + Math.random() * 0.6)
          await sleep(90)
        }
        setLevel(0)
        if (t.kind === 'ask') {
          asked = t.questionId
          setLog((l) => [...l, localEntry('interviewer', t.text, { translation: t.en })])
        } else {
          setBusy((b) => b + 1)
          try {
            const r = await api.turn(sessionRef.current, { transcript: t.text, askedQuestionId: t.kind === 'answer' ? asked : undefined })
            if (!r.log?.length)
              r.log = [localEntry(t.kind === 'answer' ? 'respondent' : 'interviewer', t.text, { translation: t.en, filled: r.updates.map((u) => u.questionId) })]
            addTurn(r)
          } catch {
            toast('Demo turn failed: is the server running?')
          } finally {
            setBusy((b) => b - 1)
          }
        }
        if (cancelled()) return
        await sleep(700)
      }
    },
    [form.id, addTurn, toast],
  )

  const startListening = useCallback(() => {
    const audio = health?.providers.stt.some((p) => p.ready)
    const kind = audio ? 'audio' : Listener.browserSpeechAvailable() ? 'browser' : null
    if (!kind) return toast('This browser can’t listen. Use Chrome, or tap values to type answers.')
    const l = new Listener(kind, sessionRef.current.language, {
      onLevel: setLevel,
      onSegment,
      onError: (k) => toast(k === 'denied' ? 'Microphone blocked. Allow it in the browser’s site settings, then press resume.' : 'Couldn’t start the microphone.'),
    })
    listener.current = l
    l.start()
  }, [health, onSegment, toast])

  // The demo plays once and keeps going through review (its last turn is the spoken "haan").
  useEffect(() => {
    if (!demo) return
    let stop = false
    runDemo(() => stop || demoStopped.current)
    return () => void (stop = true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (mode !== 'listen' || demo) return
    startListening()
    if (guided) setTimeout(() => askQuestion(nextToAsk()), 600)
    return () => {
      listener.current?.stop()
      listener.current = null
    }
    // Start once per listening stretch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  // Warn before closing the tab mid-interview.
  useEffect(() => {
    if (mode !== 'listen' || demo) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [mode, demo])

  useEffect(() => {
    const el = logEl.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log.length])

  useEffect(() => {
    if (paused || mode !== 'listen') return
    const t = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [paused, mode])

  const togglePause = useCallback(() => {
    setPaused((p) => {
      if (p) listener.current?.resume()
      else listener.current?.pause()
      return !p
    })
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (e.code === 'Space' && mode === 'listen' && !['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(tag)) {
        e.preventDefault()
        togglePause()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, togglePause])

  // ---- Derived form state ----
  const qs = useMemo(() => visibleQuestions(form, session.answers), [form, session.answers])
  const found = useMemo(() => conflicts(form, session.answers), [form, session.answers])
  const conflictIds = useMemo(() => new Set(found.flatMap((c) => c.questionIds)), [found])
  const conflictById = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of found) for (const id of c.questionIds) m.set(id, L(c.message))
    return m
  }, [found, L])
  const missing = useMemo(() => missingRequired(form, session.answers), [form, session.answers])
  const unsure = qs.filter((q) => statusOf(q, session, conflictIds) === 'unsure')
  const answered = qs.filter((q) => session.answers[q.id]).length
  const next = missing[0]
  const stillToAsk = checklist.filter((id) => !session.answers[id] || statusOf(form.questions.find((q) => q.id === id)!, session, conflictIds) === 'unsure')

  const edit = async (q: Question, value: Answer['value'], code?: string) => {
    const a: Answer = { questionId: q.id, value, code, evidence: '', confidence: 1, turn: session.turns, source: 'manual' }
    try {
      setSession(await api.setAnswer(session, a))
    } catch {
      setSession((s) => applyLocal(s, [a]))
    }
    markFresh([q.id])
  }

  const summary = (): string => {
    const parts: string[] = []
    if (missing.length) parts.push(`You didn't ask ${missing.length === 1 ? 'one question' : `${missing.length} questions`}: ${missing.map((q) => L(q.label)).join(', ')}.`)
    if (found.length) parts.push(`${found.length === 1 ? 'One answer conflicts' : `${found.length} answers conflict`}: ${found.map((c) => L(c.message)).join(' ')}`)
    if (unsure.length) parts.push(`Not sure about ${unsure.map((q) => L(q.label)).join(', ')}.`)
    return parts.join(' ')
  }

  // byHand: the Finish button also stops a running demo; a spoken "khatam karo" lets it play on to "haan".
  const finish = async (byHand = true) => {
    if (byHand) demoStopped.current = true
    askingRef.current = null
    setAsking(null)
    setToasts([])
    stopSpeaking()
    listener.current?.stop()
    listener.current = null
    setPaused(false)
    setLevel(0)
    setTab('form')
    window.scrollTo({ top: 0, behavior: 'smooth' })
    if (queue.current.length) {
      // Fill after the interview: process every recorded part now, in order.
      const parts = queue.current.splice(0)
      setRecorded(0)
      setLog((l) => l.filter((e) => e.language !== 'rec'))
      setFilling({ done: 0, total: parts.length })
      for (let i = 0; i < parts.length; i++) {
        try {
          const r = await api.turn(sessionRef.current, parts[i])
          r.command = null
          addTurn(r, parts[i].transcript)
        } catch {
          /* a failed part is skipped; the rest still fill */
        }
        setFilling({ done: i + 1, total: parts.length })
      }
      setFilling(null)
    }
    setMode('review')
  }
  finishRef.current = finish

  // Entering review: say what's missing, once the form has finished filling.
  const announced = useRef(review || initial.status === 'review')
  useEffect(() => {
    if (mode !== 'review') {
      announced.current = false
      return
    }
    if (announced.current || filling) return
    announced.current = true
    speak(summary() || 'All questions are answered. Check the answers, then save.', formLang)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, filling])

  const continueInterview = () => {
    setChecklist([...missing.map((q) => q.id), ...unsure.map((q) => q.id)])
    skipped.current.clear()
    tries.current.clear()
    setMode('listen')
  }

  const save = async () => {
    const done = await api.confirm(session).catch(() => ({ ...session, status: 'confirmed' as const }))
    onDone(done)
  }

  onCommand.current = (c) => {
    if (c === 'finish' && mode === 'listen') finish(false)
    else if (c === 'confirm' && mode === 'review') save()
  }

  const flip = (e: LogEntry) => {
    const other = e.speaker === 'interviewer' ? 'respondent' : 'interviewer'
    setLog((l) => l.map((x) => (x.id === e.id ? { ...x, speaker: other } : x)))
    if (!e.id.startsWith('local-')) api.flipSpeaker(session, e).catch(() => {})
  }
  const jumpTo = (id: string) => {
    setTab('form')
    requestAnimationFrame(() => document.getElementById(`f-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
    markFresh([id])
  }

  const rank = (q: Question) => {
    const s = statusOf(q, session, conflictIds)
    return s === 'conflict' ? 0 : s === 'unsure' ? 1 : s === 'empty' ? 2 : 3
  }
  const ordered = mode === 'review' ? [...qs].sort((a, b) => rank(a) - rank(b)) : qs
  const problems = missing.length + found.length + unsure.length
  const qLabel = (id: string) => L(form.questions.find((q) => q.id === id)?.label)
  const who = [session.respondent, langName(respLang)].filter(Boolean).join(' · ')

  return (
    <>
      <Header backTo="/" title={demo ? 'Demo interview' : L(form.title)} actions={who ? <span className="iv-who">{who}</span> : undefined} />
      <div className="iv-tabs" role="tablist" aria-label="Interview view">
        <button role="tab" aria-selected={tab === 'form'} onClick={() => setTab('form')}>
          Form{' '}
          <span className="num">
            {answered}/{qs.length}
          </span>
        </button>
        <button role="tab" aria-selected={tab === 'log'} onClick={() => setTab('log')}>
          Conversation <span className="num">{log.length}</span>
        </button>
      </div>
      <main className="interview" data-tab={tab}>
        <section className="iv-form" aria-label="Survey form">
          <div className="sticky">
            {mode === 'listen' ? (
              <ListenBar paused={paused} seconds={seconds} level={level} busy={busy > 0} onToggle={togglePause} onFinish={() => finish()} />
            ) : (
              <div className="finish-panel" role="region" aria-label="Before you finish">
                <div className="finish-head">
                  <h2>{problems ? 'Before you finish' : 'Everything is answered'}</h2>
                  <button className="icon-btn" onClick={() => speak(summary() || 'All questions are answered.', formLang)} aria-label="Say this again">
                    <Icon name="speaker" />
                  </button>
                </div>
                {missing.length > 0 && (
                  <div className="finish-group">
                    <h3>Not asked yet · {missing.length}</h3>
                    <ul>
                      {missing.map((q) => (
                        <li key={q.id}>
                          <button className="finish-q" onClick={() => jumpTo(q.id)}>
                            {L(q.label)}
                          </button>
                          <button className="icon-btn" onClick={() => readAloud(q)} aria-label={`Read “${L(q.label)}” to the respondent`}>
                            <Icon name="speaker" size={18} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {found.length > 0 && (
                  <div className="finish-group" data-kind="conflict">
                    <h3>Answers that conflict · {found.length}</h3>
                    <ul>
                      {found.map((c) => (
                        <li key={c.id}>
                          <button className="finish-q" onClick={() => jumpTo(c.questionIds[0])}>
                            {L(c.message)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {unsure.length > 0 && (
                  <div className="finish-group" data-kind="unsure">
                    <h3>Not sure · {unsure.length}</h3>
                    <ul>
                      {unsure.map((q) => (
                        <li key={q.id}>
                          <button className="finish-q" onClick={() => jumpTo(q.id)}>
                            {L(q.label)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="finish-actions">
                  <button className={`btn ${problems ? 'btn-primary' : 'btn-quiet'}`} onClick={continueInterview}>
                    <Icon name="mic" size={18} />
                    Continue interview
                  </button>
                  <button className={`btn ${problems ? 'btn-quiet' : 'btn-primary'}`} onClick={save}>
                    {problems ? 'Finish anyway' : 'Save interview'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {mode === 'listen' && stillToAsk.length > 0 && (
            <div className="still" aria-live="polite">
              <b>Still to ask</b>
              <ul>
                {stillToAsk.map((id) => (
                  <li key={id}>
                    <button onClick={() => jumpTo(id)}>{qLabel(id)}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {mode === 'listen' && (
            <div className="progress">
              <span className="num">
                {answered} of {qs.length}
              </span>
              <span className="track" aria-hidden>
                <span className="fill" style={{ display: 'block', transform: `scaleX(${qs.length ? answered / qs.length : 0})` }} />
              </span>
            </div>
          )}

          {filling && (
            <div className="filling" role="status">
              <span className="spinner" aria-hidden />
              <div className="grow">
                <b>Filling the form</b>
                <span className="muted">
                  Part {filling.done} of {filling.total}
                </span>
              </div>
              <span className="track" aria-hidden>
                <span className="fill" style={{ display: 'block', transform: `scaleX(${filling.done / filling.total})` }} />
              </span>
            </div>
          )}

          {mode === 'listen' && later && (
            <p className="later-note">
              <Icon name="mic" size={16} />
              Recording only. The form fills when you press Finish.
              {recorded > 0 && <b className="num"> {recorded} part{recorded === 1 ? '' : 's'} recorded</b>}
            </p>
          )}

          {mode === 'listen' && guided && asking && (() => {
            const q = form.questions.find((x) => x.id === asking.id)!
            const sp = spoken(q)
            return (
              <div className="asking" data-phase={asking.phase} aria-live="polite">
                <div className="asking-top">
                  <span className="asking-state">
                    <span className="asking-dot" aria-hidden />
                    {asking.phase === 'speaking' ? 'Asking' : 'Listening for the answer'}
                  </span>
                  <span className="muted num">
                    {form.questions.indexOf(q) + 1} / {form.questions.length}
                  </span>
                </div>
                <p className="asking-q" lang={sp.translatedLabel ? respLang : formLang}>
                  {sp.translatedLabel ?? L(q.label)}
                </p>
                {sp.translatedLabel && sp.translatedLabel !== L(q.label) && <p className="asking-alt">{L(q.label)}</p>}
                <div className="asking-actions">
                  <button className="btn btn-quiet btn-sm" onClick={() => askQuestion(q)}>
                    <Icon name="speaker" size={16} />
                    Repeat
                  </button>
                  <button
                    className="btn btn-quiet btn-sm"
                    onClick={() => {
                      skipped.current.add(q.id)
                      askQuestion(nextToAsk())
                    }}
                  >
                    Skip
                  </button>
                </div>
              </div>
            )
          })()}

          {mode === 'listen' && !guided && next && !stillToAsk.length && (
            <div className="next">
              <b>Next</b>
              <div className="q grow">{L(next.label)}</div>
              <button className="icon-btn" onClick={() => readAloud(next)} aria-label={`Read “${L(next.label)}” to the respondent in ${langName(respLang)}`}>
                <Icon name="speaker" size={18} />
              </button>
            </div>
          )}

          <ol className="form">
            {ordered.map((q) => (
              <FieldRow
                key={q.id}
                index={form.questions.indexOf(q) + 1}
                q={q}
                lang={formLang}
                answer={session.answers[q.id]}
                status={statusOf(q, session, conflictIds)}
                conflict={conflictById.get(q.id)}
                fresh={fresh.has(q.id)}
                lead={fresh.has(q.id) && ordered.find((x) => fresh.has(x.id))?.id === q.id}
                onEdit={(v, code) => edit(q, v, code)}
                onSpeak={() => readAloud(q)}
              />
            ))}
          </ol>
        </section>

        <aside className="iv-log" aria-label="Conversation">
          <h2>Conversation</h2>
          <ol ref={logEl} aria-live="polite">
            {log.length === 0 && <li className="empty">Each thing said appears here, marked Interviewer or Respondent.</li>}
            {log.map((e) => (
              <li key={e.id} className="bubble" data-speaker={e.speaker}>
                <div className="bubble-head">
                  <button className="who" onClick={() => flip(e)} title="Wrong speaker? Tap to switch">
                    {e.speaker === 'interviewer' ? 'Interviewer' : 'Respondent'}
                    <Icon name="swap" size={12} />
                  </button>
                  <time dateTime={e.at}>{new Date(e.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</time>
                </div>
                <p lang={e.language ?? respLang}>{e.text}</p>
                {e.translation && e.translation !== e.text && <p className="bubble-tr">{e.translation}</p>}
                {(e.clipId || e.filled.length > 0) && (
                  <div className="bubble-foot">
                    {e.clipId && (
                      <button className="play" onClick={() => new Audio(api.clipUrl(e.clipId!)).play()} aria-label="Play this part">
                        <Icon name="play" size={12} />
                      </button>
                    )}
                    {e.filled.map((id) => (
                      <button key={id} className="chip" onClick={() => jumpTo(id)}>
                        <Icon name="check" size={12} />
                        {qLabel(id)}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </aside>

        <div className="toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast" data-kind="info" role="status">
              <Icon name="mic" size={18} />
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      </main>
    </>
  )
}
