import type { Answer, Prompt, Survey } from '../types.js'

// Validation and prompts in plain code (N4 fills in required / range / consistency / skip).

export function evaluate(_survey: Survey, _answers: Record<string, Answer>): Prompt[] {
  return []
}

// Questions hidden by skip logic are dropped from the answers.
export function visibleQuestionIds(survey: Survey, _answers: Record<string, Answer>): Set<string> {
  return new Set(survey.questions.map((q) => q.id))
}
