import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { signOut, useAuth } from '../lib/auth'
import { useOutbox } from '../lib/offline'
import { back, Link, navigate, usePath } from '../lib/router'
import type { User } from '../lib/types'
import { Icon } from './Icon'
import { Menu } from './Menu'
import { SettingsSheet } from './Sheets'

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

/** The avatar letter: the display name's first letter, else the username's. */
export const initial = (user: User) => [...(user.prefs?.displayName || user.username)][0]?.toUpperCase() ?? ''

const SECTIONS = [
  { to: '/', label: 'Forms', icon: 'list' as const },
  { to: '/analytics', label: 'Analytics', icon: 'chart' as const },
  { to: '/about', label: 'About', icon: 'info' as const },
]

function Account() {
  const auth = useAuth()
  const user = auth.status === 'in' && auth.user.id !== 'guest' ? auth.user : null
  const [settings, setSettings] = useState(false) // opens over the page you're on
  return (
    <>
      <button className="icon-btn" onClick={() => setSettings(true)} aria-label="Settings" aria-haspopup="dialog">
        <Icon name="gear" />
      </button>
      {/* Rendered on <body>: the frosted app bar would otherwise trap a fixed-position sheet inside it. */}
      {settings && createPortal(<SettingsSheet onClose={() => setSettings(false)} />, document.body)}
      {user && (
        <Menu
          label="Account"
          trigger={({ open, toggle, id }) => (
            <button className="avatar" onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={`Account: ${user.username}`}>
              {initial(user)}
            </button>
          )}
        >
          <p className="menu-who">
            Signed in as <b>{user.username}</b>
          </p>
          <Link role="menuitem" to="/profile">
            <Icon name="user" size={18} /> Profile
          </Link>
          <button role="menuitem" onClick={() => signOut().then(() => navigate('/login', { replace: true }))}>
            <Icon name="logout" size={18} /> Log out
          </button>
        </Menu>
      )}
    </>
  )
}

// Interviews recorded offline that haven't uploaded yet (or "1/2" while syncing): opens the outbox.
function OutboxBadge() {
  const auth = useAuth()
  const { items, syncing } = useOutbox()
  const uid = auth.status === 'in' ? auth.user.id : null
  const n = items.filter((p) => p.userId === uid).length
  if (!n && !syncing) return null
  return (
    <Link to="/outbox" className="outbox-badge" data-syncing={!!syncing} aria-label={syncing ? `Outbox: syncing ${syncing.at} of ${syncing.of}` : `Outbox: ${n} waiting to upload`}>
      <Icon name="upload" size={16} />
      <span>{syncing ? `${syncing.at}/${syncing.of}` : n}</span>
    </Link>
  )
}

/**
 * The app bar: a soft rounded capsule that floats at the top and lifts as the page scrolls. Main pages
 * (no `backTo`) show the logo, then on the right the sections, settings and account; inner pages show a
 * back arrow (history first, else `backTo`) and their title. `heading` makes that title the page's <h1>,
 * for pages that have no <h1> of their own.
 */
export function Header({ title, backTo, actions, heading }: { title?: string; backTo?: string; actions?: ReactNode; heading?: boolean }) {
  const path = usePath()
  const auth = useAuth()
  const signedIn = auth.status === 'in' && auth.user.id !== 'guest'
  // Once the page scrolls, the capsule lifts: frosted, a soft shadow, a little shorter.
  const [lifted, setLifted] = useState(() => window.scrollY > 8)
  useEffect(() => {
    const onScroll = () => setLifted(window.scrollY > 8)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return (
    <header className="appbar" data-lifted={lifted}>
      <div className="topbar">
        <div className="topbar-left">
          {backTo !== undefined ? (
            <>
              <button className="icon-btn" onClick={() => back(backTo)} aria-label="Back">
                <Icon name="arrowLeft" />
              </button>
              <Link to="/" className="brand brand-compact" aria-label="SurveySphere home">
                <Logo size={22} />
              </Link>
              {title && (heading ? <h1 className="topbar-title">{title}</h1> : <span className="topbar-title">{title}</span>)}
            </>
          ) : (
            <Link to="/" className="brand" aria-label="SurveySphere home">
              <Logo />
              <span className="brand-name">SurveySphere</span>
            </Link>
          )}
        </div>
        <div className="topbar-actions">
          <OutboxBadge />
          {actions}
          {backTo === undefined && !signedIn && (
            // Visitors (e.g. on About) see what they can open without an account, and a way in.
            <>
              <nav className="appnav" aria-label="Sections">
                <Link to="/about" className="appnav-link" aria-current={path === '/about' ? 'page' : undefined}>
                  <Icon name="info" size={16} />
                  About
                </Link>
              </nav>
              <Link to="/login" className="btn btn-primary btn-sm">
                Log in
              </Link>
            </>
          )}
          {backTo === undefined && signedIn && (
            <>
              <nav className="appnav" aria-label="Sections">
                {SECTIONS.map((s) => (
                  <Link key={s.to} to={s.to} className="appnav-link" aria-current={path === s.to ? 'page' : undefined}>
                    <Icon name={s.icon} size={16} />
                    {s.label}
                  </Link>
                ))}
              </nav>
              <Account />
            </>
          )}
        </div>
      </div>
    </header>
  )
}
