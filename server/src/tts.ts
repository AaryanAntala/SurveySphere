import { logProvider, okJson, withTimeout } from './http.js'
import { has } from './providers.js'

// Server TTS with Sarvam Bulbul. Returns null without a key, and the client uses speechSynthesis.
const LANGS = new Set(['hi', 'bn', 'ta', 'te', 'gu', 'kn', 'ml', 'mr', 'pa', 'en'])

export async function speak(text: string, language: string): Promise<{ audio: Buffer; mime: string } | null> {
  if (!has('SARVAM_API_KEY')) return null
  const lang = language.split('-')[0]
  const start = Date.now()
  try {
    const body = await withTimeout(async (signal) =>
      okJson(
        'sarvam-tts',
        await fetch('https://api.sarvam.ai/text-to-speech', {
          method: 'POST',
          headers: { 'api-subscription-key': process.env.SARVAM_API_KEY!, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: text.slice(0, 2500),
            language_code: lang === 'or' ? 'od-IN' : LANGS.has(lang) ? `${lang}-IN` : 'hi-IN',
            model: process.env.SARVAM_TTS_MODEL?.trim() || 'bulbul:v3',
            ...(process.env.SARVAM_TTS_SPEAKER?.trim() ? { speaker: process.env.SARVAM_TTS_SPEAKER.trim() } : {}),
            output_audio_codec: 'mp3',
          }),
          signal,
        }),
      ),
    )
    logProvider('tts', 'sarvam', Date.now() - start)
    const b64 = body?.audios?.[0]
    return b64 ? { audio: Buffer.from(b64, 'base64'), mime: 'audio/mpeg' } : null
  } catch (e) {
    logProvider('tts', 'sarvam', Date.now() - start, e)
    return null
  }
}
