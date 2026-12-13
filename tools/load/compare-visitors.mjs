import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2] || 'docs/test-evidence/20261212-resource-limits'
const profiles = JSON.parse(readFileSync(join(dir, 'cpu.json'), 'utf8'))
assert.deepEqual(profiles.map(p => p.name), ['baseline', 'jit', 'sql', 'combined', 'candidate'])
const quantile = (values, p) => [...values].sort((a, b) => a - b)[Math.ceil(p * values.length) - 1]
console.log('profile\tcreate P95\tfirst 5 median\tlast 5 median\t15 median\tworst\tCPU seconds\tthrottled periods')
for (const { name, before, after } of profiles) {
  const rows = readFileSync(join(dir, name + '.jsonl'), 'utf8').trim().split(/\r?\n/).map(row => JSON.parse(row))
  assert.equal(rows.length, 20)
  for (const [index, r] of rows.entries()) {
    const create = index < 5
    assert.equal(r.mode, create ? 'create' : 'mixed')
    assert.equal(r.round, create ? index + 1 : index - 4)
    assert.equal(r.visitors, create ? 2 : 10)
    assert.equal(r.ms.length, r.visitors)
    assert.ok(r.ms.every(ms => Number.isInteger(ms) && ms > 0))
    if (!create) {
      assert.equal(r.p95, quantile(r.ms, 0.95))
      for (const key of ['pets', 'home', 'doctors']) assert.ok(r.routes[key] > 0 && r.routes[key] <= r.p95 + 1)
    }
  }
  const requests = rows.slice(5).map(r => r.p95)
  const cpu = (after.usage_usec - before.usage_usec) / 1e6
  assert.ok(cpu > 0)
  console.log([name, quantile(rows.slice(0, 5).flatMap(r => r.ms), 0.95),
    quantile(requests.slice(0, 5), 0.5), quantile(requests.slice(-5), 0.5),
    quantile(requests, 0.5), Math.max(...requests), cpu.toFixed(3),
    (after.nr_throttled - before.nr_throttled) + '/' + (after.nr_periods - before.nr_periods)].join('\t'))
}
