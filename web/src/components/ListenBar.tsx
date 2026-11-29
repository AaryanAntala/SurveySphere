import { useEffect, useRef } from 'react'
import { Icon } from './Icon'

const BARS = 28

/** The one bold element during an interview: live dot, waveform, timer, Pause and Finish. */
export function ListenBar({
  paused,
  seconds,
  level,
  busy,
  onToggle,
  onFinish,
}: {
  paused: boolean
  seconds: number
  level: number
  busy: boolean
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
  )
}
