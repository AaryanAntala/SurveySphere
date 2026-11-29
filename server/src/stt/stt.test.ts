import assert from 'node:assert/strict'
import { test } from 'node:test'
import { transcribe } from './index.js'

const audio = Buffer.from('opus')
const fake = (name: string, ready: boolean, run: (signal: AbortSignal) => Promise<string>) => ({
  name,
  ready: () => ready,
  run: (_a: Buffer, _m: string, _l: string, signal: AbortSignal) => run(signal),
})
const hang = (signal: AbortSignal) => new Promise<string>((_r, reject) => signal.addEventListener('abort', () => reject(signal.reason)))

test('skips providers without keys and reports who answered', async () => {
  const calls: string[] = []
  const r = await transcribe(audio, 'audio/webm', 'hi', [
    fake('sarvam', false, async () => (calls.push('sarvam'), 'x')),
    fake('groq-whisper', true, async () => (calls.push('groq'), ' meri umar 34 hai ')),
  ])
  assert.deepEqual(calls, ['groq'])
  assert.deepEqual(r, { text: 'meri umar 34 hai', provider: 'groq-whisper' })
})

test('falls back on errors and timeouts', async () => {
  const r = await transcribe(
    audio,
    'audio/webm',
    'hi',
    [fake('sarvam', true, async () => Promise.reject(new Error('500'))), fake('groq-whisper', true, hang), fake('gemini', true, async () => 'haan')],
    50,
  )
  assert.deepEqual(r, { text: 'haan', provider: 'gemini' })
})

test('silence stops the chain, and no provider at all gives null', async () => {
  let asked = false
  const silent = await transcribe(audio, 'audio/webm', 'hi', [fake('sarvam', true, async () => '  '), fake('groq-whisper', true, async () => ((asked = true), 'x'))])
  assert.equal(silent, null)
  assert.equal(asked, false)
  assert.equal(await transcribe(audio, 'audio/webm', 'hi', []), null)
})

test('the real chain with no keys returns null without calling out', async () => {
  for (const k of ['SARVAM_API_KEY', 'GROQ_API_KEY', 'GEMINI_API_KEY', 'LOCAL_STT_URL']) delete process.env[k]
  assert.equal(await transcribe(audio, 'audio/webm', 'hi'), null)
})

test('the team GPU is tried before any cloud provider', async () => {
  const { providers } = await import('./index.js')
  assert.deepEqual(providers.map((p) => p.name), ['local-gpu', 'elevenlabs', 'sarvam', 'groq-whisper', 'gemini'])
})
