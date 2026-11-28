import React from 'react'

interface HeaderProps {
  today: string
  title: string
  menuOpen: boolean
  onToggleMenu: () => void
}

const CalendarIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
    <line x1="16" y1="2" x2="16" y2="6" />
    <line x1="8" y1="2" x2="8" y2="6" />
    <line x1="3" y1="10" x2="21" y2="10" />
  </svg>
)

export const Header: React.FC<HeaderProps> = ({ today, title, menuOpen, onToggleMenu }) => {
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

      {/* ── Right: Date badge ── */}
      <div className="header-date-badge" aria-label={`Today is ${today}`}>
        <CalendarIcon />
        <div className="header-date-text">
          <span className="header-date-label">TODAY</span>
          <span className="header-date-value">{today}</span>
        </div>
      </div>
    </header>
  )
}
