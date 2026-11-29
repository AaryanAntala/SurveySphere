import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import type { Answer, Session } from '../types.js'

// Sessions live in SQLite (one JSON row each). Audio clips are plain files next to it.
// `history` keeps a snapshot of the answers before each turn so "undo" can roll back.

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
  )`)

  const insert = db.prepare('INSERT INTO sessions (id, created_at, data) VALUES (?, ?, ?)')
  const select = db.prepare('SELECT data, history FROM sessions WHERE id = ?')
  const update = db.prepare('UPDATE sessions SET data = ?, history = ? WHERE id = ?')
  const selectAll = db.prepare('SELECT data FROM sessions ORDER BY created_at')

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
    saveClip(audio: Buffer): string {
      const id = randomUUID()
      writeFileSync(path.join(clipDir, `${id}.webm`), audio)
      return id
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
