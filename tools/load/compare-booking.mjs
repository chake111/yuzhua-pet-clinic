import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2] || 'docs/test-evidence/20261212-booking-consult'
const singleNode = process.argv[3] === '--single-node'
const profiles = singleNode ? { off: 5, on: 5 } : { off: 5, on: 5, degraded: 1 }
const scenarios = {
  '100/100': [100, 100], '100/20': [100, 20], '500/20': [500, 20], 'last-key': [100, 1],
  ...(singleNode ? {} : { 'two-nodes': [100, 20] }), mixed: [50, 20]
}
const recorded = {}
for (const [name, rounds] of Object.entries(profiles)) {
  const rows = readFileSync(join(dir, 'booking-' + name + '.jsonl'), 'utf8').trim()
    .split(/\r?\n/).map(text => JSON.parse(text)).filter(row => row.round !== 0)
  assert.equal(rows.length, rounds * Object.keys(scenarios).length)
  recorded[name] = {}
  for (const [scenario, [attempts, capacity]] of Object.entries(scenarios)) {
    const subset = rows.filter(row => row.scenario === scenario)
    assert.deepEqual(subset.map(r => r.round), Array.from({ length: rounds }, (_, i) => i + 1))
    for (const row of subset) {
      const success = scenario === 'last-key' ? attempts : capacity
      assert.equal(row.profile, name)
      assert.equal(row.ports[0] === row.ports[1], singleNode)
      assert.equal(row.attempts, attempts)
      assert.equal(row.reads, scenario === 'mixed' ? 50 : 0)
      assert.deepEqual([row.success, row.full, row.other], [success, attempts - success, 0])
      assert.equal(row.left, 0)
      for (const key of ['capacity', 'queue', 'issued', 'ids', 'serials', 'uniqueOrders']) assert.equal(row[key], capacity)
      assert.ok(row.p95 > 0 && row.p99 >= row.p95)
    }
    const sorted = subset.map(r => r.p95).sort((a, b) => a - b)
    recorded[name][scenario] = sorted[Math.floor(rounds / 2)]
  }
}
let pass = true
for (const scenario of Object.keys(scenarios)) {
  const before = recorded.off[scenario]
  const after = recorded.on[scenario]
  const change = 100 * (after / before - 1)
  if (after * 100 > before * 110) pass = false
  console.log([scenario, before, after, change.toFixed(1) + '%', recorded.degraded?.[scenario] ?? '-'].join('\t'))
}
assert.ok(pass, '至少一组成功 P95 中位数退化超过 10%，保留关闭预扣')
