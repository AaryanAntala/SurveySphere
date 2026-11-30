// One answer per question, for "the app asks": record from the end of the question until the
// respondent has spoken and then stayed quiet for 2 s, and hand back that one clip. The room's
// noise floor is tracked, so a fan or traffic doesn't count as speech.

const TICK_MS = 50
const SILENCE_MS = 2000 // pause after speaking that ends the answer
const MIN_SPEECH_MS = 400 // less than this is a cough or a click, not an answer
const NO_ANSWER_MS = 15000 // nothing said at all: give up on this question
const MAX_MS = 45000 // a very long answer is cut here

export type Answered = { audio: Blob; ms: number; spoke: boolean }

export class AnswerRecorder {
  private stream: MediaStream
  private ctx: AudioContext
  private analyser: AnalyserNode
  private onLevel: (l: number) => void
  private noiseFloor = 0.01
  private paused = false
  private end?: (r: Answered | null) => void // finishes the current listen()
  private finishNow?: () => void

  private constructor(stream: MediaStream, onLevel: (l: number) => void) {
    this.stream = stream
    this.onLevel = onLevel
    this.ctx = new AudioContext()
    this.analyser = this.ctx.createAnalyser()
    this.analyser.fftSize = 1024
    this.ctx.createMediaStreamSource(stream).connect(this.analyser)
  }

  /** Opens the mic; null if it's blocked or missing. */
  static async open(onLevel: (l: number) => void): Promise<AnswerRecorder | null> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
      return new AnswerRecorder(stream, onLevel)
    } catch {
      return null
    }
  }

  /** Records one answer. Resolves with the clip, or null if cancelled (Repeat, switched off, Finish). */
  listen(noAnswerMs = NO_ANSWER_MS): Promise<Answered | null> {
    this.cancel()
    return new Promise((resolve) => {
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m))
      const rec = new MediaRecorder(this.stream, { mimeType: mime, audioBitsPerSecond: 24000 })
      const chunks: Blob[] = []
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      let elapsed = 0
      let speechMs = 0
      let silenceMs = 0
      let done = false
      const stop = (keep: boolean) => {
        if (done) return
        done = true
        clearInterval(timer)
        this.onLevel(0)
        this.end = this.finishNow = undefined
        rec.onstop = () => resolve(keep ? { audio: new Blob(chunks, { type: rec.mimeType }), ms: elapsed, spoke: speechMs >= MIN_SPEECH_MS } : null)
        if (rec.state !== 'inactive') rec.stop()
        else rec.onstop(new Event('stop'))
      }
      this.end = (r) => (r === null ? stop(false) : stop(true))
      this.finishNow = () => stop(true)
      const buf = new Float32Array(this.analyser.fftSize)
      const timer = window.setInterval(() => {
        if (this.paused) return
        this.analyser.getFloatTimeDomainData(buf)
        let sum = 0
        for (const v of buf) sum += v * v
        const rms = Math.sqrt(sum / buf.length)
        if (rms < this.noiseFloor * 1.5) this.noiseFloor = this.noiseFloor * 0.95 + rms * 0.05
        const speaking = rms > Math.max(0.015, this.noiseFloor * 3)
        this.onLevel(Math.min(1, rms * 8))
        elapsed += TICK_MS
        if (speaking) {
          speechMs += TICK_MS
          silenceMs = 0
        } else silenceMs += TICK_MS
        if (speechMs >= MIN_SPEECH_MS && silenceMs >= SILENCE_MS) stop(true)
        else if (speechMs < MIN_SPEECH_MS && elapsed >= noAnswerMs) stop(true)
        else if (elapsed >= MAX_MS) stop(true)
      }, TICK_MS)
      rec.start()
    })
  }

  /** "Next question": end the answer now and keep what was said. */
  finish() {
    this.finishNow?.()
  }

  cancel() {
    this.end?.(null)
  }

  pause(on: boolean) {
    this.paused = on
    if (on) this.onLevel(0)
  }

  close() {
    this.cancel()
    this.stream.getTracks().forEach((t) => t.stop())
    this.ctx.close().catch(() => {})
  }
}
