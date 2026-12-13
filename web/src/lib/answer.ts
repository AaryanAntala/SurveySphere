// "The app asks": one continuous recording of the whole interview, and each answer cut out of it by time.
//
// Recording never stops, so an answer that starts the instant the question ends (or on its last
// syllable) is never lost. Whether someone is speaking comes from Silero, a small neural speech detector
// run in the browser (the same in every language; a fan, a TV or a loud room isn't speech). Until it has
// loaded, or if it can't run, a loudness rule stands in.
//
// listen() returns one *piece* of an answer: from `from` until they've spoken and then paused. The caller
// checks whether the piece answered the question and, if not, listens for the next piece. All timeouts are
// wall-clock, so a microphone that stops sending sound can't leave the app waiting forever.

import type { MicVAD } from '@ricky0123/vad-web'
import { RATE, WORKLET, wav } from './realtime'

const MIN_SPEECH_MS = 250 // less is a click or a breath; a short "हाँ" is about 0.3–0.5 s
const MAX_MS = 45000 // a very long answer is cut here
const TAIL = Math.round(RATE * 0.5) // keep this much after the last word
const STALL_MS = 1500 // no sound from the mic for this long: it has stopped (or audio is suspended)

// One audio context for the recorder. Phones keep audio started without a tap suspended, so Interview
// calls this on every tap, and the recorder resumes it whenever the mic goes quiet.
let shared: AudioContext | null = null
export function audioContext(): AudioContext {
  shared ??= new AudioContext()
  if (shared.state === 'suspended') shared.resume().catch(() => {})
  return shared
}

export type Piece = { audio: Blob; ms: number; spoke: boolean; end: number }
type Listen = { from: number; endSilenceMs: number; quietMs: number }

export class AnswerRecorder {
  private stream: MediaStream
  private owns: boolean // false: the mic stream is shared with the interview's listener
  private ctx = audioContext()
  private onLevel: (l: number) => void
  private onStall: () => void
  private chunks: { at: number; pcm: Int16Array }[] = [] // the whole interview, 16 kHz mono
  private total = 0 // samples recorded so far
  private lastSound = performance.now() // when the mic last sent audio
  private paused = false
  private mutedUntil = 0 // sample position: before it, the app's own tone is playing (see ignore())
  private source?: MediaStreamAudioSourceNode
  private vad?: MicVAD // Silero, once loaded
  private speaking = false
  private floor = 0.008 // loudness fallback only
  private sum = 0
  private count = 0
  private recent: { at: number; speaking: boolean; ms: number }[] = [] // the last few seconds of readings
  private onFrame?: (speaking: boolean, at: number, ms: number) => void
  private end?: () => void // cancels the current listen()
  private finishNow?: () => void

  private constructor(stream: MediaStream, owns: boolean, onLevel: (l: number) => void, onStall: () => void) {
    this.stream = stream
    this.owns = owns
    this.onLevel = onLevel
    this.onStall = onStall
  }

  /**
   * Starts recording. Uses the interview's mic stream when there is one (Android often mutes a second
   * capture of the same mic), else opens its own. Null if the mic is blocked or missing.
   */
  static async open(onLevel: (l: number) => void, onStall: () => void, shared?: MediaStream | null): Promise<AnswerRecorder | null> {
    let stream = shared?.getAudioTracks().some((t) => t.readyState === 'live') ? shared : null
    const owns = !stream
    try {
      stream ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
      const r = new AnswerRecorder(stream, owns, onLevel, onStall)
      await r.start()
      void r.loadVad() // in the background: the loudness rule covers the first seconds
      return r
    } catch {
      return null
    }
  }

  private async start() {
    await this.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })))
    const tap = new AudioWorkletNode(this.ctx, 'tap')
    const ratio = this.ctx.sampleRate / RATE
    let pos = 0 // fractional read position carried between frames
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const f = e.data
      this.lastSound = performance.now()
      const out = new Int16Array(Math.ceil((f.length - pos) / ratio))
      let n = 0
      let i = pos
      for (; i < f.length; i += ratio) {
        // Paused or a tone playing: kept as silence, so it is never in an answer clip.
        const v = this.paused || this.total + n < this.mutedUntil ? 0 : Math.max(-1, Math.min(1, f[Math.floor(i)]))
        out[n++] = v * 0x7fff
        this.sum += v * v
        if (++this.count >= RATE / 20) this.loudness(Math.sqrt(this.sum / this.count), this.total + n)
      }
      pos = i - f.length
      this.chunks.push({ at: this.total, pcm: out.subarray(0, n) })
      this.total += n
    }
    this.source = this.ctx.createMediaStreamSource(this.stream)
    this.source.connect(tap)
  }

  private async loadVad() {
    try {
      const { MicVAD } = await import('@ricky0123/vad-web') // ~400 KB: only when the app asks
      this.vad = await MicVAD.new({
        model: 'v5',
        baseAssetPath: '/vad/',
        onnxWASMBasePath: '/vad/',
        ortConfig: (ort) => void (ort.env.wasm.numThreads = 1), // threads need cross-origin isolation
        audioContext: this.ctx,
        getStream: async () => this.stream,
        pauseStream: async () => {}, // the stream is ours (or the listener's): never stop it from here
        resumeStream: async (s) => s,
        startOnLoad: true,
        onFrameProcessed: (p) => {
          // Hysteresis: start at 0.5, end below 0.35, as Silero's authors suggest.
          this.speaking = p.isSpeech > 0.5 || (this.speaking && p.isSpeech > 0.35)
          this.reading(this.speaking, this.total, 32)
        },
      })
    } catch (e) {
      console.warn('Speech detector unavailable, using loudness:', e)
      this.vad = undefined // old phone or no wasm: the loudness rule stays
    }
  }

  // Every 50 ms: the level meter, and (until Silero runs) whether someone is speaking by loudness.
  private loudness(rms: number, at: number) {
    this.sum = this.count = 0
    if (this.paused || at < this.mutedUntil) return
    this.onLevel(Math.min(1, rms * 8))
    if (this.vad) return
    const speaking = rms > Math.max(0.012, this.floor * 2.5)
    if (rms < this.floor) this.floor = this.floor * 0.7 + rms * 0.3
    else this.floor += (rms - this.floor) * (speaking ? 0.001 : 0.01)
    this.reading(speaking, at, 50)
  }

  private reading(speaking: boolean, at: number, ms: number) {
    if (this.paused) return
    if (at < this.mutedUntil) speaking = false // the app's own tone isn't speech
    this.recent.push({ at, speaking, ms })
    while (this.recent.length > 200) this.recent.shift()
    this.onFrame?.(speaking, at, ms)
  }

  /** The app is playing a tone for `ms`: record that stretch (plus input delay) as silence, never as speech. */
  ignore(ms: number) {
    if (ms > 0) this.mutedUntil = Math.max(this.mutedUntil, this.total + Math.round(((ms + 60) / 1000) * RATE))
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
   * One piece of an answer: listens until they've spoken and then paused for `endSilenceMs`, and returns
   * the audio from `from` to just after the last word (`end`: where the next piece starts). If nobody
   * speaks for `quietMs`, returns spoke: false. Null if cancelled (Repeat, switched off, Finish).
   */
  listen({ from, endSilenceMs, quietMs }: Listen): Promise<Piece | null> {
    this.cancel()
    return new Promise((resolve) => {
      let speechMs = 0
      let lastWord = from
      let lastVoiceAt = 0 // wall clock of the last speech reading
      let started = performance.now()
      let stalled = false
      // Speech already heard since `from` (they started on the question's last syllable) counts too. The
      // overlap is shorter than MIN_SPEECH_MS, so the app's own voice leaking in can't make an answer alone.
      for (const r of this.recent)
        if (r.at > from && r.speaking) {
          speechMs += r.ms
          lastWord = r.at
          lastVoiceAt = performance.now()
        }
      const done = (keep: boolean) => {
        clearInterval(timer)
        this.onFrame = this.end = this.finishNow = undefined
        if (!keep) return resolve(null)
        const spoke = speechMs >= MIN_SPEECH_MS
        const to = spoke ? Math.min(this.total, lastWord + TAIL) : this.total
        resolve({ audio: wav(this.cut(from, to)), ms: ((to - from) / RATE) * 1000, spoke, end: to })
      }
      this.end = () => done(false)
      this.finishNow = () => done(true)
      this.onFrame = (speaking, at, ms) => {
        if (!speaking) return
        speechMs += ms
        lastWord = at
        lastVoiceAt = performance.now()
      }
      const timer = setInterval(() => {
        const t = performance.now()
        if (this.paused) return void (started = t) // paused: the clock starts again on resume
        if (t - this.lastSound > STALL_MS) {
          audioContext() // try to wake it; tell the interviewer once
          if (!stalled) this.onStall()
          stalled = true
          return void (started = t)
        }
        stalled = false
        if (speechMs >= MIN_SPEECH_MS && t - lastVoiceAt >= endSilenceMs) done(true)
        else if (speechMs < MIN_SPEECH_MS && t - Math.max(started, lastVoiceAt) >= quietMs) done(true)
        else if (t - started >= MAX_MS) done(true)
      }, 100)
    })
  }

  /** True once nobody has spoken for `ms` (used before moving on, so the next question doesn't talk over them). */
  quietFor(ms: number) {
    const need = (ms / 1000) * RATE
    return !this.recent.some((r) => r.speaking && r.at > this.total - need)
  }

  /** The audio after `at`, if someone spoke in it (else null): words added after the answer was caught. */
  spokeSince(at: number): Blob | null {
    const ms = this.recent.reduce((n, r) => (r.at > at && r.speaking ? n + r.ms : n), 0)
    return ms >= MIN_SPEECH_MS ? wav(this.cut(at, this.total)) : null
  }

  /** "Next question": end the piece now and keep what was said. */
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
    void this.vad?.destroy() // doesn't close the shared context
    this.source?.disconnect()
    if (this.owns) this.stream.getTracks().forEach((t) => t.stop())
  }
}
