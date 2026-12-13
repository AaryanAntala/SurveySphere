import { useSyncExternalStore } from 'react'
import { speechTag } from './languages'

// The words heard so far, for live captions: browser speech (interim and final), realtime partials and
// commits, and answer transcripts. Cleared 5 s after the last words, or by setHeard('').
type Heard = { text: string; lang?: string; final: boolean }
let heard: Heard | null = null
let clearHeard: ReturnType<typeof setTimeout> | undefined
const heardSubs = new Set<() => void>()
export function setHeard(text: string, final = true, lang?: string) {
  heard = text.trim() ? { text: text.trim(), lang, final } : null
  heardSubs.forEach((f) => f())
  clearTimeout(clearHeard)
  if (heard) clearHeard = setTimeout(() => setHeard(''), 5000)
}
export const useHeard = () =>
  useSyncExternalStore(
    (f) => (heardSubs.add(f), () => heardSubs.delete(f)),
    () => heard,
  )

// Continuous listening (ARCHITECTURE §4b). The mic stays open after Start; audio is cut at
// natural pauses into segments. A MediaRecorder always runs and is restarted at each cut, so
// speech onsets are never lost. Segments with too little speech are dropped.

export type ListenerEvents = {
  onLevel: (level: number) => void // 0..1, for the waveform
  onSegment: (seg: { audio?: Blob; transcript?: string; ms: number }) => void
  onError: (kind: 'denied' | 'unsupported' | 'failed') => void
}

const SILENCE_CUT_MS = 1200
const MAX_SEGMENT_MS = 20000
const MIN_SPEECH_MS = 400
const TICK_MS = 50

export class Listener {
  private stream?: MediaStream
  private ctx?: AudioContext
  private analyser?: AnalyserNode
  private recorder?: MediaRecorder
  private recognition?: any
  private chunks: Blob[] = []
  private timer?: number
  private segStart = 0
  private speechMs = 0
  private silenceMs = 0
  private noiseFloor = 0.01
  private paused = false
  private mode: 'audio' | 'browser'
  private lang: string
  private ev: ListenerEvents

  constructor(mode: 'audio' | 'browser', lang: string, ev: ListenerEvents) {
    this.mode = mode
    this.lang = lang
    this.ev = ev
  }

  static browserSpeechAvailable() {
    return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) return this.ev.onError('unsupported')
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: true, channelCount: 1 },
      })
    } catch (e: any) {
      return this.ev.onError(e?.name === 'NotAllowedError' ? 'denied' : 'failed')
    }
    this.ctx = new AudioContext()
    const src = this.ctx.createMediaStreamSource(this.stream)
    this.analyser = this.ctx.createAnalyser()
    this.analyser.fftSize = 1024
    src.connect(this.analyser)
    if (this.mode === 'audio') this.newRecorder()
    else this.startRecognition()
    this.timer = window.setInterval(() => this.tick(), TICK_MS)
  }

  /** The open mic stream, to share with the per-answer recorder. */
  get mic(): MediaStream | null {
    return this.stream ?? null
  }

  pause() {
    this.paused = true
    if (this.mode === 'audio') this.cut(true)
    else this.recognition?.stop()
    this.ev.onLevel(0)
  }

  resume() {
    this.paused = false
    if (this.mode === 'audio') this.newRecorder()
    else this.startRecognition()
  }

  /** Flush the last segment and release the mic. */
  stop() {
    this.paused = true
    window.clearInterval(this.timer)
    if (this.mode === 'audio') this.cut(false)
    this.recognition?.stop()
    this.stream?.getTracks().forEach((t) => t.stop())
    this.ctx?.close()
  }

  private tick() {
    if (!this.analyser || this.paused) return // (paused: another recorder may be driving the level meter)
    const buf = new Float32Array(this.analyser.fftSize)
    this.analyser.getFloatTimeDomainData(buf)
    let sum = 0
    for (const v of buf) sum += v * v
    const rms = Math.sqrt(sum / buf.length)
    // Slowly track the room's noise floor; speech = clearly above it.
    if (rms < this.noiseFloor * 1.5) this.noiseFloor = this.noiseFloor * 0.95 + rms * 0.05
    const speaking = rms > Math.max(0.015, this.noiseFloor * 3)
    this.ev.onLevel(Math.min(1, rms * 8))
    if (this.mode !== 'audio') return
    if (speaking) {
      this.speechMs += TICK_MS
      this.silenceMs = 0
    } else this.silenceMs += TICK_MS
    const elapsed = performance.now() - this.segStart
    if ((this.speechMs >= MIN_SPEECH_MS && this.silenceMs >= SILENCE_CUT_MS) || elapsed >= MAX_SEGMENT_MS) this.cut(true)
  }

  private newRecorder() {
    if (!this.stream || this.paused) return
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m))
    const rec = new MediaRecorder(this.stream, { mimeType: mime, audioBitsPerSecond: 24000 })
    // Each recorder keeps its own chunks: the final chunk arrives after stop(), when the next recorder is already running.
    const chunks: Blob[] = []
    this.chunks = chunks
    this.speechMs = 0
    this.silenceMs = 0
    this.segStart = performance.now()
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data)
    }
    rec.start()
    this.recorder = rec
  }

  private cut(restart: boolean) {
    const rec = this.recorder
    if (!rec || rec.state === 'inactive') return
    const speech = this.speechMs
    const ms = performance.now() - this.segStart
    const chunks = this.chunks // this recorder's own array (see newRecorder)
    rec.onstop = () => {
      if (speech >= MIN_SPEECH_MS) this.ev.onSegment({ audio: new Blob(chunks, { type: rec.mimeType }), ms })
    }
    rec.stop()
    this.recorder = undefined
    if (restart && !this.paused) this.newRecorder()
  }

  private startRecognition() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) return this.ev.onError('unsupported')
    const r = new SR()
    r.lang = speechTag(this.lang)
    r.continuous = true
    r.interimResults = true // for live captions; only final results become segments
    r.onresult = (e: any) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript.trim()
        if (!e.results[i].isFinal) interim += `${text} `
        else if (text) {
          setHeard(text, true, this.lang)
          this.ev.onSegment({ transcript: text, ms: 0 })
        }
      }
      if (interim.trim()) setHeard(interim, false, this.lang)
    }
    r.onerror = (e: any) => e.error === 'not-allowed' && this.ev.onError('denied')
    r.onend = () => !this.paused && r.start() // Chrome ends sessions periodically; keep listening.
    r.start()
    this.recognition = r
  }
}
