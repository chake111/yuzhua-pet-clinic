import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { http, login, ok, ports, slot, sql, version } from './local-fixture.mjs'

const rounds = Number(process.env.ROUNDS ?? 5)
assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 10)
const profile = process.env.PROFILE ?? 'off'
assert.ok(['on', 'off', 'degraded'].includes(profile))
const singleNode = ports[0] === ports[1]
const scenarios = [
  ['100/100', 100, 100],
  ['100/20', 100, 20],
  ['500/20', 500, 20],
  ['last-key', 100, 1],
  ...(singleNode ? [] : [['two-nodes', 100, 20]]),
  ['mixed', 50, 20]
]
const token = await login()
const prefix = 'sim' + randomUUID().slice(0, 8)
const firstPet = Number(sql(`
  INSERT INTO pet (user_id, name, species)
  WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<500)
  SELECT 1, CONCAT('${prefix}',n), '猫' FROM seq;
  SELECT MIN(id) FROM pet WHERE user_id=1 AND name LIKE '${prefix}%';`))
assert.ok(firstPet > 0)
const percentile = (values, p) => Math.round(values.sort((a,b) => a-b)[Math.ceil(p * values.length) - 1] ?? 0)
function lockCounters() {
  const counters = Object.fromEntries(sql("SHOW GLOBAL STATUS WHERE Variable_name IN ('Innodb_row_lock_time','Innodb_row_lock_waits')")
    .split('\n').map(line => line.split('\t')))
  return { ms: Number(counters.Innodb_row_lock_time), waits: Number(counters.Innodb_row_lock_waits) }
}

async function run(scenario, attempts, capacity, round) {
  const row = slot(capacity)
  const conditionVersion = await version(row)
  const same = scenario === 'last-key'
  const split = same || scenario === 'two-nodes' || scenario === 'mixed'
  const before = lockCounters()
  const start = performance.now()
  const requests = Array.from({ length: attempts }, (_, i) => {
    const ix = same ? 0 : i
    const body = { petId: firstPet + ix, doctorId: 1, scheduleId: row.id, symptom: '模拟挂号', conditionVersion }
    return http(split ? i % 2 : 0, '/client/appointment', token, body, prefix + '-' + row.id + '-' + ix)
  })
  const reads = scenario === 'mixed'
    ? Array.from({ length: attempts }, (_, i) => ok(i % 2, '/client/catalog/departments', token)) : []
  const [results] = await Promise.all([Promise.all(requests), Promise.all(reads)])
  const elapsedMs = Math.round(performance.now() - start)
  const after = lockCounters()
  const success = results.filter(x => x.code === 200)
  const full = results.filter(x => x.code === 400 && /号源已约满|号源不足|余号不足/.test(x.msg))
  const other = results.find(x => x.code !== 200 && !full.includes(x))
  const [left, queue, issued, ids, serials] = sql(`
    SELECT s.remain_num,s.last_queue_no,COUNT(a.id),COUNT(DISTINCT a.idem_key),COUNT(DISTINCT a.queue_no)
    FROM doctor_schedule s LEFT JOIN appointment a ON a.schedule_id=s.id
    WHERE s.id=${row.id} GROUP BY s.id;`).split('\t').map(Number)
  const p95 = percentile(success.map(r => r.elapsed), .95)
  const p99 = percentile(success.map(r => r.elapsed), .99)
  const result = { profile, ports, round, scenario, attempts, reads: reads.length, capacity, elapsedMs,
    success: success.length, full: full.length, other: attempts - success.length - full.length,
    allP95: percentile(results.map(r => r.elapsed), .95),
    rejectedP95: full.length ? percentile(full.map(r => r.elapsed), .95) : null,
    lockWaits: after.waits - before.waits, lockWaitMs: after.ms - before.ms,
    uniqueOrders: new Set(success.map(r => r.data.id)).size, left, queue, issued, ids, serials, p95, p99 }
  console.log(JSON.stringify(result))
  assert.ok(result.lockWaits >= 0 && result.lockWaitMs >= 0)
  assert.ok(result.allP95 >= 0 && (result.full ? result.rejectedP95 >= 0 : result.rejectedP95 === null))
  assert.equal(result.other, 0, other?.msg)
  assert.equal(result.success, same ? attempts : capacity)
  assert.equal(result.uniqueOrders, capacity)
  assert.deepEqual([left, queue, issued, ids, serials], [0, capacity, capacity, capacity, capacity])
  const original = await ok(1, '/client/appointment/resolve', token, undefined,
    prefix + '-' + row.id + '-' + (success[0].data.petId - firstPet), 'POST')
  assert.equal(original.id, success[0].data.id)
}
await run('warmup', 10, 10, 0)
for (let round = 1; round <= rounds; round++) {
  for (const args of scenarios) await run(...args, round)
}
