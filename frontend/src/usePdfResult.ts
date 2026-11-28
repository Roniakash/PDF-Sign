import { useCallback, useEffect, useRef, useState } from 'react'

export interface PdfResult {
  url: string // object URL for download / open
  size: number // bytes
  fileName: string
}

/** Holds a tool's output PDF and frees its object URL when it is replaced or the page goes away. */
export function usePdfResult() {
  const [result, setResult] = useState<PdfResult | null>(null)
  const urlRef = useRef<string | null>(null)

  const release = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
  }

  const show = useCallback((blob: Blob, fileName: string) => {
    release()
    const url = URL.createObjectURL(blob)
    urlRef.current = url
    setResult({ url, size: blob.size, fileName })
  }, [])

  const clear = useCallback(() => {
    release()
    setResult(null)
  }, [])

  useEffect(() => release, [])

  return { result, show, clear }
}

/** Props every tool page receives from the app shell. */
export interface ToolPageProps {
  backendOnline: boolean | null
  notify: (message: string, type?: 'success' | 'error' | 'info') => void
}
