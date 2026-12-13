import { geminiClient, geminiModel, logProvider, okJson, withTimeout } from '../http.js'
import { ffmpeg } from '../ffmpeg.js'
import { has } from '../providers.js'

// Speech-to-text chain: ElevenLabs Scribe → team GPU Whisper (LOCAL_STT_URL) → Sarvam Saaras
// → Groq Whisper → Gemini (audio). Providers without a key are skipped. Each gets 8 s. Returns null when
// none could transcribe, and the client then falls back to its own Web Speech transcript.
//
// `lang` is the language the interviewer picked, or undefined for automatic detection.

export type Utterance = { speaker: string; text: string }
export type Transcript = { text: string; language?: string; utterances?: Utterance[] }
export type SttResult = Transcript & { provider: string; backup?: true } // backup: a ready provider before it failed
type Stt = {
  name: string
  ready: () => boolean
  run: (audio: Buffer, mime: string, lang: string | undefined, signal: AbortSignal, hints?: SttHints) => Promise<string | Transcript>
}
/** Words the speech is likely to contain (the form's choices and their aliases), for providers that take them. */
export type SttHints = { keyterms?: string[] }

/**
 * Keyterms for ElevenLabs Scribe from a form: every choice's labels and aliases, the asked question's first.
 * Scribe takes up to 1000, each at most 50 characters and 5 words, without < > { } [ ] \. We keep 100: more
 * adds a 20 s minimum billable length to every clip.
 */
export function keytermsFor(form: { questions: { id: string; choices?: { label?: Record<string, string>; aliases?: string[] }[] }[] }, askedId?: string): string[] {
  const qs = [...form.questions].sort((a, b) => Number(b.id === askedId) - Number(a.id === askedId))
  const out = new Set<string>()
  for (const q of qs)
    for (const c of q.choices ?? [])
      for (const t of [...Object.values(c.label ?? {}), ...(c.aliases ?? [])]) {
        const k = String(t).replace(/[<>{}[\]\\]/g, '').trim()
        if (k.length >= 2 && k.length <= 50 && k.split(/\s+/).length <= 5) out.add(k)
      }
  return [...out].slice(0, 100)
}

const SARVAM_LANGS = new Set(['hi', 'bn', 'kn', 'ml', 'mr', 'pa', 'ta', 'te', 'en', 'gu', 'as', 'ur', 'ne'])
const sarvamLang = (lang?: string) => (!lang ? 'unknown' : lang === 'or' ? 'od-IN' : SARVAM_LANGS.has(lang) ? `${lang}-IN` : 'unknown')
const base = (lang: string) => lang.split('-')[0].toLowerCase()
const ext = (mime: string) => (mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : mime.includes('wav') ? 'wav' : 'webm')
const blob = (audio: Buffer, mime: string) => new Blob([new Uint8Array(audio)], { type: mime })

// Scribe may report ISO-639-3 ("hin") or -1 ("hi"); the app uses 2-letter codes.
const ISO3: Record<string, string> = {
  hin: 'hi', eng: 'en', ben: 'bn', tam: 'ta', tel: 'te', kan: 'kn', mal: 'ml', mar: 'mr', guj: 'gu', pan: 'pa',
  urd: 'ur', ori: 'or', ory: 'or', asm: 'as', nep: 'ne', san: 'sa', snd: 'sd', kas: 'ks', mai: 'mai', kok: 'kok',
}
export const toLang2 = (code: unknown): string | undefined => {
  if (typeof code !== 'string' || !code.trim()) return undefined
  const c = base(code.trim())
  return ISO3[c] ?? c
}

type ScribeWord = { text: string; type?: string; speaker_id?: string | null }

/** Consecutive words with the same Scribe speaker_id become one utterance. */
export function groupBySpeaker(words: ScribeWord[] | undefined): Utterance[] | undefined {
  if (!Array.isArray(words) || !words.length) return undefined
  const out: Utterance[] = []
  for (const w of words) {
    if (w.type === 'audio_event') continue
    const speaker = w.speaker_id ?? 'speaker_0'
    const last = out[out.length - 1]
    if (last && last.speaker === speaker) last.text += w.text
    else if (w.type === 'spacing' && last) last.text += w.text // a space before the speaker changes
    else if (w.type !== 'spacing') out.push({ speaker, text: w.text })
  }
  for (const u of out) u.text = u.text.replace(/\s+/g, ' ').trim()
  const kept = out.filter((u) => u.text)
  return kept.length ? kept : undefined
}

export const providers: Stt[] = [
  {
    // ElevenLabs Scribe: best on Hindi and code-mixed speech in our eval, with speaker labels.
    name: 'elevenlabs',
    ready: () => has('ELEVENLABS_API_KEY'),
    async run(audio, mime, lang, signal, hints) {
      const fd = new FormData()
      fd.append('file', blob(audio, mime), `turn.${ext(mime)}`)
      fd.append('model_id', process.env.ELEVENLABS_STT_MODEL?.trim() || 'scribe_v3')
      if (lang) {
        fd.append('language_code', base(lang)) // omitted = automatic detection
        if (base(lang) !== 'en') fd.append('secondary_language_codes', 'en') // English words mixed in (codemix)
      }
      fd.append('numbers_format', 'digits') // "छह" → 6: numbers fill number fields as digits
      for (const k of hints?.keyterms ?? []) fd.append('keyterms', k) // the form's own words: choices, names of schemes
      fd.append('diarize', 'true')
      fd.append('tag_audio_events', 'false')
      const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
        method: 'POST',
        headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY! },
        body: fd,
        signal,
      })
      const j = await okJson('elevenlabs', r)
      return { text: j.text ?? '', language: toLang2(j.language_code), utterances: groupBySpeaker(j.words) }
    },
  },
  {
    // Our own Whisper large-v3 on the team GPU (gpu-stt/), reached at LOCAL_STT_URL. Free, no rate limits.
    name: 'local-gpu',
    ready: () => has('LOCAL_STT_URL'),
    async run(audio, mime, lang, signal) {
      const fd = new FormData()
      fd.append('audio', blob(audio, mime), `turn.${ext(mime)}`)
      if (lang) fd.append('language', base(lang)) // omitted = Whisper detects it
      const url = `${process.env.LOCAL_STT_URL!.replace(/\/$/, '')}/transcribe`
      const token = process.env.STT_TOKEN?.trim() // shared secret for the team GPU tunnel; unset = no header
      const headers = token ? { 'X-STT-Token': token } : undefined
      const j = await okJson('local-gpu', await fetch(url, { method: 'POST', body: fd, headers, signal }))
      return { text: j.text ?? '', language: toLang2(j.language) }
    },
  },
  {
    name: 'sarvam',
    ready: () => has('SARVAM_API_KEY'),
    async run(audio, mime, lang, signal) {
      // Browser recordings (webm/ogg) carry no duration, and Sarvam rejects those as "longer than 30 s".
      // Re-encode them to MP3 (known length); without ffmpeg the original goes as before.
      const mp3 = /webm|ogg/.test(mime) ? await ffmpeg(['-i', 'pipe:0', '-ac', '1', '-ar', '16000', '-b:a', '48k', '-f', 'mp3', 'pipe:1'], audio).catch(() => null) : null
      const fd = new FormData()
      if (mp3?.length) fd.append('file', blob(mp3, 'audio/mpeg'), 'turn.mp3')
      else fd.append('file', blob(audio, mime), `turn.${ext(mime)}`)
      fd.append('model', process.env.SARVAM_STT_MODEL?.trim() || 'saaras:v4')
      // Auto-detect ("unknown"): the interviewer and respondent may speak different languages.
      // codemix: each language in its own script, so the interviewer's English stays English next to the
      // respondent's Tamil in one clip (transcribe mode wrote the English in Tamil script, or dropped it).
      fd.append('mode', process.env.SARVAM_STT_MODE?.trim() || 'codemix')
      fd.append('language_code', sarvamLang(lang && base(lang)))
      const r = await fetch('https://api.sarvam.ai/speech-to-text', {
        method: 'POST',
        headers: { 'api-subscription-key': process.env.SARVAM_API_KEY! },
        body: fd,
        signal,
      })
      const j = await okJson('sarvam', r)
      return { text: j.transcript ?? '', language: toLang2(j.language_code) }
    },
  },
  {
    name: 'groq-whisper',
    ready: () => has('GROQ_API_KEY'),
    async run(audio, mime, lang, signal) {
      const fd = new FormData()
      fd.append('file', blob(audio, mime), `turn.${ext(mime)}`)
      fd.append('model', process.env.GROQ_STT_MODEL?.trim() || 'whisper-large-v3')
      if (lang) fd.append('language', base(lang))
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
                  `Transcribe this survey interview audio exactly as spoken (expected language: ${lang ?? 'detect it'}). ` +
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

/**
 * Provider order for a respondent language. Indian languages and English: Sarvam first. In our audit
 * (11 languages, two voice engines) Saaras v4 named the language and script right 11/11 in ~0.2 s, while
 * Scribe heard Punjabi and Gujarati as Hindi. Other languages: Scribe first (99 languages).
 * Indian languages other than English put Groq Whisper last, after Gemini: on real speech (FLEURS, 8 Indian
 * languages, 120 clips) Gemini's word error rate was 18.8% vs Groq's 62.4%, numbers kept 15/22 vs 5/22.
 */
export function chainFor(respondentLanguage?: string, chain = providers): Stt[] {
  const lang = respondentLanguage && base(respondentLanguage)
  if (!lang || !SARVAM_LANGS.has(lang) && lang !== 'or') return chain
  const rank = (p: Stt) => (p.name === 'sarvam' ? 0 : p.name === 'groq-whisper' && lang !== 'en' ? 2 : 1)
  return [...chain].sort((a, b) => rank(a) - rank(b)) // stable: the rest keep their order
}

// A provider that answers with an empty transcript heard silence: we stop there rather than
// spending another 8 s asking the next one.
export async function transcribe(
  audio: Buffer,
  mime: string,
  language: string | undefined,
  chain = providers,
  timeoutMs?: number,
  hints?: SttHints,
): Promise<SttResult | null> {
  let failed = false
  for (const p of chain) {
    if (!p.ready()) continue
    const start = Date.now()
    try {
      const raw = await withTimeout((signal) => p.run(audio, mime, language, signal, hints), timeoutMs)
      const t: Transcript = typeof raw === 'string' ? { text: raw } : raw
      const text = t.text.trim()
      logProvider('stt', p.name, Date.now() - start)
      if (!text) return null
      return { provider: p.name, text, ...(t.language ? { language: t.language } : {}), ...(t.utterances ? { utterances: t.utterances } : {}), ...(failed ? { backup: true as const } : {}) }
    } catch (e) {
      failed = true
      logProvider('stt', p.name, Date.now() - start, e)
    }
  }
  return null
}
