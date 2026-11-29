import { randomUUID } from 'node:crypto'
import type { Utterance } from './stt/index.js'
import type { Answer, Form, LogEntry, Session } from './types.js'

// Builds the conversation log entries for one turn (docs/V2.md §2, §4).
// Speaker, best source first:
//   1. the extractor's labelled utterances (interviewer / respondent, with translations)
//   2. Scribe's diarized speaker turns, mapped to roles and kept consistent for the whole session
//   3. the whole transcript as one line, guessed from its shape
// A line that ends in "?" or reads like one of the form's questions is the interviewer; the rest is the
// respondent. Each update is attached to the respondent line its evidence came from.

type Role = LogEntry['speaker']

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}?]+/gu, ' ').trim()

function looksLikeQuestion(text: string, form: Form): boolean {
  if (/[?？]\s*$/.test(text.trim())) return true
  const t = norm(text)
  if (t.length < 6) return false
  // "Ghar mein kitne log rehte hain" read out from the form → interviewer.
  return form.questions.some((q) => Object.values(q.label).some((l) => {
    const n = norm(l)
    return n.length >= 6 && (t.includes(n) || n.includes(t))
  }))
}

export function guessSpeaker(text: string, form: Form): Role {
  return looksLikeQuestion(text, form) ? 'interviewer' : 'respondent'
}

type Args = {
  latinIsEnglish?: boolean
  session: Session
  survey: Form
  transcript: string
  utterances?: { speaker: Role; text: string; translation?: string }[]
  sttUtterances?: Utterance[]
  language?: string
  clipId?: string
  filled: Answer[]
  speaker?: Role // known for sure (e.g. a voice command): overrides the guess for a one-line turn
}

// Sarvam's codemix writes every Indian language in its own script, so a line in Latin letters is English.
// (Typed or browser transcripts can be romanised Hindi, so this only applies after Sarvam.)
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u

export function buildLog({ session, survey, transcript, utterances, sttUtterances, language, clipId, filled, speaker, latinIsEnglish }: Args): LogEntry[] {
  const at = new Date().toISOString()
  let lines: { speaker: Role; text: string; translation?: string }[]

  const fromExtractor = (utterances ?? []).filter(
    (u) => u && (u.speaker === 'interviewer' || u.speaker === 'respondent') && typeof u.text === 'string' && u.text.trim(),
  )
  if (speaker && !fromExtractor.length) {
    lines = [{ speaker, text: transcript }]
  } else if (fromExtractor.length) {
    // A known speaker (the app asked, so this is the respondent) beats the extractor's guess.
    lines = fromExtractor.map((u) => ({ speaker: speaker ?? u.speaker, text: u.text.trim(), ...(u.translation ? { translation: u.translation } : {}) }))
  } else if (sttUtterances?.length) {
    // Scribe says speaker_0 / speaker_1; we decide once per session which one is the interviewer.
    const roles = (session.speakerRoles ??= {})
    lines = sttUtterances.map((u) => {
      let role = roles[u.speaker]
      if (!role) {
        role = guessSpeaker(u.text, survey)
        // Two speakers: if the other one is already the interviewer, this one is the respondent, and vice versa.
        const taken = Object.values(roles)
        if (taken.length === 1 && taken[0] === role) role = role === 'interviewer' ? 'respondent' : 'interviewer'
        roles[u.speaker] = role
      }
      return { speaker: role, text: u.text }
    })
  } else {
    lines = [{ speaker: speaker ?? guessSpeaker(transcript, survey), text: transcript }]
  }

  // The model sometimes tacks the question it was given onto a respondent's translation
  // ("My name is Lakshmi. What is your name?"). Questions belong to the interviewer: drop them.
  const bare = (t: string) => norm(t).replace(/\?/g, '').trim()
  const asked = survey.questions.flatMap((q) => Object.values(q.label ?? {}).map((t) => bare(String(t))))
  for (const l of lines) {
    if (l.speaker !== 'respondent' || !l.translation) continue
    const kept = l.translation.split(/(?<=[.?!।])\s+/).filter((part) => !asked.includes(bare(part)))
    l.translation = kept.join(' ').trim() || undefined
  }

  const entries: LogEntry[] = lines.map((l) => ({
    id: randomUUID(),
    turn: session.turns,
    at,
    speaker: l.speaker,
    text: l.text,
    ...(l.translation ? { translation: l.translation } : {}),
    ...(language ? { language: latinIsEnglish && language !== 'en' && LATIN.test(l.text) ? 'en' : language } : {}),
    ...(clipId ? { clipId } : {}),
    filled: [],
  }))

  // Attach each filled field to the line whose words hold its evidence (respondent lines first).
  for (const a of filled) {
    const ev = norm(a.evidence)
    const byWords = (e: LogEntry) => ev && norm(e.text).includes(ev)
    const target =
      entries.find((e) => e.speaker === 'respondent' && byWords(e)) ??
      entries.find(byWords) ??
      [...entries].reverse().find((e) => e.speaker === 'respondent') ??
      entries[entries.length - 1]
    if (target && !target.filled.includes(a.questionId)) target.filled.push(a.questionId)
  }
  return entries
}
