import type { NextFunction, Request, Response } from 'express'
import { isDemoUser } from './demo.js'

// Paid providers sit behind /turns and /tts, so a public URL must not let one caller burn the keys.
// Fixed one-minute windows, in memory: a per-IP limit (fair share) plus a global cap (the real
// guard, since X-Forwarded-For can be faked). Limits are far above what a live interview needs:
// one turn every few seconds per interviewer. A logged-in caller gets its own share by account, so a room
// behind one public IP (a venue, a college NAT) doesn't use up each other's share; anonymous callers (the
// public demo) share by IP.

type Limits = { perIp: number; global: number; windowMs?: number }

export function rateLimit(name: string, { perIp, global, windowMs = 60_000 }: Limits) {
  let windowStart = Date.now()
  let total = 0
  const byIp = new Map<string, number>()

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now()
    if (now - windowStart >= windowMs) {
      windowStart = now
      total = 0
      byIp.clear()
    }
    // set by loadUser (auth.ts). The shared demo account is used by many people at once, so it keeps the per-IP share.
    const user = res.locals.user as Parameters<typeof isDemoUser>[0]
    const ip = user && !isDemoUser(user) ? `user:${user.id}` : (req.ip ?? 'unknown')
    const mine = (byIp.get(ip) ?? 0) + 1
    if (mine > perIp || total + 1 > global) {
      const retry = Math.ceil((windowStart + windowMs - now) / 1000)
      res.set('Retry-After', String(retry))
      console.log(`[limit] ${name} ${mine > perIp ? (user ? 'user' : 'ip') : 'global'}`) // no IPs or content in logs
      return res.status(429).json({ error: { code: 'rate_limited', message: `Too many requests. Try again in ${retry} s.` } })
    }
    byIp.set(ip, mine)
    total += 1
    next()
  }
}

// Env-tunable so a big demo or eval run can raise them without a code change.
const n = (k: string, d: number) => Number(process.env[k]) || d
export const limits = {
  // Turns: 240/min per IP so "fill after the interview" can push a whole recording at Finish (#81) without hitting
  // the limit; the global cap still guards the paid keys.
  turns: () => rateLimit('turns', { perIp: n('RATE_TURNS_PER_IP', 240), global: n('RATE_TURNS_GLOBAL', 1200) }),
  tts: () => rateLimit('tts', { perIp: n('RATE_TTS_PER_IP', 60), global: n('RATE_TTS_GLOBAL', 600) }),
  sessions: () => rateLimit('sessions', { perIp: n('RATE_SESSIONS_PER_IP', 30), global: n('RATE_SESSIONS_GLOBAL', 300) }),
}
