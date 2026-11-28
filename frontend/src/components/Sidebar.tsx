import React, { useState } from 'react'
import { HOME_PATH, MODULES, type ModuleDef } from '../modules'
import { navClick } from '../router'
import { ModuleIcon } from './ModuleIcon'

interface SidebarProps {
  activePath: string
  open: boolean
}

interface Item {
  path: string
  label: string
  description: string
  icon: ModuleDef['icon'] | 'home'
}

const HOME_ITEM: Item = { path: HOME_PATH, label: 'All tools', description: 'See every tool', icon: 'home' }

export const Sidebar: React.FC<SidebarProps> = ({ activePath, open }) => {
  // Tooltip for the collapsed (icons only) menu. It is positioned with fixed
  // coordinates because the sidebar clips anything drawn outside it.
  const [tip, setTip] = useState<{ label: string; top: number; left: number } | null>(null)

  const showTip = (label: string) => (e: React.SyntheticEvent<HTMLElement>) => {
    if (open) return
    const r = e.currentTarget.getBoundingClientRect()
    setTip({ label, top: r.top + r.height / 2, left: r.right + 12 })
  }
  const hideTip = () => setTip(null)

  const renderItem = (item: Item) => {
    const active = item.path === activePath
    return (
      <li key={item.path}>
        <a
          href={item.path}
          className={`sidebar-link ${active ? 'active' : ''}`}
          aria-current={active ? 'page' : undefined}
          aria-label={item.label}
          // expanded: the browser tooltip gives the longer description; collapsed: our own tooltip names the tool
          title={open ? item.description : undefined}
          onClick={(e) => {
            hideTip()
            navClick(item.path)(e)
          }}
          onMouseEnter={showTip(item.label)}
          onMouseLeave={hideTip}
          onFocus={showTip(item.label)}
          onBlur={hideTip}
        >
          <span className="sidebar-icon">
            <ModuleIcon name={item.icon} />
          </span>
          <span className="sidebar-label">{item.label}</span>
        </a>
      </li>
    )
  }

  return (
    <nav
      className={`sidebar ${open ? '' : 'collapsed'}`}
      aria-label="PDF tools"
      id="tools-sidebar"
      onScroll={hideTip}
    >
      <ul className="sidebar-list">{renderItem(HOME_ITEM)}</ul>

      <p className="sidebar-heading">Tools</p>
      <ul className="sidebar-list">{MODULES.map(renderItem)}</ul>

      {tip && !open && (
        <span className="sidebar-tip" role="tooltip" style={{ top: tip.top, left: tip.left }}>
          {tip.label}
        </span>
      )}
    </nav>
  )
}
