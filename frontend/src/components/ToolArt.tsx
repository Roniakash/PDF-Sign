import React from 'react'
import type { ModuleDef } from '../modules'

/** Colours for one tool's home card: the panel tint and the illustration's accent. */
export interface ToolTone {
  tint: string
  accent: string
}

export const TOOL_TONES: Record<ModuleDef['icon'], ToolTone> = {
  sign: { tint: '#ECE9FF', accent: '#6C63FF' }, // violet
  merge: { tint: '#DCEBFB', accent: '#2F7FD0' }, // blue
  reorder: { tint: '#D5F1F4', accent: '#12849A' }, // teal
  compress: { tint: '#D9F2E6', accent: '#1F9D6B' }, // green
  convert: { tint: '#FDE6D8', accent: '#E2672A' }, // orange
  export: { tint: '#FBDDE8', accent: '#D6336C' }, // rose
}

const LINE = 'rgba(30, 40, 90, 0.10)' // sheet outline
const SOFT = 'rgba(30, 40, 90, 0.08)' // text lines
const INK = '#2a2f5b'

/** A sheet of paper with a few text lines. */
const Sheet = ({ x, y, w, h, lines = 4, children }: { x: number; y: number; w: number; h: number; lines?: number; children?: React.ReactNode }) => (
  <g>
    <rect x={x} y={y} width={w} height={h} rx="8" fill="#ffffff" stroke={LINE} strokeWidth="1.5" />
    {Array.from({ length: lines }, (_, i) => (
      <rect key={i} x={x + 12} y={y + 16 + i * 13} width={(w - 24) * (i % 3 === 2 ? 0.6 : 1)} height="5" rx="2.5" fill={SOFT} />
    ))}
    {children}
  </g>
)

/** Arrow pointing right, between "before" and "after". */
const Arrow = ({ x, y, color }: { x: number; y: number; color: string }) => (
  <g fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d={`M${x} ${y}h24`} />
    <path d={`M${x + 16} ${y - 9}l10 9-10 9`} />
  </g>
)

const art: Record<ModuleDef['icon'], (c: string) => React.ReactNode> = {
  // A page with a handwritten signature and a round stamp
  sign: (c) => (
    <>
      <Sheet x={78} y={22} w={124} h={150} lines={5} />
      <path
        d="M96 128c8-16 16-22 20-16s-10 22-4 22 12-22 20-22 2 16 8 16 8-8 16-8"
        fill="none"
        stroke={INK}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="176" cy="126" r="19" fill="none" stroke={c} strokeWidth="2.5" />
      <circle cx="176" cy="126" r="12" fill="none" stroke={c} strokeWidth="1.5" strokeDasharray="3 3" />
      <rect x="168" y="123" width="16" height="6" rx="3" fill={c} opacity="0.6" />
    </>
  ),
  // Two pages flowing into one
  merge: (c) => (
    <>
      <Sheet x={30} y={30} w={70} h={92} lines={4} />
      <Sheet x={54} y={52} w={70} h={92} lines={4} />
      <Arrow x={134} y={98} color={c} />
      <Sheet x={174} y={26} w={80} h={130} lines={7}>
        <rect x={174} y={26} width="80" height="12" rx="6" fill={c} />
      </Sheet>
    </>
  ),
  // Three pages, the middle one lifted out to be moved
  reorder: (c) => (
    <>
      <Sheet x={24} y={58} w={70} h={92} lines={4} />
      <rect x="105" y="58" width="70" height="92" rx="8" fill="none" stroke={c} strokeWidth="2" strokeDasharray="6 5" opacity="0.6" />
      <Sheet x={186} y={58} w={70} h={92} lines={4} />
      <g transform="rotate(6 152 84)">
        <Sheet x={118} y={34} w={70} h={92} lines={4}>
          <rect x="118" y="34" width="70" height="12" rx="6" fill={c} />
        </Sheet>
      </g>
      <Arrow x={206} y={34} color={c} />
    </>
  ),
  // A big page shrinking to a small one, with size bars
  compress: (c) => (
    <>
      <Sheet x={36} y={22} w={104} h={136} lines={7} />
      <Arrow x={150} y={90} color={c} />
      <Sheet x={186} y={62} w={58} h={76} lines={3}>
        <rect x={186} y={62} width="58" height="10" rx="5" fill={c} />
      </Sheet>
    </>
  ),
  // A picture and a document becoming a PDF
  convert: (c) => (
    <>
      <g>
        <rect x="30" y="26" width="84" height="62" rx="8" fill="#ffffff" stroke={LINE} strokeWidth="1.5" />
        <circle cx="52" cy="46" r="7" fill={c} opacity="0.55" />
        <path d="M38 80l22-22 14 12 12-10 20 20z" fill={c} opacity="0.3" />
      </g>
      <Sheet x={46} y={98} w={84} h={62} lines={3} />
      <Arrow x={140} y={94} color={c} />
      <Sheet x={176} y={24} w={80} h={134} lines={5}>
        <rect x="188" y="122" width="38" height="20" rx="5" fill={c} />
        <text x="207" y="136" textAnchor="middle" fontFamily="system-ui, sans-serif" fontSize="11" fontWeight="700" fill="#ffffff">
          PDF
        </text>
      </Sheet>
    </>
  ),
  // A PDF becoming a Word document, a spreadsheet and a picture
  export: (c) => (
    <>
      <Sheet x={30} y={24} w={84} h={134} lines={5}>
        <rect x="42" y="122" width="38" height="20" rx="5" fill={c} />
        <text x="61" y="136" textAnchor="middle" fontFamily="system-ui, sans-serif" fontSize="11" fontWeight="700" fill="#ffffff">
          PDF
        </text>
      </Sheet>
      <Arrow x={124} y={92} color={c} />
      <g>
        <rect x="164" y="24" width="88" height="40" rx="8" fill="#ffffff" stroke={LINE} strokeWidth="1.5" />
        <rect x="174" y="34" width="20" height="20" rx="5" fill="#2B6CD4" />
        <rect x="202" y="38" width="40" height="5" rx="2.5" fill={SOFT} />
        <rect x="202" y="48" width="26" height="5" rx="2.5" fill={SOFT} />
      </g>
      <g>
        <rect x="164" y="72" width="88" height="40" rx="8" fill="#ffffff" stroke={LINE} strokeWidth="1.5" />
        <rect x="174" y="82" width="20" height="20" rx="5" fill="#1E8E4E" />
        <rect x="202" y="86" width="40" height="5" rx="2.5" fill={SOFT} />
        <rect x="202" y="96" width="26" height="5" rx="2.5" fill={SOFT} />
      </g>
      <g>
        <rect x="164" y="120" width="88" height="40" rx="8" fill="#ffffff" stroke={LINE} strokeWidth="1.5" />
        <rect x="174" y="130" width="20" height="20" rx="5" fill="#E0A100" />
        <rect x="202" y="134" width="40" height="5" rx="2.5" fill={SOFT} />
        <rect x="202" y="144" width="26" height="5" rx="2.5" fill={SOFT} />
      </g>
    </>
  ),
}

/** Illustration for a tool's home page card. Decorative only. */
export const ToolArt: React.FC<{ name: ModuleDef['icon'] }> = ({ name }) => (
  <svg viewBox="0 0 280 180" role="presentation" aria-hidden="true" focusable="false">
    {art[name](TOOL_TONES[name].accent)}
  </svg>
)
