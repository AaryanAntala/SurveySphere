// Mirrors docs/V2.md (overrides ARCHITECTURE.md §3–4). Change only via a `contract` PR.
export type Text = Record<string, string>

export type QuestionType = 'text' | 'long_text' | 'int' | 'number' | 'choice' | 'multi_choice' | 'yes_no' | 'date' | 'audio'
export type Choice = { code: string; label: Text; aliases?: string[] }
export type Question = {
  id: string
  type: QuestionType
  label: Text
  help?: Text
  required: boolean
  min?: number
  max?: number
  choices?: Choice[]
  showIf?: string
}
export type Form = {
  id: string
  title: Text
  language: string
  version: number
  questions: Question[]
  consistency: { id: string; when: string; message: Text }[]
  ownerId?: string
  shareToken?: string // set while anyone with /s/<token> can give an interview
  createdAt?: string
  updatedAt?: string
}
/** Older name; the demo survey is a Form too. */
export type Survey = Form

export type AnswerValue = string | number | boolean | string[]
export type Answer = {
  questionId: string
  value: AnswerValue
  code?: string
  evidence: string
  confidence: number
  clipId?: string
  turn: number
  source: 'voice' | 'manual'
  translation?: string
  language?: string
  fromTranscript?: boolean // filled after the interview from the whole transcript
}
export type Prompt = {
  kind: 'missing' | 'contradiction' | 'range' | 'unclear' | 'confirm'
  questionId?: string
  ruleId?: string
  text: Text
}
export type LogEntry = {
  id: string
  turn: number
  at: string
  speaker: 'interviewer' | 'respondent'
  text: string
  translation?: string
  language?: string
  clipId?: string
  filled: string[]
  byApp?: boolean
  questionId?: string
}
export type TranscriptTurn = {
  speaker: 'interviewer' | 'respondent' | 'other'
  speakerId: string
  text: string
  translation?: string
  language?: string
  start: number
  end: number
  questionIds: string[]
}
export type Recording = { clipId: string; status: 'processing' | 'ready' | 'failed'; createdAt: string; turns?: TranscriptTurn[]; error?: string }
export type Session = {
  id: string
  surveyId: string
  formId?: string
  viaLink?: boolean // given through the form's share link
  language: string
  status: 'active' | 'review' | 'confirmed'
  answers: Record<string, Answer>
  prompts: Prompt[]
  turns: number
  createdAt: string
  interviewer?: string
  respondent?: string
  log?: LogEntry[]
  recordings?: Recording[]
  integrity?: Integrity // on GET /api/sessions/:id only
}
export type TurnResult = {
  transcript: string
  sttProvider: string | null
  llmProvider: string | null
  backup?: string[] // providers that answered because a ready one before them failed (shown as "backup")
  updates: Answer[]
  command?: 'next' | 'finish' | 'confirm' | 'undo' | null
  session: Session
  log?: LogEntry[]
}
// Saved on the account: the Start screen pre-fills from them (server/src/types.ts).
export type Prefs = { displayName?: string; language?: string; ask?: 'me' | 'app'; fill?: 'live' | 'after' }
export type User = { id: string; username: string; createdAt: string; prefs?: Prefs; demo?: boolean } // demo: the shared account, name and password locked
export type FormSummary = {
  id: string
  title: Text
  language: string
  questionCount: number
  responseCount: number
  lastResponseAt: string | null
  updatedAt: string
}
export type ResponseSummary = {
  id: string
  status: Session['status']
  createdAt: string
  interviewer?: string
  respondent?: string
  language: string
  answered: number
  total: number
  integrity?: Integrity
}
// The interview check (server/src/integrity.ts): signs an interview should be back-checked.
export type Integrity = { status: 'ok' | 'review'; reasons: { code: string; text: string; questionIds: string[] }[] }
export type Provider = { name: string; ready: boolean; reason?: 'no-key' | 'unreachable' }
export type Health = { ok: boolean; providers: Record<'stt' | 'llm' | 'tts', Provider[]> }

/** Pick a label in `lang`, else the form language, else English, else whatever exists. */
export function tr(text: Text | undefined, lang?: string, fallback?: string): string {
  if (!text) return ''
  return (lang && text[lang]) || (fallback && text[fallback]) || text.en || Object.values(text)[0] || ''
}
