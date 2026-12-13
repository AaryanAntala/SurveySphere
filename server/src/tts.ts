import { logProvider, okJson, ProviderError, withTimeout } from './http.js'
import { has } from './providers.js'

// Server TTS: Sarvam Bulbul (native Indian voices) first for Indian languages, else ElevenLabs v3. Returns null
// without a key, and the client uses speechSynthesis.
const SARVAM = new Set(['hi', 'bn', 'ta', 'te', 'gu', 'kn', 'ml', 'mr', 'pa', 'or', 'en'])

type Audio = { audio: Buffer; mime: string }

// Same question, same language → same audio. Saves ElevenLabs credits and makes a repeat instant.
// ponytail: in-memory, 300 entries; a disk cache if interviews repeat across restarts.
const cache = new Map<string, Audio>()

// Two Sarvam voices so a played-back conversation (the demo) sounds like two people; any other
// bulbul:v3 speaker can be asked for by name (the interviewer voice picked in Settings).
const VOICES: Record<string, string> = { interviewer: 'ritu', respondent: 'pooja' }
const SPEAKERS = new Set(
  'aditya ritu ashutosh priya neha rahul pooja rohan simran kavya amit dev ishita shreya ratan varun manan sumit roopa kabir aayan shubh advait anand tanya tarun sunny mani gokul vijay shruti suhani mohit kavitha rehan soham rupali'.split(' '),
)

const cacheKey = (text: string, language: string, voice?: string) => {
  const lang = language.split('-')[0].toLowerCase()
  const speaker = voice ? (VOICES[voice] ?? (SPEAKERS.has(voice) ? voice : undefined)) : undefined
  return { lang, speaker, key: `${lang}\u0000${speaker ?? ''}\u0000${text}` }
}

/** Already made: serving it again costs no provider credits (the rate limit skips it). */
export const isCached = (text: string, language: string, voice?: string) => cache.has(cacheKey(text, language, voice).key)

export async function speak(text: string, language: string, voice?: string): Promise<Audio | null> {
  const { lang, speaker, key } = cacheKey(text, language, voice)
  const hit = cache.get(key)
  if (hit) return hit
  // Indian languages: Sarvam's voices are native speakers (ElevenLabs' native library voices need a paid
  // plan through the API). Everything else: ElevenLabs v3, which speaks 70+ languages.
  const out = SARVAM.has(lang)
    ? ((await sarvam(text, lang, speaker)) ?? (await elevenlabs(text, lang)))
    : ((await elevenlabs(text, lang)) ?? null)
  if (out) {
    cache.set(key, out)
    if (cache.size > 300) cache.delete(cache.keys().next().value!)
  }
  return out
}

// Eleven v3 speaks 70+ languages natively; language_code stops it guessing from the script. A voice
// recorded by a native speaker sounds right: set ELEVENLABS_VOICE_TA (etc.) per language, else
// ELEVENLABS_VOICE_ID is used for all.
async function elevenlabsOnce(text: string, lang: string, voice: string): Promise<Buffer> {
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_64`, {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: text.slice(0, 2500),
      model_id: process.env.ELEVENLABS_TTS_MODEL?.trim() || 'eleven_v3',
      ...(/^[a-z]{2,3}$/.test(lang) ? { language_code: lang } : {}),
    }),
    signal: AbortSignal.timeout(12_000),
  })
  if (!r.ok) throw new ProviderError('elevenlabs-tts', r.status)
  return Buffer.from(await r.arrayBuffer())
}

async function elevenlabs(text: string, lang: string): Promise<Audio | null> {
  if (!has('ELEVENLABS_API_KEY')) return null
  const voice = process.env[`ELEVENLABS_VOICE_${lang.toUpperCase()}`]?.trim() || process.env.ELEVENLABS_VOICE_ID?.trim() || 'JBFqnCBsd6RMkjVDRZzb'
  const start = Date.now()
  try {
    const audio = await elevenlabsOnce(text, lang, voice).catch(async (e) => {
      // Too many at once (prefetch + a question being spoken): one retry after a beat.
      if (!(e instanceof ProviderError && e.status === 429)) throw e
      await new Promise((r) => setTimeout(r, 700))
      return elevenlabsOnce(text, lang, voice)
    })
    logProvider('tts', 'elevenlabs', Date.now() - start)
    return audio.length ? { audio, mime: 'audio/mpeg' } : null
  } catch (e) {
    logProvider('tts', 'elevenlabs', Date.now() - start, e)
    return null
  }
}

async function sarvam(text: string, lang: string, speaker?: string): Promise<Audio | null> {
  if (!has('SARVAM_API_KEY')) return null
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
            language_code: lang === 'or' ? 'od-IN' : `${lang}-IN`,
            model: process.env.SARVAM_TTS_MODEL?.trim() || 'bulbul:v3',
            ...((speaker ?? process.env.SARVAM_TTS_SPEAKER?.trim()) ? { speaker: speaker ?? process.env.SARVAM_TTS_SPEAKER!.trim() } : {}),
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
