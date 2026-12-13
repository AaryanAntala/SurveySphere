import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createApp } from './app.js'
import { hashPassword, verifyPassword } from './auth.js'
import { createStore } from './store/db.js'

const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
const store = createStore(dir)
const server = createApp({ store }).listen(0)
const base = `http://localhost:${(server.address() as { port: number }).port}/api`
after(() => {
  server.close()
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

const post = (url: string, body: unknown, cookie?: string) =>
  fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) })
const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0]
const me = (cookie?: string) => fetch(`${base}/auth/me`, { headers: cookie ? { cookie } : {} })

test('passwords are salted scrypt hashes', async () => {
  const a = await hashPassword('secret123')
  const b = await hashPassword('secret123')
  assert.notEqual(a, b, 'random salt')
  assert.match(a, /^scrypt\$/)
  assert.ok(!a.includes('secret123'))
  assert.equal(await verifyPassword('secret123', a), true)
  assert.equal(await verifyPassword('secret124', a), false)
  assert.equal(await verifyPassword('x', 'garbage'), false)
})

test('signup sets an httpOnly cookie, me works, and the account gets the sample form', async () => {
  const r = await post('/auth/signup', { username: 'Asha.Worker', password: 'pass1234' })
  assert.equal(r.status, 201)
  const user = await r.json()
  assert.equal(user.username, 'asha.worker', 'usernames are lowercased')
  assert.ok(!('passwordHash' in user) && !('password_hash' in user))
  const header = r.headers.get('set-cookie') ?? ''
  assert.match(header, /HttpOnly/)
  assert.match(header, /SameSite=Lax/)
  const cookie = cookieOf(r)
  assert.deepEqual(await (await me(cookie)).json(), user)

  const forms = store.listForms(user.id)
  assert.equal(forms.length, 6, 'the sample plus the five default forms')
  assert.deepEqual(forms.map((f) => f.seed ?? 'sample'), ['ration_pds_check', 'sample', 'asha_newborn_visit', 'ngo_beneficiary_followup', 'hostel_grievance', 'ai_daily_use'], 'newest first, ration check on top')
  const sample = forms.find((f) => !f.seed)!
  assert.equal(sample.questions.length, 15)
  assert.notEqual(sample.id, 'health_household_v1', 'a copy, not the shared demo survey')
  assert.ok(forms.every((f) => f.ownerId === user.id))
  assert.deepEqual(forms.filter((f) => f.seed).map((f) => f.questions.length).sort(), [13, 8, 6, 11, 5].sort())
})

test('signup validation and duplicate usernames', async () => {
  assert.equal((await post('/auth/signup', { username: 'ab', password: 'pass1234' })).status, 400)
  assert.equal((await post('/auth/signup', { username: 'has space', password: 'pass1234' })).status, 400)
  assert.equal((await post('/auth/signup', { username: 'ravi', password: '12345' })).status, 400)
  assert.equal((await post('/auth/signup', { username: 'ravi', password: '123456' })).status, 201)
  const dup = await post('/auth/signup', { username: 'RAVI', password: '999999' })
  assert.equal(dup.status, 409)
  assert.equal((await dup.json()).error.code, 'username_taken')
})

test('login, wrong password, unknown user, logout', async () => {
  await post('/auth/signup', { username: 'meera', password: 'correct-horse' })
  const bad = await post('/auth/login', { username: 'meera', password: 'wrong-horse' })
  assert.equal(bad.status, 401)
  assert.equal((await bad.json()).error.code, 'bad_login')
  assert.equal((await post('/auth/login', { username: 'nobody', password: 'whatever' })).status, 401)

  const ok = await post('/auth/login', { username: 'MEERA', password: 'correct-horse' })
  assert.equal(ok.status, 200)
  const cookie = cookieOf(ok)
  assert.equal((await me(cookie)).status, 200)

  const out = await post('/auth/logout', {}, cookie)
  assert.equal(out.status, 204)
  assert.match(out.headers.get('set-cookie') ?? '', /Max-Age=0/)
  assert.equal((await me(cookie)).status, 401, 'the old token no longer works after logout')
})

test('me without a login, or with a forged cookie, is 401 auth_required', async () => {
  const r = await me()
  assert.equal(r.status, 401)
  assert.equal((await r.json()).error.code, 'auth_required')
  assert.equal((await me('ss_session=forged-token')).status, 401)
})

test('the demo stays public: sessions on the demo survey need no login', async () => {
  const r = await post('/sessions', { surveyId: 'health_household_v1', consent: true })
  assert.equal(r.status, 201)
  assert.equal((await fetch(`${base}/surveys`)).status, 200)
  assert.equal((await fetch(`${base}/health`)).status, 200)
})

test('accounts made before the default forms get them once, at startup', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
  const s = createStore(d)
  const u = s.createUser('old.user', 'x')!
  createApp({ store: s })
  assert.equal(s.listForms(u.id).length, 5)
  createApp({ store: s })
  assert.equal(s.listForms(u.id).length, 5, 'not added twice')
  for (const f of s.listForms(u.id)) s.deleteForm(f.id)
  createApp({ store: s })
  assert.equal(s.listForms(u.id).length, 0, 'deleting all of them keeps them deleted after a restart')
  s.close()
  rmSync(d, { recursive: true, force: true })
})
