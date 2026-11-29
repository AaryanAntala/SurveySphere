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
  const { hit, close } = await serve(rateLimit('t', { perIp: 1, global: 10, windowMs: 150 }))
  try {
    assert.equal(await hit('3.3.3.3'), 200)
    assert.equal(await hit('3.3.3.3'), 429)
    await new Promise((r) => setTimeout(r, 200))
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
