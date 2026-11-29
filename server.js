// Production server (Docker / npm start): serves the built app and the API.
// Starts fine with no keys – the app then shows "AI key not set" and uses offline understanding.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleApi } from './api/_node.js'
import { aiProvider } from './api/_brain.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// Load .env if present (simple KEY=value lines)
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
} catch { /* no .env file */ }

const DIST = path.join(__dirname, 'dist')
const PORT = process.env.PORT || 3000
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }

http.createServer((req, res) => {
  if (handleApi(req, res)) return
  const url = new URL(req.url, 'http://x')
  let file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)))
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
  res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream')
  fs.createReadStream(file).pipe(res)
}).listen(PORT, () => {
  console.log(`Pesum Kanakku running on http://localhost:${PORT}`)
  const p = aiProvider()
  console.log(p ? `AI brain: ON (${p})` : 'AI key not set: using built-in offline understanding. Add GEMINI_API_KEY to .env to turn on AI.')
})
