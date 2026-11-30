// One answer per question, for "the app asks": record from the end of the question until the
// respondent has spoken and then stayed quiet for 2 s, and hand back that one clip.
//
// Speech vs room noise: the noise floor is measured in the quiet right after each question and then
// tracked (falls fast, rises slowly), so a fan or traffic is learned as noise, not counted as talking.

const TICK_MS = 50
const SILENCE_MS = 2000 // pause after speaking that ends the answer
const MIN_SPEECH_MS = 400 // less than this is a cough or a click, not an answer
const CALIBRATE_MS = 350 // the room right after the question: nobody answers this fast
const NO_ANSWER_MS = 15000 // nothing said at all: move on (it's asked again at the end)
const MAX_MS = 45000 // a very long answer is cut here

export type Answered = { audio: Blob; ms: number; spoke: boolean }

export class AnswerRecorder {
  private stream: MediaStream
  private owns: boolean // false: the mic stream is shared with the interview's listener
  private ctx: AudioContext
  private analyser: AnalyserNode
  private onLevel: (l: number) => void
  private floor = 0.008
  private paused = false
  private end?: () => void // cancels the current listen()
  private finishNow?: () => void

  private constructor(stream: MediaStream, owns: boolean, onLevel: (l: number) => void) {
    this.stream = stream
    this.owns = owns
    this.onLevel = onLevel
    this.ctx = new AudioContext()
    this.analyser = this.ctx.createAnalyser()
    this.analyser.fftSize = 1024
    this.ctx.createMediaStreamSource(stream).connect(this.analyser)
  }

  /**
   * Uses the interview's mic stream when there is one (Android often mutes a second capture of the same
   * mic), else opens its own. Null if the mic is blocked or missing.
   */
  static async open(onLevel: (l: number) => void, shared?: MediaStream | null): Promise<AnswerRecorder | null> {
    if (shared?.getAudioTracks().some((t) => t.readyState === 'live')) return new AnswerRecorder(shared, false, onLevel)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
      return new AnswerRecorder(stream, true, onLevel)
    } catch {
      return null
    }
  }

  /** Records one answer. Resolves with the clip, or null if cancelled (Repeat, switched off, Finish). */
  async listen(): Promise<Answered | null> {
    this.cancel()
    await this.ctx.resume().catch(() => {}) // a context made without a fresh tap starts suspended: it would hear silence
    return new Promise((resolve) => {
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m))
      const rec = new MediaRecorder(this.stream, { mimeType: mime, audioBitsPerSecond: 24000 })
      const chunks: Blob[] = []
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      let elapsed = 0
      let speechMs = 0
      let silenceMs = 0
      let calm = Infinity // quietest moment of the calibration window
      let done = false
      const stop = (keep: boolean) => {
        if (done) return
        done = true
        clearInterval(timer)
        this.onLevel(0)
        this.end = this.finishNow = undefined
        rec.onstop = () => resolve(keep ? { audio: new Blob(chunks, { type: rec.mimeType }), ms: elapsed, spoke: speechMs >= MIN_SPEECH_MS } : null)
        if (rec.state !== 'inactive') rec.stop()
        else resolve(keep ? { audio: new Blob(chunks, { type: rec.mimeType }), ms: elapsed, spoke: speechMs >= MIN_SPEECH_MS } : null)
      }
      this.end = () => stop(false)
      this.finishNow = () => stop(true)
      const buf = new Float32Array(this.analyser.fftSize)
      const timer = window.setInterval(() => {
        if (this.paused) return
        this.analyser.getFloatTimeDomainData(buf)
        let sum = 0
        for (const v of buf) sum += v * v
        const rms = Math.sqrt(sum / buf.length)
        this.onLevel(Math.min(1, rms * 8))
        elapsed += TICK_MS
        if (elapsed <= CALIBRATE_MS) {
          calm = Math.min(calm, rms)
          if (elapsed === CALIBRATE_MS) this.floor = Math.max(0.002, calm) // the room as it is right now
          return
        }
        const speaking = rms > Math.max(0.012, this.floor * 2.5)
        // Falls fast to quiet; rises slowly, and slower still while someone may be talking.
        if (rms < this.floor) this.floor = this.floor * 0.7 + rms * 0.3
        else this.floor += (rms - this.floor) * (speaking ? 0.001 : 0.01)
        if (speaking) {
          speechMs += TICK_MS
          silenceMs = 0
        } else silenceMs += TICK_MS
        if (speechMs >= MIN_SPEECH_MS && silenceMs >= SILENCE_MS) stop(true)
        else if (speechMs < MIN_SPEECH_MS && elapsed >= NO_ANSWER_MS) stop(true)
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
