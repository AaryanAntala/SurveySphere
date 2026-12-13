import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FieldRow } from '../components/FieldRow'
import { Header, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { ListenBar } from '../components/ListenBar'
import { api, applyLocal, PipelineUnavailable } from '../lib/api'
import { conflicts, displayValue, missingRequired, statusOf, visibleQuestions } from '../lib/form'
import { langName } from '../lib/languages'
import { AnswerRecorder, audioContext } from '../lib/answer'
import { announce, buzz, earcon } from '../lib/cues'
import { Listener, setHeard, useHeard } from '../lib/listener'
import { RATE, RealtimeListener } from '../lib/realtime'
import { preferredVoice, speak, speaking, stopSpeaking, useSpeech } from '../lib/speak'
import { tr, type Answer, type Form, type Health, type LogEntry, type Question, type Session, type TurnResult } from '../lib/types'

type Toast = { id: number; text: string }
// survey/demo_script.json (Kanav, #38): ask = interviewer question, answer = respondent, command = interviewer command.
type DemoTurn = { kind: 'ask' | 'answer' | 'command'; text: string; en?: string; questionId?: string }
type Translated = Record<string, { label: string; choices?: Record<string, string> }>

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const smooth = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')
// Network blips and 5xx get three tries (0.8 s, 1.6 s apart); a 4xx is a real answer and isn't retried.
async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn()
    } catch (e) {
      const status = (e as { status?: number }).status
      if (i >= tries || (status && status < 500) || e instanceof PipelineUnavailable) throw e
      await sleep(800 * i)
    }
  }
}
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
  const [paused, setPaused] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [busy, setBusy] = useState(0)
  const [log, setLog] = useState<LogEntry[]>(initial.log ?? [])
  const logRef = useRef(log)
  logRef.current = log
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [toasts, setToasts] = useState<Toast[]>([])
  const [micBlocked, setMicBlocked] = useState(false)
  const [checklist, setChecklist] = useState<string[]>([]) // missed questions, after "Continue interview"
  const [translated, setTranslated] = useState<Translated | null>(null)
  const listener = useRef<Listener | RealtimeListener | null>(null)
  const toastId = useRef(0)
  const demoStopped = useRef(false)
  const warnedPipeline = useRef(false)
  const onCommand = useRef<(c: TurnResult['command']) => void>(() => {})
  const sessionRef = useRef(session)
  sessionRef.current = session
  // Update the ref now, not on the next render: "what to ask next" runs right after a turn and must see
  // the answer that just arrived (otherwise the app re-asks the question it was just answered).
  const applySession = (s: Session) => {
    sessionRef.current = s
    setSession(s)
  }
  // The app asks the questions: chosen at start, and switchable any time during the interview.
  const [appAsks, setAppAsks] = useState(ask === 'app' && !demo)
  const guided = appAsks
  const guidedRef = useRef(guided)
  guidedRef.current = guided
  const later = fill === 'after' && !demo
  type Part = { audio?: Blob; transcript?: string; draft?: string; language?: string; askedQuestionId?: string }
  const queue = useRef<Part[]>([])
  const retry = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [recorded, setRecorded] = useState(0)
  const [filling, setFilling] = useState<{ done: number; total: number } | null>(null)
  const [asking, setAsking] = useState<{ id: string; phase: 'speaking' | 'listening' | 'moving' | 'filling'; got?: string; heard?: string } | null>(null)
  const askingRef = useRef<string | null>(null)
  const listeningFor = useRef<string | null>(null) // the asked question, once the app has finished saying it
  const skipped = useRef(new Set<string>())
  const followUps = useRef<string[]>([]) // question ids the app asks again before anything else

  // System problems only (mic, network). Never spoken.
  const toast = useCallback((text: string) => {
    const id = ++toastId.current
    setToasts((t) => [...t.slice(-1), { id, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5200)
  }, [])
  // No mic: stop "listening" and keep the message up until the interviewer allows it and taps Resume (togglePause retries).
  const blockMic = () => {
    askingRef.current = null
    setAsking(null)
    setMicBlocked(true)
    setPaused(true)
    setLevel(0)
  }

  const markFresh = (ids: string[]) => {
    setFresh(new Set(ids))
    setTimeout(() => setFresh(new Set()), 1100)
  }

  // A turn answered by a backup provider (the first choice failed): a chip in the ListenBar for 5 s.
  const [backup, setBackup] = useState<string[] | null>(null)
  const backupTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const runTurn = useCallback(async (...args: Parameters<typeof api.turn>) => {
    const r = await api.turn(...args)
    if (r.backup?.length) {
      setBackup(r.backup)
      clearTimeout(backupTimer.current)
      backupTimer.current = setTimeout(() => setBackup(null), 5000)
    }
    return r
  }, [])

  // Live captions: the sentence the app is saying (speak.ts), else the words heard so far (listener.ts).
  const speech = useSpeech()
  const liveWords = useHeard()
  useEffect(() => {
    announce() // the screen reader's live region has to exist before its first message
    setHeard('') // words heard on another screen aren't this interview's
    return () => {
      clearTimeout(backupTimer.current)
      setHeard('')
    }
  }, [])
  useEffect(() => {
    if (!speech) return
    setHeard('')
    announce([speech.role === 'interviewer' ? 'Interviewer' : speech.role === 'respondent' ? 'Respondent' : 'Speaking', speech.text, speech.lang])
  }, [speech])

  // ---- Read a question aloud in the respondent's language ----
  const respLang = session.language
  const translatedRef = useRef<Translated | null>(null)
  translatedRef.current = translated
  const translation = useRef<Promise<unknown>>(Promise.resolve())
  useEffect(() => {
    if (demo || respLang === formLang || form.questions.every((q) => q.label[respLang])) return
    translation.current = api
      .translate(form.id, respLang)
      .then((r) => {
        translatedRef.current = r.questions
        setTranslated(r.questions)
      })
      .catch(() => {})
  }, [demo, form, formLang, respLang])
  // Read through refs: askQuestion can run from a timer set before the translation arrived.
  const spoken = (q: Question) => {
    const t = translatedRef.current
    const own = q.label[respLang] ?? t?.[q.id]?.label
    let text = own ?? L(q.label)
    if (q.choices?.length && (q.type === 'choice' || q.type === 'multi_choice')) {
      const opts = q.choices.map((c) => c.label[respLang] ?? t?.[q.id]?.choices?.[c.code] ?? L(c.label))
      text += ` ${opts.join(', ')}?`
    }
    return { text, lang: own ? respLang : formLang, translatedLabel: own }
  }
  // When the app asks, fetch every question's speech up front (the server caches it): no wait between questions.
  useEffect(() => {
    if (!guided) return
    let off = false
    translation.current.then(async () => {
      for (const en of [introText(sessionRef.current.interviewer?.trim()), THANKS]) {
        if (off || respLang === 'en') break
        const t = await api.translateText(en, respLang).catch(() => null)
        if (t) await fetch('/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: t.text, language: respLang, voice: preferredVoice() }) }).catch(() => {})
      }
      for (const q of form.questions) {
        if (off) return
        const { text, lang } = spoken(q)
        await fetch('/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, language: lang, voice: preferredVoice() }) }).catch(() => {})
      }
    })
    return () => void (off = true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guided, translated])
  const readAloud = (q: Question) => {
    const { text, lang } = spoken(q)
    return speak(text, lang)
  }

  const addTurn = useCallback((r: TurnResult, fallbackText?: string) => {
    applySession(r.session)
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
  // Each finished sentence shows at once in the conversation (in the words and script it was spoken in),
  // then fills the form a moment later and is replaced by the server's labelled entry.
  // seg.draft: realtime words, shown at once. The clip is then transcribed on its own (accurate, language
  // detected per clip) and that text replaces the draft. seg.transcript: Chrome speech, already final.
  const sttJobs = useRef<Promise<unknown>[]>([])
  const inFlight = useRef(new Set<Promise<void>>()) // answers still being processed
  const failed = useRef<Parameters<typeof api.turn>[1][]>([]) // answers that failed three times
  const [failedCount, setFailedCount] = useState(0)
  const onSegment = useCallback(
    async (seg: { audio?: Blob; transcript?: string; draft?: string; language?: string; ms?: number }) => {
      // Only speech heard *after* the app finished asking answers that question. Audio flushed while the
      // app was starting to speak belongs to the conversation, not to the new question.
      if (sttReady.current && guidedRef.current) return // the app asks: each answer is its own recording (answerByRecording)
      const askedQuestionId = listeningFor.current ?? undefined
      const fromApp = guidedRef.current && !!askedQuestionId // the app asked, so this is the respondent
      const h = heard.current // this question's listening state, even if the app moves on meanwhile
      if (fromApp) {
        h.spoke = true
        h.lastVoice = Date.now()
      }
      const words = seg.transcript ?? seg.draft
      const guess: LogEntry['speaker'] = fromApp ? 'respondent' : words?.trim().endsWith('?') ? 'interviewer' : 'respondent'
      const shown = words
        ? localEntry(guess, words, { language: seg.language })
        : localEntry(guess, `Recorded part · ${Math.max(1, Math.round((seg.ms ?? 0) / 1000))} s`, { language: 'rec' })
      if (seg.draft !== undefined) shown.id = `draft-${shown.id}`
      setLog((l) => [...l, shown])
      const patch = (p: Partial<LogEntry>) => setLog((l) => l.map((e) => (e.id === shown.id ? { ...e, ...p, id: e.id.replace('draft-', '') } : e)))

      if (later) {
        // Fill after the interview: fix the words now, fill the form once at Finish.
        if (seg.draft !== undefined && seg.audio) {
          const job = api.stt(seg.audio, sessionRef.current.language).then(
            (t) => patch({ text: t.text, language: t.language ?? seg.language }),
            () => patch({}),
          )
          sttJobs.current.push(job)
        }
        queue.current.push({ ...seg, askedQuestionId })
        setRecorded(queue.current.length)
        if (fromApp) {
          h.filled = true // fill-after: an answer was given, the form fills at the end
          h.filledAt = Date.now()
        }
        return
      }
      setBusy((b) => b + 1)
      if (fromApp) h.pending++
      let release = () => {}
      inFlight.current.add(new Promise<void>((r) => (release = r)))
      try {
        // Realtime drafts aren't sent as text: the server transcribes the clip (right language and script).
        const input = seg.draft !== undefined ? { audio: seg.audio } : { audio: seg.audio, transcript: seg.transcript }
        const turnInput = { ...input, askedQuestionId, speaker: fromApp ? ('respondent' as const) : undefined, review: false }
        const r = await withRetry(() => runTurn(sessionRef.current, turnInput)).catch((e) => {
          // Three tries failed: keep it so Finish can retry it, instead of losing the answer.
          if (!(e instanceof PipelineUnavailable) && (e as { status?: number }).status !== 422) failed.current.push(turnInput)
          setFailedCount(failed.current.length)
          throw e
        })
        applySession(r.session)
        if (r.updates.length) markFresh(r.updates.map((u) => u.questionId))
        const entries = r.log?.length ? r.log : [{ ...shown, id: shown.id.replace('draft-', ''), text: r.transcript || shown.text, filled: r.updates.map((u) => u.questionId), clipId: r.updates[0]?.clipId }]
        setLog((l) => l.flatMap((e) => (e.id === shown.id ? entries : [e])))
        onCommand.current(r.command)
        const caught = fromApp ? r.session.answers[askedQuestionId!] : undefined
        if (caught) {
          h.filled = true
          h.filledAt = Date.now()
          const cq = form.questions.find((x) => x.id === askedQuestionId)
          if (cq) setAsking((a) => (a && a.id === askedQuestionId ? { ...a, got: displayValue(cq, caught, formLang) } : a))
        }
      } catch (e) {
        patch({})
        if (e instanceof PipelineUnavailable) {
          if (!warnedPipeline.current) toast('Answer filling isn’t connected. Tap a value to type it.')
          warnedPipeline.current = true
        } else if ((e as { status?: number }).status !== 422) toast('One answer couldn’t be processed. It’s kept and retried when you finish.')
      } finally {
        if (fromApp) {
          h.pending--
          h.lastVoice = Math.max(h.lastVoice, Date.now() - 1000) // count from when the answer was processed
        }
        setBusy((b) => b - 1)
        release()
      }
    },
    [toast, later],
  )

  // ---- The app asks: speak a question, listen for the answer, move on ----
  const nextToAsk = (): Question | undefined => {
    const s = sessionRef.current
    // After Finish: missing, conflicting and unsure answers (and read-back corrections), asked again first.
    while (followUps.current.length) {
      const id = followUps.current.shift()
      const q = visibleQuestions(form, s.answers).find((x) => x.id === id)
      if (q) return q
    }
    const open = visibleQuestions(form, s.answers).filter((q) => !s.answers[q.id] && !skipped.current.has(q.id))
    return open[0] // form order: skip rules and the respondent expect the questions in sequence
  }
  const introText = (name?: string) =>
    `Namaste. ${name ? `I am ${name}. ` : ''}This app will ask you the questions on my behalf, in ${langName(respLang)}, so that it is easy for you to answer. Please answer after each question.`
  const THANKS = 'That was the last question. Thank you very much for your time!'
  // Spoken lines of the app's own (intro, thank-you) in the respondent's language, translated once.
  // Everything the app says aloud is also written to the conversation (its voice isn't in the recording).
  const logSaid = (line: { text: string; language: string; translation?: string; questionId?: string }) => {
    if (!sessionRef.current.id.startsWith('local-')) api.saidByApp(sessionRef.current.id, line).catch(() => {})
  }
  const say = async (en: string) => {
    if (respLang === 'en') {
      logSaid({ text: en, language: 'en' })
      return speak(en, 'en')
    }
    const t = await api.translateText(en, respLang).catch(() => null)
    logSaid({ text: t?.text ?? en, language: t ? respLang : 'en', translation: t ? en : undefined })
    return speak(t?.text ?? en, t ? respLang : 'en')
  }
  const introduced = useRef(false)

  // When the server can transcribe, the answer is cut from one continuous recording (see lib/answer.ts):
  // ask → listen for a piece of the answer → check it fills the question → next, or keep listening.
  const answerRec = useRef<AnswerRecorder | null>(null)
  const sttReady = useRef(false)
  const askToken = useRef(0)
  const forcedNext = useRef<string | null>(null) // the interviewer tapped Next question on this question
  const retriedFor = useRef<string | null>(null) // this question was already asked again after silence
  const askQuestion = async (q: Question | undefined): Promise<void> => {
    clearTimeout(retry.current)
    const token = ++askToken.current
    forcedNext.current = null
    answerRec.current?.cancel()
    if (!q) {
      askingRef.current = null
      setAsking(null)
      if (sttReady.current && !later) {
        // Answers still filling in the background decide what's missing: wait for them.
        await Promise.all(fills.current)
        fills.current = []
        if (askToken.current !== token) return
        const unclear = visibleQuestions(form, sessionRef.current.answers).filter((x) => x.required && !sessionRef.current.answers[x.id])
        if (unclear.length && !reasked.current) {
          // Once: the required questions whose answer didn't come through (a mumble, an "umm", silence).
          reasked.current = true
          for (const x of unclear) skipped.current.delete(x.id)
          await say('A few answers were not clear. Let me ask those again.')
          if (askToken.current !== token) return
          return askQuestion(nextToAsk())
        }
      }
      await say(THANKS)
      finishRef.current(false)
      return
    }
    askingRef.current = q.id
    listeningFor.current = null
    setAsking({ id: q.id, phase: 'speaking' })
    listener.current?.pause() // don't record our own voice
    // The app asks with a speech-to-text server: one recording runs from the first question to the end.
    if (sttReady.current && !answerRec.current) answerRec.current = await AnswerRecorder.open(setLevel, micStalled, listener.current?.mic)
    if (sttReady.current && !answerRec.current) return blockMic()
    await translation.current
    if (!introduced.current) {
      // Once, before the first question: who is asking and why the app speaks.
      introduced.current = true
      await say(introText(sessionRef.current.interviewer?.trim()))
      if (askingRef.current !== q.id) return
    }
    const sp = spoken(q)
    setLog((l) => [...l, localEntry('interviewer', sp.text, { language: sp.lang, translation: sp.lang !== formLang ? L(q.label) : undefined })])
    logSaid({ text: sp.text, language: sp.lang, translation: sp.lang !== formLang ? L(q.label) : undefined, questionId: q.id })
    await speak(sp.text, sp.lang)
    if (askingRef.current !== q.id) return // skipped, switched off or finished meanwhile
    // The recording never stopped: the answer starts 0.3 s before the question ended (people come in
    // on its last syllable), with no wait and no setup in between.
    if (sttReady.current) {
      const rec = answerRec.current
      const from = Math.max(0, (rec?.now() ?? 0) - Math.round(RATE * 0.3))
      // "Your turn" tone, unless they've already started answering. The recorder keeps it as silence.
      if (rec?.quietFor(300)) rec.ignore(earcon('listen'))
      return answerByRecording(q, token, from)
    }
    // The "your turn" tone plays, then the mic opens, so the tone is never heard as an answer. The wait
    // also lets the room go quiet: the end of our own voice isn't an answer.
    await sleep(Math.max(400, earcon('listen') + 100))
    if (askingRef.current !== q.id) return
    setAsking({ id: q.id, phase: 'listening' })
    listeningFor.current = q.id
    heard.current = { start: Date.now(), lastVoice: 0, spoke: false, filled: false, filledAt: 0, pending: 0 }
    listener.current?.resume()
    watchAnswer(q.id)
  }

  // Each piece of the answer (speech, then a 0.8 s pause) is checked at once: the app moves on only when
  // the question has filled. Not filled: keep listening, they may still be answering. Nothing at all: ask
  // once more, then move on (a required question comes back once at the end). Fill-after mode doesn't
  // check: it keeps the clip and moves on after a 2 s pause.
  const fills = useRef<Promise<unknown>[]>([])
  const reasked = useRef(false)
  const micStalled = () => toast('The microphone isn’t sending sound. Tap the screen to turn it back on.')
  const answerByRecording = async (q: Question, token: number, from: number): Promise<void> => {
    const live = () => askToken.current === token && askingRef.current === q.id
    const rec = answerRec.current
    if (!rec) return toast('Couldn’t start the microphone.')
    const retried = retriedFor.current === q.id
    const moveOn = (answered: boolean) => {
      listeningFor.current = null
      if (answered) rec.ignore(earcon('caught')) // they've stopped talking (see below); kept as silence
      else skipped.current.add(q.id) // comes back once at the end if required
      askQuestion(nextToAsk())
    }
    const askAgain = async () => {
      retriedFor.current = q.id
      setAsking((a) => (a && a.id === q.id ? { ...a, phase: 'speaking', heard: undefined } : a))
      await say('Sorry, I didn’t catch that.')
      if (live()) askQuestion(q)
    }
    let start = from
    let heardAny = false
    while (live()) {
      setAsking((a) => (a && a.id === q.id ? { ...a, phase: 'listening' } : a))
      listeningFor.current = q.id
      const piece = await rec.listen({ from: start, endSilenceMs: later ? 2000 : 800, quietMs: heardAny ? 4000 : 8000 })
      if (!piece || !live()) return // Repeat, switched off or finished
      const forced = forcedNext.current === q.id
      if (later) {
        if (piece.spoke) {
          // Fill after the interview: keep this answer's clip, fill everything at Finish.
          queue.current.push({ audio: piece.audio, askedQuestionId: q.id })
          setRecorded(queue.current.length)
          setLog((l) => [...l, localEntry('respondent', `Recorded answer · ${Math.max(1, Math.round(piece.ms / 1000))} s`, { language: 'rec' })])
          return moveOn(true)
        }
        return forced || retried ? moveOn(false) : askAgain()
      }
      if (!piece.spoke) return forced || retried ? moveOn(false) : askAgain() // silence, or only unclear words
      heardAny = true
      start = piece.end
      if (forced) {
        fills.current.push(fillFrom(q, piece.audio)) // what they said still fills, in the background
        return moveOn(false)
      }
      setAsking((a) => (a && a.id === q.id ? { ...a, phase: 'filling' } : a))
      const r = await fillFrom(q, piece.audio)
      if (!live()) return
      if (r.transcript) setHeard(r.transcript, true, respLang)
      if (r.answer) {
        setAsking((a) => (a && a.id === q.id ? { ...a, got: displayValue(q, r.answer!, formLang), heard: undefined } : a))
        // Let them finish the sentence before the next question; anything more they add fills too.
        const t0 = Date.now()
        await sleep(600)
        while (live() && !rec.quietFor(800) && Date.now() - t0 < 4000) await sleep(150)
        if (!live()) return
        const more = rec.spokeSince(start)
        if (more) fills.current.push(fillFrom(q, more))
        return moveOn(true)
      }
      if (forcedNext.current === q.id) return moveOn(false) // tapped Next while it was checking
      setAsking((a) => (a && a.id === q.id ? { ...a, heard: r.transcript || undefined } : a))
    }
  }

  // One answer clip → the server fills the asked question. Returns that question's answer, if caught.
  const fillFrom = async (q: Question, audio: Blob): Promise<{ answer?: Answer; transcript?: string }> => {
    setBusy((b) => b + 1)
    const input = { audio, askedQuestionId: q.id, speaker: 'respondent' as const, review: false }
    try {
      const r = await withRetry(() => runTurn(sessionRef.current, input))
      applySession(r.session)
      if (r.updates.length) markFresh(r.updates.map((u) => u.questionId))
      if (r.log?.length) setLog((l) => [...l, ...r.log!])
      if (r.command === 'finish') onCommand.current(r.command)
      return { answer: r.session.answers[q.id], transcript: r.transcript }
    } catch (e) {
      // 422: nothing intelligible in the clip; the caller keeps listening.
      if (!(e instanceof PipelineUnavailable) && (e as { status?: number }).status !== 422) {
        failed.current.push(input) // retried at Finish
        setFailedCount(failed.current.length)
      }
      return {}
    } finally {
      setBusy((b) => b - 1)
    }
  }

  // Moving on. A captured answer moves on by itself 1.5 s later (they may still be finishing the sentence).
  // Nothing else does: silence can't be trusted in a real room (a fan or a TV never goes quiet), so the
  // interviewer taps Next question when the answer wasn't caught. Never re-asks by itself.
  const heard = useRef({ start: 0, lastVoice: 0, spoke: false, filled: false, filledAt: 0, pending: 0 })
  const watchAnswer = (id: string) => {
    const tick = () => {
      if (askingRef.current !== id || listeningFor.current !== id) return
      const h = heard.current
      if (h.filled && h.pending === 0 && Date.now() - h.filledAt > 1500) {
        earcon('caught')
        return void askQuestion(nextToAsk())
      }
      retry.current = setTimeout(tick, 250)
    }
    retry.current = setTimeout(tick, 250)
  }
  // Next question (the interviewer's tap): hand over what was just said, give it a moment to be
  // understood, then move on. If it still isn't captured, the question goes to the missed list.
  const goNext = async (id: string) => {
    if (askingRef.current !== id || asking?.phase === 'moving') return
    if (sttReady.current) {
      forcedNext.current = id // send what was said so far, then move on
      return answerRec.current?.finish()
    }
    clearTimeout(retry.current)
    setAsking((a) => a && { ...a, phase: 'moving' })
    const h = heard.current
    listener.current?.pause() // commits the sentence in progress, still counted as this question's answer
    const t0 = Date.now()
    while (Date.now() - t0 < 4500 && askingRef.current === id) {
      if (h.filled && h.pending === 0) break
      if (h.pending === 0 && Date.now() - t0 > 1500) break // nothing more on its way
      await sleep(150)
    }
    if (askingRef.current !== id) return
    if (!h.filled) skipped.current.add(id)
    askQuestion(nextToAsk())
  }
  const stopAsking = () => {
    clearTimeout(retry.current)
    answerRec.current?.cancel()
    askingRef.current = null
    listeningFor.current = null
    setAsking(null)
    stopSpeaking()
    listener.current?.resume()
  }
  const finishRef = useRef<(byHand?: boolean) => Promise<void>>(async () => {})
  useEffect(() => () => answerRec.current?.close(), [])
  // Phones keep audio started without a tap suspended: every tap here wakes it.
  useEffect(() => {
    const wake = () => void audioContext()
    addEventListener('pointerdown', wake, true)
    return () => removeEventListener('pointerdown', wake, true)
  }, [])

  // ---- Demo: plays survey/demo_script.json through the real server pipeline (no mic, no keys) ----
  // The conversation plays first, with a live transcript, and nothing fills. The interviewer's spoken
  // "finish" (the first of the script's closing commands) fills the form from everything said; the
  // commands after it ("haan") are said in review.
  const demoQueue = useRef<Part[]>([])
  const [live, setLive] = useState<{ who: LogEntry['speaker']; words: string[]; shown: number } | null>(null)
  const convoRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = convoRef.current
    if (el) el.scrollTop = el.scrollHeight // keep the newest words in view
  }, [log, live])
  const runDemo = useCallback(
    async (cancelled: () => boolean) => {
      const script = await api.demoScript(form.id).catch(() => null)
      if (!script) return toast('No demo script found.')
      const turns = script.turns as DemoTurn[]
      let end = turns.length
      while (end > 0 && turns[end - 1].kind === 'command') end--
      const voiceOf = (t: DemoTurn) => (t.kind === 'answer' ? 'respondent' : 'interviewer') as 'interviewer' | 'respondent'
      // Make every line's audio now (the server caches it), so lines follow each other without a wait.
      const warm = (t: DemoTurn) =>
        fetch('/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: t.text, language: 'hi', voice: voiceOf(t) }) }).catch(() => {})
      await warm(turns[0])
      void (async () => {
        for (const t of turns.slice(1)) if (!cancelled()) await warm(t)
      })()
      let asked: string | undefined
      for (let i = 0; i < turns.length; i++) {
        const t = turns[i]
        const who = voiceOf(t)
        const words = t.text.split(/\s+/)
        // The words appear at about speaking pace; the line ends when its audio does.
        const talkMs = Math.min(9000, Math.max(1200, t.text.length * 60))
        let speaking = true
        speak(t.text, 'hi', who).then(() => (speaking = false))
        const start = performance.now()
        setLive({ who, words, shown: 0 })
        for (let ms = 0; (ms < talkMs || speaking) && ms < talkMs + 15000; ms = performance.now() - start) {
          if (cancelled()) {
            stopSpeaking()
            return setLive(null)
          }
          setLive((l) => l && { ...l, shown: Math.min(words.length, Math.ceil((ms / talkMs) * words.length)) })
          setLevel(speaking ? 0.25 + Math.random() * 0.6 : 0)
          await sleep(90)
        }
        setLevel(0)
        setLive(null)
        setLog((l) => [...l, localEntry(who, t.text, { translation: t.en })])
        await sleep(500)
        if (cancelled()) return
        if (i < end) {
          if (t.kind === 'ask') asked = t.questionId
          else demoQueue.current.push({ transcript: t.text, askedQuestionId: t.kind === 'answer' ? asked : undefined })
        } else if (i === end) {
          await finishRef.current(false) // fills the form from the conversation, then opens review
          await sleep(6000) // time to read the review before the respondent's "haan"
        } else {
          try {
            // A closing turn with a questionId re-answers that question (settling a flagged contradiction).
            const r = await runTurn(sessionRef.current, { transcript: t.text, askedQuestionId: t.questionId })
            applySession(r.session)
            if (r.updates.length) markFresh(r.updates.map((u) => u.questionId))
            onCommand.current(r.command)
          } catch {
            toast('Demo turn failed: is the server running?')
          }
        }
        if (cancelled()) return
        await sleep(400)
      }
      if (end === turns.length) finishRef.current(false)
    },
    [form.id, toast],
  )

  // ElevenLabs realtime first (words appear as they're spoken); else clips per pause; else Chrome speech.
  const startListening = useCallback(async () => {
    const onError = (k: string) => (k === 'denied' ? blockMic() : toast('Couldn’t start the microphone.'))
    // On a reload the app may not know the providers yet: ask the server rather than guess.
    const h = health ?? (await api.health().catch(() => null))
    sttReady.current = !!h?.providers.stt.some((p) => p.ready)
    if (h?.providers.stt.some((p) => p.name === 'elevenlabs' && p.ready)) {
      // No live transcript on screen (it distracted); the full one is made from the recording afterwards.
      const rt = new RealtimeListener({ onPartial: () => {}, onCommit: (c) => onSegment({ draft: c.text, language: c.language, audio: c.audio, ms: c.ms }), onLevel: setLevel, onError })
      listener.current = rt
      // When this listening stretch ends (Finish, Continue later, leaving), upload its recording.
      rt.recording().then((b) => b && api.uploadRecording(sessionRef.current.id, b).catch(() => {}))
      if (await rt.start()) return
    }
    const audio = h?.providers.stt.some((p) => p.ready)
    const kind = audio ? 'audio' : Listener.browserSpeechAvailable() ? 'browser' : null
    if (!kind) return toast('This browser can’t listen. Use Chrome, or tap values to type answers.')
    const l = new Listener(kind, sessionRef.current.language, { onLevel: setLevel, onSegment, onError })
    listener.current = l
    l.start()
  }, [health, onSegment, toast])

  // The demo plays once and keeps going through review (its last turn is the spoken "haan").
  // Browsers only play sound after a click: opened straight from a link, it waits for "Play".
  const [demoStarted, setDemoStarted] = useState(() => navigator.userActivation?.hasBeenActive ?? true)
  useEffect(() => {
    if (!demo || !demoStarted) return
    let stop = false
    runDemo(() => stop || demoStopped.current)
    return () => void (stop = true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoStarted])

  useEffect(() => {
    if (mode !== 'listen' || demo) return
    if (!guidedRef.current) earcon('listen') // before the mic opens; app-asks plays it after each question
    startListening().then(() => {
      if (guidedRef.current) askQuestion(nextToAsk())
    })
    return () => {
      clearTimeout(retry.current)
      listener.current?.stop()
      listener.current = null
    }
    // Start once per listening stretch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  // Leaving the interview: nothing more is asked or spoken.
  useEffect(
    () => () => {
      askingRef.current = null
      clearTimeout(retry.current)
      stopSpeaking()
    },
    [],
  )

  // Warn before closing the tab mid-interview.
  useEffect(() => {
    if (mode !== 'listen' || demo) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [mode, demo])


  useEffect(() => {
    if (paused || mode !== 'listen') return
    const t = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [paused, mode])

  const togglePause = useCallback(() => {
    if (micBlocked) {
      setMicBlocked(false)
      setPaused(false)
      listener.current?.stop()
      startListening().then(() => void (guidedRef.current && askQuestion(nextToAsk())))
      return
    }
    setPaused((p) => {
      answerRec.current?.pause(!p)
      if (p) {
        if (!(sttReady.current && guidedRef.current)) listener.current?.resume() // the app's own recorder has the mic
      } else listener.current?.pause()
      return !p
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [micBlocked, startListening])
  // The mic button and Space. Barge-in: while the app talks, it stops it (an app-asked question then
  // listens) and resumes listening if paused. Tones are never recorded: the stop tone plays after the
  // mic has paused, and the mic resumes only once the start tone has played.
  const resuming = useRef<ReturnType<typeof setTimeout>>(undefined)
  const micTap = () => {
    if (speaking()) {
      stopSpeaking()
      if (!paused) return
    }
    if (!paused) {
      togglePause()
      return void earcon('caught')
    }
    if (resuming.current) return
    resuming.current = setTimeout(() => {
      resuming.current = undefined
      if (demo || listener.current || answerRec.current) togglePause() // not after Finish closed the mic meanwhile
    }, earcon('listen'))
  }
  const micTapRef = useRef(micTap)
  micTapRef.current = micTap

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.key === 'Escape' && speaking()) return stopSpeaking() // an app-asked question then listens
      if (e.code === 'Space' && mode === 'listen' && !demo && !['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(el?.tagName) && !el?.isContentEditable) {
        e.preventDefault()
        micTapRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, demo, togglePause])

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
  // New answers and new conflicts (not what was there on opening): said to screen readers, felt on phones.
  const seen = useRef<{ keys: Record<string, string>; conflicts: Set<string> } | null>(null)
  useEffect(() => {
    const keys = Object.fromEntries(Object.entries(session.answers).map(([id, a]) => [id, `${a.turn}|${JSON.stringify(a.value)}`]))
    const prev = seen.current
    seen.current = { keys, conflicts: new Set(found.map((c) => c.id)) }
    if (!prev) return
    const filled = qs.filter((q) => keys[q.id] && keys[q.id] !== prev.keys[q.id])
    const clashes = found.filter((c) => !prev.conflicts.has(c.id))
    const check = [...clashes.map((c) => L(c.message)), ...filled.filter((q) => statusOf(q, session, conflictIds) === 'unsure').map((q) => L(q.label))]
    const lines: Parameters<typeof announce> = []
    if (filled.length)
      lines.push(['Filled', filled.length > 3 ? `${filled.length} answers` : filled.map((q) => `${L(q.label)} = ${displayValue(q, session.answers[q.id], formLang)}`).join('; '), formLang])
    if (check.length) lines.push(['Needs checking', check.join('; '), formLang])
    if (lines.length) announce(...lines)
    if (clashes.length) buzz([15, 80, 15])
    else if (filled.some((q) => session.answers[q.id].source === 'voice')) buzz(15)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.answers])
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
    if (byHand) followedUp.current = true // the interviewer chose to stop: review lists what's missing, nothing is re-asked
    askingRef.current = null
    listeningFor.current = null
    answerRec.current?.close()
    answerRec.current = null
    setAsking(null)
    setToasts([])
    stopSpeaking()
    listener.current?.stop()
    listener.current = null
    setPaused(false)
    setMicBlocked(false)
    setLevel(0)
    window.scrollTo({ top: 0, behavior: smooth() })
    // Answers still being processed aren't missing: wait for them (the screen says the form is filling).
    await sleep(demo ? 0 : 1300) // the last sentence is still being committed
    if (demo && demoQueue.current.length) {
      // The demo's conversation is over: fill the form from it, one answer at a time, in order.
      const parts = demoQueue.current.splice(0)
      setFilling({ done: 0, total: parts.length })
      for (let i = 0; i < parts.length; i++) {
        try {
          const r = await runTurn(sessionRef.current, parts[i])
          applySession(r.session)
          if (r.updates.length) markFresh(r.updates.map((u) => u.questionId))
        } catch {
          toast('Demo turn failed: is the server running?')
        }
        setFilling({ done: i + 1, total: parts.length })
        await sleep(300)
      }
      setFilling(null)
    }
    await Promise.all(fills.current.splice(0)) // app-asked answers still filling aren't missing
    if (inFlight.current.size) {
      setFilling({ done: 0, total: inFlight.current.size })
      let done = 0
      await Promise.all([...inFlight.current].map((p) => p.then(() => setFilling((f) => f && { ...f, done: ++done }))))
      inFlight.current.clear()
      setFilling(null)
    }
    if (later && !demo) {
      setFilling({ done: 0, total: 1 })
      await Promise.all(sttJobs.current) // every part's words are final
    }
    if (queue.current.length) {
      const parts = queue.current.splice(0)
      setRecorded(0)
      if (parts.every((p) => p.transcript || p.draft !== undefined)) {
        // Fill after the interview: the whole conversation goes to the model once, as text.
        setFilling({ done: 0, total: 1 })
        const transcript = logRef.current
          .filter((e) => e.language !== 'rec')
          .map((e) => e.text)
          .join('\n')
        try {
          const r = await runTurn(sessionRef.current, { transcript })
          applySession(r.session)
          if (r.session.log?.length) setLog(r.session.log)
          markFresh(r.updates.map((u) => u.questionId))
        } catch {
          toast('Couldn’t fill the form from the conversation. Tap values to fill them by hand.')
        }
        setFilling(null)
      } else {
        // Recorded clips without text: transcribe them all at once, then fill the whole form from one
        // conversation (each asked question, then its answer) in a single extraction call.
        setLog((l) => l.filter((e) => e.language !== 'rec'))
        setFilling({ done: 0, total: 1 })
        const texts = await Promise.all(
          parts.map((p) => (p.transcript ? { text: p.transcript } : p.audio ? api.stt(p.audio, sessionRef.current.language).catch(() => null) : null)),
        )
        const asked = (id?: string) => {
          const label = L(form.questions.find((x) => x.id === id)?.label)
          return label && (/[?？]$/.test(label) ? label : `${label}?`)
        }
        const transcript = parts
          .flatMap((p, i) => {
            const said = texts[i]?.text?.trim()
            return said ? [asked(p.askedQuestionId), said].filter(Boolean) : []
          })
          .join('\n')
        if (transcript) {
          try {
            const r = await runTurn(sessionRef.current, { transcript })
            applySession(r.session)
            if (r.session.log?.length) setLog(r.session.log)
            markFresh(r.updates.map((u) => u.questionId))
          } catch {
            toast('Couldn’t fill the form from the conversation. Tap values to fill them by hand.')
          }
        }
        setFilling(null)
      }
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
    if (guidedRef.current && !demo && !sessionRef.current.id.startsWith('local-')) return void afterFinish()
    speak(summary() || 'All questions are answered. Check the answers, then save.', formLang)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, filling])

  // ---- After Finish, when the app asks: spoken follow-ups, then a spoken read-back and "sahi hai?" ----
  // 1. Missing, conflicting or unsure answers: the app says so and asks those questions again (once).
  // 2. Then it reads back the first few answers and listens: "haan" saves, a correction fills and is read
  //    back again, a bare "no" asks those questions again. Two read-backs at most; Save always works.
  const [voiceStep, setVoiceStep] = useState<'reading' | 'listening' | null>(null)
  const listeningNow = !demo && !speech && ((mode === 'listen' && !paused && (!guided || asking?.phase === 'listening')) || voiceStep === 'listening')
  useEffect(() => {
    if (listeningNow) announce(['Listening'])
    else if (paused && mode === 'listen' && !demo) announce(['Paused'])
  }, [listeningNow, paused, mode, demo])
  const followedUp = useRef(false)
  const readBacks = useRef(0)
  const reviewToken = useRef(0)
  const hearing = useRef<() => void>(() => {})
  const stopVoiceReview = () => {
    reviewToken.current++
    hearing.current()
    setVoiceStep(null)
    stopSpeaking()
  }
  useEffect(
    () => () => {
      reviewToken.current++ // leaving: nothing more is said or heard
      hearing.current()
    },
    [],
  )

  // One reply: a clip for the speech-to-text server, else Chrome's words. Null on silence or cancel.
  const hearOnce = async (): Promise<{ audio?: Blob; transcript?: string } | null> => {
    hearing.current()
    await sleep(earcon('listen')) // the tone ends before the mic opens
    if (sttReady.current) {
      const rec = await AnswerRecorder.open(setLevel, () => {}, listener.current?.mic)
      if (!rec) return null
      hearing.current = () => rec.cancel()
      const ans = await rec.listen({ from: rec.now(), endSilenceMs: 2000, quietMs: 15000 }) // a reply to the read-back
      hearing.current = () => {}
      rec.close()
      setLevel(0)
      return ans?.spoke ? { audio: ans.audio } : null
    }
    if (!Listener.browserSpeechAvailable()) return null
    return new Promise((resolve) => {
      let over = false
      const end = (v: { transcript: string } | null) => {
        if (over) return
        over = true
        clearTimeout(timer)
        hearing.current = () => {}
        l.stop()
        setLevel(0)
        resolve(v)
      }
      const l = new Listener('browser', sessionRef.current.language, {
        onLevel: setLevel,
        onSegment: (seg) => seg.transcript && end({ transcript: seg.transcript }),
        onError: () => end(null),
      })
      const timer = setTimeout(() => end(null), 15000)
      hearing.current = () => end(null)
      l.start()
    })
  }

  const afterFinish = async (): Promise<void> => {
    const token = ++reviewToken.current
    const live = () => reviewToken.current === token
    const recheck = [...new Set([...missing.map((q) => q.id), ...found.map((c) => c.questionIds[0]), ...unsure.map((q) => q.id)])]
    if (recheck.length && !followedUp.current) {
      followedUp.current = true
      setVoiceStep('reading')
      await say('A few answers need checking. Let me ask those again.')
      if (!live()) return
      continueInterview()
      followUps.current = recheck // after continueInterview, which clears the voice review
      return
    }
    if (readBacks.current >= 2) return setVoiceStep(null)
    readBacks.current++
    const s = sessionRef.current
    const items = visibleQuestions(form, s.answers)
      .filter((q) => s.answers[q.id])
      .slice(0, 4) // short: the first few answers, not the whole form
    if (!items.length) return setVoiceStep(null)
    setVoiceStep('reading')
    const lines = items.map((q) => `${L(q.label).replace(/[?？]\s*$/, '')}: ${displayValue(q, s.answers[q.id], formLang)}`)
    await say(`Let me read back your answers. ${lines.join('. ')}. Is this correct? Say yes to save, or tell me what to change.`)
    if (!live()) return
    setVoiceStep('listening')
    const reply = await hearOnce()
    if (!live()) return
    setVoiceStep(null)
    if (!reply) return // silence: the interviewer taps Save
    let r: TurnResult
    try {
      r = await api.turn(sessionRef.current, { ...reply, speaker: 'respondent', review: true })
    } catch {
      return toast('Couldn’t hear the reply. Tap Save interview, or Continue interview to fix an answer.')
    }
    if (!live()) return
    addTurn(r) // "haan" → confirm → save()
    if (r.command) return
    if (r.updates.length) return afterFinish() // corrected: read back again
    // A bare "no": ask those answers again.
    await say('Okay, let me ask those again.')
    if (!live()) return
    continueInterview()
    followUps.current = items.map((q) => q.id)
  }

  const retryFailed = async () => {
    const parts = failed.current.splice(0)
    setFailedCount(0)
    setFilling({ done: 0, total: parts.length })
    for (let i = 0; i < parts.length; i++) {
      try {
        const r = await withRetry(() => runTurn(sessionRef.current, parts[i]))
        r.command = null
        addTurn(r)
      } catch {
        failed.current.push(parts[i])
      }
      setFilling({ done: i + 1, total: parts.length })
    }
    setFailedCount(failed.current.length)
    setFilling(null)
  }

  const continueInterview = () => {
    stopVoiceReview()
    setChecklist([...missing.map((q) => q.id), ...unsure.map((q) => q.id)])
    skipped.current.clear()
    setMode('listen')
  }

  const save = async () => {
    stopVoiceReview()
    const done = await api.confirm(session).catch(() => ({ ...session, status: 'confirmed' as const }))
    announce(['Saved']) // the announcer outlives this screen, so it's still heard on the next one
    onDone(done)
  }

  onCommand.current = (c) => {
    if (c === 'finish' && mode === 'listen') {
      followedUp.current = true // "khatam karo" stops like Finish (but lets a demo play on)
      finish(false)
    } else if (c === 'confirm' && mode === 'review') save()
    else if (c === 'next' && mode === 'listen' && askingRef.current && listeningFor.current === askingRef.current) goNext(askingRef.current)
  }

  const jumpTo = (id: string) => {
    requestAnimationFrame(() => document.getElementById(`f-${id}`)?.scrollIntoView({ block: 'center', behavior: smooth() }))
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
  // "Q7 of 12": the question being asked (or the first unanswered one), counting only visible questions.
  const at = asking ? qs.findIndex((q) => q.id === asking.id) : qs.findIndex((q) => !session.answers[q.id])
  const caption = speech
    ? { who: speech.role === 'interviewer' ? 'Interviewer' : speech.role === 'respondent' ? 'Respondent' : 'App', text: speech.text, lang: speech.lang }
    : liveWords && { who: 'Heard', text: liveWords.text, lang: liveWords.lang ?? respLang }

  return (
    <>
      <Header heading backTo="/" title={demo ? 'Demo interview' : L(form.title)} actions={who ? <span className="iv-who">{who}</span> : undefined} />
      <main className={demo ? 'interview interview-demo' : 'interview interview-solo'}>
        {demo && (
          <section className="demo-convo" aria-label="Conversation" ref={convoRef}>
            <div className="demo-convo-head">
              <h2>Conversation</h2>
              <span className="muted small">Hindi, with English below</span>
            </div>
            {!demoStarted && (
              <button className="btn btn-primary demo-play" onClick={() => setDemoStarted(true)}>
                <Icon name="play" size={18} />
                Play the interview, with sound
              </button>
            )}
            <ol className="transcript-list">
              {log.map((e) => (
                <li key={e.id} className="t-turn" data-speaker={e.speaker}>
                  <div className="t-bubble">
                    <div className="t-head">
                      <b>{e.speaker === 'interviewer' ? 'Interviewer' : 'Respondent'}</b>
                    </div>
                    <p lang="hi">{e.text}</p>
                    {e.translation && <p className="t-tr">{e.translation}</p>}
                  </div>
                </li>
              ))}
              {live && (
                <li className="t-turn is-live" data-speaker={live.who}>
                  <div className="t-bubble">
                    <div className="t-head">
                      <b>{live.who === 'interviewer' ? 'Interviewer' : 'Respondent'}</b>
                      <span className="live-tag">Live</span>
                    </div>
                    <p lang="hi">
                      {live.words.slice(0, live.shown).join(' ')}
                      <span className="live-caret" aria-hidden />
                    </p>
                  </div>
                </li>
              )}
            </ol>
          </section>
        )}
        <section className="iv-form" aria-label="Survey form">
          <div className="sticky">
            {mode === 'listen' ? (
              <ListenBar
                paused={paused}
                // Paused realtime listening still records the whole-interview file: say so.
                recording={!demo && (!paused || listener.current instanceof RealtimeListener)}
                speaking={!!speech}
                backup={backup}
                seconds={seconds}
                level={level}
                busy={busy > 0}
                lang={formLang}
                onToggle={micTap}
                onFinish={() => finish()}
              />
            ) : (
              <div className="finish-panel" role="region" aria-label="Before you finish">
                <div className="finish-head">
                  <h2>{problems ? 'Before you finish' : 'Everything is answered'}</h2>
                  <button className="icon-btn" onClick={() => speak(summary() || 'All questions are answered.', formLang)} aria-label="Say this again">
                    <Icon name="speaker" />
                  </button>
                </div>
                {voiceStep && (
                  <p className="finish-voice">
                    {voiceStep === 'reading' ? <Icon name="speaker" size={16} /> : <span className="live-dot" aria-hidden />}
                    {voiceStep === 'reading' ? `The app is speaking to the respondent in ${langName(respLang)}` : 'Recording: “haan” saves, or they say what to change'}
                  </p>
                )}
                {failedCount > 0 && (
                  <div className="finish-group" data-kind="unsure">
                    <h3>Couldn’t process · {failedCount}</h3>
                    <ul>
                      <li>
                        <span className="finish-q">
                          {failedCount === 1 ? 'One answer' : `${failedCount} answers`} didn’t reach the server after three tries. The recording is kept.
                        </span>
                        <button className="btn btn-quiet btn-sm" onClick={retryFailed} disabled={!!filling}>
                          Retry
                        </button>
                      </li>
                    </ul>
                  </div>
                )}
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
            {/* Captions. The app's own sentence is hidden from screen readers: the announcer already says it. */}
            <div className="caption" aria-live="polite" aria-busy={!speech && !!liveWords && !liveWords.final}>
              {caption && (
                <p data-kind={speech ? 'speaking' : 'heard'} aria-hidden={speech ? true : undefined}>
                  <span className="caption-who">{caption.who}</span>
                  <span lang={caption.lang}>{caption.text}</span>
                </p>
              )}
            </div>
            <div className="progress">
              <span className="num">{mode === 'listen' ? `Q${at < 0 ? qs.length : at + 1} of ${qs.length}` : `${answered} of ${qs.length} answered`}</span>
              <span className="track" aria-hidden>
                <span className="fill" style={{ display: 'block', transform: `scaleX(${qs.length ? answered / qs.length : 0})` }} />
              </span>
              {mode === 'review' ? missing.length > 0 && <b className="num progress-missing">{missing.length} missing</b> : <span className="num">{answered} answered</span>}
            </div>
          </div>

          {mode === 'listen' && stillToAsk.length > 0 && (
            <div className="still">
              <b>Still to ask</b>
              <ul>
                {stillToAsk.map((id) => (
                  <li key={id}>
                    <button onClick={() => jumpTo(id)} lang={formLang}>
                      {qLabel(id)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {filling && (
            <div className="filling" role="status">
              <span className="spinner" aria-hidden />
              <div className="grow">
                <b>Filling the form…</b>
                <span className="muted">
                  {filling.done} of {filling.total} {filling.total === 1 ? 'answer' : 'answers'} processed. What’s still missing is listed once this is done.
                </span>
              </div>
              <span className="track" aria-hidden>
                <span className="fill" style={{ display: 'block', transform: `scaleX(${filling.done / filling.total})` }} />
              </span>
            </div>
          )}

          {mode === 'listen' && !demo && !filling && (
            <div className="iv-controls">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={appAsks}
                  onChange={(e) => {
                    setAppAsks(e.target.checked)
                    guidedRef.current = e.target.checked
                    if (e.target.checked) askQuestion(nextToAsk())
                    else stopAsking()
                  }}
                />
                <span aria-hidden />
                App asks in {langName(respLang)}
              </label>
              <span className="muted small">{appAsks ? 'The app reads each question and waits for the answer' : 'Turn on if the respondent doesn’t understand you'}</span>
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
              <div className="asking" data-phase={asking.phase}>
                <div className="asking-top">
                  <span className="asking-state">
                    <span className="asking-dot" aria-hidden />
                    {asking.got
                      ? 'Got it'
                      : asking.phase === 'speaking'
                        ? 'Asking'
                        : asking.phase === 'moving'
                          ? 'Moving on…'
                          : asking.phase === 'filling'
                            ? 'Checking the answer…'
                            : asking.heard
                              ? 'Not clear yet · still listening'
                              : 'Listening for the answer'}
                  </span>
                  <span className="muted num">
                    {Math.max(1, qs.indexOf(q) + 1)} / {qs.length}
                  </span>
                </div>
                <p className="asking-q" lang={sp.translatedLabel ? respLang : formLang}>
                  {sp.translatedLabel ?? L(q.label)}
                </p>
                {sp.translatedLabel && sp.translatedLabel !== L(q.label) && (
                  <p className="asking-alt" lang={formLang}>
                    {L(q.label)}
                  </p>
                )}
                {asking.heard && !asking.got && (
                  <p className="asking-alt">
                    Heard: “<span lang={respLang}>{asking.heard}</span>”
                  </p>
                )}
                {asking.got && (
                  <p className="asking-got">
                    <Icon name="check" size={16} />
                    {asking.got}
                  </p>
                )}

                <div className="asking-actions">
                  <button className="btn btn-quiet btn-sm" onClick={() => askQuestion(q)} disabled={asking.phase === 'moving'}>
                    <Icon name="speaker" size={16} />
                    Repeat
                  </button>
                  <button className="btn btn-sm asking-next" onClick={() => goNext(q.id)} disabled={asking.phase !== 'listening' && asking.phase !== 'filling'}>
                    Next question
                    <Icon name="chevron" size={16} />
                  </button>
                </div>
              </div>
            )
          })()}

          {mode === 'listen' && demo && !filling && (
            <p className="later-note">
              <Icon name="mic" size={16} />
              <span>
                A recorded Hindi interview. The form stays empty while they talk, and fills from the whole conversation when the interviewer says “<span lang="hi">बस, खत्म करो</span>” (that’s all).
              </span>
            </p>
          )}

          {mode === 'listen' && !guided && !demo && next && !stillToAsk.length && (
            <div className="next">
              <b>Next</b>
              <div className="q grow" lang={formLang}>
                {L(next.label)}
              </div>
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


        <div className="toasts" aria-live="polite">
          {micBlocked && mode === 'listen' && (
            <div className="toast" data-kind="conflict" role="alert">
              <Icon name="mic" size={18} />
              <span>Microphone is blocked — allow it in the browser bar, then tap Resume.</span>
            </div>
          )}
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
