import { readFileSync, writeFileSync } from 'node:fs'
import { askJson } from './extract/index.js'
import { ffmpeg } from './ffmpeg.js'
import { languageName } from './languages.js'
import { logProvider } from './http.js'
import { chainFor, keytermsFor, toLang2, transcribe } from './stt/index.js'
import type { Answer, Form, Session } from './types.js'

// The transcript made after the interview, from the whole recording (no live transcript on screen).
//  1. ElevenLabs Scribe with diarisation decides who spoke when (it separates voices well, even quick replies).
//  2. Each turn is cut out (ffmpeg) and transcribed on its own by the normal chain, Sarvam first for Indian
//     languages: Scribe reads one language per file and wrote Punjabi as Hindi.
//  3. One LLM call says which voice is the interviewer, translates, and links answers to questions.

export type TranscriptTurn = {
  speaker: 'interviewer' | 'respondent' | 'other'
  speakerId: string
  text: string
  translation?: string
  language?: string
  start: number // seconds into the recording
  end: number
  questionIds: string[]
}
export type Recording = {
  clipId: string
  status: 'processing' | 'ready' | 'failed'
  createdAt: string
  key?: string // the uploader's Idempotency-Key, so a retried upload isn't stored twice
  turns?: TranscriptTurn[]
  error?: string
}

type Word = { text: string; start: number; end: number; type?: string; speaker_id?: string | null }
type RawTurn = { speakerId: string; text: string; start: number; end: number; language?: string }

const run = ffmpeg

/** MediaRecorder files have no index, so browsers can't seek in them: rewrite with cues (same audio). */
export async function makeSeekable(file: string) {
  const fixed = await run(['-i', file, '-c', 'copy', '-f', 'webm', 'pipe:1'])
  if (fixed.length) writeFileSync(file, fixed)
}

async function slice(file: string, start: number, end: number): Promise<Buffer> {
  return run(['-ss', String(Math.max(0, start - 0.15)), '-to', String(end + 0.2), '-i', file, '-ac', '1', '-ar', '16000', '-f', 'wav', 'pipe:1'])
}

async function diarise(audio: Buffer, language: string, keyterms: string[]): Promise<RawTurn[]> {
  const fd = new FormData()
  fd.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/webm' }), 'interview.webm')
  fd.append('model_id', process.env.ELEVENLABS_STT_MODEL?.trim() || 'scribe_v3')
  fd.append('diarize', 'true')
  // Scribe names the voices by role: "agent" asks (the interviewer), "customer" answers (the respondent).
  // 10/10 turns right on a noisy two-voice interview in our test, so it decides who's who (see below).
  fd.append('detect_speaker_roles', 'true')
  // The respondent's language, with English mixed in, and numbers as digits.
  fd.append('language_code', language.split('-')[0])
  if (!language.startsWith('en')) fd.append('secondary_language_codes', 'en')
  fd.append('numbers_format', 'digits')
  for (const k of keyterms) fd.append('keyterms', k)
  fd.append('timestamps_granularity', 'word')
  fd.append('tag_audio_events', 'false')
  const t0 = Date.now()
  const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY! },
    body: fd,
    signal: AbortSignal.timeout(180_000),
  })
  if (!r.ok) throw new Error(`scribe ${r.status}`)
  const j = (await r.json()) as { words?: Word[]; language_code?: string }
  logProvider('stt', 'elevenlabs-diarise', Date.now() - t0)
  const turns: RawTurn[] = []
  for (const w of j.words ?? []) {
    if (w.type === 'audio_event') continue
    const id = w.speaker_id ?? 'speaker_0'
    const last = turns[turns.length - 1]
    if (last && (last.speakerId === id || w.type === 'spacing')) {
      last.text += w.text
      if (w.type === 'word') last.end = w.end
    } else if (w.type === 'word') turns.push({ speakerId: id, text: w.text, start: w.start, end: w.end, language: toLang2(j.language_code) })
  }
  return turns.map((t) => ({ ...t, text: t.text.replace(/\s+/g, ' ').trim() })).filter((t) => t.text)
}

// Re-transcribe each turn on its own (right language and script). Keeps Scribe's text if that fails.
async function retranscribe(file: string, turns: RawTurn[], respondentLanguage: string, keyterms: string[]) {
  let i = 0
  const worker = async () => {
    while (i < turns.length) {
      const t = turns[i++]
      if (t.end - t.start < 0.3) continue
      try {
        const wav = await slice(file, t.start, t.end)
        // A respondent turn ("customer" in Scribe's roles) is in the respondent's language; others are detected.
        const lang = t.speakerId === 'customer' ? respondentLanguage : undefined
        const r = await transcribe(wav, 'audio/wav', lang, chainFor(respondentLanguage), undefined, { keyterms })
        if (r?.text.trim()) Object.assign(t, { text: r.text.trim(), language: r.language ?? t.language })
      } catch {
        /* no ffmpeg or provider down: Scribe's text stays */
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
}

const labelSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['speakers', 'turns'],
  properties: {
    speakers: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['id', 'role'], properties: { id: { type: 'string' }, role: { type: 'string', enum: ['interviewer', 'respondent', 'other'] } } },
    },
    turns: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['index', 'translation', 'language', 'questionIds'],
        properties: { index: { type: 'integer' }, translation: { type: 'string' }, language: { type: 'string' }, questionIds: { type: 'array', items: { type: 'string' } } },
      },
    },
  },
}

async function label(form: Form, turns: RawTurn[]) {
  const lang = form.language ?? 'en'
  const questions = form.questions.map((q) => `- ${q.id}: ${q.label[lang] ?? Object.values(q.label)[0]}`).join('\n')
  const lines = turns.map((t, i) => `${i} [${t.speakerId}] ${t.text}`).join('\n')
  return askJson(
    `You label the transcript of an in-person survey interview in India. Voices were separated automatically.
- speakers: say which voice id is the interviewer (asks the form's questions), which is the respondent (answers),
  and "other" for anyone else (a family member chipping in).
- turns: for every line, give "translation" (the line in ${languageName(lang)}; "" if it is already in that language),
  "language" (ISO 639-1 code of the language spoken; romanised Hindi is "hi"), and "questionIds": for respondent
  lines, the questions that line answers (from the list), else [].
Questions:
${questions}`,
    lines,
    labelSchema,
    45_000,
  )
}

export type Fill = (form: Form, session: Session, transcript: string) => Promise<Answer[]>

/** The whole job for one recording. Returns the finished Recording (ready or failed). */
export async function transcribeRecording(file: string, form: Form, session: Session): Promise<Recording['turns']> {
  await makeSeekable(file).catch(() => {}) // no ffmpeg: plays from the start only
  const audio = readFileSync(file)
  const raw = await diarise(audio, session.language, keytermsFor(form))
  if (!raw.length) return []
  await retranscribe(file, raw, session.language, keytermsFor(form))
  const l = (await label(form, raw).catch(() => null))?.out as
    | { speakers?: { id: string; role: TranscriptTurn['speaker'] }[]; turns?: { index: number; translation: string; language: string; questionIds: string[] }[] }
    | undefined
  const roles = new Map((l?.speakers ?? []).map((s) => [s.id, s.role]))
  // Scribe's own roles win when it gave them; the model's labels cover anything else.
  for (const t of raw) if (t.speakerId === 'agent' || t.speakerId === 'customer') roles.set(t.speakerId, t.speakerId === 'agent' ? 'interviewer' : 'respondent')
  // No model: the voice that asks more questions is the interviewer.
  if (!roles.size) {
    const asks = new Map<string, number>()
    for (const t of raw) asks.set(t.speakerId, (asks.get(t.speakerId) ?? 0) + (t.text.trim().endsWith('?') ? 1 : 0))
    const top = [...asks].sort((a, b) => b[1] - a[1])[0]?.[0]
    for (const t of raw) roles.set(t.speakerId, t.speakerId === top ? 'interviewer' : 'respondent')
  }
  const byIndex = new Map((l?.turns ?? []).map((t) => [t.index, t]))
  const ids = new Set(form.questions.map((q) => q.id))
  return raw.map((t, i) => {
    const x = byIndex.get(i)
    const language = (x?.language && /^[a-z]{2,3}$/.test(x.language) ? x.language : t.language) || undefined
    return {
      speaker: roles.get(t.speakerId) ?? 'respondent',
      speakerId: t.speakerId,
      text: t.text,
      ...(x?.translation?.trim() && x.translation.trim() !== t.text ? { translation: x.translation.trim() } : {}),
      ...(language ? { language } : {}),
      start: Math.round(t.start * 100) / 100,
      end: Math.round(t.end * 100) / 100,
      questionIds: (x?.questionIds ?? []).filter((q) => ids.has(q)),
    }
  })
}

/** The transcript as plain text, for the fallback extraction of answers the live pass missed. */
export const asText = (turns: TranscriptTurn[]) => turns.map((t) => `${t.speaker === 'interviewer' ? 'Interviewer' : 'Respondent'}: ${t.text}`).join('\n')
