import React, { useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth'
import { applyTheme, currentTheme, type Theme } from '../theme'
import type { User } from '../types'

interface HeaderProps {
  today: string
  title: string
  menuOpen: boolean
  onToggleMenu: () => void
  onLogout: () => void
}

const CalendarIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
    <line x1="16" y1="2" x2="16" y2="6" />
    <line x1="8" y1="2" x2="8" y2="6" />
    <line x1="3" y1="10" x2="21" y2="10" />
  </svg>
)

const UserIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </svg>
)

const ChevronIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="6 9 12 15 18 9" />
  </svg>
)

const MailIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="2" y="4" width="20" height="16" rx="2" />
    <polyline points="22 6 12 13 2 6" />
  </svg>
)

const PhoneIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
  </svg>
)

const LogoutIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </svg>
)

const MoonIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
  </svg>
)

const SunIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4.2" />
    <line x1="12" y1="2" x2="12" y2="4.5" />
    <line x1="12" y1="19.5" x2="12" y2="22" />
    <line x1="2" y1="12" x2="4.5" y2="12" />
    <line x1="19.5" y1="12" x2="22" y2="12" />
    <line x1="4.9" y1="4.9" x2="6.7" y2="6.7" />
    <line x1="17.3" y1="17.3" x2="19.1" y2="19.1" />
    <line x1="4.9" y1="19.1" x2="6.7" y2="17.3" />
    <line x1="17.3" y1="6.7" x2="19.1" y2="4.9" />
  </svg>
)

/** Switches between the light and the dark theme; the choice is remembered. */
const ThemeToggle: React.FC = () => {
  const [theme, setTheme] = useState<Theme>(currentTheme)
  const next: Theme = theme === 'dark' ? 'light' : 'dark'
  return (
    <button
      type="button"
      className="header-icon-btn"
      onClick={() => {
        applyTheme(next)
        setTheme(next)
      }}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      id="theme-toggle-btn"
    >
      {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
    </button>
  )
}

/** Up to two initials, e.g. "Akash Saha" -> "AS" */
const initials = (name: string) => {
  const parts = name.trim().split(/\s+/)
  const first = parts[0]?.charAt(0) ?? ''
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : ''
  return (first + last).toUpperCase()
}

/** The signed-in user: a compact button that opens a card with their details and "Log out". */
const AccountMenu: React.FC<{ user: User; onLogout: () => void }> = ({ user, onLogout }) => {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  // Close on a click outside or on Escape
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className={`account ${open ? 'open' : ''}`} ref={rootRef}>
      <button
        type="button"
        ref={buttonRef}
        className="account-btn"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls="account-menu"
        onClick={() => setOpen((o) => !o)}
        id="account-btn"
      >
        <span className="account-avatar" aria-hidden="true">
          {initials(user.name)}
        </span>
        <span className="account-name">{user.name}</span>
        <span className="account-chevron">
          <ChevronIcon />
        </span>
      </button>

      {open && (
        <div className="account-menu" id="account-menu">
          <div className="account-menu-head">
            <span className="account-avatar large" aria-hidden="true">
              {initials(user.name)}
            </span>
            <div className="account-menu-id">
              <span className="account-menu-name">{user.name}</span>
              <span className="account-menu-label">Signed in</span>
            </div>
          </div>

          <ul className="account-menu-details">
            <li>
              <MailIcon />
              <span title={user.email}>{user.email}</span>
            </li>
            {user.phone && (
              <li>
                <PhoneIcon />
                <span>{user.phone}</span>
              </li>
            )}
          </ul>

          <button
            type="button"
            className="account-logout"
            onClick={() => {
              setOpen(false)
              onLogout()
            }}
            id="logout-btn"
          >
            <LogoutIcon />
            Log out
          </button>
        </div>
      )}
    </div>
  )
}

export const Header: React.FC<HeaderProps> = ({ today, title, menuOpen, onToggleMenu, onLogout }) => {
  const { user, openAuth } = useAuth()

  return (
    <header className="app-header" role="banner">
      {/* ── Left: Title block ── */}
      <div className="header-brand">
        <button
          type="button"
          className="header-menu-btn"
          onClick={onToggleMenu}
          aria-label={menuOpen ? 'Collapse the tools menu to icons' : 'Expand the tools menu'}
          aria-expanded={menuOpen}
          aria-controls="tools-sidebar"
          title={menuOpen ? 'Collapse menu' : 'Expand menu'}
          id="menu-toggle-btn"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <line x1="4" y1="7" x2="20" y2="7" />
            <line x1="4" y1="12" x2="20" y2="12" />
            <line x1="4" y1="17" x2="20" y2="17" />
          </svg>
        </button>
        <div className="header-logo">
          <img src="/oxbow_intellect_logo.jpeg" alt="Oxbow Intellect" />
        </div>
        <div className="header-title-block">
          <span className="header-breadcrumb">ADMIN · DOCUMENTS</span>
          <h1 className="header-title">{title}</h1>
        </div>
      </div>

      {/* ── Right: date, theme switch, then the account ── */}
      <div className="header-right">
        <div className="header-date-badge" aria-label={`Today is ${today}`}>
          <CalendarIcon />
          <div className="header-date-text">
            <span className="header-date-label">TODAY</span>
            <span className="header-date-value">{today}</span>
          </div>
        </div>

        <ThemeToggle />

        <span className="header-divider" aria-hidden="true" />

        {user ? (
          <AccountMenu user={user} onLogout={onLogout} />
        ) : (
          <button type="button" className="header-auth-btn" onClick={() => openAuth('login')} id="login-btn">
            <UserIcon />
            <span className="auth-label-long">Log in / Register</span>
            <span className="auth-label-short">Log in</span>
          </button>
        )}
      </div>
    </header>
  )
}
