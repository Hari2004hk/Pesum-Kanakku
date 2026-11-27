// Production server: serves the built app (dist/) and the optional AI endpoint.
// Works with no API key — the app then uses its built-in offline rules.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import handler from './api/parse.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(__dirname, 'dist')
const PORT = process.env.PORT || 3000
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' }

function wrapRes(res) {
  res.status = (c) => { res.statusCode = c; return res }
  res.json = (obj) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)) }
  return res
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/api/status') {
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify({ ai: !!process.env.ANTHROPIC_API_KEY }))
  }
  if (url.pathname === '/api/parse') {
    let body = ''
    req.on('data', c => { body += c; if (body.length > 10000) req.destroy() })
    req.on('end', () => {
      try { req.body = body ? JSON.parse(body) : {} } catch { req.body = {} }
      handler(req, wrapRes(res))
    })
    return
  }
  let file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)))
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
  res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream')
  fs.createReadStream(file).pipe(res)
}).listen(PORT, () => {
  console.log(`Pesum Kanakku running on http://localhost:${PORT}`)
  console.log(process.env.ANTHROPIC_API_KEY ? 'AI understanding: ON' : 'AI key not set: using built-in offline understanding')
})
