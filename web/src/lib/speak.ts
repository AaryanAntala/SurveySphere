import { speechTag } from './languages'

let serverTts: boolean | null = null // learned on first call
let current: HTMLAudioElement | null = null

/**
 * Speak text: server TTS (ElevenLabs) when configured, else the browser's voice.
 * Resolves when the speech has finished (or failed). Never throws.
 */
export async function speak(text: string, lang: string): Promise<void> {
  stopSpeaking()
  try {
    if (serverTts !== false) {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, language: lang }),
      })
      if (res.status === 404) serverTts = false // no TTS key on the server: use the browser voice from now on
      if (res.ok) {
        const url = URL.createObjectURL(await res.blob())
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
    serverTts = false
  }
  if (!('speechSynthesis' in window)) return
  await new Promise<void>((done) => {
    const u = new SpeechSynthesisUtterance(text)
    u.lang = speechTag(lang)
    u.onend = u.onerror = () => done()
    window.speechSynthesis.speak(u)
  })
}

export function stopSpeaking() {
  current?.pause()
  current = null
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}
