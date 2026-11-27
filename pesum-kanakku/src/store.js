// Simple data store saved in the phone/browser (localStorage).
const KEY = 'pesum-kanakku-v1'
const DAY = 24 * 60 * 60 * 1000

export const uid = () => Math.random().toString(36).slice(2, 10)

function seed() {
  const now = Date.now()
  const c = (name, nick, phone) => ({ id: uid(), name, nick, phone })
  const murugan = c('Murugan', 'Bus stand', '')
  const selvi = c('Selvi', '', '')
  const ravi = c('Ravi', '', '')
  const lakshmi = c('Lakshmi', '', '')
  const kumar = c('Kumar', '', '')
  const tx = (cid, type, amount, item, daysAgo) => ({ id: uid(), cid, type, amount, item, ts: now - daysAgo * DAY, transcript: '(sample)' })
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const inDays = d => { const x = new Date(today.getFullYear(), today.getMonth(), today.getDate() + d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }
  return {
    customers: [murugan, selvi, ravi, lakshmi, kumar],
    txns: [
      tx(murugan.id, 'credit', 350, 'rice, oil', 18),
      tx(selvi.id, 'credit', 600, 'monthly groceries', 9),
      tx(selvi.id, 'payment', 200, null, 4),
      tx(ravi.id, 'credit', 1200, 'rice bag', 21),
      tx(lakshmi.id, 'credit', 150, 'milk', 2),
      tx(kumar.id, 'credit', 80, 'biscuits', 1),
    ],
    stock: [
      { id: uid(), product: 'Aavin curd', qty: 20, expiry: inDays(1), status: 'active' },
      { id: uid(), product: 'Bread', qty: 10, expiry: inDays(2), status: 'active' },
      { id: uid(), product: 'Milk packet', qty: 30, expiry: inDays(0), status: 'active' },
      { id: uid(), product: 'Biscuits', qty: 40, expiry: inDays(45), status: 'active' },
      { id: uid(), product: 'Paneer', qty: 5, expiry: inDays(-1), status: 'active' },
    ],
    lastSummaryDay: null,
  }
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch { /* ignore */ }
  return seed()
}

export function save(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { /* ignore */ }
}

export function resetData() {
  const d = seed(); save(d); return d
}

export function balanceOf(data, cid) {
  return data.txns.filter(t => t.cid === cid).reduce((s, t) => s + (t.type === 'credit' ? t.amount : -t.amount), 0)
}

export function lastPaymentDays(data, cid) {
  const tx = data.txns.filter(t => t.cid === cid)
  if (!tx.length) return 0
  const pays = tx.filter(t => t.type === 'payment')
  // days since last payment, or since the oldest credit if never paid
  const ref = pays.length ? Math.max(...pays.map(t => t.ts)) : Math.min(...tx.filter(t => t.type === 'credit').map(t => t.ts))
  return Math.floor((Date.now() - ref) / DAY)
}

export function customerRows(data) {
  return data.customers
    .map(c => ({ ...c, balance: balanceOf(data, c.id), days: lastPaymentDays(data, c.id) }))
    .sort((a, b) => b.balance - a.balance)
}

export function daysLeft(expiry) {
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const e = new Date(expiry + 'T00:00:00')
  return Math.round((e - today) / DAY)
}

export function stockRows(data) {
  return data.stock
    .filter(s => s.status === 'active')
    .map(s => ({ ...s, left: daysLeft(s.expiry) }))
    .sort((a, b) => a.left - b.left)
}

export const OVERDUE_DAYS = 14
