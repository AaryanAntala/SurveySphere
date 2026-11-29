import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { providerStatus, refreshGpuStatus, resetGpuStatus } from './providers.js'

const gpu = () => providerStatus().stt.find((p) => p.name === 'local-gpu')!
const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch
afterEach(() => {
  delete process.env.LOCAL_STT_URL
  resetGpuStatus()
})

test('no URL means no-key, and no network call', async () => {
  let called = false
  await refreshGpuStatus((async () => ((called = true), new Response('{}'))) as unknown as typeof fetch)
  assert.equal(called, false)
  assert.deepEqual(gpu(), { name: 'local-gpu', ready: false, reason: 'no-key' })
})

test('a URL whose /health answers ok is ready', async () => {
  process.env.LOCAL_STT_URL = 'https://gpu.test/'
  await refreshGpuStatus(answer(200, { ok: true, device: 'cuda' }))
  assert.deepEqual(gpu(), { name: 'local-gpu', ready: true })
})

test('a GPU box that is down or erroring shows unreachable', async () => {
  process.env.LOCAL_STT_URL = 'https://gpu.test'
  await refreshGpuStatus((async () => Promise.reject(new Error('ECONNREFUSED'))) as unknown as typeof fetch)
  assert.deepEqual(gpu(), { name: 'local-gpu', ready: false, reason: 'unreachable' })
  resetGpuStatus()
  await refreshGpuStatus(answer(404, { error: 'ERR_NGROK_3200' }))
  assert.equal(gpu().reason, 'unreachable')
})

test('the check is cached for 30 s', async () => {
  process.env.LOCAL_STT_URL = 'https://gpu.test'
  let calls = 0
  const f = (async () => (calls++, new Response('{"ok":true}'))) as unknown as typeof fetch
  await refreshGpuStatus(f)
  await refreshGpuStatus(f)
  assert.equal(calls, 1)
})

test('keys missing show no-key; rules is always ready', () => {
  for (const k of ['ANTHROPIC_API_KEY', 'ELEVENLABS_API_KEY']) delete process.env[k]
  const s = providerStatus()
  assert.equal(s.llm.find((p) => p.name === 'claude')!.reason, 'no-key')
  assert.deepEqual(s.llm.find((p) => p.name === 'rules'), { name: 'rules', ready: true })
})
