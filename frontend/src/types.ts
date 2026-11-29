// Shared TypeScript types for PDF Signer

/** A signature saved in the logged-in user's account */
export interface SavedSignature {
  name: string
  filename: string
}

/** A registered user */
export interface User {
  id: string
  name: string
  email: string
  phone: string
}

/** Signature box in points on the displayed page (x, y = top-left corner) */
export interface SigPosition {
  x: number
  y: number
  w: number
  h: number
}

/** Custom signature positions by zero-based page index */
export type PagePositions = Record<number, SigPosition>

/** Result of rendering one page for preview */
export interface PagePreview {
  image: string
  page: number
  total_pages: number
  page_width: number
  page_height: number
  sig_width: number
  sig_height: number
  default_x: number
  default_y: number
}

export type ToastType = 'success' | 'error' | 'info'

export interface Toast {
  id: string
  message: string
  type: ToastType
}
