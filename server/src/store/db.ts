import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import type { Answer, Session } from '../types.js'

// Sessions live in SQLite (one JSON row each). Audio clips are plain files next to it.
// `history` keeps a snapshot of the answers before each turn so "undo" can roll back.
// `clips` records which session each audio file belongs to, so withdrawing consent deletes all of them
// (including clips of answers that were later corrected or undone).

const CLIP_ID = /^[a-f0-9-]{36}$/

export type Store = ReturnType<typeof createStore>

export function createStore(dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data')) {
  const clipDir = path.join(dataDir, 'clips')
  mkdirSync(clipDir, { recursive: true })
  const db = new DatabaseSync(path.join(dataDir, 'survey-bol.db'))
  db.exec(`CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    data TEXT NOT NULL,
    history TEXT NOT NULL DEFAULT '[]'
  );
  CREATE TABLE IF NOT EXISTS clips (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS clips_by_session ON clips (session_id)`)

  const insert = db.prepare('INSERT INTO sessions (id, created_at, data) VALUES (?, ?, ?)')
  const select = db.prepare('SELECT data, history FROM sessions WHERE id = ?')
  const update = db.prepare('UPDATE sessions SET data = ?, history = ? WHERE id = ?')
  const selectAll = db.prepare('SELECT data FROM sessions ORDER BY created_at')
  const insertClip = db.prepare('INSERT INTO clips (id, session_id) VALUES (?, ?)')
  const clipsOf = db.prepare('SELECT id FROM clips WHERE session_id = ?')
  const dropClips = db.prepare('DELETE FROM clips WHERE session_id = ?')
  const dropSession = db.prepare('DELETE FROM sessions WHERE id = ?')
  const clipFile = (id: string) => path.join(clipDir, `${id}.webm`)

  return {
    create(session: Session) {
      insert.run(session.id, session.createdAt, JSON.stringify(session))
    },
    get(id: string): { session: Session; history: Record<string, Answer>[] } | null {
      const row = select.get(id) as { data: string; history: string } | undefined
      return row ? { session: JSON.parse(row.data), history: JSON.parse(row.history) } : null
    },
    save(session: Session, history: Record<string, Answer>[]) {
      update.run(JSON.stringify(session), JSON.stringify(history.slice(-20)), session.id)
    },
    all(): Session[] {
      return (selectAll.all() as { data: string }[]).map((r) => JSON.parse(r.data))
    },
    saveClip(audio: Buffer, sessionId: string): string {
      const id = randomUUID()
      writeFileSync(clipFile(id), audio)
      insertClip.run(id, sessionId)
      return id
    },
    // Withdrawn consent: the session row, its undo history and every clip it recorded are removed.
    // Also sweeps clip ids found in the answers, for sessions saved before the clips table existed.
    deleteSession(id: string): boolean {
      const row = select.get(id) as { data: string; history: string } | undefined
      if (!row) return false
      const ids = new Set((clipsOf.all(id) as { id: string }[]).map((r) => r.id))
      const snapshots: Record<string, Answer>[] = [JSON.parse(row.data).answers ?? {}, ...JSON.parse(row.history)]
      for (const answers of snapshots) for (const a of Object.values(answers)) if (a.clipId) ids.add(a.clipId)
      for (const clip of ids) if (CLIP_ID.test(clip)) rmSync(clipFile(clip), { force: true })
      dropClips.run(id)
      dropSession.run(id)
      return true
    },
    readClip(id: string): Buffer | null {
      if (!CLIP_ID.test(id)) return null
      const file = path.join(clipDir, `${id}.webm`)
      return existsSync(file) ? readFileSync(file) : null
    },
    close() {
      db.close()
    },
  }
}
