import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { PdfUploader } from '../components/PdfUploader'
import { SignaturePad } from '../components/SignaturePad'
import { GenerateCard } from '../components/GenerateCard'
import { PdfPreview, type AdjustState } from '../components/PdfPreview'
import { apiErrorMessage, previewPdfPage, signPdf } from '../api'
import type { PagePositions } from '../types'
import type { ToolPageProps } from '../usePdfResult'

export const SignPdfPage: React.FC<ToolPageProps> = ({ backendOnline, notify: addToast }) => {
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [signatureBlob, setSignatureBlob] = useState<Blob | null>(null)

  // Preview state
  const [previewImage, setPreviewImage] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [currentPage, setCurrentPage] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [previewMode, setPreviewMode] = useState<'original' | 'signed'>('original')
  const [previewSize, setPreviewSize] = useState<{ w: number; h: number } | null>(null) // page size, points
  // Render resolution follows the zoom level so zoomed-in text stays sharp
  const previewDpi = useRef(150)

  // Signed result
  const [isGenerating, setIsGenerating] = useState(false)
  const [signedPdfBlob, setSignedPdfBlob] = useState<Blob | null>(null)
  const [signedPdfUrl, setSignedPdfUrl] = useState<string | null>(null)
  const [signedFileName, setSignedFileName] = useState('signed.pdf')

  // Custom signature positions (per page) and the page being edited
  const [positions, setPositions] = useState<PagePositions>({})
  const [adjust, setAdjust] = useState<AdjustState | null>(null)
  const [adjustBusy, setAdjustBusy] = useState(false)

  // Object URL of the current signature, for the drag preview
  const sigUrl = useMemo(() => (signatureBlob ? URL.createObjectURL(signatureBlob) : null), [signatureBlob])
  useEffect(() => () => {
    if (sigUrl) URL.revokeObjectURL(sigUrl)
  }, [sigUrl])

  // Fetch preview when PDF or page changes
  const fetchPreview = useCallback(
    async (file: File | Blob, page: number, isSignedPdf = false, quiet = false) => {
      if (!quiet) setPreviewLoading(true)
      try {
        const data = await previewPdfPage(file, page, previewDpi.current)
        setPreviewImage(data.image)
        setPreviewSize({ w: data.page_width, h: data.page_height })
        setTotalPages(data.total_pages)
        setCurrentPage(data.page)
        setPreviewMode(isSignedPdf ? 'signed' : 'original')
      } catch {
        addToast('Could not render PDF preview. Is the backend running?', 'error')
      } finally {
        setPreviewLoading(false)
      }
    },
    [addToast],
  )

  // When a new PDF is selected, preview page 0
  const handlePdfSelected = (file: File) => {
    setPdfFile(file)
    setSignedPdfBlob(null)
    setSignedPdfUrl(null)
    setPositions({})
    setAdjust(null)
    setCurrentPage(0)
    fetchPreview(file, 0, false)
  }

  // Page nav
  const handlePageChange = (delta: number) => {
    const newPage = currentPage + delta
    if (newPage < 0 || newPage >= totalPages) return
    const sourceFile = previewMode === 'signed' && signedPdfBlob ? signedPdfBlob : pdfFile
    if (sourceFile) fetchPreview(sourceFile, newPage, previewMode === 'signed')
  }

  // Swap in a newly signed PDF (frees the previous download URL)
  const showSignedPdf = (blob: Blob) => {
    setSignedPdfUrl((old) => {
      if (old) URL.revokeObjectURL(old)
      return URL.createObjectURL(blob)
    })
    setSignedPdfBlob(blob)
  }

  // Generate signed PDF
  const handleGenerate = async () => {
    if (!pdfFile || !signatureBlob) return
    setIsGenerating(true)
    setAdjust(null)
    try {
      const blob = await signPdf(pdfFile, signatureBlob, positions)
      showSignedPdf(blob)
      const safeName = pdfFile.name.replace('.pdf', '') + '_signed.pdf'
      setSignedFileName(safeName)
      addToast('PDF signed successfully! 🎉', 'success')
      // Show signed preview
      fetchPreview(blob, 0, true)
    } catch (err) {
      addToast(await apiErrorMessage(err, 'Failed to sign PDF. Check the backend logs.'), 'error')
    } finally {
      setIsGenerating(false)
    }
  }

  // ── Move the signature on the current page ──
  const handleStartAdjust = async () => {
    if (!pdfFile) return
    setPreviewLoading(true)
    try {
      // Render the ORIGINAL page, so only the draggable signature is visible
      const preview = await previewPdfPage(pdfFile, currentPage, previewDpi.current)
      const saved = positions[currentPage]
      setAdjust({
        preview,
        box: saved ?? {
          x: preview.default_x,
          y: preview.default_y,
          w: preview.sig_width,
          h: preview.sig_height,
        },
      })
    } catch {
      addToast('Could not load this page for editing.', 'error')
    } finally {
      setPreviewLoading(false)
    }
  }

  const resignWith = async (next: PagePositions, message: string) => {
    if (!pdfFile || !signatureBlob) return
    setAdjustBusy(true)
    try {
      const blob = await signPdf(pdfFile, signatureBlob, next)
      setPositions(next)
      showSignedPdf(blob)
      setAdjust(null)
      await fetchPreview(blob, currentPage, true)
      addToast(message, 'success')
    } catch (err) {
      addToast(await apiErrorMessage(err, 'Could not update the signature position.'), 'error')
    } finally {
      setAdjustBusy(false)
    }
  }

  const handleAdjustSave = () => {
    if (!adjust) return
    resignWith(
      { ...positions, [currentPage]: adjust.box },
      `Signature updated on page ${currentPage + 1}.`,
    )
  }

  const handleAdjustReset = () => {
    const next = { ...positions }
    delete next[currentPage]
    resignWith(next, `Page ${currentPage + 1} is back to the default position.`)
  }

  // Re-render the page at a sharper resolution when zooming in past a threshold
  const handleZoomChange = async (zoom: number) => {
    const dpi = zoom <= 1 ? 150 : zoom <= 2 ? 225 : 300
    if (dpi === previewDpi.current) return
    previewDpi.current = dpi
    const source = previewMode === 'signed' && signedPdfBlob ? signedPdfBlob : pdfFile
    if (source) fetchPreview(source, currentPage, previewMode === 'signed', true)
    if (adjust && pdfFile) {
      try {
        const { image } = await previewPdfPage(pdfFile, currentPage, dpi)
        setAdjust((a) => (a ? { ...a, preview: { ...a.preview, image } } : a))
      } catch {
        /* keep the lower-resolution image */
      }
    }
  }

  const canGenerate = !!pdfFile && !!signatureBlob && backendOnline === true

  return (
    <>
        {/* TOP ROW — 3 cards side by side */}
        <div className="top-cards-row">
          <PdfUploader onFileSelected={handlePdfSelected} pdfFile={pdfFile} />
          <SignaturePad onSignatureReady={setSignatureBlob} onNotify={addToast} />
          <GenerateCard
            canGenerate={canGenerate}
            isGenerating={isGenerating}
            signedPdfUrl={signedPdfUrl}
            signedFileName={signedFileName}
            onGenerate={handleGenerate}
            hasPdf={!!pdfFile}
            hasSignature={!!signatureBlob}
            backendOnline={backendOnline}
          />
        </div>

        {/* PREVIEW ROW — full width */}
        <div className="preview-row">
          <PdfPreview
            previewImage={previewImage}
            pageSize={previewSize}
            onZoomChange={handleZoomChange}
            isLoading={previewLoading}
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={handlePageChange}
            mode={previewMode}
            signedPdfUrl={signedPdfUrl}
            canAdjust={previewMode === 'signed' && !!signedPdfBlob && !!signatureBlob && !!pdfFile}
            adjust={adjust}
            adjustBusy={adjustBusy}
            sigUrl={sigUrl}
            pageHasCustomPosition={currentPage in positions}
            customPageCount={Object.keys(positions).length}
            onStartAdjust={handleStartAdjust}
            onAdjustChange={(box) => setAdjust((a) => (a ? { ...a, box } : a))}
            onAdjustSave={handleAdjustSave}
            onAdjustReset={handleAdjustReset}
            onAdjustCancel={() => setAdjust(null)}
          />
        </div>
    </>
  )
}
