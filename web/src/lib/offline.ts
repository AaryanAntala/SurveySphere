// Interviews with no network. The whole interview is recorded on the phone into IndexedDB a second at a
// time, so a reload or a dead tab loses at most the last second. When the network is back, the outbox
// creates the session (with the phone's own id, so a retried sync can't make two), uploads the
// recording, and the server fills the form from it as for "After the interview". The phone's copy is
// deleted only after the server has confirmed every part.
import { useSyncExternalStore } from 'react'
import { audioContext } from './answer'
import { api, type ApiErr } from './api'

export type Pending = {
  id: string // made here and kept as the server's session id
  userId: string // only this account uploads it: the form is theirs
  formId: string
  formTitle: string
  language: string
  interviewer?: string
  respondent?: string
  startedAt: string // when consent was ticked and recording began
  mime: string
  ms: number // audio saved so far
  parts: number // recording stretches: each start (first, or Continue after a reload) is its own file
  uploaded: number[] // parts the server has confirmed
  finished: boolean // Finish tapped: ready to upload
  error?: string // why the last upload was refused, shown with Retry
}
type Chunk = { iid: string; part: number; seq: number; blob: Blob }
export type Synced = { id: string; formId: string; formTitle: string; respondent?: string }

let opening: Promise<IDBDatabase> | undefined
const db = () =>
  (opening ??= new Promise((ok, fail) => {
    const r = indexedDB.open('surveysphere-offline', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('interviews', { keyPath: 'id' })
      r.result.createObjectStore('chunks', { keyPath: ['iid', 'part', 'seq'] })
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  }))

// One transaction, resolved once it has committed (not just queued), with the last request's result.
async function tx<T = void>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const t = (await db()).transaction(stores, mode)
  const r = fn(t)
  return new Promise((ok, fail) => {
    t.oncomplete = () => ok(r ? r.result : (undefined as T))
    t.onerror = t.onabort = () => fail(t.error)
  })
}
const interviews = (t: IDBTransaction) => t.objectStore('interviews')
const chunks = (t: IDBTransaction) => t.objectStore('chunks')
// Every chunk of an interview, or of one part ([] sorts after any number).
const range = (id: string, part?: number) => (part === undefined ? IDBKeyRange.bound([id], [id, []]) : IDBKeyRange.bound([id, part], [id, part, []]))
const put = (p: Pending) => tx(['interviews'], 'readwrite', (t) => void interviews(t).put(p))

// ---- What's waiting, for the header badge and the Outbox page ----
type State = { items: Pending[]; syncing: { at: number; of: number; id: string } | null; synced: Synced[]; waiting: boolean }
let state: State = { items: [], syncing: null, synced: [], waiting: false }
const subs = new Set<() => void>()
const set = (s: Partial<State>) => {
  state = { ...state, ...s }
  subs.forEach((f) => f())
}
export const useOutbox = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
  )
export async function refreshOutbox() {
  set({ items: await tx<Pending[]>(['interviews'], 'readonly', (t) => interviews(t).getAll()).catch(() => state.items) })
}

const subscribeOnline = (f: () => void) => {
  window.addEventListener('online', f)
  window.addEventListener('offline', f)
  return () => {
    window.removeEventListener('online', f)
    window.removeEventListener('offline', f)
  }
}
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine)

export const clock = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// ---- Recording ----
export async function startOffline(p: Pick<Pending, 'userId' | 'formId' | 'formTitle' | 'language' | 'interviewer' | 'respondent'>): Promise<Pending> {
  const mime = ['audio/webm;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
  const item: Pending = { ...p, id: crypto.randomUUID(), startedAt: new Date().toISOString(), mime, ms: 0, parts: 0, uploaded: [], finished: false }
  void navigator.storage?.persist?.() // ask the browser not to clear it when the phone is short of space
  await put(item)
  await refreshOutbox()
  return item
}

export const getPending = (id: string) => tx<Pending | undefined>(['interviews'], 'readonly', (t) => interviews(t).get(id))

/** Respondent withdrew consent, or it was started by mistake: the interview and its audio leave the phone. */
export async function discardOffline(id: string) {
  await tx(['interviews', 'chunks'], 'readwrite', (t) => void (interviews(t).delete(id), chunks(t).delete(range(id))))
  await refreshOutbox()
}

export async function finishOffline(p: Pending) {
  await put({ ...p, finished: true })
  await refreshOutbox()
}

/**
 * Records one stretch of the interview into IndexedDB, a second at a time, in the same format as the
 * whole-interview recording the server already transcribes (lib/realtime.ts). stop() resolves with the
 * saved item once the last second is on disk. Null if the mic is blocked or missing.
 */
export async function recordPart(item: Pending, ev: { onLevel: (l: number) => void; onError: (e: unknown) => void }) {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch {
    return null
  }
  const part = item.parts
  let cur: Pending = { ...item, parts: part + 1 }
  let rec: MediaRecorder
  try {
    rec = new MediaRecorder(stream, { ...(item.mime ? { mimeType: item.mime } : {}), audioBitsPerSecond: 32000 })
    await put(cur) // a reload now knows this part exists
  } catch {
    stream.getTracks().forEach((t) => t.stop())
    return null
  }
  const began = Date.now()
  let seq = 0
  let writing = Promise.resolve()
  rec.ondataavailable = (e) => {
    if (!e.data.size) return
    const chunk: Chunk = { iid: item.id, part, seq: seq++, blob: e.data }
    cur = { ...cur, ms: item.ms + (Date.now() - began) }
    const saved = cur
    writing = writing.then(() => tx(['interviews', 'chunks'], 'readwrite', (t) => void (chunks(t).put(chunk), interviews(t).put(saved)))).catch(ev.onError)
  }
  rec.start(1000)

  // The level meter: proof the mic hears the room.
  const ctx = audioContext()
  const src = ctx.createMediaStreamSource(stream)
  const meter = ctx.createAnalyser()
  meter.fftSize = 512
  src.connect(meter)
  const buf = new Float32Array(meter.fftSize)
  const timer = setInterval(() => {
    meter.getFloatTimeDomainData(buf)
    ev.onLevel(Math.min(1, Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length) * 8))
  }, 100)

  return {
    began,
    stop: () =>
      new Promise<Pending>((done) => {
        clearInterval(timer)
        src.disconnect()
        ev.onLevel(0)
        // The last chunk arrives before 'stop'; its write is already queued.
        const end = () => {
          stream.getTracks().forEach((t) => t.stop())
          writing.then(() => done(cur))
        }
        if (rec.state === 'inactive') return end()
        rec.onstop = end
        rec.stop()
      }),
  }
}

// ---- Sync ----
let running = false

/**
 * Uploads every finished interview of this account, oldest first. Safe to call often, and from any tab.
 * Ones the server refused (a 4xx: logged out, form deleted, too long) are retried only when `retry` is
 * set (Sync now, Retry), so a refused hour of audio isn't sent again over 2G every 30 seconds.
 */
export async function syncOutbox(userId: string, retry = false) {
  if (running || !navigator.onLine) return
  running = true
  try {
    const run = () => uploadAll(userId, retry)
    await (navigator.locks ? navigator.locks.request('sb-outbox', { ifAvailable: true }, (lock) => lock && run()) : run())
  } finally {
    running = false
    set({ syncing: null })
  }
}

async function uploadAll(userId: string, retry: boolean) {
  await refreshOutbox()
  const todo = state.items
    .filter((p) => p.userId === userId && p.finished && (retry || !p.error))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  set({ waiting: false })
  for (const [i, listed] of todo.entries()) {
    const p = await getPending(listed.id).catch(() => undefined)
    if (!p) continue // deleted meanwhile (consent withdrawn): nothing may reach the server
    set({ syncing: { at: i + 1, of: todo.length, id: p.id } })
    try {
      await upload(p)
      await discardOffline(p.id)
      set({ synced: [...state.synced, { id: p.id, formId: p.formId, formTitle: p.formTitle, respondent: p.respondent }] })
    } catch (e) {
      const status = (e as ApiErr).status
      if (!status || status >= 500 || status === 429) {
        set({ waiting: true }) // no network, or the server is down or busy: everything stays for the next try
        break
      }
      const latest = await getPending(p.id)
      if (latest) await put({ ...latest, error: (e as Error).message || `The server refused it (${status})` })
    } finally {
      await refreshOutbox()
    }
  }
}

async function upload(p: Pending) {
  await api.syncSession({ id: p.id, formId: p.formId, language: p.language, interviewer: p.interviewer, respondent: p.respondent, startedAt: p.startedAt })
  for (let part = 0; part < p.parts; part++) {
    if (p.uploaded.includes(part)) continue
    const got = await tx<Chunk[]>(['chunks'], 'readonly', (t) => chunks(t).getAll(range(p.id, part)))
    if (got.length) await api.uploadRecording(p.id, new Blob(got.map((c) => c.blob), { type: p.mime || got[0].blob.type }), `${p.id}:${part}`)
    p = { ...p, uploaded: [...p.uploaded, part], error: undefined }
    await put(p)
  }
}
