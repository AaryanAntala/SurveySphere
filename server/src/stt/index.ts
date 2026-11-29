import { geminiClient, geminiModel, logProvider, okJson, withTimeout } from '../http.js'
import { has } from '../providers.js'

// Speech-to-text chain: local GPU Whisper (LOCAL_STT_URL) → ElevenLabs Scribe → Sarvam Saaras → Groq Whisper → Gemini (audio).
// Providers without a key are skipped. Each gets 8 s. Returns null when none could transcribe,
// and the client then falls back to its own Web Speech transcript.

export type SttResult = { text: string; provider: string }
type Stt = { name: string; ready: () => boolean; run: (audio: Buffer, mime: string, lang: string, signal: AbortSignal) => Promise<string> }

const SARVAM_LANGS = new Set(['hi', 'bn', 'kn', 'ml', 'mr', 'pa', 'ta', 'te', 'en', 'gu', 'as', 'ur', 'ne'])
const sarvamLang = (lang: string) => (lang === 'or' ? 'od-IN' : SARVAM_LANGS.has(lang) ? `${lang}-IN` : 'unknown')
const base = (lang: string) => lang.split('-')[0].toLowerCase()
const ext = (mime: string) => (mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : mime.includes('wav') ? 'wav' : 'webm')
const blob = (audio: Buffer, mime: string) => new Blob([new Uint8Array(audio)], { type: mime })

export const providers: Stt[] = [
  {
    // Our own Whisper large-v3 on the team GPU (gpu-stt/), reached at LOCAL_STT_URL. Tried first:
    // free, no rate limits, and audio stays on our machine. If it's off or slow, the cloud ones take over.
    name: 'local-gpu',
    ready: () => has('LOCAL_STT_URL'),
    async run(audio, mime, lang, signal) {
      const fd = new FormData()
      fd.append('audio', blob(audio, mime), `turn.${ext(mime)}`)
      fd.append('language', base(lang))
      const url = `${process.env.LOCAL_STT_URL!.replace(/\/$/, '')}/transcribe`
      const token = process.env.STT_TOKEN?.trim() // shared secret for the team GPU tunnel; unset = no header
      const headers = token ? { 'X-STT-Token': token } : undefined
      return (await okJson('local-gpu', await fetch(url, { method: 'POST', body: fd, headers, signal }))).text ?? ''
    },
  },
  {
    // ElevenLabs Scribe: strong on Hindi and code-mixed speech.
    name: 'elevenlabs',
    ready: () => has('ELEVENLABS_API_KEY'),
    async run(audio, mime, lang, signal) {
      const fd = new FormData()
      fd.append('file', blob(audio, mime), `turn.${ext(mime)}`)
      fd.append('model_id', process.env.ELEVENLABS_STT_MODEL?.trim() || 'scribe_v3')
      fd.append('language_code', base(lang))
      fd.append('tag_audio_events', 'false')
      const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
        method: 'POST',
        headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY! },
        body: fd,
        signal,
      })
      return (await okJson('elevenlabs', r)).text ?? ''
    },
  },
  {
    name: 'sarvam',
    ready: () => has('SARVAM_API_KEY'),
    async run(audio, mime, lang, signal) {
      const fd = new FormData()
      fd.append('file', blob(audio, mime), `turn.${ext(mime)}`)
      fd.append('model', process.env.SARVAM_STT_MODEL?.trim() || 'saaras:v4')
      fd.append('mode', 'transcribe') // original language, not translated
      fd.append('language_code', sarvamLang(lang))
      const r = await fetch('https://api.sarvam.ai/speech-to-text', {
        method: 'POST',
        headers: { 'api-subscription-key': process.env.SARVAM_API_KEY! },
        body: fd,
        signal,
      })
      return (await okJson('sarvam', r)).transcript ?? ''
    },
  },
  {
    name: 'groq-whisper',
    ready: () => has('GROQ_API_KEY'),
    async run(audio, mime, lang, signal) {
      const fd = new FormData()
      fd.append('file', blob(audio, mime), `turn.${ext(mime)}`)
      fd.append('model', process.env.GROQ_STT_MODEL?.trim() || 'whisper-large-v3')
      fd.append('language', base(lang))
      fd.append('temperature', '0')
      fd.append('response_format', 'json')
      const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        body: fd,
        signal,
      })
      return (await okJson('groq-whisper', r)).text ?? ''
    },
  },
  {
    name: 'gemini',
    ready: () => has('GEMINI_API_KEY'),
    async run(audio, mime, lang, signal) {
      const res = await geminiClient().models.generateContent({
        model: geminiModel(),
        contents: [
          {
            role: 'user',
            parts: [
              {
                text:
                  `Transcribe this survey interview audio exactly as spoken (expected language: ${lang}). ` +
                  'Keep the original language and script, including Hindi-English mixing. ' +
                  'Do not translate, summarise or add anything. Output only the transcript, or nothing if there is no speech.',
              },
              { inlineData: { mimeType: mime.split(';')[0] || 'audio/webm', data: audio.toString('base64') } },
            ],
          },
        ],
        config: { abortSignal: signal, temperature: 0 },
      })
      return res.text ?? ''
    },
  },
]

// A provider that answers with an empty transcript heard silence: we stop there rather than
// spending another 8 s asking the next one.
export async function transcribe(
  audio: Buffer,
  mime: string,
  language: string,
  chain = providers,
  timeoutMs?: number,
): Promise<SttResult | null> {
  for (const p of chain) {
    if (!p.ready()) continue
    const start = Date.now()
    try {
      const text = (await withTimeout((signal) => p.run(audio, mime, language, signal), timeoutMs)).trim()
      logProvider('stt', p.name, Date.now() - start)
      return text ? { text, provider: p.name } : null
    } catch (e) {
      logProvider('stt', p.name, Date.now() - start, e)
    }
  }
  return null
}
