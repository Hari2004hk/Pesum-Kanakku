// Voice in (speech-to-text) and voice out (text-to-speech), using the
// browser's built-in Web Speech API. Works best in Google Chrome.

export function speechSupported() {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition)
}

// Starts listening. Calls onResult(finalText), onInterim(text), onEnd().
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
  rec.onend = () => { if (finalText.trim()) onResult?.(finalText.trim()); onEnd?.(finalText.trim()) }
  rec.start()
  return rec
}

let tamilVoice = null
function pickVoice() {
  const voices = window.speechSynthesis?.getVoices() || []
  tamilVoice = voices.find(v => v.lang === 'ta-IN') || voices.find(v => v.lang?.startsWith('ta')) || null
}
if (typeof window !== 'undefined' && window.speechSynthesis) {
  pickVoice()
  window.speechSynthesis.onvoiceschanged = pickVoice
}

export function hasTamilVoice() { pickVoice(); return !!tamilVoice }

export function speak(text, { onEnd } = {}) {
  if (!window.speechSynthesis || !text) { onEnd?.(); return }
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'ta-IN'
  if (tamilVoice) u.voice = tamilVoice
  u.rate = 0.95
  u.onend = () => onEnd?.()
  window.speechSynthesis.speak(u)
}
