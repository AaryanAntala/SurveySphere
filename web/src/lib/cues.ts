// Non-visual cues for the live interview: soft tones (earcons), phone vibration, and one
// screen-reader announcer. The announcer lives on <body>, so "Saved" is still read out after the
// interview screen has closed.

import { audioContext } from './answer'
import { speaking } from './speak'

const TONE_S = 0.12

/**
 * A soft ~120 ms tone made with Web Audio: 'listen' rises (the app starts listening), 'caught' falls
 * (it stopped, or caught an answer). Skipped while the app is speaking or audio is still locked.
 * Returns how long until the tone has left the speaker, in ms (0 if skipped), so a recorder can ignore it.
 */
export function earcon(kind: 'listen' | 'caught'): number {
  if (speaking()) return 0
  try {
    const ctx = audioContext()
    if (ctx.state !== 'running') return 0
    const t = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const [from, to] = kind === 'listen' ? [660, 990] : [880, 520]
    osc.frequency.setValueAtTime(from, t)
    osc.frequency.exponentialRampToValueAtTime(to, t + TONE_S)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.07, t + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + TONE_S)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t)
    osc.stop(t + TONE_S + 0.02)
    return Math.round((TONE_S + ctx.baseLatency + (ctx.outputLatency || 0.05)) * 1000)
  } catch {
    return 0
  }
}

/** Vibrate where the phone supports it, unless the person asked for reduced motion. */
export function buzz(pattern: number | number[]) {
  if (typeof navigator.vibrate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  navigator.vibrate(pattern)
}

let last = ''
type Line = [label: string, text?: string, lang?: string]
/**
 * Say state changes to screen readers, e.g. announce(['Listening']) or announce(['Speaking', question, 'hi']).
 * Each line's text is marked with its own language. The same message twice in a row is said once.
 * With no lines it only creates the (empty) region, which must exist before the first message.
 */
export function announce(...lines: Line[]) {
  let el = document.getElementById('sr-announce')
  if (!el) {
    el = Object.assign(document.createElement('div'), { id: 'sr-announce', className: 'sr-only' })
    el.setAttribute('aria-live', 'polite')
    document.body.append(el)
  }
  const key = JSON.stringify(lines)
  if (key === last) return
  last = key
  el.replaceChildren(
    ...lines.flatMap(([label, text, lang], i) => {
      const body = Object.assign(document.createElement('span'), { textContent: text ?? '' })
      if (lang) body.lang = lang
      return [`${i ? '. ' : ''}${label}${text ? ': ' : ''}`, body]
    }),
  )
}
