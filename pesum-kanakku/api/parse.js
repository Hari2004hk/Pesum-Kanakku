// Optional smart understanding with Claude (runs on Vercel as a serverless function).
// The app works without this: if it fails, the built-in rule parser is used.
// Set ANTHROPIC_API_KEY in Vercel → Project → Settings → Environment Variables.
// Never put the key in the frontend code.

const SYSTEM = `You convert what a Tamil Nadu grocery shopkeeper said (Tamil script, Tamil in English letters, English, or a mix) into JSON.
Return ONLY a JSON object with these keys:
action: one of "credit" (customer took goods on credit), "payment" (customer paid money back), "add_stock" (new stock with expiry), "stock_out" (stock finished), "query_unpaid" (who hasn't paid), "query_total" (total credit pending), "query_customer" (how much one customer owes), "query_expiry" (what is expiring), "summary", "unknown"
customer: customer name in English letters as said, or null
item: items bought, or null
quantity: quantity with unit as a string, or null
amount: money amount as a number (convert Tamil number words like nooru=100, irunooru=200), or null
product: product name for stock actions, or null
expiry: expiry date as YYYY-MM-DD for add_stock (if only a day is said, use the next upcoming date with that day; if "best before N months" with a manufacture date, calculate it), or null
confidence: number 0 to 1 — how sure you are. Use below 0.6 if anything important is unclear.
Today's date is TODAY.`

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  const key = process.env.ANTHROPIC_API_KEY
  if (!key) return res.status(503).json({ error: 'no-key' })
  try {
    const { text } = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    if (!text || text.length > 500) return res.status(400).json({ error: 'bad-text' })
    const today = new Date().toISOString().slice(0, 10)
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: process.env.CLAUDE_MODEL || 'claude-haiku-5-5',
        max_tokens: 300,
        system: SYSTEM.replace('TODAY', today),
        messages: [{ role: 'user', content: text }],
      }),
    })
    if (!r.ok) return res.status(502).json({ error: 'ai-failed', status: r.status })
    const data = await r.json()
    const out = data.content?.[0]?.text || '{}'
    const json = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
    return res.status(200).json(json)
  } catch (e) {
    return res.status(500).json({ error: 'server', message: String(e?.message || e) })
  }
}
