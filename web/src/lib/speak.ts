import { speechTag } from './languages'

let serverTts: boolean | null = null // learned on first call

/** Speak a prompt: server TTS (Sarvam) when configured, else the browser's voice. Never throws. */
export async function speak(text: string, lang: string) {
  try {
    if (serverTts !== false) {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, language: lang }),
      })
      serverTts = res.ok
      if (res.ok) {
        const url = URL.createObjectURL(await res.blob())
        await new Audio(url).play()
        return
      }
    }
  } catch {
    serverTts = false
  }
  if (!('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(text)
  u.lang = speechTag(lang)
  u.rate = 1
  window.speechSynthesis.cancel()
  window.speechSynthesis.speak(u)
}
