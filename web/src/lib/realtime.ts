// Realtime speech-to-text: the mic streams straight to ElevenLabs Scribe (scribe_v3_live) over a WebSocket
// with a single-use token from our server. Words show while people talk (partials); each finished sentence
// arrives about 0.8 s after the speaker stops (commit), in the language it was spoken, plus its audio clip.
// The language is always detected, never forced: forcing the respondent's language writes the
// interviewer's words in the wrong script.

import { setHeard } from './listener'

export type Commit = { text: string; language?: string; audio: Blob; ms: number }
export type RealtimeEvents = {
  onPartial: (text: string) => void
  onCommit: (c: Commit) => void
  onLevel: (level: number) => void
  onError: (kind: 'denied' | 'unsupported' | 'failed') => void
}

export const RATE = 16000
const SPEECH_RMS = 0.012 // ~ -38 dBFS: above room noise, below quiet speech
const HANGOVER_MS = 1500
const ISO3: Record<string, string> = { hin: 'hi', eng: 'en', tam: 'ta', tel: 'te', kan: 'kn', mal: 'ml', mar: 'mr', guj: 'gu', ben: 'bn', pan: 'pa', urd: 'ur', ori: 'or', asm: 'as', nep: 'ne' }
const lang2 = (c?: string | null) => (c ? (ISO3[c.toLowerCase()] ?? c.toLowerCase().slice(0, 2)) : undefined)

// Runs on the audio thread: hands raw Float32 frames to the main thread.
export const WORKLET = `class Tap extends AudioWorkletProcessor { process(i) { const c = i[0] && i[0][0]; if (c) this.port.postMessage(c.slice(0)); return true } }
registerProcessor('tap', Tap)`

export class RealtimeListener {
  private ws: WebSocket | null = null
  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private paused = false
  private stopped = false
  private pending: Int16Array[] = [] // audio not yet sent (batched to ~100 ms)
  private segment: Int16Array[] = [] // audio since the last commit, for the clip
  private preroll: Int16Array[] = [] // the last 300 ms of quiet, sent when speech starts
  private lastVoice = -Infinity
  // The whole listening stretch, recorded as one file: the transcript is made from it after the interview.
  private full: MediaRecorder | null = null
  private fullChunks: Blob[] = []
  private gotFull: (b: Blob | null) => void = () => {}
  // Resolves when the stretch stops (asked for before start(), so it can't be the recorder's own promise).
  private fullDone = new Promise<Blob | null>((r) => (this.gotFull = r))
  private ev: RealtimeEvents

  constructor(ev: RealtimeEvents) {
    this.ev = ev
  }

  static async token(): Promise<{ token: string; model: string } | null> {
    const r = await fetch('/api/stt/token', { method: 'POST' }).catch(() => null)
    return r?.ok ? r.json() : null
  }

  /** Resolves false if realtime isn't available (no key, no WebSocket), so the caller can fall back. */
  async start(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) return false
    const t = await RealtimeListener.token()
    if (!t) return false
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch (e) {
      this.ev.onError((e as Error)?.name === 'NotAllowedError' ? 'denied' : 'failed')
      return true // handled: don't fall back to another mic path
    }
    this.connect(t)
    try {
      const rec = (this.full = new MediaRecorder(this.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 32000 }))
      rec.ondataavailable = (e) => e.data.size && this.fullChunks.push(e.data)
      rec.onstop = () => this.gotFull(this.fullChunks.length ? new Blob(this.fullChunks, { type: 'audio/webm' }) : null)
      rec.start(1000)
    } catch {
      this.full = null // no recorder: live filling still works, there's just no after-interview transcript
    }
    this.ctx = new AudioContext()
    await this.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })))
    const src = this.ctx.createMediaStreamSource(this.stream)
    const tap = new AudioWorkletNode(this.ctx, 'tap')
    const ratio = this.ctx.sampleRate / RATE
    let pos = 0 // fractional read position carried between frames
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const f = e.data
      let sum = 0
      for (const x of f) sum += x * x
      const rms = Math.sqrt(sum / f.length)
      if (this.paused || this.stopped) return // (paused: another recorder may be driving the level meter)
      this.ev.onLevel(Math.min(1, rms * 6))
      // Downsample to 16 kHz PCM16 (nearest sample; speech-to-text doesn't need better).
      const chunk = new Int16Array(Math.ceil((f.length - pos) / ratio))
      let n = 0
      let i = pos
      for (; i < f.length; i += ratio) chunk[n++] = Math.max(-1, Math.min(1, f[Math.floor(i)])) * 0x7fff
      pos = i - f.length
      // Stream only around speech: ElevenLabs bills every second sent, silence included. Keep 300 ms
      // before speech (first word intact) and 1.5 s after it (so Scribe still hears the pause that ends a sentence).
      const now = performance.now()
      if (rms > SPEECH_RMS) this.lastVoice = now
      const talking = now - this.lastVoice < HANGOVER_MS
      if (!talking) {
        this.preroll.push(chunk)
        while (this.preroll.reduce((n, c) => n + c.length, 0) > RATE * 0.3) this.preroll.shift()
        return
      }
      if (this.preroll.length) {
        this.pending.push(...this.preroll)
        this.segment.push(...this.preroll)
        this.preroll = []
      }
      this.pending.push(chunk)
      this.segment.push(chunk)
      if (this.pending.reduce((s, c) => s + c.length, 0) >= RATE / 10) this.flush(false)
    }
    src.connect(tap)
    return true
  }

  private connect(t: { token: string; model: string }) {
    const q = new URLSearchParams({
      model_id: t.model,
      token: t.token,
      audio_format: 'pcm_16000',
      commit_strategy: 'vad',
      vad_silence_threshold_secs: '0.9',
      include_timestamps: 'true',
      include_language_detection: 'true',
      filter_background_audio: 'true', // ElevenLabs drops room noise before transcribing
    })
    const ws = (this.ws = new WebSocket(`wss://api.elevenlabs.io/v1/speech-to-text/realtime?${q}`))
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.message_type === 'partial_transcript') {
        setHeard(m.text ?? '', false)
        this.ev.onPartial(m.text ?? '')
      } else if (m.message_type === 'committed_transcript_with_timestamps') {
        const text = (m.text ?? '').trim()
        setHeard(text, true, lang2(m.language_code))
        const pcm = this.takeSegment()
        this.ev.onPartial('')
        // Realtime can come back empty when it has latched onto another language: the clip still goes on
        // to the per-clip pass, which detects its language afresh.
        if (text || pcm.length > RATE * 0.6) this.ev.onCommit({ text, language: lang2(m.language_code), audio: wav(pcm), ms: (pcm.length / RATE) * 1000 })
      } else if (m.message_type?.endsWith('error') || m.message_type === 'quota_exceeded') console.warn('realtime stt', m.message_type, m.error)
    }
    // Sessions end (time limit, network): reconnect with a fresh token while the interview runs.
    ws.onclose = () => {
      if (this.stopped) return
      setTimeout(async () => {
        const nt = !this.stopped && (await RealtimeListener.token())
        if (nt) this.connect(nt)
      }, 500)
    }
  }

  private takeSegment(): Int16Array {
    const pcm = concat(this.segment)
    this.segment = []
    return pcm
  }

  private flush(commit: boolean) {
    if (this.ws?.readyState !== WebSocket.OPEN) return
    const pcm = concat(this.pending)
    this.pending = []
    if (!pcm.length && !commit) return
    this.ws.send(JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: b64(pcm), commit, sample_rate: RATE }))
  }

  /** Stop sending audio (e.g. while the app speaks). What was said so far is committed. */
  pause() {
    if (this.paused) return
    this.flush(true)
    this.paused = true
    this.ev.onLevel(0)
  }

  resume() {
    this.segment = []
    this.paused = false
  }

  /** The open mic stream, to share with the per-answer recorder (one capture of the mic, not two). */
  get mic(): MediaStream | null {
    return this.stream
  }

  /** The full recording of this listening stretch, once stop() has run (null if none). */
  recording(): Promise<Blob | null> {
    return this.fullDone
  }

  stop() {
    if (this.stopped) return
    this.flush(true)
    this.stopped = true
    this.paused = true
    if (this.full && this.full.state !== 'inactive') this.full.stop()
    else this.gotFull(null)
    this.stream?.getTracks().forEach((t) => t.stop())
    this.ctx?.close().catch(() => {})
    const ws = this.ws
    setTimeout(() => ws?.close(), 1500) // let the last commit arrive
  }
}

function concat(parts: Int16Array[]): Int16Array {
  const out = new Int16Array(parts.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function b64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** 16 kHz mono PCM16 → WAV, for the answer's audio clip. */
export function wav(pcm: Int16Array): Blob {
  const h = new DataView(new ArrayBuffer(44))
  const w = (o: number, s: string) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)))
  w(0, 'RIFF')
  h.setUint32(4, 36 + pcm.byteLength, true)
  w(8, 'WAVEfmt ')
  h.setUint32(16, 16, true)
  h.setUint16(20, 1, true)
  h.setUint16(22, 1, true)
  h.setUint32(24, RATE, true)
  h.setUint32(28, RATE * 2, true)
  h.setUint16(32, 2, true)
  h.setUint16(34, 16, true)
  w(36, 'data')
  h.setUint32(40, pcm.byteLength, true)
  return new Blob([h, pcm as Int16Array<ArrayBuffer>], { type: "audio/wav" })
}
