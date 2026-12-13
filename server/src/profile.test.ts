import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { createApp } from './app.js'
import { hashPassword } from './auth.js'
import { createStore } from './store/db.js'

process.env.DEMO_USERNAME = 'Demo'
const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
const store = createStore(dir)
const server = createApp({ store }).listen(0)
const base = `http://localhost:${(server.address() as { port: number }).port}/api`
after(() => {
  delete process.env.DEMO_USERNAME
  server.close()
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

const call = (method: string, url: string, body?: unknown, cookie?: string, at = base) =>
  fetch(at + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0]
const signup = async (username: string, password = 'pass1234') => cookieOf(await call('POST', '/auth/signup', { username, password }))
const login = (username: string, password: string, at = base) => call('POST', '/auth/login', { username, password }, undefined, at)
const errCode = async (r: Response) => (await r.json()).error?.code

test('prefs round-trip: PATCH saves them, me and the next login return them', async () => {
  const cookie = await signup('priya')
  const fresh = await (await call('GET', '/auth/me', undefined, cookie)).json()
  assert.deepEqual(fresh.prefs, {}, 'a new account has no prefs yet')
  assert.equal(fresh.demo, undefined)

  const r = await call('PATCH', '/auth/me', { displayName: '  Priya Sharma  ', language: 'ta', ask: 'app', fill: 'after' }, cookie)
  assert.equal(r.status, 200)
  const want = { displayName: 'Priya Sharma', language: 'ta', ask: 'app', fill: 'after' }
  assert.deepEqual((await r.json()).prefs, want, 'display name trimmed')
  assert.deepEqual((await (await call('GET', '/auth/me', undefined, cookie)).json()).prefs, want)
  assert.deepEqual((await (await login('priya', 'pass1234')).json()).prefs, want, 'another device gets them at login')

  // A partial update keeps the other fields.
  assert.deepEqual((await (await call('PATCH', '/auth/me', { fill: 'live' }, cookie)).json()).prefs, { ...want, fill: 'live' })
  assert.equal((await call('PATCH', '/auth/me', { fill: 'live' })).status, 401, 'needs a login')
})

test('prefs validation: each bad field is a 400 with its code, and nothing is saved', async () => {
  const cookie = await signup('ravi.k')
  const bad: [object, string][] = [
    [{ displayName: '   ' }, 'bad_display_name'],
    [{ displayName: 'x'.repeat(61) }, 'bad_display_name'],
    [{ displayName: 'two\nlines' }, 'bad_display_name'],
    [{ displayName: 42 }, 'bad_display_name'],
    [{ language: 'xx' }, 'bad_language'],
    [{ language: 'Hindi' }, 'bad_language'],
    [{ ask: 'someone' }, 'bad_ask'],
    [{ fill: 'later' }, 'bad_fill'],
    [{ displayName: 'Ravi', language: 'zz' }, 'bad_language'],
  ]
  for (const [body, code] of bad) {
    const r = await call('PATCH', '/auth/me', body, cookie)
    assert.equal(r.status, 400, JSON.stringify(body))
    assert.equal(await errCode(r), code, JSON.stringify(body))
  }
  assert.deepEqual((await (await call('GET', '/auth/me', undefined, cookie)).json()).prefs, {}, 'a rejected PATCH saves none of its fields')
  assert.equal((await call('PATCH', '/auth/me', { displayName: 'x'.repeat(60), language: 'fr' }, cookie)).status, 200, '60 characters and any language Intl knows are fine')
})

test('password change needs the current password; the old one stops working; other devices are logged out', async () => {
  const cookie = await signup('meera.p', 'first-pass')
  const otherDevice = cookieOf(await login('meera.p', 'first-pass'))

  const wrong = await call('POST', '/auth/password', { current: 'not-it', next: 'second-pass' }, cookie)
  assert.equal(wrong.status, 400)
  assert.equal(await errCode(wrong), 'wrong_password')
  assert.equal(await errCode(await call('POST', '/auth/password', { next: 'second-pass' }, cookie)), 'wrong_password', 'current is required')
  assert.equal(await errCode(await call('POST', '/auth/password', { current: 'first-pass', next: '12345' }, cookie)), 'bad_password', 'same minimum as signup')
  assert.equal((await login('meera.p', 'first-pass')).status, 200, 'failed attempts change nothing')
  assert.equal((await call('POST', '/auth/password', { current: 'first-pass', next: 'second-pass' })).status, 401, 'needs a login')

  assert.equal((await call('POST', '/auth/password', { current: 'first-pass', next: 'second-pass' }, cookie)).status, 204)
  assert.equal((await login('meera.p', 'first-pass')).status, 401, 'old password stops working')
  assert.equal((await login('meera.p', 'second-pass')).status, 200, 'new password works')
  assert.equal((await call('GET', '/auth/me', undefined, cookie)).status, 200, 'this device stays logged in')
  assert.equal((await call('GET', '/auth/me', undefined, otherDevice)).status, 401, 'other devices are logged out')
})

test('the shared demo account cannot change its password or name; its interview defaults still save', async () => {
  const cookie = await signup('demo', 'demo12345')
  assert.equal((await (await call('GET', '/auth/me', undefined, cookie)).json()).demo, true, 'the app is told, so it can explain the locks')
  const pw = await call('POST', '/auth/password', { current: 'demo12345', next: 'taken-over' }, cookie)
  assert.equal(pw.status, 403)
  const body = await pw.json()
  assert.equal(body.error.code, 'demo_locked')
  assert.match(body.error.message, /demo account/)
  assert.equal((await login('demo', 'demo12345')).status, 200, 'password unchanged')

  const name = await call('PATCH', '/auth/me', { displayName: 'Hijacked', language: 'hi' }, cookie)
  assert.equal(name.status, 403)
  assert.equal(await errCode(name), 'demo_locked')
  assert.deepEqual((await (await call('GET', '/auth/me', undefined, cookie)).json()).prefs, {}, 'nothing saved')

  assert.deepEqual((await (await call('PATCH', '/auth/me', { language: 'hi', ask: 'app' }, cookie)).json()).prefs, { language: 'hi', ask: 'app' })
})

test('a fresh database has the prefs column; a database from before it gets the column and keeps working', async () => {
  const cols = (d: string) => {
    const db = new DatabaseSync(path.join(d, 'survey-bol.db'))
    const names = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name)
    db.close()
    return names
  }
  assert.ok(cols(dir).includes('prefs'), 'fresh database')

  // The users table as production had it before this change, with one account in it.
  const old = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
  const raw = new DatabaseSync(path.join(old, 'survey-bol.db'))
  raw.exec('CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL)')
  raw.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run('u-old', 'old.timer', await hashPassword('old-pass'), '2026-01-02T03:04:05.000Z')
  raw.close()
  assert.ok(!cols(old).includes('prefs'))

  let s = createStore(old)
  assert.ok(cols(old).includes('prefs'), 'column added at startup')
  const app = createApp({ store: s }).listen(0)
  const at = `http://localhost:${(app.address() as { port: number }).port}/api`
  const r = await login('old.timer', 'old-pass', at)
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { id: 'u-old', username: 'old.timer', createdAt: '2026-01-02T03:04:05.000Z', prefs: {} })
  assert.equal((await call('PATCH', '/auth/me', { displayName: 'Old Timer' }, cookieOf(r), at)).status, 200)
  await new Promise((done) => app.close(done))
  s.close()

  s = createStore(old) // a second start: the guard skips the ALTER and the saved prefs are still there
  assert.deepEqual(s.getUser('u-old')?.prefs, { displayName: 'Old Timer' })
  s.close()
  rmSync(old, { recursive: true, force: true })
})
