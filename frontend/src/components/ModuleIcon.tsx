import React from 'react'
import type { ModuleDef } from '../modules'

const paths: Record<ModuleDef['icon'] | 'home', React.ReactNode> = {
  home: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  sign: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
    </>
  ),
  merge: (
    <>
      <rect x="3" y="3" width="8" height="10" rx="1.5" />
      <rect x="13" y="3" width="8" height="10" rx="1.5" />
      <path d="M7 13v3a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-3" />
      <path d="M12 18v3" />
    </>
  ),
  reorder: (
    <>
      <rect x="3" y="9" width="7" height="11" rx="1.5" />
      <rect x="14" y="9" width="7" height="11" rx="1.5" />
      <path d="M6.5 5.5h11" />
      <polyline points="15 3 17.5 5.5 15 8" />
    </>
  ),
  compress: (
    <>
      <polyline points="4 14 10 14 10 20" />
      <polyline points="20 10 14 10 14 4" />
      <line x1="14" y1="10" x2="21" y2="3" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </>
  ),
  convert: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <polyline points="9 15 12 18 15 15" />
      <line x1="12" y1="11" x2="12" y2="18" />
    </>
  ),
  export: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <polyline points="9 14 12 11 15 14" />
      <line x1="12" y1="11" x2="12" y2="18" />
    </>
  ),
}

interface ModuleIconProps {
  name: ModuleDef['icon'] | 'home'
  size?: number
}

export const ModuleIcon: React.FC<ModuleIconProps> = ({ name, size = 18 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {paths[name]}
  </svg>
)
