import type { IncomingMessage } from 'node:http'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.DUOSTUDY_API_TARGET || 'http://127.0.0.1:8000'
  const proxy = {
    '/api': {
      target,
      bypass(request: IncomingMessage) {
        if (request.headers.authorization !== undefined) return false
      },
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/api/, ''),
      proxyTimeout: 10_000,
    },
  }
  return {
    plugins: [react()],
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy },
  }
})
