// Speech-to-text chain (N2 fills this in: Sarvam → Groq Whisper → Gemini → local GPU).
// Returns null when no provider is available, so the client's Web Speech transcript is used instead.

export type SttResult = { text: string; provider: string }

export async function transcribe(_audio: Buffer, _mime: string, _language: string): Promise<SttResult | null> {
  return null
}
