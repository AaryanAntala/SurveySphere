// "The app asks": one continuous recording of the whole interview, and each answer cut out of it by time.
//
// Recording never stops, so an answer that starts the instant the question ends (or on its last
// syllable) is never lost. Each answer is the stretch from just before the question finished until the
// respondent has spoken and then stayed quiet for 2 s. The room's noise floor is tracked all the time
// (falls fast, rises slowly), so there is no per-question calibration for a quick answer to spoil.

import { RATE, WORKLET, wav } from './realtime'

const WINDOW = RATE / 20 // 50 ms of samples per loudness reading
const SILENCE_MS = 2000 // pause after speaking that ends the answer
const MIN_SPEECH_MS = 300 // less is a click or a breath; a short "हाँ" is about 0.3–0.5 s
const NO_ANSWER_MS = 15000 // nothing said at all: move on (it's asked again at the end)
const MAX_MS = 45000 // a very long answer is cut here
const TAIL = Math.round(RATE * 0.6) // keep this much after the last word

export type Answered = { audio: Blob; ms: number; spoke: boolean }

export class AnswerRecorder {
  private stream: MediaStream
  private owns: boolean // false: the mic stream is shared with the interview's listener
  private ctx: AudioContext
  private onLevel: (l: number) => void
  private chunks: { at: number; pcm: Int16Array }[] = [] // the whole interview, 16 kHz mono
  private total = 0 // samples recorded so far
  private floor = 0.008
  private paused = false
  private sum = 0
  private count = 0
  private onWindow?: (speaking: boolean, at: number) => void
  private recent: { at: number; speaking: boolean }[] = [] // the last 2 s of readings
  private end?: () => void // cancels the current listen()
  private finishNow?: () => void

  private constructor(stream: MediaStream, owns: boolean, onLevel: (l: number) => void) {
    this.stream = stream
    this.owns = owns
    this.onLevel = onLevel
    this.ctx = new AudioContext()
  }

  /**
   * Starts recording. Uses the interview's mic stream when there is one (Android often mutes a second
   * capture of the same mic), else opens its own. Null if the mic is blocked or missing.
   */
  static async open(onLevel: (l: number) => void, shared?: MediaStream | null): Promise<AnswerRecorder | null> {
    let stream = shared?.getAudioTracks().some((t) => t.readyState === 'live') ? shared : null
    const owns = !stream
    try {
      stream ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
      const r = new AnswerRecorder(stream, owns, onLevel)
      await r.start()
      return r
    } catch {
      return null
    }
  }

  private async start() {
    await this.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })))
    await this.ctx.resume().catch(() => {}) // a context made without a fresh tap starts suspended
    const tap = new AudioWorkletNode(this.ctx, 'tap')
    const ratio = this.ctx.sampleRate / RATE
    let pos = 0 // fractional read position carried between frames
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const f = e.data
      const out = new Int16Array(Math.ceil((f.length - pos) / ratio))
      let n = 0
      let i = pos
      for (; i < f.length; i += ratio) {
        const v = Math.max(-1, Math.min(1, f[Math.floor(i)]))
        out[n++] = v * 0x7fff
        this.sum += v * v
        if (++this.count >= WINDOW) {
          this.reading(Math.sqrt(this.sum / this.count), this.total + n)
          this.sum = this.count = 0
        }
      }
      pos = i - f.length
      this.chunks.push({ at: this.total, pcm: out.subarray(0, n) })
      this.total += n
    }
    this.ctx.createMediaStreamSource(this.stream).connect(tap)
  }

  // Every 50 ms: is someone speaking? Also keeps the noise floor up to date.
  private reading(rms: number, at: number) {
    if (this.paused) return
    this.onLevel(Math.min(1, rms * 8))
    const speaking = rms > Math.max(0.012, this.floor * 2.5)
    if (rms < this.floor) this.floor = this.floor * 0.7 + rms * 0.3
    else this.floor += (rms - this.floor) * (speaking ? 0.001 : 0.01)
    this.recent.push({ at, speaking })
    while (this.recent.length > 40) this.recent.shift()
    this.onWindow?.(speaking, at)
  }

  /** Where the recording is now, in samples: mark when the app finished asking. */
  now() {
    return this.total
  }

  private cut(from: number, to: number): Int16Array {
    const out = new Int16Array(Math.max(0, to - from))
    for (const c of this.chunks) {
      const a = Math.max(from, c.at)
      const b = Math.min(to, c.at + c.pcm.length)
      if (a < b) out.set(c.pcm.subarray(a - c.at, b - c.at), a - from)
    }
    return out
  }

  /**
   * One answer: listens from now until they've spoken and then paused for 2 s (or nothing for 15 s),
   * and returns the audio from `from` (just before the question ended) to just after the last word.
   * Null if cancelled (Repeat, switched off, Finish).
   */
  listen(from: number): Promise<Answered | null> {
    this.cancel()
    return new Promise((resolve) => {
      let elapsed = 0
      let speechMs = 0
      let silenceMs = 0
      let lastWord = this.total
      // Speech already heard since `from` (they started on the question's last syllable) counts too. The
      // overlap is shorter than MIN_SPEECH_MS, so the app's own voice leaking in can't make an answer alone.
      for (const r of this.recent)
        if (r.at > from && r.speaking) {
          speechMs += 50
          lastWord = r.at
        }
      const done = (keep: boolean) => {
        this.onWindow = this.end = this.finishNow = undefined
        if (!keep) return resolve(null)
        const spoke = speechMs >= MIN_SPEECH_MS
        const to = spoke ? Math.min(this.total, lastWord + TAIL) : this.total
        resolve({ audio: wav(this.cut(from, to)), ms: ((to - from) / RATE) * 1000, spoke })
      }
      this.end = () => done(false)
      this.finishNow = () => done(true)
      this.onWindow = (speaking, at) => {
        elapsed += 50
        if (speaking) {
          speechMs += 50
          silenceMs = 0
          lastWord = at
        } else silenceMs += 50
        if (speechMs >= MIN_SPEECH_MS && silenceMs >= SILENCE_MS) done(true)
        else if (speechMs < MIN_SPEECH_MS && elapsed >= NO_ANSWER_MS) done(true)
        else if (elapsed >= MAX_MS) done(true)
      }
    })
  }

  /** "Next question": end the answer now and keep what was said. */
  finish() {
    this.finishNow?.()
  }

  cancel() {
    this.end?.()
  }

  pause(on: boolean) {
    this.paused = on
    if (on) this.onLevel(0)
  }

  close() {
    this.cancel()
    if (this.owns) this.stream.getTracks().forEach((t) => t.stop())
    this.ctx.close().catch(() => {})
  }
}
