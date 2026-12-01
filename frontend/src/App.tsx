import { useState, useEffect, useCallback, useMemo } from 'react'
import { Header } from './components/Header'
import { Sidebar } from './components/Sidebar'
import { ToastContainer } from './components/ToastContainer'
import { AuthModal } from './components/AuthModal'
import { SignPdfPage } from './pages/SignPdfPage'
import { MergePdfsPage } from './pages/MergePdfsPage'
import { ReorderPagesPage } from './pages/ReorderPagesPage'
import { CompressPdfPage } from './pages/CompressPdfPage'
import { ConvertToPdfPage } from './pages/ConvertToPdfPage'
import { ConvertFromPdfPage } from './pages/ConvertFromPdfPage'
import { HomePage } from './pages/HomePage'
import { healthCheck, logoutUser, restoreUser } from './api'
import { AuthContext, type AuthMode } from './auth'
import { HOME_PATH, HOME_TITLE, MODULES } from './modules'
import { navClick, navigate, usePath } from './router'
import type { Toast, User } from './types'
import type { ToolPageProps } from './usePdfResult'

function formatDate(d: Date): string {
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

// Page component for each module path
const PAGES: Record<string, React.FC<ToolPageProps>> = {
  '/sign-pdf': SignPdfPage,
  '/merge-pdfs': MergePdfsPage,
  '/reorder-pdf-pages': ReorderPagesPage,
  '/compress-pdf-size': CompressPdfPage,
  '/convert-to-pdf': ConvertToPdfPage,
  '/convert-from-pdf': ConvertFromPdfPage,
}

let toastId = 0

export default function App() {
  const path = usePath()
  // The open tool, or null on the home page ("/")
  const active = MODULES.find((m) => m.path === path) ?? null
  const title = active ? active.title : HOME_TITLE

  // Unknown address -> home
  useEffect(() => {
    if (!active && path !== HOME_PATH) navigate(HOME_PATH, true)
  }, [active, path])

  useEffect(() => {
    document.title = active ? `${title} · PDFMitro` : 'PDFMitro'
  }, [active, title])

  // Tools menu: shown on the home page, closed when a tool is open.
  // The header button overrides that for the page you are on.
  const [menuOverride, setMenuOverride] = useState<{ path: string; open: boolean } | null>(null)
  const menuOpen = menuOverride && menuOverride.path === path ? menuOverride.open : !active

  // Backend status
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null)

  // Toasts
  const [toasts, setToasts] = useState<Toast[]>([])

  const addToast = useCallback((message: string, type: Toast['type'] = 'info') => {
    const id = String(++toastId)
    setToasts((prev) => [...prev, { id, message, type }])
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000)
  }, [])

  const removeToast = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id))

  // Check backend health on mount
  useEffect(() => {
    healthCheck().then((ok) => {
      setBackendOnline(ok)
      if (!ok) addToast('Backend is offline. Start the Python server first.', 'error')
    })
  }, [addToast])

  // Account: guests can use every tool; logging in adds saved signatures
  const [user, setUser] = useState<User | null>(null)
  const [authMode, setAuthMode] = useState<AuthMode | null>(null) // open dialog, if any

  // Stay logged in across page reloads
  useEffect(() => {
    restoreUser().then(setUser)
  }, [])

  const openAuth = useCallback((mode: AuthMode = 'login') => setAuthMode(mode), [])
  const auth = useMemo(() => ({ user, openAuth }), [user, openAuth])

  const handleLogout = () => {
    logoutUser()
    setUser(null)
    addToast('You are logged out.', 'info')
  }

  return (
    <AuthContext.Provider value={auth}>
      <Header
        today={formatDate(new Date())}
        title={title}
        menuOpen={menuOpen}
        onToggleMenu={() => setMenuOverride({ path, open: !menuOpen })}
        onLogout={handleLogout}
      />

      {/* Backend offline banner */}
      {backendOnline === false && (
        <div className="offline-banner" role="alert">
          ⚠️ Backend is offline — run <code>uvicorn main:app --reload</code> in the{' '}
          <code>backend/</code> folder.
        </div>
      )}

      <div className="app-shell">
        <Sidebar activePath={active ? active.path : HOME_PATH} open={menuOpen} />

        <div className="app-content">
          <main className="app-main" role="main">
            {!active && (
              <div className="tool-page narrow home">
                <HomePage />
              </div>
            )}

            {/* Every tool stays mounted, so files you added are still there when you come back */}
            {MODULES.map((m) => {
              const Page = PAGES[m.path]
              return (
                <div key={m.path} className={`tool-page ${m.wide ? '' : 'narrow'}`} hidden={m.path !== active?.path}>
                  <div className="page-intro">
                    <a href={HOME_PATH} className="back-link" onClick={navClick(HOME_PATH)}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="19" y1="12" x2="5" y2="12" />
                        <polyline points="12 19 5 12 12 5" />
                      </svg>
                      All tools
                    </a>
                    <p>{m.summary}</p>
                  </div>
                  <Page backendOnline={backendOnline} notify={addToast} />
                </div>
              )
            })}
          </main>

          <footer className="app-footer">
            <span>PDFMitro · Powered by</span>
            <img src="/oxbow_intellect_logo.jpeg" alt="Oxbow Intellect" className="app-footer-logo" />
          </footer>
        </div>
      </div>

      {authMode && (
        <AuthModal
          initialMode={authMode}
          onClose={() => setAuthMode(null)}
          onAuthenticated={(u, mode) => {
            setUser(u)
            setAuthMode(null)
            addToast(mode === 'register' ? `Account created. Welcome, ${u.name}!` : `Welcome back, ${u.name}!`, 'success')
          }}
        />
      )}

      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </AuthContext.Provider>
  )
}
