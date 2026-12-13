import type { Form, LogEntry, Session } from './types.js'
import type { TranscriptTurn } from './transcript.js'

// Interview check: flags interviews a supervisor should back-check (re-contact the respondent), from data
// already stored: who said which words, where each answer's words came from, timings, and clips.
// Deterministic and explainable: no AI calls. Thresholds are loose on purpose; a false "review" on an
// honest interview costs a field visit and an interviewer's trust.

/** Fewer answers than this is too little to judge (an interview just started). */
export const MIN_ANSWERS_TO_CHECK = 3
/** A terse honest respondent still says ~1 word per 7-8-word question read out (12%+); a faked one is near 0. */
export const MIN_RESPONDENT_WORD_SHARE = 0.08
/** Reading a short question and hearing a one-word answer takes at least ~4 s (J-PAL / IZA DP 15041: short interviews signal fabrication). */
export const MIN_SECONDS_PER_ANSWER = 4
/** One answer from an interviewer line can be a speaker-label slip; two or more is a pattern. */
export const MIN_INTERVIEWER_BACKED = 2
/** A "haan" / "ji haan" after the interviewer reads the option: the respondent confirmed it. */
export const MAX_CONFIRM_WORDS = 4
/** Fixing a misheard value by hand is normal; half the form typed in has nothing to replay. */
export const MAX_TYPED_SHARE = 0.5
/** Moving a line or two to the interviewer fixes a speaker slip; more means the labels can't be trusted. Moving any line to the respondent always counts: signals 1 and 2 read these labels. */
export const MAX_RELABELLED_TO_INTERVIEWER = 2

export type IntegrityReason = {
  code: 'respondent_quiet' | 'interviewer_words' | 'too_fast' | 'no_audio' | 'relabelled'
  text: string
  questionIds: string[] // the answers involved, in form order ([] when it is about the whole interview)
}
export type Integrity = { status: 'ok' | 'review'; reasons: IntegrityReason[] }

const wordCount = (t: string) => t.split(/\s+/).filter(Boolean).length
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function checkInterview(form: Form, s: Session): Integrity {
  const reasons: IntegrityReason[] = []
  const order = form.questions.map((q) => q.id)
  const answered = order.filter((id) => s.answers[id])
  if (answered.length < MIN_ANSWERS_TO_CHECK) return { status: 'ok', reasons }
  const log = s.log ?? []
  const ready = (s.recordings ?? []).filter((r) => r.status === 'ready' && r.turns?.length)

  // 1. Respondent barely spoke. The whole-interview recording is the fuller source when there is one;
  // else the live log, without lines the app itself read aloud. When the app asked the questions its voice
  // isn't in the recording, so a recording with one voice is the respondent (Scribe calls a lone voice "agent").
  const appAsked = log.some((e) => e.byApp && e.questionId)
  const oneVoice = (turns: TranscriptTurn[]) => new Set(turns.map((t) => t.speakerId)).size === 1
  const lines: { speaker: string; text: string }[] = ready.length
    ? ready.flatMap((r) => (appAsked && oneVoice(r.turns!) ? r.turns!.map((t) => ({ ...t, speaker: 'respondent' })) : r.turns!))
    : log.filter((e) => !e.byApp)
  let respondent = 0
  let total = 0
  for (const l of lines) {
    if (l.speaker !== 'interviewer' && l.speaker !== 'respondent') continue // "other": a family member
    const n = wordCount(l.text)
    total += n
    if (l.speaker === 'respondent') respondent += n
  }
  if (total && respondent / total < MIN_RESPONDENT_WORD_SHARE)
    reasons.push({
      code: 'respondent_quiet',
      text: `The respondent said ${Math.round((100 * respondent) / total)}% of the words (${plural(respondent, 'word')} of ${total}). Expected at least ${Math.round(100 * MIN_RESPONDENT_WORD_SHARE)}%.`,
      questionIds: [],
    })

  // 2. Answers backed by the interviewer's own words: the log line that filled the answer is the interviewer's.
  const fromInterviewer = answered.filter((id) => {
    const a = s.answers[id]
    if (a.source !== 'voice' || a.fromTranscript) return false
    const i = log.findLastIndex((e) => e.filled.includes(id))
    if (i < 0 || log[i].speaker !== 'interviewer') return false
    const type = form.questions.find((q) => q.id === id)?.type
    const next: LogEntry | undefined = log[i + 1]
    const confirmed = (type === 'yes_no' || type === 'choice' || type === 'multi_choice') && next?.speaker === 'respondent' && wordCount(next.text) <= MAX_CONFIRM_WORDS
    return !confirmed
  })
  if (fromInterviewer.length >= MIN_INTERVIEWER_BACKED)
    reasons.push({
      code: 'interviewer_words',
      text: `${plural(fromInterviewer.length, 'answer')} came from the interviewer's words, not the respondent's.`,
      questionIds: fromInterviewer,
    })

  // 3. Too fast. Time from the start to the last line heard, or the recording's length if longer.
  const last = log.length ? Date.parse(log[log.length - 1].at) : NaN
  const liveSeconds = (last - Date.parse(s.createdAt)) / 1000
  const recordedSeconds = ready.reduce((sum, r) => sum + Math.max(...r.turns!.map((t) => t.end)), 0)
  const seconds = Math.max(Number.isFinite(liveSeconds) ? liveSeconds : 0, recordedSeconds)
  if (seconds > 0 && seconds / answered.length < MIN_SECONDS_PER_ANSWER)
    reasons.push({
      code: 'too_fast',
      text: `${plural(answered.length, 'answer')} in ${Math.round(seconds)} s: ${(seconds / answered.length).toFixed(1)} s each. Expected at least ${MIN_SECONDS_PER_ANSWER} s.`,
      questionIds: [],
    })

  // 4. Answers with nothing to replay: no words heard and no clip (typed in by hand).
  const typed = answered.filter((id) => !s.answers[id].evidence?.trim() && !s.answers[id].clipId)
  if (typed.length >= MIN_ANSWERS_TO_CHECK && typed.length / answered.length >= MAX_TYPED_SHARE)
    reasons.push({
      code: 'no_audio',
      text: `${plural(typed.length, 'answer')} of ${answered.length} were typed in, with no recording or words to check.`,
      questionIds: typed,
    })

  // 5. Speaker labels changed by hand. A line counts once, by its label before the first edit and now
  // (flipped back = not counted), so the count matches the labels signals 1 and 2 just read.
  const before = new Map<string, LogEntry['speaker']>()
  for (const e of s.speakerEdits ?? []) if (!before.has(e.entryId)) before.set(e.entryId, e.from)
  const moved = log.filter((e) => before.has(e.id) && before.get(e.id) !== e.speaker)
  const groups = (['respondent', 'interviewer'] as const)
    .map((who) => ({ who, lines: moved.filter((e) => e.speaker === who) }))
    .filter((g) => g.lines.length > (g.who === 'respondent' ? 0 : MAX_RELABELLED_TO_INTERVIEWER))
  if (groups.length)
    reasons.push({
      code: 'relabelled',
      text: `${groups.map((g) => `${plural(g.lines.length, 'line')} ${g.lines.length === 1 ? 'was' : 'were'} relabelled as the ${g.who} by hand`).join('; ')}.`,
      questionIds: answered.filter((id) => groups.some((g) => g.lines.some((e) => e.filled.includes(id)))),
    })

  return { status: reasons.length ? 'review' : 'ok', reasons }
}
