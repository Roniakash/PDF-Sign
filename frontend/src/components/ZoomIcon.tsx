/** Magnifying glass with a plus or minus. */
export const ZoomIcon = ({ sign }: { sign: '+' | '-' }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d={`M21 21l-4.35-4.35M8 11h6${sign === '+' ? 'M11 8v6' : ''}`} />
  </svg>
)
