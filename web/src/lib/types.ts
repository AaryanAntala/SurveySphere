// Mirrors docs/ARCHITECTURE.md §3–4. Change only via a `contract` PR.
export type L10n = { en: string; hi: string }

export type Choice = { code: string; en: string; hi: string; aliases: string[] }
export type Question = {
  id: string
  label: L10n
  type: 'int' | 'text' | 'choice' | 'yes_no'
  required: boolean
  min?: number
  max?: number
  choices?: Choice[]
  showIf?: string
}
export type Survey = {
  id: string
  version: number
  title: L10n
  questions: Question[]
  consistency: { id: string; when: string; message: L10n }[]
}

export type Answer = {
  questionId: string
  value: string | number | boolean
  code?: string
  evidence: string
  confidence: number
  clipId?: string
  turn: number
  source: 'voice' | 'manual'
}
export type Prompt = {
  kind: 'missing' | 'contradiction' | 'range' | 'unclear' | 'confirm'
  questionId?: string
  ruleId?: string
  text: L10n
}
export type Session = {
  id: string
  surveyId: string
  language: string
  status: 'active' | 'review' | 'confirmed'
  answers: Record<string, Answer>
  prompts: Prompt[]
  turns: number
  createdAt: string
}
export type TurnResult = {
  transcript: string
  sttProvider: string | null
  llmProvider: string | null
  updates: Answer[]
  command?: 'next' | 'finish' | 'confirm' | 'undo' | null
  session: Session
}
export type Provider = { name: string; ready: boolean; reason?: 'no-key' | 'unreachable' }
export type Health = { ok: boolean; providers: Record<'stt' | 'llm' | 'tts', Provider[]> }
