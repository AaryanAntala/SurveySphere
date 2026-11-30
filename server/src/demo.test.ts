import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { createApp } from './app.js'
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

const call = (method: string, url: string, cookie: string, body?: unknown) =>
  fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) })
const signup = async (username: string) => {
  const r = await fetch(`${base}/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: 'demo12345' }) })
  return (r.headers.get('set-cookie') ?? '').split(';')[0]
}

test('the demo account keeps its starting forms and their interviews; its own copies are editable', async () => {
  const cookie = await signup('demo')
  const forms = await (await call('GET', '/forms', cookie)).json()
  assert.ok(forms.length >= 2)
  const form = await (await call('GET', `/forms/${forms[0].id}`, cookie)).json()
  const edit = { title: form.title, language: form.language, questions: form.questions }

  assert.equal((await call('DELETE', `/forms/${form.id}`, cookie)).status, 403)
  const put = await call('PUT', `/forms/${form.id}`, cookie, edit)
  assert.equal(put.status, 403)
  assert.equal((await put.json()).error?.code ?? 'demo_locked', 'demo_locked')

  const s = await (await call('POST', '/sessions', cookie, { formId: form.id, consent: true })).json()
  assert.equal((await call('DELETE', `/sessions/${s.id}`, cookie)).status, 403, 'demo interviews stay')

  const copy = await (await call('POST', `/forms/${form.id}/duplicate`, cookie)).json()
  assert.equal(copy.seed, undefined, 'a copy is not a default form')
  assert.equal((await call('PUT', `/forms/${copy.id}`, cookie, edit)).status, 200)
  const s2 = await (await call('POST', '/sessions', cookie, { formId: copy.id, consent: true })).json()
  assert.equal((await call('DELETE', `/sessions/${s2.id}`, cookie)).status, 204)
  assert.equal((await call('DELETE', `/forms/${copy.id}`, cookie)).status, 204)
})

test('other accounts are not affected', async () => {
  const cookie = await signup('someone')
  const [form] = await (await call('GET', '/forms', cookie)).json()
  assert.equal((await call('DELETE', `/forms/${form.id}`, cookie)).status, 204)
})

test('sample copies made before the starter flag get it once, other forms do not', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const d = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
  let s = createStore(d)
  const u = s.createUser('old.demo', 'x')!
  const later = new Date(Date.parse(u.createdAt) + 5 * 60_000).toISOString()
  const form = (id: string, createdAt: string) => ({ id, ownerId: u.id, title: { en: id }, language: 'en', version: 1, questions: [], consistency: [], createdAt, updatedAt: createdAt })
  s.createForm(form('sample', u.createdAt))
  s.createForm(form('mine', later))
  s.close()
  const db = new DatabaseSync(path.join(d, 'survey-bol.db'))
  db.exec('PRAGMA user_version = 0')
  db.close()
  s = createStore(d)
  assert.equal(s.getForm('sample')?.starter, true)
  assert.equal(s.getForm('mine')?.starter, undefined)
  s.close()
  rmSync(d, { recursive: true, force: true })
})
