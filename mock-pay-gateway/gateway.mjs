import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

const checkout = '/pay-mock/checkout/'
const json = (res, code, value) => res.writeHead(code, {'Content-Type':'application/json'}).end(JSON.stringify(value))
const sign = (secret, value) => createHmac('sha256', secret).update(value).digest('hex')
const token = () => randomBytes(24).toString('hex')
const iso = () => new Date().toISOString()

export function startGateway({file = '/data/gateway.sqlite', port = 8090, host = '0.0.0.0',
  secret, notifyUrl, faults = false, retryMs = 3000}) {
  if (!secret || secret.length < 32 || !notifyUrl) throw Error('请配置至少 32 字符的独立签名密钥和回调地址')
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS payments(
      payNo TEXT PRIMARY KEY, amount TEXT NOT NULL, expiresAt INTEGER NOT NULL, ticket TEXT UNIQUE NOT NULL,
      tradeNo TEXT UNIQUE, paidAt TEXT, refundNo TEXT UNIQUE, fault TEXT, notifications INTEGER DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_notify ON payments(notifications);
  `)
  const byNo = n => db.prepare('SELECT * FROM payments WHERE payNo=?').get(n)
  const view = row => ({
    payNo: row.payNo, amount: row.amount, tradeNo: row.tradeNo, paidAt: row.paidAt, refundNo: row.refundNo,
    status: row.refundNo ? 'REFUNDED' : row.paidAt ? 'PAID' : Date.now() >= row.expiresAt ? 'CLOSED' : 'PENDING',
    checkoutUrl: checkout + row.ticket
  })
  async function handle(req, res) {
    res.setHeader('Cache-Control','no-store')
    if (req.url === '/healthz') return json(res, 200, {ok: db.prepare('SELECT 1 AS ok').get().ok === 1})
    if (req.url.startsWith(checkout)) {
      const ticket = req.url.slice(checkout.length)
      let row = db.prepare('SELECT * FROM payments WHERE ticket=?').get(ticket)
      if (!row) return json(res,404,{})
      if (req.method === 'POST') {
        if (req.headers['sec-fetch-site'] === 'cross-site') return json(res,403,{})
        if (view(row).status === 'PENDING' || row.fault === 'late') {
          const notifications = row.fault === 'drop' ? 0 : row.fault === 'duplicate' ? 2 : 1
          db.prepare('UPDATE payments SET tradeNo=?, paidAt=?, notifications=? WHERE ticket=? AND paidAt IS NULL')
            .run(token(),iso(),notifications,ticket)
          row = byNo(row.payNo)
          void flush()
        }
      }
      const state = view(row).status
      const content = state === 'PENDING' ? '<form method="post"><button>确认模拟付款</button></form>'
        : state === 'CLOSED' ? '已过期' : state === 'REFUNDED' ? '已原路退回' : '已付款，请关闭此页返回预约核实结果。'
      return res.writeHead(200, {
        'Content-Type':'text/html; charset=utf-8', 'Referrer-Policy':'no-referrer',
        'Content-Security-Policy': "default-src 'none'; form-action 'self'; frame-ancestors 'self'"
      }).end(`<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><title>模拟收银台</title>
        <main><h2>模拟收银台</h2><p>仅演示，不会实际扣款。</p><h1>¥ ${row.amount}</h1>${content}</main></html>`)
    }
    if (req.method !== 'POST' || req.url !== '/private') return json(res,404,{})
    let raw = ''
    for await (const bytes of req) {
      raw += bytes
      if (raw.length > 4096) return json(res,413,{})
    }
    const given = Buffer.from(String(req.headers['x-signature'] ?? ''), 'hex')
    if (given.length !== 32 || !timingSafeEqual(given,Buffer.from(sign(secret,raw),'hex'))) return json(res,403,{})
    const {op, payNo, amount, expiresAt, refundNo, fault} = JSON.parse(raw)
    if (!/^[A-Za-z0-9]{1,48}$/.test(payNo) || !['create','query','refund','refundQuery','fault'].includes(op)) return json(res,400,{})
    if (op === 'create') {
      if (!/^\d{1,10}\.\d{2}$/.test(amount) || !Number.isSafeInteger(expiresAt)) return json(res,400,{})
      db.prepare('INSERT INTO payments(payNo,amount,expiresAt,ticket) VALUES(?,?,?,?) ON CONFLICT(payNo) DO NOTHING')
        .run(payNo,amount,expiresAt,token())
      const row = byNo(payNo)
      if (row.amount !== amount || row.expiresAt !== expiresAt) return json(res,409,{})
    }
    const row = byNo(payNo)
    if (!row) return json(res,200,{status:'MISSING', payNo})
    if (op === 'fault') {
      if (!faults || !['drop','duplicate','refundFail','refundTimeout','late','unknown','none'].includes(fault)) return json(res,403,{})
      db.prepare('UPDATE payments SET fault=? WHERE payNo=?').run(fault,payNo)
    }
    if (row.fault === 'unknown' && op === 'query') return json(res,503,{})
    if (op === 'refund') {
      if (!row.paidAt || !/^R[A-Za-z0-9]{1,47}$/.test(refundNo) || row.amount !== amount || (row.refundNo && row.refundNo !== refundNo)) return json(res,409,{})
      if (row.fault === 'refundFail') return json(res,503,{})
      db.prepare('UPDATE payments SET refundNo=? WHERE payNo=?').run(refundNo,payNo)
      if (row.fault === 'refundTimeout') return res.destroy()
    }
    return json(res,200,view(byNo(payNo)))
  }
  let busy = false, stopping = false
  async function flush() {
    if (busy || stopping) return
    busy = true
    try {
      for (const row of db.prepare('SELECT * FROM payments WHERE notifications>0 LIMIT 64').all()) {
        if (stopping) break
        const body = JSON.stringify(view(row))
        const reply = await fetch(notifyUrl, {method:'POST', headers:{'Content-Type':'application/json',
          'X-Signature':sign(secret,body)}, body, signal:AbortSignal.timeout(2000), redirect:'error'}).catch(()=>null)
        if (reply?.ok && await reply.text() === 'success' && !stopping) {
          db.prepare('UPDATE payments SET notifications=notifications-1 WHERE payNo=?').run(row.payNo)
        }
      }
    } finally {
      busy = false
    }
  }
  const server = createServer((req,res) => handle(req,res).catch(() => json(res,400,{})))
  const timer = setInterval(flush,retryMs)
  server.on('close', () => {stopping=true; clearInterval(timer); db.close()})
  return server.listen(port,host)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  startGateway({secret:process.env.MOCK_GATEWAY_SECRET, notifyUrl:process.env.MOCK_NOTIFY_URL,
    faults:process.env.MOCK_FAULTS === 'true'})
}
