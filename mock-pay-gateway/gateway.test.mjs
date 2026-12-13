import test from 'node:test'
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { createHmac, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { startGateway } from './gateway.mjs'

test('独立账本持久化、重复及丢失通知、签名和退款中断恢复', async t => {
  const secret = randomBytes(32).toString('hex')
  const sign = data => createHmac('sha256', secret).update(data).digest('hex')
  const seen = []
  const notify = createServer(async (req,res) => {
    let text = ''
    for await (const bytes of req) text += bytes
    assert.equal(req.headers['x-signature'],sign(text))
    seen.push(JSON.parse(text).payNo)
    res.end('success')
  })
  notify.listen(0,'127.0.0.1')
  await once(notify,'listening')
  const addr = s => 'http://127.0.0.1:' + s.address().port
  const directory = new URL('../backend/target/mock-test/',import.meta.url)
  mkdirSync(directory,{recursive:true})
  const file = fileURLToPath(new URL(randomBytes(8).toString('hex')+'.db',directory))
  const settings = {secret,file,
    notifyUrl:addr(notify), port:0, host:'127.0.0.1', retryMs:30, faults:true}
  let server = startGateway(settings)
  t.after(() => {notify.close();server.close()})
  await once(server,'listening')
  async function post(op, payNo, rest = {}) {
    const body = JSON.stringify({op,payNo,...rest})
    const res = await fetch(addr(server)+'/private',{method:'POST',headers:{'x-signature':sign(body)},body})
    assert.equal(res.status,200)
    return res.json()
  }
  const data = {expiresAt:Date.now()+60000, amount:'45.00'}
  const check = await fetch(addr(server)+'/private',{method:'POST',body:'{}'})
  assert.equal(check.status,403)
  for (const fault of ['duplicate','drop']) {
    const a = await post('create',fault,data)
    assert.deepEqual(await post('create',fault,data),a)
    await post('fault',fault,{fault})
    await fetch(addr(server)+a.checkoutUrl,{method:'POST'})
    await fetch(addr(server)+a.checkoutUrl,{method:'POST'})
    assert.equal((await post('query',fault)).status,'PAID')
  }
  for (let i=0;i<100 && seen.length<2;i++) await pause(30)
  assert.deepEqual(seen,['duplicate','duplicate'])
  server.close()
  await once(server,'close')
  server = startGateway(settings)
  await once(server,'listening')
  assert.equal((await post('query','drop')).status,'PAID')
  await post('fault','drop',{fault:'refundTimeout'})
  const refund = {amount:data.amount,refundNo:'Rdrop'}
  await assert.rejects(post('refund','drop',refund))
  const confirmed = await post('refundQuery','drop',refund)
  assert.equal(confirmed.status,'REFUNDED')
  assert.equal(confirmed.refundNo,'Rdrop')
  await post('fault','drop',{fault:'none'})
  assert.deepEqual(await post('refund','drop',refund),confirmed)
})
