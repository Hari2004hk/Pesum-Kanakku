// Voice in (speech-to-text) and voice out (text-to-speech).
// Voice in: the browser's Web Speech API (best in Google Chrome).
// Voice out: the device's own Tamil voice if it has one, otherwise a Tamil
// voice streamed from /api/tts (most Windows laptops have no Tamil voice).

export function speechSupported() {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition)
}

// Starts listening. Calls onResult(finalText), onInterim(text), onError(code), onEnd(finalText).
export function listen({ lang = 'ta-IN', onResult, onInterim, onError, onEnd }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!SR) { onError?.('not-supported'); return null }
  const rec = new SR()
  rec.lang = lang
  rec.interimResults = true
  rec.continuous = false // stops by itself after a short silence
  rec.maxAlternatives = 1
  let finalText = ''
  rec.onresult = (e) => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]
      if (r.isFinal) finalText += r[0].transcript
      else interim += r[0].transcript
    }
    onInterim?.(finalText + interim)
  }
  rec.onerror = (e) => onError?.(e.error)
  rec.onend = () => { const t = finalText.trim(); if (t) onResult?.(t); onEnd?.(t) }
  try { rec.start() } catch { onError?.('busy'); return null }
  return rec
}

// ---------- voice out ----------
const hasTamil = (t) => /[஀-௿]/.test(t)
export const langOf = (t) => (hasTamil(t) ? 'ta' : 'en')

function deviceVoice(lang) {
  const voices = window.speechSynthesis?.getVoices() || []
  return voices.find(v => v.lang?.toLowerCase().startsWith(lang === 'ta' ? 'ta' : 'en-in'))
    || (lang === 'en' ? voices.find(v => v.lang?.toLowerCase().startsWith('en')) : null)
    || null
}
if (typeof window !== 'undefined' && window.speechSynthesis) {
  window.speechSynthesis.getVoices()
  window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices()
}

// Split text into pieces of at most ~180 characters at sentence/word boundaries.
export function chunks(text, max = 180) {
  const parts = []
  for (const sentence of text.replace(/\s+/g, ' ').split(/(?<=[.!?।])\s+/)) {
    let s = sentence.trim()
    while (s.length > max) {
      let cut = s.lastIndexOf(' ', max)
      if (cut < 40) cut = max
      parts.push(s.slice(0, cut)); s = s.slice(cut).trim()
    }
    if (s) parts.push(s)
  }
  return parts
}

let current = null // { stop() }
export function stopSpeaking() {
  try { current?.stop() } catch { /* ignore */ }
  current = null
  try { window.speechSynthesis?.cancel() } catch { /* ignore */ }
}

function speakDevice(text, voice, lang, onEnd) {
  const u = new SpeechSynthesisUtterance(text)
  u.voice = voice
  u.lang = voice.lang || (lang === 'ta' ? 'ta-IN' : 'en-IN')
  u.rate = 0.95
  u.onend = () => onEnd?.()
  u.onerror = () => onEnd?.()
  window.speechSynthesis.speak(u)
  current = { stop: () => window.speechSynthesis.cancel() }
}

// Tamil voice: Chrome fetches it straight from Google first (works even when the
// local server has no internet route), then via our /api/tts, then the device voice.
const directTts = (lang, q) => `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(q)}`
const serverTts = (lang, q) => `/api/tts?tl=${lang}&q=${encodeURIComponent(q)}`
let ttsSource = 'direct' // remembers which source works

function speakServer(text, lang, onEnd) {
  const pieces = chunks(text)
  let i = 0, stopped = false, triedOther = false
  const audio = new Audio()
  current = { stop: () => { stopped = true; audio.pause() } }
  const giveUp = () => {
    stopped = true
    const v = deviceVoice(lang) || deviceVoice('en')
    if (v && window.speechSynthesis) speakDevice(text, v, lang, onEnd); else onEnd?.()
  }
  const load = () => { audio.src = (ttsSource === 'direct' ? directTts : serverTts)(lang, pieces[i]); audio.play().catch(fail) }
  const fail = () => {
    if (stopped) return
    if (!triedOther) { triedOther = true; ttsSource = ttsSource === 'direct' ? 'server' : 'direct'; return load() }
    giveUp()
  }
  const next = () => {
    if (stopped) return
    if (i >= pieces.length) { onEnd?.(); return }
    load()
  }
  audio.onended = () => { i++; triedOther = false; next() }
  audio.onerror = fail
  next()
}

// mode: 'auto' (device Tamil voice if available, else server), 'server', 'device'
export function speak(text, { onEnd, mode = 'auto' } = {}) {
  stopSpeaking()
  if (!text) { onEnd?.(); return }
  const lang = langOf(text)
  const v = deviceVoice(lang)
  if (mode === 'device' || (mode === 'auto' && v && (lang === 'en' || v.lang?.startsWith('ta')))) {
    if (v && window.speechSynthesis) return speakDevice(text, v, lang, onEnd)
  }
  speakServer(text, lang, onEnd)
}
