import { GoogleGenAI } from '@google/genai'

export const PROVIDER_TIMEOUT_MS = Number(process.env.PROVIDER_TIMEOUT_MS) || 8000

// Runs one provider call with its own timeout. The signal aborts the underlying fetch.
export async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms = PROVIDER_TIMEOUT_MS): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(new Error('timeout')), ms)
  try {
    return await fn(ctrl.signal)
  } finally {
    clearTimeout(timer)
  }
}

export class ProviderError extends Error {
  constructor(
    public provider: string,
    public status: number | string,
  ) {
    super(`${provider} failed: ${status}`)
  }
}

export async function okJson(provider: string, r: Response): Promise<any> {
  if (!r.ok) throw new ProviderError(provider, r.status)
  return r.json()
}

// Logs only provider names, status codes and timings. Never transcripts or answers.
export function logProvider(kind: string, provider: string, ms: number, error?: unknown) {
  // Only fixed words or status codes: provider error messages can echo request content.
  const status =
    error instanceof ProviderError ? error.status : !error ? 'ok' : (error as Error)?.message === 'timeout' ? 'timeout' : 'error'
  console.log(`[${kind}] ${provider} ${status} ${ms}ms`)
}

let gemini: GoogleGenAI | null = null
export function geminiClient(): GoogleGenAI {
  gemini ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  return gemini
}
export const geminiModel = () => process.env.GEMINI_MODEL?.trim() || 'gemini-3.1-flash-lite'
