// Contract types from docs/ARCHITECTURE.md §3 and §4. Keep in sync with the docs.

export type Bilingual = { en: string; hi: string }

export type Choice = { code: string; en: string; hi: string; aliases: string[] }

export type Question = {
  id: string
  label: Bilingual
  type: 'int' | 'text' | 'choice' | 'yes_no'
  required: boolean
  min?: number
  max?: number
  choices?: Choice[]
  showIf?: string
}

export type Survey = {
  id: string
  title: Bilingual
  version: number
  questions: Question[]
  consistency: { id: string; when: string; message: Bilingual }[]
}

export type User = { id: string; username: string; createdAt: string }

export type AnswerValue = string | number | boolean

export type Answer = {
  questionId: string
  value: AnswerValue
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
  text: Bilingual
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

export type Command = 'next' | 'finish' | 'confirm' | 'undo'

export type TurnResult = {
  transcript: string
  sttProvider: string | null
  llmProvider: string | null
  updates: Answer[]
  command?: Command | null
  session: Session
}

// What an extractor (LLM or rules) returns, before the server verifies it.
export type ExtractUpdate = {
  questionId: string
  value: AnswerValue
  code?: string
  evidence: string
  confidence: number
}

export type ExtractResult = {
  updates: ExtractUpdate[]
  command: Command | null
  unrelated: boolean
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}
