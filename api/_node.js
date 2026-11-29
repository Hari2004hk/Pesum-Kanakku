// Small helpers so the same API handlers run in Vite dev, server.js and Vercel.
import { chatHandler, statusHandler, ttsHandler } from './_brain.js'

export function wrapRes(res) {
  res.status = (c) => { res.statusCode = c; return res }
  res.json = (obj) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)) }
  return res
}

const ROUTES = { '/api/chat': chatHandler, '/api/status': statusHandler, '/api/tts': ttsHandler }

// Returns true if the request was an API call and was handled.
export function handleApi(req, res) {
  const path = new URL(req.url, 'http://x').pathname
  const handler = ROUTES[path]
  if (!handler) return false
  wrapRes(res)
  if (req.method === 'POST') {
    let body = ''
    req.on('data', c => { body += c; if (body.length > 200000) req.destroy() })
    req.on('end', () => {
      try { req.body = body ? JSON.parse(body) : {} } catch { req.body = {} }
      handler(req, res)
    })
  } else handler(req, res)
  return true
}
