import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react'

// A tiny History-API router: real URLs, Back/Forward and reloads work, no dependency.
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  window.addEventListener('popstate', fn)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('popstate', fn)
  }
}

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to === location.pathname + location.search) return
  const d = (history.state?.d ?? 0) + (opts.replace ? 0 : 1) // depth inside the app, for back()
  history[opts.replace ? 'replaceState' : 'pushState']({ d }, '', to)
  listeners.forEach((fn) => fn())
  window.scrollTo(0, 0)
}

/** Go back inside the app if there is history, else to `fallback`. */
export function back(fallback = '/') {
  if (history.state?.d > 0) history.back()
  else navigate(fallback, { replace: true })
}

export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname)

/** match('/forms/:id/edit', '/forms/abc/edit') → { id: 'abc' } */
export function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/')
  const s = path.replace(/\/+$/, '').split('/')
  if (path === '/' && pattern === '/') return {}
  if (p.length !== s.length) return null
  const out: Record<string, string> = {}
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) out[p[i].slice(1)] = decodeURIComponent(s[i])
    else if (p[i] !== s[i]) return null
  }
  return out
}

export function Link({ to, replace, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; replace?: boolean }) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(to, { replace })
  }
  return <a href={to} onClick={go} {...rest} />
}
