import { logProvider, okJson, ProviderError, withTimeout } from './http.js'
import { has } from './providers.js'

// Server TTS: ElevenLabs, then Sarvam Bulbul. Returns null without a key, and the client uses speechSynthesis.
const LANGS = new Set(['hi', 'bn', 'ta', 'te', 'gu', 'kn', 'ml', 'mr', 'pa', 'en'])

type Audio = { audio: Buffer; mime: string }

export async function speak(text: string, language: string): Promise<Audio | null> {
  return (await elevenlabs(text)) ?? (await sarvam(text, language))
}

async function elevenlabs(text: string): Promise<Audio | null> {
  if (!has('ELEVENLABS_API_KEY')) return null
  const voice = process.env.ELEVENLABS_VOICE_ID?.trim() || 'JBFqnCBsd6RMkjVDRZzb'
  const start = Date.now()
  try {
    const audio = await withTimeout(async (signal) => {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_64`, {
        method: 'POST',
        headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY!, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.slice(0, 2500), model_id: process.env.ELEVENLABS_TTS_MODEL?.trim() || 'eleven_multilingual_v2' }),
        signal,
      })
      if (!r.ok) throw new ProviderError('elevenlabs-tts', r.status)
      return Buffer.from(await r.arrayBuffer())
    })
    logProvider('tts', 'elevenlabs', Date.now() - start)
    return audio.length ? { audio, mime: 'audio/mpeg' } : null
  } catch (e) {
    logProvider('tts', 'elevenlabs', Date.now() - start, e)
    return null
  }
}

async function sarvam(text: string, language: string): Promise<Audio | null> {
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
