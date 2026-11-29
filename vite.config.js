import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { handleApi } from './api/_node.js'

// In development (npm run dev) the same /api routes run inside Vite,
// reading keys from the .env file (never sent to the browser).
function apiInDev() {
  return {
    name: 'pesum-kanakku-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => { if (!handleApi(req, res)) next() })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const k of ['GEMINI_API_KEY', 'GEMINI_MODEL', 'ANTHROPIC_API_KEY', 'CLAUDE_MODEL']) {
    if (env[k] && !process.env[k]) process.env[k] = env[k]
  }
  return { plugins: [react(), apiInDev()] }
})
