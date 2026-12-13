import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createApp } from './app.js'
import { createStore } from './store/db.js'

const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-sec-'))
const web = path.join(dir, 'web')
const store = createStore(path.join(dir, 'data'))
// A page with a CRLF inline script (a Windows checkout): the CSP hash must match what the browser hashes (LF).
const prevDist = process.env.WEB_DIST
process.env.WEB_DIST = web
mkdirSync(web, { recursive: true })
writeFileSync(path.join(web, 'index.html'), '<html><head><script>\r\napply()\r\n</script><script type="module" src="/a.js"></script></head></html>')
const server = createApp({ store }).listen(0)
const base = `http://localhost:${(server.address() as { port: number }).port}`
after(() => {
  server.close()
  store.close()
  process.env.WEB_DIST = prevDist
  rmSync(dir, { recursive: true, force: true })
})

test('security headers on pages and API, inline script allowed by its LF hash, no X-Powered-By', async () => {
  for (const url of ['/', '/api/health']) {
    const r = await fetch(base + url)
    const csp = r.headers.get('content-security-policy') ?? ''
    for (const d of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "connect-src 'self'"]) assert.ok(csp.includes(d), `${url}: ${d}`)
    assert.ok(csp.includes(`'sha256-${createHash('sha256').update('\napply()\n').digest('base64')}'`), 'inline script hash (CRLF read as LF)')
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
    assert.match(r.headers.get('permissions-policy') ?? '', /microphone=\(self\)/)
    assert.equal(r.headers.get('x-powered-by'), null)
    assert.equal(r.headers.get('strict-transport-security'), null) // plain http
  }
  // https at the proxy (Caddy on this machine sets X-Forwarded-Proto): HSTS on
  const s = await fetch(base + '/api/health', { headers: { 'x-forwarded-proto': 'https' } })
  assert.match(s.headers.get('strict-transport-security') ?? '', /max-age=\d+/)
})

test('a chunked upload with no content-length is refused past 15 MB with 413', async () => {
  // A demo interview (public sample form) reads the upload without a login, so it is the worst case.
  const created = await fetch(`${base}/api/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ surveyId: 'health_household_v1', consent: true }) })
  const { id } = await created.json()
  const chunk = new Uint8Array(1024 * 1024)
  let sent = 0
  const body = new ReadableStream({
    pull(ctrl) {
      if (sent++ >= 20) return ctrl.close()
      ctrl.enqueue(chunk)
    },
  })
  const r = await fetch(`${base}/api/sessions/${id}/turns`, { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x' }, body, duplex: 'half' } as RequestInit)
  assert.equal(r.status, 413) // without the byte count a chunked body had no size limit at all
})
