import type { Answer, Prompt, Question, Survey } from '../types.js'
import { compile, test } from './expr.js'

// Validation and prompts in plain code. The AI never decides what is valid.
// Order of prompts: contradictions, out-of-range, unclear (low confidence), then missing questions.
// When nothing is left, a single "confirm" prompt asks the interviewer to review.

export const LOW_CONFIDENCE = 0.6

const values = (answers: Record<string, Answer>) =>
  Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, a.value]))

// Skip logic: a question with `showIf` is visible only when its expression is true.
export function visibleQuestionIds(survey: Survey, answers: Record<string, Answer>): Set<string> {
  const v = values(answers)
  return new Set(survey.questions.filter((q) => !q.showIf || test(q.showIf, v) === true).map((q) => q.id))
}

function rangeProblem(q: Question, a: Answer): boolean {
  if (q.type !== 'int' || typeof a.value !== 'number') return false
  return (q.min !== undefined && a.value < q.min) || (q.max !== undefined && a.value > q.max)
}

export function evaluate(survey: Survey, answers: Record<string, Answer>): Prompt[] {
  const v = values(answers)
  const visible = visibleQuestionIds(survey, answers)
  const prompts: Prompt[] = []

  for (const rule of survey.consistency ?? []) {
    if (test(rule.when, v) === true) prompts.push({ kind: 'contradiction', ruleId: rule.id, text: rule.message })
  }

  for (const q of survey.questions) {
    const a = answers[q.id]
    if (!a || !visible.has(q.id)) continue
    if (rangeProblem(q, a)) {
      const range = `${q.min ?? '…'}–${q.max ?? '…'}`
      prompts.push({
        kind: 'range',
        questionId: q.id,
        text: {
          en: `${q.label.en}: ${a.value} is outside ${range}. Please check.`,
          hi: `${q.label.hi}: ${a.value} सही नहीं लगता (${range})। दोबारा पूछें।`,
        },
      })
    } else if (a.source === 'voice' && a.confidence < LOW_CONFIDENCE) {
      prompts.push({
        kind: 'unclear',
        questionId: q.id,
        text: { en: `Not sure about "${q.label.en}". Please ask again.`, hi: `"${q.label.hi}" साफ़ नहीं सुना। दोबारा पूछें।` },
      })
    }
  }

  for (const q of survey.questions) {
    if (q.required && visible.has(q.id) && !answers[q.id]) {
      prompts.push({
        kind: 'missing',
        questionId: q.id,
        text: { en: `Still to ask: ${q.label.en}`, hi: `"${q.label.hi}" का सवाल बाकी है` },
      })
    }
  }

  if (prompts.length === 0) {
    prompts.push({
      kind: 'confirm',
      text: { en: 'All answers are in. Read them back and confirm.', hi: 'सारे जवाब आ गए। एक बार पढ़कर पक्का करें।' },
    })
  }
  return prompts
}

// Throws if any expression in the survey is malformed. Called when surveys load.
export function checkSurvey(survey: Survey) {
  for (const q of survey.questions) if (q.showIf) compile(q.showIf)
  for (const r of survey.consistency ?? []) compile(r.when)
}
