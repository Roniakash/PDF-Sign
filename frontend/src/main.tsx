import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './glass.css'
import App from './App.tsx'
import { applyTheme, currentTheme } from './theme'

// Set the remembered theme before the first paint, so the page never flashes the other one
applyTheme(currentTheme())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
