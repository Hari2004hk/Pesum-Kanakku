// Rule-based understanding of what the shopkeeper said.
// Works with Tamil script (from ta-IN speech recognition), Tamil written in
// English letters, and English — and mixtures of all three.
// Returns: { action, customer, item, quantity, amount, expiry, product, confidence }

const NUM_WORDS = {
  'ஒன்னு': 1, 'ஒன்று': 1, 'ரெண்டு': 2, 'இரண்டு': 2, 'மூணு': 3, 'மூன்று': 3,
  'நாலு': 4, 'நான்கு': 4, 'அஞ்சு': 5, 'ஐந்து': 5, 'ஆறு': 6, 'ஏழு': 7, 'எட்டு': 8,
  'பத்து': 10, 'இருபது': 20, 'முப்பது': 30, 'நாப்பது': 40, 'நாற்பது': 40,
  'ஐம்பது': 50, 'அம்பது': 50, 'நூறு': 100, 'இருநூறு': 200, 'முன்னூறு': 300,
  'நானூறு': 400, 'ஐநூறு': 500, 'அஞ்சுநூறு': 500, 'ஆயிரம்': 1000,
  'rendu': 2, 'moonu': 3, 'naalu': 4, 'anju': 5, 'pathu': 10, 'irupathu': 20,
  'aimbathu': 50, 'ambathu': 50, 'nooru': 100, 'irunooru': 200, 'munnooru': 300,
  'ainooru': 500, 'aayiram': 1000,
  'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'ten': 10, 'twenty': 20,
  'fifty': 50, 'hundred': 100, 'thousand': 1000,
}

const RUPEE = ['ரூபாய்', 'ரூபா', 'ரூ', 'rupees', 'rupee', 'rs', 'rupa', 'roobai', 'rubai', '₹']
const CREDIT = ['கடன்', 'கடனா', 'கடனுக்கு', 'credit', 'kadan', 'kadana', 'udhaar', 'கணக்குல', 'கணக்கில்', 'kanakula']
const PAYMENT = ['கொடுத்தா', 'கொடுத்தார்', 'கொடுத்தாரு', 'கொடுத்தாங்க', 'குடுத்தா', 'குடுத்தாரு',
  'குடுத்தாங்க', 'கட்டினா', 'கட்டினார்', 'வரவு', 'kuduthaaru', 'kuduthaar', 'kuduthanga',
  'koduthaaru', 'koduthar', 'gave', 'paid', 'payment', 'vandhuchu', 'வந்துச்சு']
const EXPIRY = ['expiry', 'expire', 'exp', 'எக்ஸ்பைரி', 'காலாவதி', 'expiring', 'எக்ஸ்பையரி']
const SOLD_OUT = ['sold out', 'soldout', 'தீர்ந்து', 'தீந்து', 'முடிஞ்சு', 'முடிந்தது', 'theernthu', 'mudinjidhu', 'finished']
const WHO = ['யார்', 'யாரு', 'yaar', 'yaaru', 'who']
const NOT_PAID = ['தரல', 'தரலை', 'கொடுக்கல', 'குடுக்கல', 'பாக்கி', 'tharala', 'kudukkala', 'baaki', 'unpaid', "haven't", 'not paid', 'owe']
const HOW_MUCH = ['எவ்வளவு', 'எவ்ளோ', 'evvalavu', 'evlo', 'how much']
const TOTAL = ['மொத்த', 'மொத்தம்', 'total', 'mothama', 'motham']
const WHAT = ['என்ன', 'enna', 'what', 'which', 'எது']
const SUMMARY = ['சுருக்கம்', 'summary', 'இன்னைக்கு நிலவரம்', 'report']
const UNITS = ['kilo', 'kg', 'கிலோ', 'packet', 'பாக்கெட்', 'packets', 'liter', 'litre', 'லிட்டர்', 'piece', 'pieces', 'பீஸ்', 'gram', 'கிராம்', 'dozen', 'டஜன்']
const FILLER = ['அண்ணா', 'anna', 'சார்', 'sir', 'அக்கா', 'akka', 'ok', 'okay', 'சரி', 'sari', 'please', 'add', 'போடு', 'போடுங்க', 'எழுது', 'save', 'அது', 'ஒரு', 'oru', 'and', 'உம்', 'ம்']

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 }

export function normalize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/₹\s*/g, ' ரூபாய் ')
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/[.,!?;:"“”()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const has = (t, list) => list.some(w => t.includes(w))
const isKeyword = (tok) =>
  [...RUPEE, ...CREDIT, ...PAYMENT, ...EXPIRY, ...UNITS, ...FILLER, ...WHO, ...NOT_PAID, ...HOW_MUCH, ...TOTAL, ...WHAT]
    .some(w => tok === w || (w.length > 3 && tok.startsWith(w)))

function toNumber(tok) {
  if (/^\d+(\.\d+)?$/.test(tok)) return parseFloat(tok)
  // "100ரூபாய்" or "100rs"
  const m = tok.match(/^(\d+)(?:ரூபாய்|ரூ|rs|rupees|kg|கிலோ)$/)
  if (m) return parseFloat(m[1])
  if (NUM_WORDS[tok] != null) return NUM_WORDS[tok]
  return null
}

export function tokens(text) {
  return normalize(text).split(' ').filter(Boolean)
}

// Find the money amount: number next to a rupee word, else the last number.
function findAmount(toks) {
  const nums = []
  toks.forEach((t, i) => {
    const n = toNumber(t)
    if (n != null) nums.push({ n, i })
  })
  if (!nums.length) return { amount: null, nums }
  for (const { n, i } of nums) {
    const next = toks[i + 1] || ''
    const prev = toks[i - 1] || ''
    if (RUPEE.some(r => next.startsWith(r) || prev === r) || /ரூபாய்|rs|rupees/.test(toks[i])) return { amount: n, idx: i, nums }
  }
  // a number followed by a unit (2 kilo, 3 packet) is a quantity, not money
  const money = nums.filter(({ i }) => !UNITS.some(u => (toks[i + 1] || '').startsWith(u)))
  if (!money.length) return { amount: null, nums }
  const last = money[money.length - 1]
  return { amount: last.n, idx: last.i, nums }
}

// Next date that has this day-of-month (and optional month).
export function resolveDay(day, month, today = new Date()) {
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  if (month != null) {
    let d = new Date(t.getFullYear(), month, day)
    if (d < t) d = new Date(t.getFullYear() + 1, month, day)
    return d
  }
  let d = new Date(t.getFullYear(), t.getMonth(), day)
  if (d < t) d = new Date(t.getFullYear(), t.getMonth() + 1, day)
  return d
}

function findExpiry(text, toks, today) {
  // 25/12, 25-12-2026, 25.12.26
  const m = text.match(/(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?/)
  if (m) {
    const day = +m[1], mon = +m[2] - 1
    if (m[3]) {
      let y = +m[3]; if (y < 100) y += 2000
      return new Date(y, mon, day)
    }
    return resolveDay(day, mon, today)
  }
  // number right after the expiry word: "expiry 25th", "expiry 25 december"
  const i = toks.findIndex(t => EXPIRY.some(e => t.startsWith(e)))
  if (i >= 0) {
    for (let j = i + 1; j < Math.min(toks.length, i + 4); j++) {
      const dm = toks[j].match(/^(\d{1,2})(st|nd|rd|th|ம்|ஆம்)?$/)
      if (dm) {
        const monTok = (toks[j + 1] || '').slice(0, 3)
        return resolveDay(+dm[1], MONTHS[monTok], today)
      }
    }
    // number just before the expiry word: "25th expiry"
    const dm = (toks[i - 1] || '').match(/^(\d{1,2})(st|nd|rd|th)?$/)
    if (dm) return resolveDay(+dm[1], null, today)
  }
  return null
}

export function parse(text, today = new Date()) {
  const t = normalize(text)
  const toks = tokens(text)
  if (!toks.length) return { action: 'unknown', confidence: 0 }

  // Questions first
  if (has(t, SUMMARY)) return { action: 'summary', confidence: 0.9 }
  if (has(t, EXPIRY) && (has(t, WHAT) || t.includes('soon') || t.includes('ஆக போ') || t.includes('aaga po')) && !/\d/.test(t))
    return { action: 'query_expiry', confidence: 0.9 }
  if (has(t, WHO) && has(t, NOT_PAID)) return { action: 'query_unpaid', confidence: 0.9 }
  if (has(t, NOT_PAID) && !/\d/.test(t) && toks.length <= 3 && !has(t, HOW_MUCH)) return { action: 'query_unpaid', confidence: 0.7 }
  if (has(t, TOTAL) && (has(t, CREDIT) || has(t, NOT_PAID) || has(t, HOW_MUCH)) && !/\d/.test(t))
    return { action: 'query_total', confidence: 0.9 }

  // Stock sold out
  if (has(t, SOLD_OUT)) {
    const product = toks.filter(x => !SOLD_OUT.some(s => s.split(' ').includes(x) || x.startsWith(s)) && !isKeyword(x)).join(' ')
    return { action: 'stock_out', product, confidence: product ? 0.85 : 0.4 }
  }

  // Stock with expiry
  if (has(t, EXPIRY)) {
    const expiry = findExpiry(t, toks, today)
    const qtyIdx = toks.findIndex((x, i) => toNumber(x) != null && !EXPIRY.some(e => (toks[i - 1] || '').startsWith(e)) && !/(st|nd|rd|th)$/.test(x))
    const expIdx = toks.findIndex(x => EXPIRY.some(e => x.startsWith(e)))
    const quantity = qtyIdx >= 0 && qtyIdx < expIdx ? toNumber(toks[qtyIdx]) : null
    const stop = qtyIdx >= 0 && qtyIdx < expIdx ? qtyIdx : expIdx
    const product = toks.slice(0, stop).filter(x => !isKeyword(x)).join(' ')
    return { action: 'add_stock', product, quantity, expiry, confidence: product && expiry ? 0.9 : 0.4 }
  }

  // Customer balance question: "Murugan evvalavu tharanum?"
  if (has(t, HOW_MUCH) && !findAmount(toks).amount) {
    const name = toks.find(x => !isKeyword(x) && toNumber(x) == null && !['தரணும்', 'tharanum', 'kudukkanum', 'owes', 'does', 'owe'].includes(x))
    if (name) return { action: 'query_customer', customer: name, confidence: 0.8 }
  }

  // Credit or payment
  const isPayment = has(t, PAYMENT)
  const isCredit = has(t, CREDIT)
  const { amount, idx, nums } = findAmount(toks)
  const nameTok = toks.find(x => !isKeyword(x) && toNumber(x) == null && !/^\d/.test(x))
  if (!nameTok && amount == null) return { action: 'unknown', confidence: 0 }

  // quantity: a number followed by a unit, that isn't the amount
  let quantity = null
  for (const { n, i } of nums) {
    if (i !== idx && UNITS.some(u => (toks[i + 1] || '').startsWith(u))) { quantity = `${n} ${toks[i + 1]}`; break }
  }
  const nameIdx = toks.indexOf(nameTok)
  const item = toks
    .filter((x, i) => i > nameIdx && i !== idx && toNumber(x) == null && !isKeyword(x) && !PAYMENT.some(p => x.startsWith(p)))
    .join(' ') || null

  const action = isPayment ? 'payment' : 'credit'
  let confidence = 0.5
  if (nameTok) confidence += 0.2
  if (amount != null) confidence += 0.2
  if (isPayment || isCredit) confidence += 0.1
  return { action, customer: nameTok || null, item: action === 'credit' ? item : null, quantity, amount, confidence: Math.min(confidence, 1) }
}

// Only a number — used to answer a follow-up like "How much?"
export function parseNumberOnly(text) {
  const toks = tokens(text)
  for (const tk of toks) { const n = toNumber(tk); if (n != null) return n }
  return null
}

export function parseYesNo(text) {
  const t = normalize(text)
  if (/(ஆமா|ஆமாம்|ஆம்|சரி|aamam|aama|sari|yes|ok|okay|correct|ஓகே)/.test(t)) return true
  if (/(இல்ல|இல்லை|வேண்டாம்|illa|venam|no|wrong|cancel)/.test(t)) return false
  return null
}

// Similarity for names: Murugan / Muruga / Murugesan
export function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return dp[a.length][b.length]
}

// Tamil script -> rough English letters, so "முருகன்" matches "Murugan".
const T_CONS = { 'க':'k','ங':'ng','ச':'s','ஞ':'nj','ட':'t','ண':'n','த':'th','ந':'n','ப':'p','ம':'m','ய':'y','ர':'r','ல':'l','வ':'v','ழ':'zh','ள':'l','ற':'r','ன':'n','ஜ':'j','ஷ':'sh','ஸ':'s','ஹ':'h' }
const T_VOW = { 'அ':'a','ஆ':'aa','இ':'i','ஈ':'ii','உ':'u','ஊ':'uu','எ':'e','ஏ':'ee','ஐ':'ai','ஒ':'o','ஓ':'oo','ஔ':'au' }
const T_SIGN = { 'ா':'aa','ி':'i','ீ':'ii','ு':'u','ூ':'uu','ெ':'e','ே':'ee','ை':'ai','ொ':'o','ோ':'oo','ௌ':'au' }
export function translit(text) {
  let out = ''
  const chars = [...(text || '')]
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i], nx = chars[i + 1]
    if (T_CONS[ch]) {
      out += T_CONS[ch]
      if (nx === '்') { i++ } else if (T_SIGN[nx]) { out += T_SIGN[nx]; i++ } else out += 'a'
    } else if (T_VOW[ch]) out += T_VOW[ch]
    else if (T_SIGN[ch] || ch === '்') { /* stray sign */ }
    else out += ch
  }
  return out
}
// Sound-alike key: Tamil has no k/g, t/d, p/b, s/ch/j difference.
export function nameKey(name) {
  return translit(normalize(name)).toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/h/g, '')
    .replace(/[g]/g, 'k').replace(/[cj]/g, 's').replace(/d/g, 't').replace(/b/g, 'p').replace(/w/g, 'v').replace(/z/g, 'l')
    .replace(/(.)\1+/g, '$1')
}

export function matchCustomers(name, customers) {
  const n = nameKey(name)
  if (!n) return []
  const keyOf = c => nameKey(c.name)
  const exact = customers.filter(c => keyOf(c) === n || (c.nick && nameKey(c.nick) === n))
  if (exact.length) return exact
  return customers.filter(c => {
    const cn = keyOf(c)
    if (cn.length < 3 || n.length < 3) return false
    return cn.startsWith(n) || n.startsWith(cn) || levenshtein(cn, n) <= (Math.max(cn.length, n.length) > 5 ? 2 : 1)
  })
}
