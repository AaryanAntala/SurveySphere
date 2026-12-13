import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { Express, NextFunction, Request, Response } from 'express'
import { rateLimit } from './ratelimit.js'
import type { Store } from './store/db.js'
import { ApiError, type User } from './types.js'

// Accounts: username + password, httpOnly cookie session. Node built-ins only.
// Passwords: scrypt with a random salt. Login tokens: random 32 bytes in the cookie, only their
// SHA-256 in the database, so a leaked database can't be used to log in.

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, keylen: number, opts: object) => Promise<Buffer>
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const KEYLEN = 64
export const COOKIE = 'ss_session'
const TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

const USERNAME = /^[a-z0-9_.-]{3,32}$/

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scryptAsync(password, salt, KEYLEN, SCRYPT)
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split('$')
  if (kind !== 'scrypt' || !salt || !hash) return false
  const want = Buffer.from(hash, 'base64url')
  const got = await scryptAsync(password, Buffer.from(salt, 'base64url'), want.length, SCRYPT)
  return got.length === want.length && timingSafeEqual(got, want)
}

const tokenHash = (token: string) => createHash('sha256').update(token).digest('base64url')

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim())
  }
  return undefined
}

function setCookie(req: Request, res: Response, value: string, maxAgeS: number) {
  // Secure only over https (Render), so plain http://localhost still works.
  const secure = req.secure ? '; Secure' : ''
  res.append('Set-Cookie', `${COOKIE}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeS}${secure}`)
}

export const currentUser = (res: Response): User | undefined => res.locals.user

/** Adds res.locals.user when the request carries a valid login cookie. Never rejects. */
export const loadUser = (store: Store) => (req: Request, res: Response, next: NextFunction) => {
  const token = readCookie(req, COOKIE)
  if (token) {
    const user = store.authUser(tokenHash(token))
    if (user) res.locals.user = user
  }
  next()
}

/** 401 auth_required unless logged in. */
export function requireUser(_req: Request, res: Response, next: NextFunction) {
  if (!res.locals.user) return next(new ApiError(401, 'auth_required', 'Please log in'))
  next()
}

type Credentials = { username: string; password: string }
function readCredentials(body: any): Credentials {
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!USERNAME.test(username)) throw new ApiError(400, 'bad_username', 'Username: 3–32 characters, a–z, 0–9, _ . -')
  if (password.length < 6) throw new ApiError(400, 'bad_password', 'Password: at least 6 characters')
  if (password.length > 200) throw new ApiError(400, 'bad_password', 'Password: at most 200 characters')
  return { username, password }
}

// A real hash to check against when the username doesn't exist, so a wrong username takes as long as
// a wrong password (no account enumeration by timing).
const DUMMY_HASH = hashPassword(randomUUID())

type Wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) => void

export function mountAuth(app: Express, store: Store, wrap: Wrap, onSignup: (user: User) => void) {
  // 60 per IP: a room of ~20-30 people signing up at once behind one venue IP, with typos. The global cap
  // and the slow password hash still guard against guessing.
  const limit = rateLimit('auth', { perIp: Number(process.env.RATE_AUTH_PER_IP) || 60, global: Number(process.env.RATE_AUTH_GLOBAL) || 200 })

  const startSession = (req: Request, res: Response, user: User) => {
    const token = randomBytes(32).toString('base64url')
    store.startAuth(tokenHash(token), user.id, TTL_MS)
    setCookie(req, res, token, TTL_MS / 1000)
  }

  app.post(
    '/api/auth/signup',
    limit,
    wrap(async (req, res) => {
      const { username, password } = readCredentials(req.body)
      const user = store.createUser(username, await hashPassword(password))
      if (!user) throw new ApiError(409, 'username_taken', 'That username is taken')
      onSignup(user)
      startSession(req, res, user)
      res.status(201).json(user)
    }),
  )

  app.post(
    '/api/auth/login',
    limit,
    wrap(async (req, res) => {
      const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : ''
      const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : ''
      const found = store.findLogin(username)
      const ok = await verifyPassword(password, found?.passwordHash ?? (await DUMMY_HASH))
      if (!found || !ok) throw new ApiError(401, 'bad_login', 'Wrong username or password')
      startSession(req, res, found.user)
      res.json(found.user)
    }),
  )

  app.post('/api/auth/logout', (req, res) => {
    const token = readCookie(req, COOKIE)
    if (token) store.endAuth(tokenHash(token))
    setCookie(req, res, '', 0)
    res.status(204).end()
  })

  app.get('/api/auth/me', requireUser, (_req, res) => res.json(currentUser(res)))
}
