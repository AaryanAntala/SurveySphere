import assert from 'node:assert/strict'
import { test } from 'node:test'
import express from 'express'
import { rateLimit } from './ratelimit.js'

async function serve(limit: ReturnType<typeof rateLimit>) {
  const app = express()
  app.set('trust proxy', true)
  app.post('/x', limit, (_req, res) => res.json({ ok: true }))
  const server = app.listen(0)
  const url = `http://localhost:${(server.address() as { port: number }).port}/x`
  const hit = (ip: string) => fetch(url, { method: 'POST', headers: { 'X-Forwarded-For': ip } }).then((r) => r.status)
  return { hit, close: () => server.close() }
}

test('one caller is cut off after its share, others still get through', async () => {
  const { hit, close } = await serve(rateLimit('t', { perIp: 3, global: 100 }))
  try {
    assert.deepEqual([await hit('1.1.1.1'), await hit('1.1.1.1'), await hit('1.1.1.1'), await hit('1.1.1.1')], [200, 200, 200, 429])
    assert.equal(await hit('2.2.2.2'), 200)
  } finally {
    close()
  }
})

test('the global cap holds even when callers fake new IPs', async () => {
  const { hit, close } = await serve(rateLimit('t', { perIp: 100, global: 5 }))
  try {
    const codes = []
    for (let i = 0; i < 7; i++) codes.push(await hit(`10.0.0.${i}`))
    assert.deepEqual(codes, [200, 200, 200, 200, 200, 429, 429])
  } finally {
    close()
  }
})

test('the window resets', async () => {
  // 500 ms, not less: the two hits must land in one window even while other test files load the CPU.
  const { hit, close } = await serve(rateLimit('t', { perIp: 1, global: 10, windowMs: 500 }))
  try {
    assert.equal(await hit('3.3.3.3'), 200)
    assert.equal(await hit('3.3.3.3'), 429)
    await new Promise((r) => setTimeout(r, 600))
    assert.equal(await hit('3.3.3.3'), 200)
  } finally {
    close()
  }
})

test('a 429 says when to retry', async () => {
  const app = express()
  app.post('/x', rateLimit('t', { perIp: 0, global: 10 }), (_req, res) => res.json({ ok: true }))
  const server = app.listen(0)
  try {
    const r = await fetch(`http://localhost:${(server.address() as { port: number }).port}/x`, { method: 'POST' })
    assert.equal(r.status, 429)
    assert.ok(Number(r.headers.get('retry-after')) > 0)
    assert.equal((await r.json()).error.code, 'rate_limited')
  } finally {
    server.close()
  }
})

test('logged-in callers each get their own share, even behind one IP; the global cap still covers them', async () => {
  const app = express()
  app.use((req, res, next) => {
    const u = req.get('x-user') // stands in for loadUser (auth.ts), which sets res.locals.user from the login cookie
    if (u) res.locals.user = { id: u }
    next()
  })
  app.post('/x', rateLimit('t', { perIp: 2, global: 7 }), (_req, res) => res.json({ ok: true }))
  const server = app.listen(0)
  const url = `http://localhost:${(server.address() as { port: number }).port}/x`
  const hit = (user?: string) => fetch(url, { method: 'POST', headers: user ? { 'x-user': user } : {} }).then((r) => r.status)
  try {
    assert.deepEqual([await hit('a'), await hit('a'), await hit('a')], [200, 200, 429])
    assert.deepEqual([await hit('b'), await hit('b')], [200, 200], "a's share is not b's")
    assert.deepEqual([await hit(), await hit(), await hit()], [200, 200, 429], 'anonymous callers share by IP')
    assert.deepEqual([await hit('c'), await hit('d')], [200, 429], "c is the 7th allowed, d is over the global cap")
  } finally {
    server.close()
  }
})

test('TTS audio already made skips the limit; new audio is still limited', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const path = await import('node:path')
  const { createApp } = await import('./app.js')
  const { createStore } = await import('./store/db.js')
  const realFetch = globalThis.fetch
  const env = { key: process.env.ELEVENLABS_API_KEY, rate: process.env.RATE_TTS_PER_IP }
  process.env.ELEVENLABS_API_KEY = 'test-key'
  process.env.RATE_TTS_PER_IP = '2'
  globalThis.fetch = ((u: any, init?: any) =>
    String(u).startsWith('https://api.elevenlabs.io') ? Promise.resolve(new Response(new Uint8Array([1, 2, 3]))) : realFetch(u, init)) as typeof fetch
  const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
  const store = createStore(dir)
  const server = createApp({ store }).listen(0)
  const url = `http://localhost:${(server.address() as { port: number }).port}/api/tts`
  const say = (text: string) =>
    realFetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, language: 'fr' }) }).then((r) => r.status)
  try {
    const codes = []
    for (let i = 0; i < 6; i++) codes.push(await say('demo line one')) // 1 counted, 5 served from the cache
    assert.deepEqual(codes, [200, 200, 200, 200, 200, 200])
    assert.deepEqual([await say('new line two'), await say('new line three')], [200, 429], 'uncached audio: 2 per IP')
  } finally {
    globalThis.fetch = realFetch
    if (env.key === undefined) delete process.env.ELEVENLABS_API_KEY
    else process.env.ELEVENLABS_API_KEY = env.key
    if (env.rate === undefined) delete process.env.RATE_TTS_PER_IP
    else process.env.RATE_TTS_PER_IP = env.rate
    server.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the shared demo account keeps the per-IP share, so one busy room cannot use up its account share', async () => {
  process.env.DEMO_USERNAME = 'Demo'
  const app = express()
  app.set('trust proxy', true)
  app.use((req, res, next) => {
    const u = req.get('x-user')
    if (u) res.locals.user = { id: u, username: u }
    next()
  })
  app.post('/x', rateLimit('t', { perIp: 2, global: 100 }), (_req, res) => res.json({ ok: true }))
  const server = app.listen(0)
  const url = `http://localhost:${(server.address() as { port: number }).port}/x`
  const hit = (user: string, ip: string) => fetch(url, { method: 'POST', headers: { 'x-user': user, 'X-Forwarded-For': ip } }).then((r) => r.status)
  try {
    assert.deepEqual([await hit('Demo', '1.1.1.1'), await hit('Demo', '1.1.1.1'), await hit('Demo', '1.1.1.1')], [200, 200, 429])
    assert.equal(await hit('Demo', '2.2.2.2'), 200, 'a mentor on another network still gets in')
  } finally {
    server.close()
    delete process.env.DEMO_USERNAME
  }
})
