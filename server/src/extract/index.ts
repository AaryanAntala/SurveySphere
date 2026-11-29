import Anthropic from '@anthropic-ai/sdk'
import { geminiClient, geminiModel, logProvider, okJson, PROVIDER_TIMEOUT_MS, withTimeout } from '../http.js'
import { has } from '../providers.js'
import type { Answer, Command, ExtractResult, Survey } from '../types.js'

// One extract() for every provider (ARCHITECTURE §5): Claude → Groq → Gemini → rule extractor.
// All LLMs get the same prompt and the same JSON schema. Providers without a key are skipped,
// each gets 8 s, and the server (sessions.ts) verifies every update's evidence afterwards.

export type ExtractInput = {
  survey: Survey
  answers: Record<string, Answer>
  askedQuestionId?: string
  transcript: string
  language: string
}

export type Extractor = (input: ExtractInput) => Promise<(ExtractResult & { provider: string | null }) | null>

const COMMANDS = ['next', 'finish', 'confirm', 'undo'] as const

// Strict-mode friendly: every property required, no extra properties, a single value type.
// `value` is a string for every question type; the server converts it ("34" → 34, "true" → true).
export function extractionSchema(survey: Survey) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['updates', 'command', 'unrelated'],
    properties: {
      updates: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['questionId', 'value', 'evidence', 'confidence'],
          properties: {
            questionId: { type: 'string', enum: survey.questions.map((q) => q.id) },
            value: { type: 'string' },
            evidence: { type: 'string' },
            confidence: { type: 'number' },
          },
        },
      },
      command: { type: 'string', enum: [...COMMANDS, 'none'] },
      unrelated: { type: 'boolean' },
    },
  } as const
}

// Stable across turns (good for caching): rules + the questionnaire.
export function systemPrompt(survey: Survey): string {
  const questions = survey.questions.map((q) => {
    const parts = [`- ${q.id} (${q.type}${q.required ? ', required' : ''}): ${q.label.en} / ${q.label.hi}`]
    if (q.type === 'int' && (q.min !== undefined || q.max !== undefined)) parts.push(`  range ${q.min ?? ''}..${q.max ?? ''}`)
    if (q.choices) parts.push(`  choices (answer with the code): ${q.choices.map((c) => `${c.code} = ${c.en} / ${c.hi} [${c.aliases.join(', ')}]`).join('; ')}`)
    if (q.showIf) parts.push(`  only asked when: ${q.showIf}`)
    return parts.join('\n')
  })
  return `You fill a field survey form from what was said in one turn of an in-person interview in India.
The turn is a transcript that may contain both the interviewer (asking) and the respondent (answering),
in Hindi, English, Hinglish or another Indian language, in any script. Speech-to-text may have small errors.

Rules:
- Fill fields only from what the RESPONDENT states. Never fill a field from the interviewer's question alone.
- Never guess. If an answer is unclear, give no update, or give it with confidence below 0.6.
- "evidence" must be copied exactly, character for character, from the transcript: the shortest span that
  contains the answer (for example "34 saal" or "kheti karte hain"). Do not translate or fix it.
- "value" is always a string:
  - int: digits only ("34"). Convert number words in any language ("chauntis", "चौंतीस", "thirty four" → "34").
    "12 hazaar" = "12000", "dedh lakh" = "150000". A range ("8-10 hazaar") becomes the midpoint ("9000").
  - yes_no: "true" or "false" (haan/ji/hai → true, nahi/na → false).
  - choice: the choice code only (for example "farming"), matched by meaning or alias.
  - text: the answer as said, short.
- One turn can fill several fields. Only include fields that this turn gives or changes.
- Go through EVERY clause of the respondent's answer: each clause usually answers one field. Don't stop after the first.
- Map a fact to a field only when it clearly means that field. Example: "chhota beta teen saal ka" means a child
  under 5; it is NOT the eldest child's age (only "badi beti / sabse bada" is). Toilet "ghar mein hai" → toilet_facility "own".
- Corrections ("income 12 hazaar karo", "nahi, umar 35 hai") overwrite the earlier value: give the new value.
- command: "next" (agla sawaal / next question), "finish" (khatam karo / bas / done), "confirm" (haan / sahi hai / ok
  when the interviewer is confirming the read-back), "undo" (galat ho gaya / wapas / undo), otherwise "none".
  Only set a command when the interviewer clearly gives it; an answer "haan" to a yes/no question is not "confirm".
- unrelated: true when the turn is small talk with nothing to fill and no command.

Questions (id, type, label):
${questions.join('\n')}`
}

function userPrompt(input: ExtractInput): string {
  const current = Object.fromEntries(Object.values(input.answers).map((a) => [a.questionId, a.value]))
  return [
    `Language hint: ${input.language}`,
    `Question the interviewer is on: ${input.askedQuestionId ?? 'not given'}`,
    `Answers so far: ${JSON.stringify(current)}`,
    `Transcript of this turn:\n<<<\n${input.transcript}\n>>>`,
  ].join('\n')
}

// Parses and tidies a provider's JSON. Anything malformed becomes "no updates", never a crash.
export function parseExtraction(raw: unknown): ExtractResult {
  const o = (typeof raw === 'string' ? JSON.parse(raw) : raw) as any
  const updates = Array.isArray(o?.updates)
    ? o.updates
        .filter((u: any) => u && typeof u.questionId === 'string' && typeof u.evidence === 'string')
        .map((u: any) => ({
          questionId: u.questionId,
          value: u.value,
          ...(typeof u.code === 'string' && u.code ? { code: u.code } : {}),
          evidence: u.evidence,
          confidence: Number(u.confidence) || 0,
        }))
    : []
  const command: Command | null = COMMANDS.includes(o?.command) ? o.command : null
  return { updates, command, unrelated: Boolean(o?.unrelated) }
}

type Llm = { name: string; ready: () => boolean; run: (input: ExtractInput, signal: AbortSignal) => Promise<ExtractResult> }

let anthropic: Anthropic | null = null

export const llms: Llm[] = [
  {
    name: 'claude',
    ready: () => has('ANTHROPIC_API_KEY'),
    async run(input, signal) {
      anthropic ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 })
      const res = await anthropic.messages.create(
        {
          model: process.env.LLM_MODEL?.trim() || 'claude-haiku-5-5',
          max_tokens: 2048,
          system: [{ type: 'text', text: systemPrompt(input.survey), cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: userPrompt(input) }],
          output_config: { effort: 'low', format: { type: 'json_schema', schema: extractionSchema(input.survey) as any } },
        },
        { signal, timeout: PROVIDER_TIMEOUT_MS },
      )
      if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') throw new Error(res.stop_reason)
      const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
      return parseExtraction(text)
    },
  },
  // Groq first: it answered right in ~1 s in every test, while Gemini kept stalling (Nov 2026).
  {
    name: 'groq',
    ready: () => has('GROQ_API_KEY'),
    async run(input, signal) {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.GROQ_LLM_MODEL?.trim() || 'openai/gpt-oss-20b',
          temperature: 0,
          messages: [
            { role: 'system', content: systemPrompt(input.survey) },
            { role: 'user', content: userPrompt(input) },
          ],
          response_format: { type: 'json_schema', json_schema: { name: 'extraction', strict: true, schema: extractionSchema(input.survey) } },
        }),
        signal,
      })
      return parseExtraction((await okJson('groq', r)).choices?.[0]?.message?.content ?? '')
    },
  },
  {
    name: 'gemini',
    ready: () => has('GEMINI_API_KEY'),
    async run(input, signal) {
      const res = await geminiClient().models.generateContent({
        model: geminiModel(),
        contents: [{ role: 'user', parts: [{ text: userPrompt(input) }] }],
        config: {
          abortSignal: signal,
          systemInstruction: systemPrompt(input.survey),
          temperature: 0,
          responseMimeType: 'application/json',
          responseJsonSchema: extractionSchema(input.survey),
        },
      })
      return parseExtraction(res.text ?? '')
    },
  },
]

// Kanav's no-key rule extractor (server/src/extract/rules.ts). Loaded at runtime so this file
// works before and after that module lands; without it the last fallback is "no updates".
type RulesModule = { extractRules: (survey: Survey, transcript: string, askedQuestionId?: string | null) => ExtractResult }
let rulesModule: Promise<RulesModule | null> | null = null
function loadRules(): Promise<RulesModule | null> {
  const path = './rules.js'
  rulesModule ??= import(path).then((m) => (typeof m.extractRules === 'function' ? m : null)).catch(() => null)
  return rulesModule
}

export async function extractWith(chain: Llm[], input: ExtractInput, timeoutMs?: number) {
  for (const p of chain) {
    if (!p.ready()) continue
    const start = Date.now()
    try {
      const result = await withTimeout((signal) => p.run(input, signal), timeoutMs)
      logProvider('llm', p.name, Date.now() - start)
      return { ...result, provider: p.name }
    } catch (e) {
      logProvider('llm', p.name, Date.now() - start, e)
    }
  }
  const rules = await loadRules()
  if (!rules) return { updates: [], command: null, unrelated: false, provider: null }
  const r = rules.extractRules(input.survey, input.transcript, input.askedQuestionId ?? null)
  return { ...parseExtraction(r), provider: 'rules' }
}

// LLMs normally answer in ~1.5 s, so a stalled one hands over to the next after 4 s, not 8.
export const LLM_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 4000
export const extract: Extractor = (input) => extractWith(llms, input, LLM_TIMEOUT_MS)
