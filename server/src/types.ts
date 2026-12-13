// Contract types from docs/ARCHITECTURE.md §3–4. Keep in sync with the docs.

export type Bilingual = { en: string; hi: string }

// Labels are maps keyed by language code.
export type Text = Record<string, string>

// v2 choices carry `label`. The sample's old `en`/`hi` fields are kept alongside (see normalizeForm).
export type Choice = { code: string; label: Text; aliases: string[]; en?: string; hi?: string }

export type QuestionType = 'text' | 'long_text' | 'int' | 'number' | 'choice' | 'multi_choice' | 'yes_no' | 'date' | 'audio'

export type Question = {
  id: string
  label: Text
  help?: Text
  type: QuestionType
  required: boolean
  min?: number
  max?: number
  choices?: Choice[]
  showIf?: string
}

export type Form = {
  starter?: boolean // the copy of the sample form every account gets at signup
  seed?: string // one of the default forms every account starts with (default-forms.ts)
  id: string
  title: Text
  language: string
  version: number
  questions: Question[]
  consistency: { id: string; when: string; message: Text }[]
  ownerId?: string
  shareToken?: string // set while the form is shared by link: anyone with /s/<token> can give an interview
  createdAt?: string
  updatedAt?: string
}
export type Survey = Form // the sample/demo survey is just a form

// Saved on the account (users.prefs), so they follow the user to any device. The Start screen pre-fills from them.
export type Prefs = { displayName?: string; language?: string; ask?: 'me' | 'app'; fill?: 'live' | 'after' }
export type User = { id: string; username: string; createdAt: string; prefs: Prefs }

export type AnswerValue = string | number | boolean | string[] // string[]: multi_choice codes

export type Answer = {
  questionId: string
  value: AnswerValue
  code?: string
  evidence: string
  confidence: number
  clipId?: string
  turn: number
  source: 'voice' | 'manual'
  translation?: string // free text / audio: the value in the form language
  language?: string // spoken language of the evidence
  fromTranscript?: boolean // filled after the interview from the whole transcript (the live pass missed it)
}

// One line of the conversation.
export type LogEntry = {
  id: string
  turn: number
  at: string
  speaker: 'interviewer' | 'respondent'
  text: string // exact words, original language and script
  translation?: string // into the form language, if different
  language?: string // detected spoken language
  clipId?: string
  filled: string[] // questionIds this entry filled or changed
  byApp?: boolean // the app said this aloud (its own question, intro or thank-you), not a person
  questionId?: string // the question the app asked
}

export type Prompt = {
  kind: 'missing' | 'contradiction' | 'range' | 'unclear' | 'confirm'
  questionId?: string
  ruleId?: string
  text: Bilingual
}

export type Session = {
  id: string
  surveyId: string // = formId; kept for v1 clients and the demo
  formId?: string
  ownerId?: string
  viaLink?: boolean // given through the form's share link, by the respondent alone
  respondentKey?: string // that respondent's access to this one interview (in their cookie, see app.ts)
  interviewer?: string
  respondent?: string
  language: string
  status: 'active' | 'review' | 'confirmed'
  answers: Record<string, Answer>
  prompts: Prompt[]
  turns: number
  createdAt: string
  log?: LogEntry[] // v2 conversation log; absent on v1 sessions
  languagePicked?: boolean // false = the interviewer didn't pick one, so speech-to-text detects it
  speakerRoles?: Record<string, LogEntry['speaker']> // Scribe speaker id → role, kept for the whole session
  speakerEdits?: { at: string; entryId: string; from: LogEntry['speaker']; to: LogEntry['speaker'] }[] // log lines relabelled by hand, oldest first; the interview check reads it
  recordings?: import('./transcript.js').Recording[] // whole-interview recordings and their transcripts
}

export type Command = 'next' | 'finish' | 'confirm' | 'undo'

export type TurnResult = {
  transcript: string
  sttProvider: string | null
  llmProvider: string | null
  backup: string[] // providers that answered because a ready one before them failed
  updates: Answer[]
  command?: Command | null
  log?: LogEntry[] // entries added by this turn
  session: Session
}

// What an extractor (LLM or rules) returns, before the server verifies it.
export type ExtractUpdate = {
  questionId: string
  value: AnswerValue
  code?: string
  evidence: string
  confidence: number
  translation?: string // free text / audio said in another language: the value in the form language
}

// Who said what in one turn; translation is into the form language.
export type Utterance = { speaker: 'interviewer' | 'respondent'; text: string; translation?: string; language?: string }

export type ExtractResult = {
  utterances?: Utterance[]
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
