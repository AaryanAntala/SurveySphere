// Which providers have keys. A missing key never crashes the app: it shows "key not set".
export type Provider = { name: string; ready: boolean }

// A value copied unchanged from .env.example ("your-...-here") counts as not set.
export const has = (k: string) => {
  const v = process.env[k]?.trim()
  return Boolean(v) && !/^your-.*-here$/.test(v!)
}

export function providerStatus(): Record<'stt' | 'llm' | 'tts', Provider[]> {
  return {
    stt: [
      { name: 'local-gpu', ready: has('LOCAL_STT_URL') },
      { name: 'elevenlabs', ready: has('ELEVENLABS_API_KEY') },
      { name: 'sarvam', ready: has('SARVAM_API_KEY') },
      { name: 'groq-whisper', ready: has('GROQ_API_KEY') },
      { name: 'gemini', ready: has('GEMINI_API_KEY') },
    ],
    llm: [
      { name: 'claude', ready: has('ANTHROPIC_API_KEY') },
      { name: 'groq', ready: has('GROQ_API_KEY') },
      { name: 'gemini', ready: has('GEMINI_API_KEY') },
      { name: 'rules', ready: true },
    ],
    tts: [
      { name: 'elevenlabs', ready: has('ELEVENLABS_API_KEY') },
      { name: 'sarvam', ready: has('SARVAM_API_KEY') },
    ],
  }
}
