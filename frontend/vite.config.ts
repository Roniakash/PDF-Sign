import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // No API proxy: the app calls the backend by full URL in dev (see src/api.ts),
    // and a proxy for "/sign-pdf" would hijack that page's address.
  },
})
