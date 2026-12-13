import { useSyncExternalStore } from 'react'
import { api, OFFLINE_KEYS } from './api'
import type { User } from './types'

// Who's logged in. 'loading' until /api/auth/me answers. A server without accounts (404) counts as
// a guest, so the app still works before or without them.
export type AuthState = { status: 'loading' } | { status: 'in'; user: User } | { status: 'out' }

let state: AuthState = { status: 'loading' }
const subs = new Set<() => void>()
const set = (s: AuthState) => {
  state = s
  subs.forEach((f) => f())
}

export const GUEST: User = { id: 'guest', username: 'guest', createdAt: '' }

// With no network (no HTTP status) the last account seen on this phone stays signed in, so forms saved
// for offline use open; the server still checks the login cookie on every request.
export function loadUser() {
  const offline = navigator.onLine ? null : localStorage.getItem('sb.user')
  if (offline) return set({ status: 'in', user: JSON.parse(offline) })
  api
    .me()
    .then(signedIn)
    .catch((e) => {
      const last = e.status === undefined ? localStorage.getItem('sb.user') : null
      set(last ? { status: 'in', user: JSON.parse(last) } : e.status === 404 ? { status: 'in', user: GUEST } : { status: 'out' })
    })
}

// The account's saved forms. Interviews still waiting to upload stay (they sync at its next login).
const forgetSaved = () => Object.keys(localStorage).forEach((k) => OFFLINE_KEYS.test(k) && localStorage.removeItem(k))

export const signedIn = (user: User) => {
  if (JSON.parse(localStorage.getItem('sb.user') ?? 'null')?.id !== user.id) forgetSaved() // another account on this phone
  localStorage.setItem('sb.user', JSON.stringify(user))
  set({ status: 'in', user })
}
export async function signOut() {
  await api.logout().catch(() => {})
  forgetSaved()
  set({ status: 'out' })
}

export const useAuth = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
  )
