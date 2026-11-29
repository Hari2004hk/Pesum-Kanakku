// Run with: npm test
import { parse, matchCustomers, nameKey, parseYesNo, parseNumberOnly } from './parser.js'

const today = new Date(2026, 10, 23) // 23 Nov 2026
let pass = 0, fail = 0
function check(label, got, exp) {
  const ok = Object.entries(exp).every(([k, v]) => {
    const g = got[k]
    if (v instanceof Date) return g instanceof Date && g.toDateString() === v.toDateString()
    return g === v
  })
  if (ok) pass++; else { fail++; console.log('FAIL', label, '\n  got:', got, '\n  exp:', exp) }
}

check('english credit', parse('Murugan, 2 kilo sugar, 100 rupees, credit', today), { action: 'credit', customer: 'murugan', amount: 100 })
check('tamil script credit', parse('முருகன் 2 கிலோ சர்க்கரை 100 ரூபாய் கடன்', today), { action: 'credit', customer: 'முருகன்', amount: 100 })
check('tanglish payment', parse('Murugan 200 kuduthaaru', today), { action: 'payment', customer: 'murugan', amount: 200 })
check('tamil payment', parse('செல்வி 300 ரூபாய் கொடுத்தாங்க', today), { action: 'payment', customer: 'செல்வி', amount: 300 })
check('tamil number word', parse('Ravi nooru rupees credit', today), { action: 'credit', customer: 'ravi', amount: 100 })
check('missing amount', parse('Kumar sugar credit', today), { action: 'credit', customer: 'kumar', amount: null })
check('stock expiry', parse('Aavin curd 20 packet expiry 25th', today), { action: 'add_stock', product: 'aavin curd', quantity: 20, expiry: new Date(2026, 10, 25) })
check('stock expiry past day -> next month', parse('Bread 10 expiry 5', today), { action: 'add_stock', product: 'bread', expiry: new Date(2026, 11, 5) })
check('stock date format', parse('Paneer 5 expiry 02/12', today), { action: 'add_stock', product: 'paneer', expiry: new Date(2026, 11, 2) })
check('sold out', parse('Bread sold out', today), { action: 'stock_out', product: 'bread' })
check('tamil sold out', parse('பிரட் தீர்ந்துடுச்சு', today), { action: 'stock_out', product: 'பிரட்' })
check('who unpaid tamil', parse('யார் யார் காசு தரல', today), { action: 'query_unpaid' })
check('who unpaid tanglish', parse('yaar yaar kaasu tharala', today), { action: 'query_unpaid' })
check('total', parse('மொத்தம் கடன் எவ்வளவு', today), { action: 'query_total' })
check('customer balance', parse('Selvi evvalavu tharanum', today), { action: 'query_customer', customer: 'selvi' })
check('expiry query', parse('என்ன expire ஆக போகுது', today), { action: 'query_expiry' })
check('summary', parse('இன்றைய summary', today), { action: 'summary' })
check('empty', parse('', today), { action: 'unknown' })

check('qty not money', parse('Kumar 2 kilo sugar credit', today), { action: 'credit', customer: 'kumar', amount: null })
check('qty and money', parse('Kumar 2 kilo sugar 120 credit', today), { action: 'credit', amount: 120 })
const customers = [{ id: 1, name: 'Murugan', nick: 'Bus stand' }, { id: 2, name: 'Selvi' }, { id: 3, name: 'Ravi' }]
const m1 = matchCustomers('முருகன்', customers); check('tamil→english match', { n: m1.length, id: m1[0]?.id }, { n: 1, id: 1 })
const m2 = matchCustomers('muruga', customers); check('fuzzy match', { n: m2.length }, { n: 1 })
const m3 = matchCustomers('செல்வி', customers); check('selvi tamil', { id: m3[0]?.id }, { id: 2 })
const m4 = matchCustomers('kannan', customers); check('no match', { n: m4.length }, { n: 0 })
const two = [...customers, { id: 4, name: 'Murugan', nick: 'School' }]
check('two murugans', { n: matchCustomers('Murugan', two).length }, { n: 2 })
check('yes', { v: parseYesNo('ஆமாம்') }, { v: true })
check('no', { v: parseYesNo('illa') }, { v: false })
check('number only', { v: parseNumberOnly('இருநூறு') }, { v: 200 })
console.log('keys:', nameKey('முருகன்'), nameKey('Murugan'))
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
