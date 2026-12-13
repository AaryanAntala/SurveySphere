import { useEffect, useRef } from 'react'
import { Icon } from './Icon'

const BARS = 28

// "What you can say", in the interviewer's (form's) language. Phrases from server/src/commands.ts.
const HINTS: Record<string, string> = {
  en: 'Say “next question” · “finish” · “undo” — or “agla sawaal” · “bas, khatam karo” · “galat ho gaya”',
  hi: 'बोलें: “अगला सवाल” · “बस, खत्म करो” · “गलत हो गया”',
  ta: 'சொல்லுங்கள்: “அடுத்த கேள்வி” · “இவ்வளவுதான்” · “தப்பு”',
  te: 'చెప్పండి: “తర్వాతి ప్రశ్న” · “అయిపోయింది” · “తప్పు”',
  bn: 'বলুন: “পরের প্রশ্ন” · “শেষ করো” · “ভুল হয়েছে”',
  mr: 'म्हणा: “पुढचा प्रश्न” · “बस झालं” · “चूक झाली”',
  kn: 'ಹೇಳಿ: “ಮುಂದಿನ ಪ್ರಶ್ನೆ” · “ಮುಗಿಯಿತು” · “ತಪ್ಪು”',
  gu: 'બોલો: “આગળનો પ્રશ્ન” · “બસ આટલું જ” · “ખોટું”',
  pa: 'ਬੋਲੋ: “ਅਗਲਾ ਸਵਾਲ” · “ਬੱਸ” · “ਗਲਤ”',
}

/** The one bold element during an interview: live dot, waveform, timer, Pause and Finish. */
export function ListenBar({
  paused,
  seconds,
  level,
  busy,
  lang = 'en',
  onToggle,
  onFinish,
}: {
  paused: boolean
  seconds: number
  level: number
  busy: boolean
  /** The interviewer's language, for the "what you can say" line. */
  lang?: string
  onToggle: () => void
  onFinish: () => void
}) {
  // Rolling level history, written straight to the bars' transforms (no React re-render per tick).
  const bars = useRef<(HTMLElement | null)[]>([])
  const hist = useRef<number[]>(Array(BARS).fill(0))
  useEffect(() => {
    hist.current = [...hist.current.slice(1), paused ? 0 : level]
    hist.current.forEach((v, i) => {
      const el = bars.current[i]
      if (el) el.style.transform = `scaleY(${Math.max(0.08, Math.min(1, v * 1.4))})`
    })
  }, [level, paused])

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0')
  const ss = String(seconds % 60).padStart(2, '0')
  return (
    <>
      <div className="listenbar" data-paused={paused} role="toolbar" aria-label="Interview recording">
        <span className="live-dot" aria-hidden />
        <span className="listen-label" aria-live="polite">
          {paused ? 'Paused' : busy ? 'Listening · filling' : 'Listening'}
        </span>
        <span className="wave" aria-hidden>
          {Array.from({ length: BARS }, (_, i) => (
            <i key={i} ref={(el) => void (bars.current[i] = el)} />
          ))}
        </span>
        <span className="timer num" aria-label={`Elapsed ${mm} minutes ${ss} seconds`}>
          {mm}:{ss}
        </span>
        <button className="lb-btn" onClick={onToggle} aria-label={paused ? 'Resume listening' : 'Pause listening'} title="Space">
          <Icon name={paused ? 'resume' : 'pause'} />
        </button>
        <button className="lb-finish" onClick={onFinish}>
          Finish
        </button>
      </div>
      <p className="lb-hint" lang={HINTS[lang] ? lang : 'en'}>
        {HINTS[lang] ?? HINTS.en}
      </p>
    </>
  )
}
