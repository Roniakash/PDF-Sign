import React from 'react'

interface ResultPanelProps {
  title: string
  detail: React.ReactNode
  url: string
  fileName: string
  downloadLabel: string
  openable?: boolean // false for files the browser can't display (Word, Excel, ...)
}

const DownloadIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
)

/** "Your file is ready" block with download and open-in-new-tab. */
export const ResultPanel: React.FC<ResultPanelProps> = ({ title, detail, url, fileName, downloadLabel, openable = true }) => {
  return (
    <div className="tool-result" role="status">
      <h3>{title}</h3>
      <p>{detail}</p>
      <a href={url} download={fileName} className="btn btn-success btn-full" style={{ textDecoration: 'none' }}>
        <DownloadIcon />
        {downloadLabel}
      </a>
      {openable && (
        <a href={url} target="_blank" rel="noreferrer" className="tool-result-open">
          Open in a new tab
        </a>
      )}
    </div>
  )
}
