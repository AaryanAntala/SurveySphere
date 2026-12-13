import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import type { Answer, Form, Prefs, Session, User } from '../types.js'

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
  CREATE INDEX IF NOT EXISTS clips_by_session ON clips (session_id);
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS forms (
    id TEXT PRIMARY KEY,
    owner_id TEXT,
    updated_at TEXT NOT NULL,
    data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS forms_by_owner ON forms (owner_id)`)
  // v2: sessions belong to a form. Databases from v1 get the column added and filled from surveyId.
  const cols = (db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((c) => c.name)
  if (!cols.includes('form_id')) {
    db.exec(`ALTER TABLE sessions ADD COLUMN form_id TEXT;
    UPDATE sessions SET form_id = json_extract(data, '$.surveyId') WHERE form_id IS NULL`)
  }
  db.exec('CREATE INDEX IF NOT EXISTS sessions_by_form ON sessions (form_id, created_at)')
  // Whether an account has been given the default forms, so deleting them all doesn't bring them back
  // at the next restart. Accounts that already have one count as done.
  const userCols = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name)
  if (!userCols.includes('defaults_added')) {
    db.exec(`ALTER TABLE users ADD COLUMN defaults_added INTEGER NOT NULL DEFAULT 0;
    UPDATE users SET defaults_added = 1 WHERE id IN (SELECT owner_id FROM forms WHERE json_extract(data, '$.seed') IS NOT NULL)`)
  }
  // Profile: display name and interview defaults as JSON. Nullable, so existing rows need no backfill.
  if (!userCols.includes('prefs')) db.exec('ALTER TABLE users ADD COLUMN prefs TEXT')

  // v1 of the data: sample copies made at signup before forms carried `starter` get it now
  // (the copy is made in the same request as the account, so within a minute of it).
  if ((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version < 1) {
    db.exec(`UPDATE forms SET data = json_set(data, '$.starter', json('true'))
      WHERE json_extract(data, '$.seed') IS NULL AND json_extract(data, '$.starter') IS NULL
        AND EXISTS (SELECT 1 FROM users u WHERE u.id = forms.owner_id
          AND abs(julianday(json_extract(forms.data, '$.createdAt')) - julianday(u.created_at)) * 86400 < 60);
    PRAGMA user_version = 1`)
  }

  const insert = db.prepare('INSERT INTO sessions (id, created_at, data, form_id) VALUES (?, ?, ?, ?)')
  const sessionsOf = db.prepare('SELECT data FROM sessions WHERE form_id = ? ORDER BY created_at DESC')
  const sessionIdsOf = db.prepare('SELECT id FROM sessions WHERE form_id = ?')
  const selectForm = db.prepare('SELECT data FROM forms WHERE id = ?')
  const updateForm = db.prepare('UPDATE forms SET updated_at = ?, data = ? WHERE id = ?')
  const dropForm = db.prepare('DELETE FROM forms WHERE id = ?')
  const select = db.prepare('SELECT data, history FROM sessions WHERE id = ?')
  const update = db.prepare('UPDATE sessions SET data = ?, history = ? WHERE id = ?')
  const selectAll = db.prepare('SELECT data FROM sessions ORDER BY created_at')
  const insertClip = db.prepare('INSERT INTO clips (id, session_id) VALUES (?, ?)')
  const clipsOf = db.prepare('SELECT id FROM clips WHERE session_id = ?')
  const clipOwner = db.prepare('SELECT session_id FROM clips WHERE id = ?')
  const dropClips = db.prepare('DELETE FROM clips WHERE session_id = ?')
  const dropSession = db.prepare('DELETE FROM sessions WHERE id = ?')
  const clipFile = (id: string) => path.join(clipDir, `${id}.webm`)
  const insertUser = db.prepare('INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)')
  const userByName = db.prepare('SELECT id, username, password_hash, created_at, prefs FROM users WHERE username = ?')
  const userById = db.prepare('SELECT id, username, created_at, prefs FROM users WHERE id = ?')
  const insertAuth = db.prepare('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
  const selectAuth = db.prepare('SELECT user_id, expires_at FROM auth_sessions WHERE token_hash = ?')
  const dropAuth = db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?')
  const dropExpiredAuth = db.prepare('DELETE FROM auth_sessions WHERE expires_at < ?')
  const insertForm = db.prepare('INSERT INTO forms (id, owner_id, updated_at, data) VALUES (?, ?, ?, ?)')
  const formsOf = db.prepare('SELECT data FROM forms WHERE owner_id = ? ORDER BY updated_at DESC')
  // ponytail: full scan of forms; an indexed share_token column if there are ever many thousands of forms
  const formByShare = db.prepare("SELECT data FROM forms WHERE json_extract(data, '$.shareToken') = ?")
  type UserRow = { id: string; username: string; created_at: string; prefs: string | null }
  const toUser = (r: UserRow): User => ({ id: r.id, username: r.username, createdAt: r.created_at, prefs: r.prefs ? JSON.parse(r.prefs) : {} })

  return {
    create(session: Session) {
      insert.run(session.id, session.createdAt, JSON.stringify(session), session.formId ?? session.surveyId)
    },
    sessionsOfForm(formId: string): Session[] {
      return (sessionsOf.all(formId) as { data: string }[]).map((r) => JSON.parse(r.data))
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
    clipIdsOf(sessionId: string): string[] {
      return (clipsOf.all(sessionId) as { id: string }[]).map((r) => r.id)
    },
    clipSessionId(id: string): string | null {
      return (clipOwner.get(id) as { session_id: string } | undefined)?.session_id ?? null
    },
    /** Where a clip lives on disk (the transcript job cuts turns out of the interview recording). */
    clipPath(id: string): string | null {
      return CLIP_ID.test(id) ? clipFile(id) : null
    },
    readClip(id: string): Buffer | null {
      if (!CLIP_ID.test(id)) return null
      const file = path.join(clipDir, `${id}.webm`)
      return existsSync(file) ? readFileSync(file) : null
    },
    // --- accounts. Login tokens are stored only as a SHA-256 hash.
    createUser(username: string, passwordHash: string): User | null {
      const user = { id: randomUUID(), username, createdAt: new Date().toISOString(), prefs: {} }
      try {
        insertUser.run(user.id, username, passwordHash, user.createdAt)
      } catch (e) {
        if (String((e as Error).message).includes('UNIQUE')) return null // username taken
        throw e
      }
      return user
    },
    findLogin(username: string): { user: User; passwordHash: string } | null {
      const r = userByName.get(username) as (UserRow & { password_hash: string }) | undefined
      return r ? { user: toUser(r), passwordHash: r.password_hash } : null
    },
    /** Accounts that haven't been given the default forms yet. */
    usersWithoutDefaults(): string[] {
      return (db.prepare('SELECT id FROM users WHERE defaults_added = 0').all() as { id: string }[]).map((r) => r.id)
    },
    hasDefaults(id: string): boolean {
      return (db.prepare('SELECT defaults_added FROM users WHERE id = ?').get(id) as { defaults_added: number } | undefined)?.defaults_added === 1
    },
    markDefaultsAdded(id: string) {
      db.prepare('UPDATE users SET defaults_added = 1 WHERE id = ?').run(id)
    },
    getUser(id: string): User | null {
      const r = userById.get(id) as UserRow | undefined
      return r ? toUser(r) : null
    },
    startAuth(tokenHash: string, userId: string, ttlMs: number) {
      dropExpiredAuth.run(Date.now())
      insertAuth.run(tokenHash, userId, Date.now() + ttlMs)
    },
    authUser(tokenHash: string): User | null {
      const r = selectAuth.get(tokenHash) as { user_id: string; expires_at: number } | undefined
      if (!r || r.expires_at < Date.now()) return null
      const u = userById.get(r.user_id) as UserRow | undefined
      return u ? toUser(u) : null
    },
    endAuth(tokenHash: string) {
      dropAuth.run(tokenHash)
    },
    setPrefs(userId: string, prefs: Prefs) {
      db.prepare('UPDATE users SET prefs = ? WHERE id = ?').run(JSON.stringify(prefs), userId)
    },
    /** New password hash; every other login of the account ends (the one making the change stays). */
    setPassword(userId: string, passwordHash: string, keepTokenHash: string) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, userId)
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?').run(userId, keepTokenHash)
    },
    // --- forms (the full API comes in #58)
    createForm(form: Form) {
      insertForm.run(form.id, form.ownerId ?? null, form.updatedAt ?? new Date().toISOString(), JSON.stringify(form))
    },
    getForm(id: string): Form | null {
      const r = selectForm.get(id) as { data: string } | undefined
      return r ? JSON.parse(r.data) : null
    },
    saveForm(form: Form) {
      updateForm.run(form.updatedAt ?? new Date().toISOString(), JSON.stringify(form), form.id)
    },
    // Deleting a form deletes its responses and their clips too.
    deleteForm(id: string): boolean {
      if (!selectForm.get(id)) return false
      for (const r of sessionIdsOf.all(id) as { id: string }[]) this.deleteSession(r.id)
      dropForm.run(id)
      return true
    },
    formByShareToken(token: string): Form | null {
      const r = formByShare.get(token) as { data: string } | undefined
      return r ? JSON.parse(r.data) : null
    },
    listForms(ownerId: string): Form[] {
      return (formsOf.all(ownerId) as { data: string }[]).map((r) => JSON.parse(r.data))
    },
    close() {
      db.close()
    },
  }
}
