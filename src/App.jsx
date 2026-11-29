import React, { useEffect, useRef, useState } from 'react'
import { parse, parseNumberOnly, parseYesNo, matchCustomers, normalize, resolveDay, nameKey } from './parser.js'
import { load, save, resetData, uid, balanceOf, customerRows, stockRows, OVERDUE_DAYS } from './store.js'
import { listen, speak, stopSpeaking, speechSupported } from './speech.js'

const rs = n => `₹${Math.round(n).toLocaleString('en-IN')}`
const ta = n => `${Math.round(n)} ரூபாய்`
const fmtDate = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const isoDate = d => {
  const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}
const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const NOT_HEARD = 'சரியா கேக்கல, இன்னொரு தடவை சொல்லுங்க'

function waLink(phone, text) {
  let p = (phone || '').replace(/\D/g, '')
  if (p.length === 10) p = '91' + p
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`
}

// Offline understanding (no AI key): built-in Tamil/Tanglish/English rules.
function understandOffline(text) {
  return { ...parse(text), source: 'rules' }
}

// Snapshot of the shop data sent to the AI brain with every question.
function snapshot(data) {
  const rows = customerRows(data), stock = stockRows(data)
  const name = id => data.customers.find(c => c.id === id)?.name || '?'
  const recent = [...data.txns].sort((x, y) => y.ts - x.ts).slice(0, 8)
    .map(t => `${new Date(t.ts).toLocaleDateString('en-IN')}: ${name(t.cid)} ${t.type} ₹${t.amount}${t.item ? ' (' + t.item + ')' : ''}`)
  return {
    shop: data.shopName || 'எங்க கடை',
    today: new Date().toLocaleDateString('en-CA'),
    customers: rows.map(r => ({ name: r.name, nick: r.nick, balance: r.balance, days: r.days, phone: !!r.phone })),
    stock: stock.map(s => ({ product: s.product, qty: s.qty, expiry: s.expiry, left: s.left })),
    recent,
  }
}

export default function App() {
  const [data, setData] = useState(load)
  const [phase, setPhase] = useState('idle') // idle | listening | thinking
  const [interim, setInterim] = useState('')
  const [heard, setHeard] = useState('')
  const [reply, setReply] = useState('மைக் பட்டனை தொட்டு பேசுங்க. உதாரணம்: "Murugan, 2 kilo sugar, 100 ரூபாய் கடன்"')
  const [pending, setPending] = useState(null) // follow-up question waiting for an answer
  const [undo, setUndo] = useState(null)
  const [tab, setTab] = useState('home')
  const [log, setLog] = useState([])
  const [q, setQ] = useState('')
  const [toast, setToast] = useState(false)
  const toastTimer = useRef(null)
  const [typed, setTyped] = useState('')
  const [fails, setFails] = useState(0)
  const [source, setSource] = useState('')
  const recRef = useRef(null)
  const dataRef = useRef(data); dataRef.current = data
  const historyRef = useRef([]) // conversation for the AI brain
  const [handsFree, setHandsFree] = useState(false)
  const handsFreeRef = useRef(false); handsFreeRef.current = handsFree
  const [micLang, setMicLang] = useState('ta-IN')
  const viaVoice = useRef(false) // was the last question spoken (not typed)?
  const autoListen = useRef(false)
  const [aiDownUntil, setAiDownUntil] = useState(0) // AI unreachable → offline brain for a while
  const [aiAsk, setAiAsk] = useState(false) // AI is waiting for a yes/no or answer
  const [reminders, setReminders] = useState([]) // WhatsApp reminder buttons shown in chat
  const undoTimer = useRef(null)

  useEffect(() => { save(data) }, [data])
  const [aiOn, setAiOn] = useState(null)
  useEffect(() => { fetch('/api/status').then(r => r.json()).then(j => setAiOn(!!j.ai)).catch(() => setAiOn(false)) }, [])
  const [aiError, setAiError] = useState('')

  const rows = customerRows(data)
  const owing = rows.filter(r => r.balance > 0)
  const totalPending = owing.reduce((s, r) => s + r.balance, 0)
  const overdue = owing.filter(r => r.days > OVERDUE_DAYS)
  const stock = stockRows(data)
  const expiringSoon = stock.filter(s => s.left <= 3)
  const monthStart = new Date().getDate() <= 5

  function say(text, { ask = false } = {}) {
    setReply(text); setLog(l => [...l.slice(-7), { who: 'app', text }])
    historyRef.current = [...historyRef.current, { role: 'assistant', text }].slice(-12)
    setToast(true); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(false), 5000)
    setPhase('speaking')
    speak(text, {
      onEnd: () => {
        setPhase(ph => (ph === 'speaking' ? 'idle' : ph))
        // Hands-free: keep the conversation going without touching the phone
        if (handsFreeRef.current || (ask && viaVoice.current)) setTimeout(() => startListening(true), 250)
      },
    })
  }

  function commit(next, text, undoData) {
    setData(next)
    say(text)
    setPending(null)
    setFails(0)
    if (undoData) {
      clearTimeout(undoTimer.current)
      setUndo(undoData)
      undoTimer.current = setTimeout(() => setUndo(null), 10000)
    }
  }

  function doUndo() {
    if (!undo) return
    setData(undo.before)
    setUndo(null)
    say('சரி, அதை நீக்கிட்டேன்')
  }

  // ---------- actions ----------
  function saveMoney(p, cust) {
    const before = data
    const amount = Number(p.amount)
    const tx = { id: uid(), cid: cust.id, type: p.action, amount, item: p.item || null, ts: Date.now(), transcript: p.transcript || '' }
    const next = { ...data, txns: [...data.txns, tx] }
    const bal = balanceOf(next, cust.id)
    const who = cust.nick ? `${cust.nick} ${cust.name}` : cust.name
    const text = p.action === 'credit'
      ? `${who}-க்கு ${ta(amount)} கடன் சேர்த்தாச்சு. மொத்தம் ${ta(bal)}.`
      : bal > 0
        ? `${who} ${ta(amount)} கொடுத்தாங்க. இன்னும் ${ta(bal)} பாக்கி.`
        : `${who} ${ta(amount)} கொடுத்தாங்க. கணக்கு முடிஞ்சது!`
    commit(next, text, { before, label: `${who} ${p.action === 'credit' ? 'கடன்' : 'வரவு'} ${rs(amount)}` })
  }

  function moneyFlow(p) {
    if (!p.customer) { setPending({ need: 'name', p }); return say('யாருக்கு? பேரை சொல்லுங்க') }
    if (p.amount == null || isNaN(p.amount)) { setPending({ need: 'amount', p }); return say('எவ்வளவு ரூபாய்?') }
    const matches = matchCustomers(p.customer, data.customers)
    if (matches.length === 0) {
      setPending({ need: 'new_customer', p })
      return say(`${cap(p.customer)} புது customer-ஆ? ஆமாம் அல்லது இல்ல சொல்லுங்க`)
    }
    if (matches.length > 1) {
      setPending({ need: 'choose', p, options: matches })
      return say(matches.map(m => `${m.nick || ''} ${m.name}`.trim()).join('-ஆ, ') + '-ஆ?')
    }
    afterCustomer(p, matches[0])
  }

  function afterCustomer(p, cust) {
    if (Number(p.amount) > 1000) {
      setPending({ need: 'confirm', p, cust })
      const what = p.action === 'credit' ? 'கடன்' : 'வரவு'
      return say(`${cust.name} ${ta(p.amount)} ${what}. சரியா?`)
    }
    saveMoney(p, cust)
  }

  function addStock(p) {
    if (!p.product) { return say('எந்த பொருள்? பேரை சொல்லுங்க') }
    if (!p.expiry) { setPending({ need: 'expiry', p }); return say(`${p.product} எந்த தேதி expiry?`) }
    const before = data
    const item = { id: uid(), product: cap(p.product), qty: p.quantity || null, expiry: isoDate(p.expiry), status: 'active' }
    commit({ ...data, stock: [...data.stock, item] },
      `${cap(p.product)}${p.quantity ? ' ' + p.quantity : ''} சேர்த்தாச்சு. Expiry ${fmtDate(p.expiry)}.`,
      { before, label: `${p.product} stock` })
  }

  function stockOut(p) {
    const n = nameKey(p.product || '')
    const s = data.stock.find(x => x.status === 'active' && (nameKey(x.product).includes(n) || n.includes(nameKey(x.product))))
    if (!s || !n) return say('அந்த பொருள் லிஸ்ட்ல இல்ல')
    const before = data
    commit({ ...data, stock: data.stock.map(x => x.id === s.id ? { ...x, status: 'done' } : x) },
      `${s.product} முடிஞ்சதுன்னு குறிச்சாச்சு.`, { before, label: `${s.product} sold out` })
  }

  function summaryText() {
    const parts = []
    if (owing.length) parts.push(`${owing.length} பேர் மொத்தம் ${ta(totalPending)} தரணும்.`)
    else parts.push('யாரும் பாக்கி இல்ல.')
    const longest = [...owing].sort((a, b) => b.days - a.days)[0]
    if (longest && longest.days > OVERDUE_DAYS) parts.push(`${longest.name} ${longest.days} நாளா கொடுக்கல.`)
    const expired = stock.filter(s => s.left < 0)
    const soon = stock.filter(s => s.left >= 0 && s.left <= 2)
    if (expired.length) parts.push(`${expired.map(s => s.product).join(', ')} expire ஆயிடுச்சு, எடுத்துடுங்க.`)
    if (soon.length) parts.push(`${soon.map(s => s.product).join(', ')} ரெண்டு நாள்ல expire ஆகும். கொஞ்சம் discount கொடுக்கலாமா?`)
    if (monthStart && overdue.length) parts.push('மாத ஆரம்பம், reminder அனுப்ப நல்ல நேரம்.')
    return parts.join(' ')
  }

  function answer(p) {
    switch (p.action) {
      case 'credit': case 'payment': return moneyFlow(p)
      case 'add_stock': return addStock(p)
      case 'stock_out': return stockOut(p)
      case 'summary': return say(summaryText())
      case 'query_total': return say(`மொத்தம் ${ta(totalPending)} கடன் வர வேண்டியது இருக்கு, ${owing.length} பேர்கிட்ட.`)
      case 'query_unpaid': {
        if (!owing.length) return say('யாரும் பாக்கி இல்ல!')
        const top = owing.slice(0, 4).map(r => `${r.name} ${ta(r.balance)}`).join(', ')
        return say(`${owing.length} பேர் தரணும். ${top}.`)
      }
      case 'query_customer': {
        const m = matchCustomers(p.customer || '', data.customers)
        if (!m.length) return say(`${p.customer} லிஸ்ட்ல இல்ல`)
        return say(m.map(c => { const b = balanceOf(data, c.id); return b > 0 ? `${c.name} ${ta(b)} தரணும்` : `${c.name} பாக்கி இல்ல` }).join('. '))
      }
      case 'query_expiry': {
        if (!expiringSoon.length) return say('மூணு நாளுக்குள்ள எதுவும் expire ஆகல')
        return say(expiringSoon.map(s => s.left < 0 ? `${s.product} expire ஆயிடுச்சு` : s.left === 0 ? `${s.product} இன்னைக்கு expire` : `${s.product} ${s.left} நாள்ல`).join(', '))
      }
      default: {
        const f = fails + 1
        setFails(f)
        return say(f >= 2 ? 'சரியா புரியல. கீழே type பண்ணலாம், அல்லது மெதுவா திரும்ப சொல்லுங்க' : NOT_HEARD)
      }
    }
  }

  // Answers to follow-up questions
  function handlePending(text) {
    const { need, p } = pending
    const yn = parseYesNo(text)
    if (need === 'amount') {
      const n = parseNumberOnly(text)
      if (n == null) return say('எவ்வளவு ரூபாய்? நம்பர் சொல்லுங்க')
      setPending(null); return moneyFlow({ ...p, amount: n })
    }
    if (need === 'name') { setPending(null); return moneyFlow({ ...p, customer: text.trim().split(/\s+/)[0] }) }
    if (need === 'expiry') {
      const day = parseNumberOnly(text)
      if (day == null || day < 1 || day > 31) return say('தேதி நம்பர் சொல்லுங்க, உதாரணம் 25')
      setPending(null); return addStock({ ...p, expiry: resolveDay(day) })
    }
    if (need === 'confirm') {
      if (yn === true) return saveMoney(p, pending.cust)
      if (yn === false) { setPending(null); return say('சரி, சேமிக்கல') }
      return say('ஆமாம் அல்லது இல்ல சொல்லுங்க')
    }
    if (need === 'new_customer') {
      if (yn === true) return createCustomerAndSave(p)
      if (yn === false) { setPending(null); return say('சரி, பேரை திரும்ப சொல்லுங்க') }
      return say('ஆமாம் அல்லது இல்ல சொல்லுங்க')
    }
    if (need === 'choose') {
      const n = normalize(text)
      const pick = pending.options.find(o => o.nick && n.includes(normalize(o.nick).split(' ')[0]))
      if (pick) { setPending(null); return afterCustomer(p, pick) }
      return say('எந்த ' + p.customer + '? கீழே தொடுங்க')
    }
  }

  function createCustomerAndSave(p) {
    const name = p.customer.charAt(0).toUpperCase() + p.customer.slice(1)
    const cust = { id: uid(), name, nick: '', phone: '' }
    const withCust = { ...data, customers: [...data.customers, cust] }
    setData(withCust)
    // save using the updated data
    const amount = Number(p.amount)
    const tx = { id: uid(), cid: cust.id, type: p.action, amount, item: p.item || null, ts: Date.now(), transcript: p.transcript || '' }
    const next = { ...withCust, txns: [...withCust.txns, tx] }
    commit(next, `புது customer ${name} சேர்த்தாச்சு. ${ta(amount)} ${p.action === 'credit' ? 'கடன்' : 'வரவு'}.`, { before: data, label: `${name} (new)` })
  }

  async function handleText(text) {
    if (!text || !text.trim()) { setFails(f => f + 1); return say(NOT_HEARD) }
    stopSpeaking()
    setHeard(text)
    setLog(l => [...l.slice(-7), { who: 'me', text }])
    historyRef.current = [...historyRef.current, { role: 'user', text }].slice(-12)
    if (aiOn && Date.now() > aiDownUntil) return askAI(text)
    if (pending) return handlePending(text)
    const p = understandOffline(text)
    setSource('rules')
    p.transcript = text
    if (!p.action || p.action === 'unknown' || (p.confidence ?? 1) < 0.5) return answer({ action: 'unknown' })
    answer(p)
  }

  // ---------- AI brain ----------
  async function askAI(text) {
    setPhase('thinking'); setAiError(''); setReminders([]); setAiAsk(false)
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 18000)
      const r = await fetch('/api/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ messages: historyRef.current, state: snapshot(dataRef.current) }),
      })
      clearTimeout(timer)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.message || j.error || 'AI error ' + r.status)
      setSource('ai')
      const result = applyActions(j.actions || [], text)
      const asksQuestion = /\?\s*$/.test(j.reply || '')
      // For money/stock changes the app speaks the exact saved numbers itself
      const spoken = result.msgs.length
        ? [...result.msgs, asksQuestion ? j.reply : ''].filter(Boolean).join(' ')
        : (j.reply || 'சரி')
      setAiAsk(asksQuestion && !result.msgs.length)
      say(spoken, { ask: asksQuestion })
    } catch (e) {
      const msg = e.name === 'AbortError' ? 'AI took too long' : String(e.message || e)
      setAiError(msg)
      setPending(null)
      if (/limit/i.test(msg)) { setPhase('idle'); return say('ஒரு நிமிஷம் பொறுங்க, AI-க்கு அதிக கேள்விகள் போயிடுச்சு. 30 வினாடி கழிச்சு சொல்லுங்க.') }
      // AI not reachable: use the built-in offline brain right away, and keep using it for 3 minutes
      setAiDownUntil(Date.now() + 3 * 60 * 1000)
      setSource('rules')
      const p = understandOffline(text); p.transcript = text
      if (!p.action || p.action === 'unknown' || (p.confidence ?? 1) < 0.5) return answer({ action: 'unknown' })
      answer(p)
    }
  }

  // Apply the AI's actions to the shop data. Returns spoken confirmations.
  function applyActions(actions, transcript) {
    let d = dataRef.current
    const before = d
    const msgs = [], labels = [], rems = []
    let gotoTab = null
    const findCust = (name) => {
      const m = matchCustomers(name || '', d.customers)
      if (m.length === 1) return m[0]
      if (m.length > 1) return m.find(c => normalize(c.name) === normalize(name)) || null
      return null
    }
    const addCust = (name, nick = '', phone = '') => {
      const c = { id: uid(), name: cap(String(name).trim()), nick: nick || '', phone: (phone || '').replace(/\D/g, '') }
      d = { ...d, customers: [...d.customers, c] }
      return c
    }
    for (const a of actions) {
      if (!a || typeof a !== 'object') continue
      if (a.type === 'add_customer' && a.name) {
        if (!findCust(a.name)) { addCust(a.name, a.nick, a.phone); labels.push(`${cap(a.name)} (new)`) }
      } else if (a.type === 'update_customer') {
        const c = findCust(a.customer)
        if (c) {
          d = { ...d, customers: d.customers.map(x => x.id === c.id ? { ...x, nick: a.nick ?? x.nick, phone: a.phone ? String(a.phone).replace(/\D/g, '') : x.phone } : x) }
          msgs.push(`${c.name} விவரம் update ஆச்சு.`)
        }
      } else if ((a.type === 'credit' || a.type === 'payment') && a.customer && Number(a.amount) > 0) {
        const c = findCust(a.customer) || addCust(a.customer)
        const amount = Math.round(Number(a.amount))
        d = { ...d, txns: [...d.txns, { id: uid(), cid: c.id, type: a.type, amount, item: a.item || null, ts: Date.now(), transcript }] }
        const bal = balanceOf(d, c.id)
        const who = c.nick ? `${c.nick} ${c.name}` : c.name
        msgs.push(a.type === 'credit'
          ? `${who}-க்கு ${ta(amount)} கடன் சேர்த்தாச்சு. மொத்தம் ${ta(bal)}.`
          : bal > 0 ? `${who} ${ta(amount)} கொடுத்தாங்க. இன்னும் ${ta(bal)} பாக்கி.` : `${who} ${ta(amount)} கொடுத்தாங்க. கணக்கு முடிஞ்சது!`)
        labels.push(`${who} ${a.type === 'credit' ? 'கடன்' : 'வரவு'} ${rs(amount)}`)
      } else if (a.type === 'add_stock' && a.product) {
        const exp = /^\d{4}-\d{2}-\d{2}$/.test(a.expiry || '') ? a.expiry : null
        if (exp) {
          d = { ...d, stock: [...d.stock, { id: uid(), product: cap(a.product), qty: a.qty || null, expiry: exp, status: 'active' }] }
          msgs.push(`${cap(a.product)}${a.qty ? ' ' + a.qty : ''} சேர்த்தாச்சு. Expiry ${fmtDate(exp + 'T00:00:00')}.`)
          labels.push(`${cap(a.product)} stock`)
        }
      } else if (a.type === 'stock_out' && a.product) {
        const n = nameKey(a.product)
        const s = d.stock.find(x => x.status === 'active' && (nameKey(x.product).includes(n) || n.includes(nameKey(x.product))))
        if (s) { d = { ...d, stock: d.stock.map(x => x.id === s.id ? { ...x, status: 'done' } : x) }; msgs.push(`${s.product} முடிஞ்சதுன்னு குறிச்சாச்சு.`); labels.push(`${s.product} done`) }
      } else if (a.type === 'remind' && a.customer) {
        const c = findCust(a.customer)
        if (c) rems.push(c.id)
      } else if (a.type === 'show' && ['home', 'customers', 'stock'].includes(a.tab)) {
        gotoTab = a.tab
      }
    }
    if (d !== before) {
      setData(d)
      clearTimeout(undoTimer.current)
      setUndo({ before, label: labels.join(', ') || 'last change' })
      undoTimer.current = setTimeout(() => setUndo(null), 10000)
    }
    if (rems.length) setReminders(rems)
    if (gotoTab) setTab(gotoTab)
    return { msgs }
  }

  function startListening(auto = false) {
    autoListen.current = auto
    if (!speechSupported()) return say('இந்த browser-ல voice வேலை செய்யாது. Google Chrome-ல திறங்க.')
    stopSpeaking()
    setInterim('')
    setPhase('listening')
    recRef.current = listen({
      lang: micLang,
      onInterim: setInterim,
      onResult: (t) => { viaVoice.current = true; handleText(t) },
      onError: (err) => {
        setPhase('idle')
        if (autoListen.current && err !== 'no-speech') return // stay quiet if an automatic listen fails
        if (err === 'not-allowed') say('மைக் அனுமதி கொடுங்க (browser-ல Allow அழுத்துங்க)')
        else if (err === 'network') say('இன்டர்நெட் இல்ல. Voice-க்கு இன்டர்நெட் வேணும், அதுவரை type பண்ணுங்க.')
        else if (err === 'no-speech' && !handsFreeRef.current) say(NOT_HEARD)
        else if (err === 'no-speech') setHandsFree(false) // silence ends hands-free mode
      },
      onEnd: (t) => { setPhase(ph => (ph === 'listening' ? 'idle' : ph)); if (!t) setInterim('') },
    })
  }

  function micTap() {
    if (phase === 'listening') { recRef.current?.stop(); return }
    if (phase === 'speaking') { stopSpeaking(); setPhase('idle') }
    startListening()
  }

  function submitTyped(e) {
    e.preventDefault()
    const t = typed; setTyped('')
    viaVoice.current = false
    handleText(t)
  }

  function setShop() {
    const name = window.prompt('கடை பெயர் (Shop name)', data.shopName || '')
    if (name != null) setData({ ...data, shopName: name.trim() })
  }

  function editCustomer(c) {
    const nick = window.prompt(`${c.name} – nickname (e.g. Bus stand)`, c.nick || '')
    if (nick == null) return
    const phone = window.prompt(`${c.name} – WhatsApp number`, c.phone || '')
    setData({ ...data, customers: data.customers.map(x => x.id === c.id ? { ...x, nick: nick.trim(), phone: (phone ?? c.phone).trim() } : x) })
  }

  const aiActive = aiOn && Date.now() > aiDownUntil
  const shop = data.shopName || 'எங்க கடை'
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'காலை வணக்கம்' : hour < 17 ? 'மதிய வணக்கம்' : 'மாலை வணக்கம்'
  const todayStr = new Date().toLocaleDateString('ta-IN', { weekday: 'long', day: 'numeric', month: 'long' })
  const EXAMPLES = [
    { icon: '📝', label: 'கடன் எழுது', text: 'Murugan 2 kilo sugar 100 ரூபாய் கடன்' },
    { icon: '💵', label: 'பணம் வந்தது', text: 'Murugan 200 கொடுத்தாரு' },
    { icon: '📦', label: 'Stock சேர்', text: 'Aavin curd 20 packet expiry 30' },
    { icon: '❓', label: 'யார் தரல?', text: 'யார் யார் காசு தரல' },
    { icon: '⏰', label: 'Expiry என்ன?', text: 'என்ன expire ஆக போகுது' },
    { icon: '💡', label: 'Business tip', text: 'விற்பனையை அதிகரிக்க என்ன பண்ணலாம்?' },
    { icon: '📊', label: 'இன்றைய நிலவரம்', text: 'இன்னைக்கு கடை நிலவரம் சொல்லு' },
  ]
  const COLORS = ['#e8f5ee', '#fff1e0', '#e8f0fe', '#fce8f0', '#efe8fd', '#e6f7f7']
  const INK = ['#0f6b3c', '#b25b00', '#1a56c4', '#b0255e', '#5b2bb5', '#0b7474']
  const avatar = (name) => { const k = (name || '?').charCodeAt(0) % COLORS.length; return { background: COLORS[k], color: INK[k] } }
  const filtered = rows.filter(r => !q || nameKey(r.name).includes(nameKey(q)) || r.name.toLowerCase().includes(q.toLowerCase()))

  const micButton = (small) => (
    <button className={'mic ' + phase + (small ? ' fab' : '')} onClick={micTap} aria-label="Speak">
      <span className="mic-icon">{phase === 'listening' ? '■' : phase === 'thinking' ? '⏳' : phase === 'speaking' ? '🔊' : '🎤'}</span>
      {!small && <span className="mic-text">{phase === 'listening' ? 'கேக்குறேன்… பேசுங்க' : phase === 'thinking' ? 'யோசிக்கிறேன்…' : phase === 'speaking' ? 'பேசுறேன்… (தொட்டா நிறுத்தும்)' : 'தொட்டு பேசுங்க'}</span>}
    </button>
  )

  return (
    <div className="app">
      <header className="top">
        <div>
          <div className="greet">{greet} 👋</div>
          <button className="shop" onClick={setShop}>{shop} ✏️</button>
          <span className={'ai-badge ' + (aiActive ? 'on' : 'off')} onClick={() => setTab('help')}>{aiOn === null ? '…' : aiActive ? '✨ AI உதவியாளர் ON' : aiOn ? '⚡ Offline (AI connect ஆகல)' : '⚡ Offline mode'}</span>
          <div className="date">{todayStr}</div>
        </div>
        <button className="pill-btn" onClick={() => say(summaryText())}>🔊<span>இன்றைய<br />நிலவரம்</span></button>
      </header>

      {tab === 'home' && (<>
        <section className="tiles">
          <button className="tile t-green" onClick={() => setTab('customers')}>
            <span className="t-ico">💰</span><span className="t-num">{rs(totalPending)}</span><span className="t-lbl">வர வேண்டியது · {owing.length} பேர்</span>
          </button>
          <button className={'tile ' + (overdue.length ? 't-orange' : 't-grey')} onClick={() => setTab('customers')}>
            <span className="t-ico">⏰</span><span className="t-num">{overdue.length}</span><span className="t-lbl">{OVERDUE_DAYS}+ நாள் பாக்கி</span>
          </button>
          <button className={'tile ' + (expiringSoon.length ? 't-red' : 't-grey')} onClick={() => setTab('stock')}>
            <span className="t-ico">📦</span><span className="t-num">{expiringSoon.length}</span><span className="t-lbl">Expire ஆகப்போவது</span>
          </button>
        </section>

        {monthStart && overdue.length > 0 && (
          <button className="banner" onClick={() => setTab('customers')}>📅 மாத ஆரம்பம்! பாக்கி உள்ள {overdue.length} பேருக்கு reminder அனுப்ப நல்ல நேரம் →</button>
        )}

        <section className="voice">
          {micButton(false)}
          {phase === 'listening' && <div className="interim">{interim ? `“${interim}”` : 'பேசுங்க…'}</div>}
          <div className="toggles">
            <button className={'toggle ' + (handsFree ? 'on' : '')} onClick={() => { const v = !handsFree; setHandsFree(v); if (v && phase === 'idle') startListening() }}>
              {handsFree ? '🔁 உரையாடல் mode ON' : '🔁 உரையாடல் mode'}
            </button>
            <button className="toggle" onClick={() => setMicLang(l => (l === 'ta-IN' ? 'en-IN' : 'ta-IN'))}>
              🗣 {micLang === 'ta-IN' ? 'தமிழ்' : 'English'}
            </button>
          </div>
          {handsFree && <div className="small">பதில் சொன்னதும் தானா கேக்கும் – கை தேவையில்ல. அமைதியா இருந்தா நின்னுடும்.</div>}
        </section>

        <section className="chat">
          {log.length === 0 && (
            <div className="bubble app">வணக்கம்! 🙏 மைக்கை தொட்டு தமிழில் பேசுங்க. கீழே உள்ள உதாரணங்களை தொட்டும் பார்க்கலாம்.</div>
          )}
          {log.map((m, i) => <div key={i} className={'bubble ' + m.who}>{m.who === 'me' ? '🗣 ' : ''}{m.text}</div>)}
          {phase === 'thinking' && <div className="bubble app typing"><span /><span /><span /></div>}
          {source && log.length > 0 && phase !== 'thinking' && <div className="src">{source === 'ai' ? '✨ AI' : '⚡ offline'}</div>}
          {aiError && tab === 'home' && <div className="src err">AI error: {aiError.slice(0, 240)}</div>}
          {reminders.length > 0 && (
            <div className="choices">{reminders.map(id => {
              const c = data.customers.find(x => x.id === id); if (!c) return null
              const bal = balanceOf(data, id)
              const msg = `வணக்கம் ${c.name}, ${shop}-ல உங்க பாக்கி ${ta(bal)}. வசதி இருக்கும்போது கொடுங்க. நன்றி 🙏`
              return <a key={id} className="act wa" href={waLink(c.phone, msg)} target="_blank" rel="noreferrer">💬 {c.name}-க்கு WhatsApp அனுப்பு</a>
            })}</div>
          )}
          {!aiActive && pending?.need === 'choose' && (
            <div className="choices">{pending.options.map(o => (
              <button key={o.id} onClick={() => { const p = pending.p; setPending(null); afterCustomer(p, o) }}>{o.nick ? `${o.nick} ${o.name}` : o.name} · {rs(balanceOf(data, o.id))}</button>
            ))}</div>
          )}
          {aiActive && aiAsk && phase !== 'thinking' && (
            <div className="choices">
              <button className="yes" onClick={() => { viaVoice.current = false; handleText('ஆமாம்') }}>✔ ஆமாம்</button>
              <button className="no" onClick={() => { viaVoice.current = false; handleText('இல்ல') }}>✖ இல்ல</button>
            </div>
          )}
          {!aiActive && (pending?.need === 'confirm' || pending?.need === 'new_customer') && (
            <div className="choices">
              <button className="yes" onClick={() => handlePending('ஆமாம்')}>✔ ஆமாம்</button>
              <button className="no" onClick={() => handlePending('இல்ல')}>✖ இல்ல</button>
            </div>
          )}
          {undo && <button className="undo" onClick={doUndo}>↩ தவறா? Undo – {undo.label}</button>}
        </section>

        <section className="examples">
          <div className="sec-title">இப்படி சொல்லலாம் (தொட்டு try பண்ணுங்க)</div>
          <div className="chips">
            {EXAMPLES.map(e => (
              <button key={e.label} className="chip" onClick={() => { viaVoice.current = false; handleText(e.text) }}>
                <span className="chip-ico">{e.icon}</span>
                <span><b>{e.label}</b><small>“{e.text}”</small></span>
              </button>
            ))}
          </div>
        </section>

        <form className="typebox" onSubmit={submitTyped}>
          <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="⌨️ அல்லது இங்கே type பண்ணுங்க…" />
          <button type="submit" aria-label="Send">➤</button>
        </form>
      </>)}

      {tab === 'customers' && (
        <section>
          <div className="page-head">
            <h2>👥 கடன் கணக்கு</h2>
            <div className="page-sub">மொத்தம் <b>{rs(totalPending)}</b> · {owing.length} பேர் தரணும்</div>
          </div>
          <input className="search" value={q} onChange={e => setQ(e.target.value)} placeholder="🔍 பெயர் தேடுங்க…" />
          <ul className="list">
            {filtered.map(r => {
              const msg = `வணக்கம் ${r.name}, ${shop}-ல உங்க பாக்கி ${ta(r.balance)}. வசதி இருக்கும்போது கொடுங்க. நன்றி 🙏`
              const late = r.balance > 0 && r.days > OVERDUE_DAYS
              return (
                <li key={r.id} className="row">
                  <div className="avatar" style={avatar(r.name)}>{r.name.charAt(0).toUpperCase()}</div>
                  <div className="who" onClick={() => editCustomer(r)}>
                    <b>{r.name}</b>{r.nick && <span className="nick"> · {r.nick}</span>}
                    <div>
                      {r.balance <= 0 ? <span className="tag ok">✓ பாக்கி இல்ல</span>
                        : late ? <span className="tag bad">⚠ {r.days} நாள் ஆச்சு</span>
                        : <span className="tag mid">{r.days === 0 ? 'இன்னைக்கு' : `${r.days} நாள்`}</span>}
                    </div>
                  </div>
                  <div className={'amt ' + (late ? 'red' : '')}>{rs(r.balance)}</div>
                  {r.balance > 0 && (
                    <div className="row-actions">
                      <a className="act wa" href={waLink(r.phone, msg)} target="_blank" rel="noreferrer">💬 WhatsApp நினைவூட்டல்</a>
                      <button className="act" onClick={() => editCustomer(r)}>✏️ விவரம்</button>
                    </div>
                  )}
                </li>
              )
            })}
            {filtered.length === 0 && <li className="empty">யாரும் இல்ல</li>}
          </ul>
          <p className="hint">💡 பெயரை தொட்டு nickname, WhatsApp number சேர்க்கலாம்</p>
        </section>
      )}

      {tab === 'stock' && (
        <section>
          <div className="page-head">
            <h2>📦 Expiry கவனிப்பு</h2>
            <div className="page-sub"><span className="dot red" /> Expired <span className="dot orange" /> 3 நாளுக்குள் <span className="dot green" /> OK</div>
          </div>
          <ul className="list">
            {stock.map(s => {
              const cls = s.left < 0 ? 'bad' : s.left <= 3 ? 'mid' : 'ok'
              const offer = `🎉 இன்னைக்கு ஸ்பெஷல்: ${s.product} தள்ளுபடி விலையில்! – ${shop}`
              return (
                <li key={s.id} className={'row stock ' + cls}>
                  <div className="avatar sq">{s.left < 0 ? '🚫' : s.left <= 3 ? '⏳' : '✅'}</div>
                  <div className="who">
                    <b>{s.product}</b>{s.qty ? <span className="nick"> · {s.qty}</span> : null}
                    <div className="small">Expiry: {fmtDate(s.expiry + 'T00:00:00')}</div>
                  </div>
                  <span className={'tag big ' + cls}>{s.left < 0 ? 'Expired' : s.left === 0 ? 'இன்னைக்கு' : `${s.left} நாள்`}</span>
                  {(s.left <= 2) && (
                    <div className="row-actions">
                      {s.left >= 0 && <a className="act offer" href={`https://wa.me/?text=${encodeURIComponent(offer)}`} target="_blank" rel="noreferrer">🏷 Offer போடு</a>}
                      {s.left < 0 && <span className="warn-txt">கடையிலிருந்து எடுத்துடுங்க!</span>}
                      <button className="act" onClick={() => stockOut({ product: s.product })}>✔ முடிஞ்சது</button>
                    </div>
                  )}
                </li>
              )
            })}
            {stock.length === 0 && <li className="empty">Stock எதுவும் இல்ல. “Aavin curd 20 packet expiry 25” என்று சொல்லுங்க</li>}
          </ul>
        </section>
      )}

      {tab === 'help' && (
        <section className="help">
          <div className="page-head"><h2>❔ எப்படி பயன்படுத்துவது?</h2></div>
          {[['📝 கடன் எழுத', '“Murugan, 2 kilo sugar, 100 ரூபாய் கடன்”'], ['💵 பணம் வந்ததும்', '“Murugan 200 கொடுத்தாரு”'], ['📦 Stock + expiry', '“Aavin curd 20 packet expiry 25”'], ['✔ Stock முடிந்தால்', '“Bread தீர்ந்துடுச்சு”'], ['❓ கேள்விகள்', '“யார் யார் காசு தரல?” · “மொத்தம் கடன் எவ்வளவு?” · “Selvi எவ்வளவு தரணும்?” · “என்ன expire ஆக போகுது?”']].map(([h, t]) => (
            <div key={h} className="help-card"><b>{h}</b><div>{t}</div></div>
          ))}
          <div className="help-card soft">
            <b>🛡 பாதுகாப்பு</b>
            <div>₹1,000-க்கு மேல் இருந்தால் “சரியா?” என்று கேட்கும் · புது customer-ஐ உறுதி செய்யும் · ஒவ்வொரு entry-க்கும் 10 வினாடி Undo · புரியலைன்னா திரும்ப கேட்கும்</div>
          </div>
          <div className="help-card">
            <b>{aiOn ? '✨ AI உதவியாளர்: ON' : '⚡ AI key not set'}</b>
            <div>{aiOn
              ? 'எதை வேணும்னாலும் கேளுங்க – கணக்கு, stock, business tips, பொது கேள்விகள். “உரையாடல் mode” ON பண்ணா கை தேவையில்லாம பேசலாம்.'
              : 'AI இல்லாமலும் கடன், வரவு, expiry, கேள்விகள் எல்லாம் வேலை செய்யும். ChatGPT மாதிரி பேச: project folder-ல .env file-ல GEMINI_API_KEY சேர்த்து restart பண்ணுங்க.'}</div>
          </div>
          {aiOn && <button className="act" onClick={async () => {
            setAiError('சோதிக்கிறேன்…')
            try { const j = await (await fetch('/api/status?check=1')).json(); setAiError(JSON.stringify({ model: j.model, ...j.test })) } catch (e) { setAiError(String(e)) }
          }}>🩺 AI சோதனை (test)</button>}
          {aiOn && aiError && <div className="small" style={{ wordBreak: 'break-all' }}>{aiError}</div>}
          <button className="link center" onClick={() => { if (window.confirm('Sample data-வுக்கு reset பண்ணலாமா?')) setData(resetData()) }}>Reset sample data</button>
        </section>
      )}

      {tab !== 'home' && <div className="fab-wrap">{micButton(true)}{phase === 'listening' && interim && <div className="fab-interim">“{interim}”</div>}</div>}
      {tab !== 'home' && toast && log.length > 0 && <div className="toast" onClick={() => setTab('home')}>{log[log.length - 1].who === 'app' ? '🔊 ' : '🗣 '}{log[log.length - 1].text}</div>}

      <nav className="bottom">
        {[['home', '🏠', 'முகப்பு'], ['customers', '👥', 'கடன்'], ['stock', '📦', 'Expiry'], ['help', '❔', 'உதவி']].map(([k, i, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            <span className="n-ico">{i}</span><span>{l}</span>
            {k === 'stock' && expiringSoon.length > 0 && <span className="badge">{expiringSoon.length}</span>}
            {k === 'customers' && overdue.length > 0 && <span className="badge">{overdue.length}</span>}
          </button>
        ))}
      </nav>
    </div>
  )
}
