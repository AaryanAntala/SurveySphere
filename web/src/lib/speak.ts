import { speechTag } from './languages'
import { stopPlayback } from './player'

let serverTts: boolean | null = null // learned on first call
let current: HTMLAudioElement | null = null
let generation = 0 // each speak() or stopSpeaking() makes every earlier call stale

/**
 * Speak text: server TTS (Sarvam / ElevenLabs) when configured, else the browser's voice.
 * Only the latest call is ever heard: a newer speak() or stopSpeaking() silences earlier ones, even
 * ones still downloading. Resolves when the speech has finished, failed or been stopped. Never throws.
 */
/** The interviewer voice picked in Settings (a Sarvam speaker; Indian languages), if any. */
export const preferredVoice = () => localStorage.getItem('sb.voice') || undefined

export async function speak(text: string, lang: string, role?: 'interviewer' | 'respondent'): Promise<void> {
  stopSpeaking()
  const voice = role ?? preferredVoice()
  const mine = generation
  try {
    if (serverTts !== false) {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, language: lang, voice }),
      })
      if (res.status === 404) serverTts = false // no TTS key on the server: use the browser voice from now on
      if (res.ok) {
        const blob = await res.blob()
        if (mine !== generation) return // stopped or replaced while downloading
        const url = URL.createObjectURL(blob)
        const audio = (current = new Audio(url))
        await new Promise<void>((done) => {
          audio.onended = audio.onerror = audio.onpause = () => done()
          audio.play().catch(() => done())
        })
        URL.revokeObjectURL(url)
        return
      }
    }
  } catch {
    /* fall through to the browser voice */
  }
  if (mine !== generation || !('speechSynthesis' in window)) return
  await new Promise<void>((done) => {
    const u = new SpeechSynthesisUtterance(text)
    u.lang = speechTag(lang)
    if (role) u.pitch = role === 'respondent' ? 1.25 : 0.9 // two people, even with one browser voice
    u.onend = u.onerror = () => done()
    window.speechSynthesis.speak(u)
  })
}

export function stopSpeaking() {
  generation++
  stopPlayback() // a prompt and a clip never play over each other
  current?.pause()
  current = null
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}
