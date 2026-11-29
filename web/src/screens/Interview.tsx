import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FieldRow } from '../components/FieldRow'
import { Icon } from '../components/Icon'
import { ListenBar } from '../components/ListenBar'
import { api, applyLocal, PipelineUnavailable } from '../lib/api'
import { conflicts, missingRequired, statusOf, visibleQuestions } from '../lib/form'
import { Listener } from '../lib/listener'
import { speak } from '../lib/speak'
import { tr, type Answer, type Form, type Health, type Session, type Text, type TurnResult } from '../lib/types'
import { Header, useTitle } from '../components/Header'

type Line = { who?: 'interviewer' | 'respondent'; text: string }
type Toast = { id: number; kind: 'conflict' | 'unsure' | 'missing' | 'info'; text: string }
// survey/demo_script.json (Kanav, #38): ask = interviewer question, answer = respondent, command = interviewer command.
type DemoTurn = { kind: 'ask' | 'answer' | 'command'; text: string; en?: string; questionId?: string }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function Interview({
  form: survey,
  initial,
  health,
  demo,
  review = false,
  onDone,
}: {
  form: Form
  initial: Session
  health: Health | null
  demo: boolean
  review?: boolean
  onDone: (s: Session) => void
}) {
  useTitle(demo ? 'Demo interview' : 'Interview')
  const L = (t: Text | undefined) => tr(t, survey.language)
  const [session, setSession] = useState(initial)
  const [mode, setMode] = useState<'listen' | 'review'>(review || initial.status === 'review' ? 'review' : 'listen')
  const [paused, setPaused] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [busy, setBusy] = useState(0)
  const [lines, setLines] = useState<Line[]>([])
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [toasts, setToasts] = useState<Toast[]>([])
  const listener = useRef<Listener | null>(null)
  const convo = useRef<HTMLOListElement>(null)
  const toastId = useRef(0)
  const demoStopped = useRef(false)
  const warnedPipeline = useRef(false)
  const spokenConflicts = useRef(new Set<string>())
  // Spoken commands ("khatam karo", "haan") act on the same handlers as the buttons.
  const onCommand = useRef<(c: TurnResult['command']) => void>(() => {})
  const sessionRef = useRef(session)
  sessionRef.current = session
  const promptLang = session.language === 'hi' ? 'hi' : 'en'

  const toast = useCallback((kind: Toast['kind'], text: string, say = false) => {
    const id = ++toastId.current
    setToasts((t) => [...t.slice(-2), { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5200)
    if (say) speak(text, promptLang)
  }, [promptLang])

  // Mark fields that just changed so they glow briefly.
  const markFresh = (ids: string[]) => {
    setFresh(new Set(ids))
    setTimeout(() => setFresh(new Set()), 1100)
  }

  const applyUpdates = useCallback((updates: Answer[]) => {
    if (!updates.length) return
    markFresh(updates.map((u) => u.questionId))
    for (const u of updates) {
      const q = survey.questions.find((q) => q.id === u.questionId)
      if (q && u.confidence < 0.6) toast('unsure', `${L(q.label)}: not sure. Please confirm with the respondent.`)
    }
  }, [survey, toast])

  // ---- Live (real mic) pipeline ----
  const onSegment = useCallback(async (seg: { audio?: Blob; transcript?: string }) => {
    setBusy((b) => b + 1)
    try {
      const r = await api.turn(sessionRef.current, seg)
      if (r.transcript) setLines((l) => [...l, { text: r.transcript }])
      setSession(r.session)
      applyUpdates(r.updates)
      onCommand.current(r.command)
    } catch (e) {
      if (seg.transcript) setLines((l) => [...l, { text: seg.transcript! }])
      if (e instanceof PipelineUnavailable) {
        if (!warnedPipeline.current) toast('info', 'Answer filling isn’t connected yet. Tap a value to type it, or try the demo.')
        warnedPipeline.current = true
      } else toast('info', 'Couldn’t process that part. It was skipped; carry on.')
    } finally {
      setBusy((b) => b - 1)
    }
  }, [applyUpdates, toast])

  // ---- Demo: plays survey/demo_script.json through the real server pipeline (no mic, no keys) ----
  const runDemo = useCallback(async (cancelled: () => boolean) => {
    const script = await api.demoScript(survey.id).catch(() => null)
    if (!script) return toast('info', 'No demo script found.')
    let asked: string | undefined
    for (const t of script.turns as DemoTurn[]) {
      // Simulated voice level while "speaking"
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
        setLines((l) => [...l, { who: 'interviewer', text: t.text }])
      } else {
        setLines((l) => [...l, { who: t.kind === 'answer' ? 'respondent' : 'interviewer', text: t.text }])
        setBusy((b) => b + 1)
        try {
          const r = await api.turn(sessionRef.current, { transcript: t.text, askedQuestionId: t.kind === 'answer' ? asked : undefined })
          setSession(r.session)
          applyUpdates(r.updates)
          onCommand.current(r.command)
        } catch {
          toast('info', 'Demo turn failed: is the server running?')
        } finally {
          setBusy((b) => b - 1)
        }
      }
      if (cancelled()) return
      await sleep(700)
    }
    if (!cancelled()) toast('info', 'Demo finished. Press Finish to review the form.')
  }, [survey.id, applyUpdates, toast])

  useEffect(() => {
    let stop = false
    if (demo) {
      runDemo(() => stop || demoStopped.current)
      return () => void (stop = true)
    }
    const audio = health?.providers.stt.some((p) => p.ready)
    const mode = audio ? 'audio' : Listener.browserSpeechAvailable() ? 'browser' : null
    if (!mode) {
      toast('info', 'This browser can’t listen. Use Chrome, or tap values to type answers.')
      return
    }
    const l = new Listener(mode, session.language, {
      onLevel: setLevel,
      onSegment,
      onError: (k) =>
        toast('info', k === 'denied' ? 'Microphone blocked. Allow it in the browser’s site settings, then press resume.' : 'Couldn’t start the microphone.'),
    })
    listener.current = l
    l.start()
    return () => l.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep the newest line of the conversation in view.
  useEffect(() => {
    const el = convo.current
    if (el) el.scrollTop = el.scrollHeight // scroll only the panel, never the page
  }, [lines.length])

  // Timer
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

  // Space = pause/resume (not while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (e.code === 'Space' && mode === 'listen' && tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA' && tag !== 'BUTTON') {
        e.preventDefault()
        togglePause()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, togglePause])

  // ---- Derived form state ----
  const qs = useMemo(() => visibleQuestions(survey, session.answers), [survey, session.answers])
  const found = useMemo(() => conflicts(survey, session.answers), [survey, session.answers])
  const conflictById = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of found) for (const id of c.questionIds) m.set(id, L(c.message))
    return m
  }, [found])
  const missing = useMemo(() => missingRequired(survey, session.answers), [survey, session.answers])
  const answered = qs.filter((q) => session.answers[q.id]).length
  const next = missing[0]

  // Speak each new contradiction once, while the respondent is still there.
  useEffect(() => {
    for (const c of found) {
      if (spokenConflicts.current.has(c.id)) continue
      spokenConflicts.current.add(c.id)
      toast('conflict', tr(c.message, promptLang), true)
    }
    for (const id of [...spokenConflicts.current]) if (!found.some((c) => c.id === id)) spokenConflicts.current.delete(id)
  }, [found, promptLang, toast])

  const edit = async (q: (typeof qs)[number], value: Answer['value'], code?: string) => {
    const a: Answer = { questionId: q.id, value, code, evidence: '', confidence: 1, turn: session.turns, source: 'manual' }
    try {
      setSession(await api.setAnswer(session, a))
    } catch {
      setSession((s) => applyLocal(s, [a]))
    }
    markFresh([q.id])
  }

  // byHand: the Finish button also stops a running demo; a spoken "khatam karo" lets it play on to "haan".
  const finish = (byHand = true) => {
    if (byHand) demoStopped.current = true
    setToasts([])
    window.speechSynthesis?.cancel()
    listener.current?.stop()
    listener.current = null
    setPaused(true)
    setLevel(0)
    setMode('review')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const keepListening = () => {
    setMode('listen')
    setPaused(false)
    if (!demo) {
      const audio = health?.providers.stt.some((p) => p.ready)
      const l = new Listener(audio ? 'audio' : 'browser', session.language, { onLevel: setLevel, onSegment, onError: () => toast('info', 'Couldn’t start the microphone.') })
      listener.current = l
      l.start()
    }
  }

  // Review order: problems first, then missing, then the rest.
  const rank = (id: string) => {
    const s = statusOf(qs.find((q) => q.id === id)!, session, new Set(conflictById.keys()))
    return s === 'conflict' ? 0 : s === 'unsure' ? 1 : s === 'empty' ? 2 : 3
  }
  const ordered = mode === 'review' ? [...qs].sort((a, b) => rank(a.id) - rank(b.id)) : qs
  const unsure = qs.filter((q) => statusOf(q, session, new Set(conflictById.keys())) === 'unsure').length
  const confirm = async () => {
    const done = await api.confirm(session).catch(() => ({ ...session, status: 'confirmed' as const }))
    onDone(done)
  }

  onCommand.current = (c) => {
    if (c === 'finish') finish(false)
    else if (c === 'confirm' && mode === 'review') confirm()
  }

  return (
    <>
    <Header backTo="/" title={demo ? 'Demo interview' : L(survey.title)} />
    <main className="interview">
      <section aria-label="Survey form">
        <div className="sticky">
          {mode === 'listen' ? (
            <ListenBar paused={paused} seconds={seconds} level={level} busy={busy > 0} onToggle={togglePause} onFinish={() => finish()} />
          ) : (
            <div className="reviewbar">
              <div className="grow">
                <h2>Check before you leave</h2>
                <p>
                  {answered} of {qs.length} answered
                  {found.length > 0 && ` · ${found.length} to fix`}
                  {unsure > 0 && ` · ${unsure} unsure`}
                  {missing.length > 0 && ` · ${missing.length} missing`}
                </p>
              </div>
              <button className="btn btn-quiet" onClick={keepListening}>Keep listening</button>
              <button className="btn btn-primary" onClick={confirm}>
                {missing.length || found.length ? 'Confirm anyway' : 'Confirm interview'}
              </button>
            </div>
          )}
          {mode === 'listen' && lines.length > 0 && <p className="lastline" lang="hi">“{lines[lines.length - 1].text}”</p>}
        </div>

        <div className="progress">
          <span className="num">{answered} of {qs.length}</span>
          <span className="track" aria-hidden>
            <span className="fill" style={{ display: 'block', transform: `scaleX(${qs.length ? answered / qs.length : 0})` }} />
          </span>
        </div>

        {mode === 'listen' && next && (
          <div className="next" aria-live="polite">
            <b>Ask next</b>
            <div>
              <div className="q">{L(next.label)}</div>
            </div>
          </div>
        )}

        <ol className="form">
          {ordered.map((q) => (
            <FieldRow
              key={q.id}
              index={survey.questions.indexOf(q) + 1}
              q={q}
              lang={survey.language}
              answer={session.answers[q.id]}
              status={statusOf(q, session, new Set(conflictById.keys()))}
              conflict={conflictById.get(q.id)}
              fresh={fresh.has(q.id)}
              lead={fresh.has(q.id) && ordered.find((x) => fresh.has(x.id))?.id === q.id}
              onEdit={(v, code) => edit(q, v, code)}
            />
          ))}
        </ol>
      </section>

      <aside className="convo" aria-label="Conversation">
        <h2>Conversation</h2>
        <ol aria-live="polite" ref={convo}>
          {lines.length === 0 && <li className="empty">What’s said appears here as the interview goes on.</li>}
          {lines.map((l, i) => (
            <li key={i} lang="hi">
              {l.who && <span className="who">{l.who === 'interviewer' ? 'Interviewer' : 'Respondent'}</span>}
              {l.text}
            </li>
          ))}
        </ol>
      </aside>

      <div className="toasts" aria-live="assertive">
        {toasts.map((t) => (
          <div key={t.id} className="toast" data-kind={t.kind} role="status">
            <Icon name={t.kind === 'info' ? 'mic' : 'alert'} size={18} />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </main>
    </>
  )
}
