import { useSyncExternalStore } from 'react'
import { api } from './api'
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

export function loadUser() {
  api
    .me()
    .then((user) => set({ status: 'in', user }))
    .catch((e) => set(e.status === 404 ? { status: 'in', user: GUEST } : { status: 'out' }))
}

export const signedIn = (user: User) => set({ status: 'in', user })
export async function signOut() {
  await api.logout().catch(() => {})
  set({ status: 'out' })
}

export const useAuth = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
  )
