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
  assert.deepEqual(r, { text: 'haan', provider: 'gemini', backup: true })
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

test('ElevenLabs is tried first, then the team GPU', async () => {
  const { providers } = await import('./index.js')
  assert.deepEqual(providers.map((p) => p.name), ['elevenlabs', 'local-gpu', 'sarvam', 'groq-whisper', 'gemini'])
})

test('the team GPU gets X-STT-Token only when STT_TOKEN is set', async () => {
  const { providers } = await import('./index.js')
  const gpu = providers.find((p) => p.name === 'local-gpu')!
  const realFetch = globalThis.fetch
  const seen: (string | null)[] = []
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    seen.push(new Headers(init?.headers).get('x-stt-token'))
    return new Response(JSON.stringify({ text: 'ok' }), { status: 200 })
  }) as typeof fetch
  process.env.LOCAL_STT_URL = 'http://gpu.test'
  try {
    process.env.STT_TOKEN = 's3cret'
    await gpu.run(Buffer.from('x'), 'audio/webm', 'hi', new AbortController().signal)
    delete process.env.STT_TOKEN
    await gpu.run(Buffer.from('x'), 'audio/webm', 'hi', new AbortController().signal)
  } finally {
    globalThis.fetch = realFetch
    delete process.env.LOCAL_STT_URL
  }
  assert.deepEqual(seen, ['s3cret', null])
})

test('Indian languages try Sarvam first; other languages keep Scribe first', async () => {
  const { chainFor, providers } = await import('./index.js')
  assert.equal(chainFor('pa')[0].name, 'sarvam')
  assert.equal(chainFor('en')[0].name, 'sarvam')
  assert.equal(chainFor('fr')[0].name, 'elevenlabs')
  assert.equal(chainFor(undefined)[0].name, 'elevenlabs')
  assert.equal(chainFor('ta').length, providers.length)
  assert.deepEqual(chainFor('hi').map((p) => p.name), ['sarvam', 'elevenlabs', 'local-gpu', 'gemini', 'groq-whisper'])
  assert.deepEqual(chainFor('en').map((p) => p.name), ['sarvam', 'elevenlabs', 'local-gpu', 'groq-whisper', 'gemini'])
})
