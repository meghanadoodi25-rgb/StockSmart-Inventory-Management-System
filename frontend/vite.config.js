import {defineConfig, loadEnv} from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig(({command, mode}) => {
  const api = loadEnv(mode, import.meta.dirname, 'VITE_API_URL').VITE_API_URL?.trim() || '/api'
  if (command === 'build' && api !== '/api') {
    let url
    try { url = new URL(api) } catch { /* report only the variable name */ }
    if (!url || url.protocol !== 'https:' || url.username || url.password ||
        url.pathname !== '/api' || url.search || url.hash) {
      throw new Error('VITE_API_URL must be /api or an HTTPS URL ending in /api')
    }
  }
  return {
    plugins: [react(), tailwind()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': 'http://127.0.0.1:5000' }
    }
  }
})
