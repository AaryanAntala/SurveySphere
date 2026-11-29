import type { Answer, ExtractResult, Survey } from '../types.js'

// One interface for every extractor (N3: Claude → Gemini → Groq → rule extractor).

export type ExtractInput = {
  survey: Survey
  answers: Record<string, Answer>
  askedQuestionId?: string
  transcript: string
  language: string
}

export type Extractor = (input: ExtractInput) => Promise<(ExtractResult & { provider: string | null }) | null>

export const extract: Extractor = async () => ({ updates: [], command: null, unrelated: false, provider: null })
