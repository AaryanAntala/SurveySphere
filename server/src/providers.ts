// Which providers have keys. A missing key never crashes the app: it shows "key not set".
// `reason` (additive, optional) says why a provider isn't ready: no key, or the team GPU is unreachable.
export type Provider = { name: string; ready: boolean; reason?: 'no-key' | 'unreachable' }

// A value copied unchanged from .env.example ("your-...-here") counts as not set.
export const has = (k: string) => {
  const v = process.env[k]?.trim()
  return Boolean(v) && !/^your-.*-here$/.test(v!)
}

// The team GPU is a machine that can be off, so a URL alone doesn't mean it's ready. /api/health
// checks its /health at most every 30 s (3 s timeout) so the status dot tells the truth.
const GPU_CHECK_EVERY_MS = 30_000
let gpu: { url: string; up: boolean; at: number } | null = null
const gpuUrl = () => process.env.LOCAL_STT_URL!.trim().replace(/\/$/, '')

export async function refreshGpuStatus(fetchImpl: typeof fetch = fetch): Promise<void> {
  if (!has('LOCAL_STT_URL')) return
  const url = gpuUrl()
  if (gpu && gpu.url === url && Date.now() - gpu.at < GPU_CHECK_EVERY_MS) return
  let up = false
  try {
    const r = await fetchImpl(`${url}/health`, { signal: AbortSignal.timeout(3000) })
    up = r.ok && (await r.json().catch(() => null))?.ok === true
  } catch {
    up = false
  }
  gpu = { url, up, at: Date.now() }
}

export function resetGpuStatus() {
  gpu = null
}

const status = (name: string, key: string): Provider =>
  has(key) ? { name, ready: true } : { name, ready: false, reason: 'no-key' }

function gpuStatus(): Provider {
  if (!has('LOCAL_STT_URL')) return { name: 'local-gpu', ready: false, reason: 'no-key' }
  // Not checked yet (or the URL changed): assume up; the STT chain falls through if it isn't.
  if (!gpu || gpu.url !== gpuUrl() || gpu.up) return { name: 'local-gpu', ready: true }
  return { name: 'local-gpu', ready: false, reason: 'unreachable' }
}

export function providerStatus(): Record<'stt' | 'llm' | 'tts', Provider[]> {
  return {
    stt: [
      status('elevenlabs', 'ELEVENLABS_API_KEY'),
      gpuStatus(),
      status('sarvam', 'SARVAM_API_KEY'),
      status('groq-whisper', 'GROQ_API_KEY'),
      status('gemini', 'GEMINI_API_KEY'),
    ],
    llm: [
      status('claude', 'ANTHROPIC_API_KEY'),
      status('groq', 'GROQ_API_KEY'),
      status('team-llm', 'LOCAL_LLM_URL'),
      status('gemini', 'GEMINI_API_KEY'),
      { name: 'rules', ready: true },
    ],
    // Sarvam first: native voices for Indian languages; ElevenLabs v3 for the rest.
    tts: [status('sarvam', 'SARVAM_API_KEY'), status('elevenlabs', 'ELEVENLABS_API_KEY')],
  }
}
