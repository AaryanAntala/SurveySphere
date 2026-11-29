import { useEffect, type ReactNode } from 'react'
import { back, Link } from '../lib/router'
import { Icon } from './Icon'

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="logo">
      <circle cx="32" cy="32" r="32" fill="currentColor" />
      <path d="M16 28v8M24 21v22M32 14v36M40 21v22M48 28v8" stroke="var(--bg)" strokeWidth="5" strokeLinecap="round" />
    </svg>
  )
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · SurveySphere` : 'SurveySphere'
  }, [title])
}

/**
 * Top bar. Top-level pages show the logo; nested pages show a back arrow (browser history first,
 * else `backTo`) and the page title.
 */
export function Header({ title, backTo, actions }: { title?: string; backTo?: string; actions?: ReactNode }) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        {backTo !== undefined ? (
          <>
            <button className="icon-btn" onClick={() => back(backTo)} aria-label="Back">
              <Icon name="arrowLeft" />
            </button>
            <Link to="/" className="brand brand-compact" aria-label="SurveySphere home">
              <Logo size={22} />
            </Link>
            {title && <span className="topbar-title">{title}</span>}
          </>
        ) : (
          <Link to="/" className="brand" aria-label="SurveySphere home">
            <Logo />
            SurveySphere
          </Link>
        )}
      </div>
      {actions && <div className="topbar-actions">{actions}</div>}
    </header>
  )
}
