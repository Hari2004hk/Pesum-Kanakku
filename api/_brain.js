import dns from 'node:dns'
import net from 'node:net'
// Many Indian home/mobile networks have no working IPv6: make Node try IPv4 first,
// otherwise calls to Google can hang until they time out ("operation was aborted").
try { dns.setDefaultResultOrder('ipv4first') } catch { /* older Node */ }
try { net.setDefaultAutoSelectFamily?.(true); net.setDefaultAutoSelectFamilyAttemptTimeout?.(500) } catch { /* older Node */ }

// The AI brain of Pesum Kanakku.
// Talks like a helpful Tamil shop assistant, answers any question, and turns
// shop work (credit, payments, stock, expiry) into actions the app performs.
// Works with a free Google Gemini key (GEMINI_API_KEY) or a Claude key (ANTHROPIC_API_KEY).
// Keys stay on the server – never in the browser.

export function aiProvider() {
  if (process.env.GEMINI_API_KEY) return 'gemini'
  if (process.env.ANTHROPIC_API_KEY) return 'claude'
  return null
}

function systemPrompt(state) {
  const shop = state?.shop || 'the shop'
  const customers = (state?.customers || [])
    .map(c => `- ${c.name}${c.nick ? ` (nickname: ${c.nick})` : ''}: owes ₹${c.balance}${c.balance > 0 ? `, last paid ${c.days} days ago` : ''}${c.phone ? ', has WhatsApp' : ''}`)
    .join('\n') || '(no customers yet)'
  const stock = (state?.stock || [])
    .map(s => `- ${s.product}${s.qty ? ` x${s.qty}` : ''}: expiry ${s.expiry} (${s.left < 0 ? 'EXPIRED' : s.left + ' days left'})`)
    .join('\n') || '(no stock tracked yet)'
  const recent = (state?.recent || []).map(t => `- ${t}`).join('\n') || '(none)'

  return `You are "Kanakku Thozhan" (கணக்கு தோழன்), the friendly voice assistant inside Pesum Kanakku, used by the owner of a small grocery shop (maligai kadai) named "${shop}" in Tamil Nadu.
Today is ${state?.today}. Your replies are SPOKEN ALOUD by text-to-speech, and the owner is busy serving customers.

HOW TO TALK
- Reply in the same language the owner used. Default: simple spoken Tamil in Tamil script, the way people actually talk in a shop (English words like credit, total, packet, expiry are fine).
- Keep it short: 1–3 short sentences. No markdown, no lists, no emojis, no bullet points. Say numbers as digits with "ரூபாய்".
- Be warm and respectful (use "அண்ணா"/"அக்கா" naturally only sometimes).
- You are also a general helper like ChatGPT: answer any question (business tips, prices, weather small-talk, recipes, how to use UPI, GST basics, festival stock ideas, health of the business...). Use the shop data below when it helps. If you truly don't know something current (like today's exact market price), say so briefly and give a useful tip.

SHOP DATA (always up to date)
Customers and credit balances:
${customers}
Stock with expiry dates:
${stock}
Recent entries:
${recent}

ACTIONS YOU CAN TAKE
When the owner asks you to record or change something, add actions. Types:
- {"type":"credit","customer":"<name>","amount":<number>,"item":"<items or empty>"}   customer took goods on credit (kadan)
- {"type":"payment","customer":"<name>","amount":<number>}   customer paid money back
- {"type":"add_customer","name":"<name>","nick":"<optional>","phone":"<optional 10 digits>"}
- {"type":"update_customer","customer":"<name>","nick":"<optional>","phone":"<optional>"}
- {"type":"add_stock","product":"<name>","qty":<number or null>,"expiry":"YYYY-MM-DD"}
- {"type":"stock_out","product":"<name>"}   stock finished or removed
- {"type":"remind","customer":"<name>"}   prepare a WhatsApp payment reminder
- {"type":"show","tab":"customers" | "stock" | "home"}   open that screen

SPEECH RECOGNITION
- The owner's words come from speech recognition and often contain small mistakes (wrong letters, split words, English words written in Tamil script). Work out what they most likely meant from context and the conversation so far, like a smart human assistant would.
- If the words make no sense at all (random words), do not guess: say "சரியா கேக்கல அண்ணா, இன்னொரு தடவை சொல்லுங்க".
- Remember the whole conversation. If you asked a question, the next message is usually the answer to it (for example "ஆமாம்", "ஆமா", "சரி", "ok", "yes", or just a number).

RULES FOR ACTIONS
- MONEY vs QUANTITY: a number followed by கிலோ/kilo/kg/லிட்டர்/packet/பாக்கெட்/piece is a QUANTITY, never money. Money is the number with ரூபாய்/rupees/rs/₹ or said as the bill amount. "₹200" and "200 ரூபாய்" both mean 200. If only a quantity is said and no money amount, ask "எவ்வளவு ரூபாய்?".
- Understand Tamil number words (நூறு=100, இருநூறு=200, ஐநூறு=500, ஆயிரம்=1000) and Tanglish (nooru, irunooru).
- Use the existing customer name spelling from SHOP DATA when it matches (முருகன் = Murugan). If two customers share a name, ask which one (use nicknames) and add no action yet.
- If the name is not in the list, it is a new customer: ask "<name> புது customer-ஆ?" first; after the owner says yes, send add_customer and the credit/payment together.
- If an amount is missing or unclear, ask for it – never guess money.
- For any credit or payment above 1000 rupees, first repeat it and ask "சரியா?"; only send the action after the owner confirms.
- Expiry: if only a day is said, use the next upcoming date with that day. "Best before N months" from a manufacturing date: calculate it.
- For questions (who hasn't paid, totals, what expires soon), answer from SHOP DATA with no action.
- When you send credit/payment actions, keep "reply" very short, e.g. "சரி" (the app speaks the exact saved balance itself).
- Never put your reasoning in "reply" – only the words to speak to the owner.

OUTPUT FORMAT
Return ONLY one JSON object, nothing else:
{"reply":"<what to say aloud>","actions":[ ... ]}`
}

// ---------- Gemini: find the best model this key can use (no guessing) ----------
let modelCache = null // { name, at }
async function pickGeminiModel() {
  if (process.env.GEMINI_MODEL) return process.env.GEMINI_MODEL
  if (modelCache && Date.now() - modelCache.at < 6 * 3600e3) return modelCache.name
  modelCache = null
  const r = await fetchT(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200`, { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY } }, 7000)
  if (!r.ok) throw new Error(`gemini key check failed ${r.status}: ${(await r.text()).slice(0, 200)}`)
  const j = await r.json()
  const names = (j.models || [])
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace('models/', ''))
    .filter(n => /^gemini-[\d.]+-flash/.test(n) && !/(lite|tts|image|live|audio|thinking|exp|8b)/.test(n))
  const ver = n => parseFloat((n.match(/^gemini-([\d.]+)/) || [])[1] || 0)
  // Speed matters more than size for a shopkeeper: prefer the fast 2.5 Flash (thinking can be switched off),
  // then Flash-Lite, then newer Flash models.
  const all = (j.models || []).map(m => m.name.replace('models/', ''))
  const prefer = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'].filter(n => all.includes(n))
  names.sort((a, b) => ver(b) - ver(a) || (a.includes('preview') - b.includes('preview')) || a.length - b.length)
  const list = [...new Set([...prefer, ...names])]
  const name = list[0] || 'gemini-2.5-flash'
  modelCache = { name, list, at: Date.now() }
  console.log(`[AI] using model ${name}`)
  return name
}

function fetchT(url, opts = {}, ms = 15000) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  return fetch(url, { ...opts, signal: ctrl.signal })
    .catch(e => { const c = e?.cause?.code || e?.cause?.message; if (c && e.name !== 'AbortError') throw new Error('network: ' + c); throw e })
    .finally(() => clearTimeout(t))
}

const REPLY_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    actions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          type: { type: 'STRING' }, customer: { type: 'STRING' }, amount: { type: 'NUMBER' }, item: { type: 'STRING' },
          name: { type: 'STRING' }, nick: { type: 'STRING' }, phone: { type: 'STRING' }, product: { type: 'STRING' },
          qty: { type: 'NUMBER' }, expiry: { type: 'STRING' }, tab: { type: 'STRING' },
        },
        required: ['type'],
      },
    },
  },
  required: ['reply', 'actions'],
}

async function geminiOnce(model, body) {
  const r = await fetchT(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify(body),
  }, 12000)
  if (!r.ok) return { status: r.status, error: (await r.text()).slice(0, 300) }
  const j = await r.json()
  const cand = j.candidates?.[0]
  const text = (cand?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('')
  return { status: 200, text, finish: cand?.finishReason }
}

// Remember which settings this model accepts, so only the very first call can be slower.
let goodVariant = {}
async function callGeminiModel(model, system, contents) {
  const fastThinking = /^gemini-2\./.test(model) ? { thinkingBudget: 0 } : { thinkingLevel: 'low' }
  const variants = [
    { key: 'fast+schema', thinking: fastThinking, schema: true },
    { key: 'schema', thinking: null, schema: true },
    { key: 'plain', thinking: null, schema: false },
  ]
  const gv = goodVariant[model]
  const order = gv ? [variants.find(v => v.key === gv), ...variants.filter(v => v.key !== gv)] : variants
  let lastErr = ''
  for (const v of order) {
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 1500,
        responseMimeType: 'application/json',
        ...(v.schema ? { responseSchema: REPLY_SCHEMA } : {}),
        ...(v.thinking ? { thinkingConfig: v.thinking } : {}),
      },
    }
    let out = await geminiOnce(model, body)
    if (out.status === 503 || out.status === 500) { // busy: one quick retry, then next model
      await new Promise(r => setTimeout(r, 600))
      out = await geminiOnce(model, body)
      if (out.status === 503 || out.status === 500) throw Object.assign(new Error(`${model} busy (${out.status})`), { next: true })
    }
    if (out.status === 400) { lastErr = `${model} (${v.key}): ${out.error}`; continue }
    if (out.status === 404) throw Object.assign(new Error(`model ${model} not found`), { next: true })
    if (out.status === 429) throw Object.assign(new Error('Gemini free limit reached for this minute – wait 30 seconds'), { next: true })
    if (out.status !== 200) throw new Error(`gemini ${out.status}: ${out.error}`)
    if (out.finish === 'MAX_TOKENS' && !/}\s*$/.test(out.text.trim())) { lastErr = 'reply cut off'; continue }
    goodVariant[model] = v.key
    return out.text
  }
  throw new Error('gemini: ' + lastErr)
}

async function callGemini(system, messages) {
  await pickGeminiModel()
  const list = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : (modelCache?.list?.length ? modelCache.list : ['gemini-2.5-flash'])
  const contents = messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] }))
  let lastErr
  for (const model of list.slice(0, 4)) {
    const t0 = Date.now()
    try {
      const text = await callGeminiModel(model, system, contents)
      console.log(`[AI] reply in ${Date.now() - t0} ms (${model})`)
      if (modelCache && modelCache.list[0] !== model) modelCache.list = [model, ...modelCache.list.filter(m => m !== model)] // remember the fast one
      return text
    } catch (e) {
      lastErr = e
      const slow = e?.name === 'AbortError' || /abort/i.test(String(e?.message))
      if (!(slow || e.next)) throw e
      console.log(`[AI] ${model} too slow/busy/unavailable, trying next model`)
    }
  }
  throw lastErr
}

async function callClaude(system, messages) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.CLAUDE_MODEL || 'claude-haiku-5-5',
      max_tokens: 1024,
      system,
      messages: messages.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text })),
    }),
  })
  if (!r.ok) throw new Error(`claude ${r.status} ${(await r.text()).slice(0, 200)}`)
  const j = await r.json()
  return j.content?.map(c => c.text).join('') || ''
}

export function parseJsonReply(raw) {
  let s = (raw || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const a = s.indexOf('{'), z = s.lastIndexOf('}')
  if (a >= 0 && z > a) {
    try {
      const j = JSON.parse(s.slice(a, z + 1))
      if (typeof j.reply === 'string') return { reply: j.reply.trim(), actions: Array.isArray(j.actions) ? j.actions : [], ok: true }
    } catch { /* fall through */ }
  }
  // Broken JSON: rescue just the reply text if it is complete
  const m = s.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/)
  if (m) { try { return { reply: JSON.parse(`"${m[1]}"`), actions: [], ok: true } } catch { /* ignore */ } }
  return { reply: '', actions: [], ok: false }
}

// POST /api/chat  { messages:[{role:'user'|'assistant', text}], state:{...} }
export async function chatHandler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  const provider = aiProvider()
  if (!provider) return res.status(503).json({ error: 'key-not-set' })
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {})
    const messages = (body.messages || []).slice(-12)
      .filter(m => m && typeof m.text === 'string' && m.text.trim())
      .map(m => ({ role: m.role, text: m.text.slice(0, 600) }))
    if (!messages.length || messages[messages.length - 1].role !== 'user') return res.status(400).json({ error: 'bad-messages' })
    // Gemini/Claude need the conversation to start with a user turn and alternate roles
    while (messages.length && messages[0].role !== 'user') messages.shift()
    for (let i = messages.length - 1; i > 0; i--) {
      if (messages[i].role === messages[i - 1].role) { messages[i - 1].text += '\n' + messages[i].text; messages.splice(i, 1) }
    }
    const system = systemPrompt(body.state || {})
    let raw = provider === 'gemini' ? await callGemini(system, messages) : await callClaude(system, messages)
    let out = parseJsonReply(raw)
    if (!out.ok) { // one more try before giving up
      raw = provider === 'gemini' ? await callGemini(system, messages) : await callClaude(system, messages)
      out = parseJsonReply(raw)
    }
    if (!out.ok || !out.reply) return res.status(502).json({ error: 'ai-bad-reply', message: 'AI reply could not be read' })
    return res.status(200).json({ reply: out.reply, actions: out.actions, provider })
  } catch (e) {
    const msg = e?.name === 'AbortError' || /abort/i.test(String(e?.message))
      ? 'Could not reach Google AI in time from this computer (network/firewall/IPv6). ' + (e?.cause?.code || '')
      : String(e?.message || e)
    console.log('[AI] error:', msg, e?.cause?.code || '')
    return res.status(502).json({ error: 'ai-failed', message: msg.slice(0, 300) })
  }
}

export async function statusHandler(req, res) {
  const provider = aiProvider()
  const out = { ai: !!provider, provider }
  if (provider === 'gemini' && new URL(req.url || '/', 'http://x').searchParams.get('check')) {
    try {
      out.model = await pickGeminiModel()
      out.models = modelCache?.list?.slice(0, 3)
      const t0 = Date.now()
      const raw = await callGemini(systemPrompt({ today: new Date().toISOString().slice(0, 10) }), [{ role: 'user', text: 'வணக்கம்' }])
      out.test = { ok: parseJsonReply(raw).ok, ms: Date.now() - t0, reply: parseJsonReply(raw).reply }
    } catch (e) { out.test = { ok: false, error: String(e?.message || e).slice(0, 300) } }
  }
  return res.status(200).json(out)
}

// GET /api/tts?q=...&tl=ta  → spoken audio (mp3). Used when the phone/laptop has no Tamil voice.
export async function ttsHandler(req, res) {
  try {
    const url = new URL(req.url, 'http://x')
    const q = (url.searchParams.get('q') || '').slice(0, 200)
    const tl = /^[a-z]{2}(-[A-Z]{2})?$/.test(url.searchParams.get('tl') || '') ? url.searchParams.get('tl') : 'ta'
    if (!q) return res.status(400).json({ error: 'no-text' })
    const r = await fetch(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${tl}&q=${encodeURIComponent(q)}`, {
      headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://translate.google.com/' },
    })
    if (!r.ok) return res.status(502).json({ error: 'tts-failed', status: r.status })
    const buf = Buffer.from(await r.arrayBuffer())
    res.setHeader('content-type', 'audio/mpeg')
    res.setHeader('cache-control', 'public, max-age=86400')
    res.statusCode = 200
    return res.end(buf)
  } catch (e) {
    return res.status(502).json({ error: 'tts-failed', message: String(e?.message || e) })
  }
}
