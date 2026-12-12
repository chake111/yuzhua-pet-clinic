import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { mapLimit, workers } from '../../tools/lib/task-pool.mjs'
import { httpChecks, requestDecision, targetOrigin, validateDoctors } from '../../tools/lib/verification-policy.mjs'
import { validateStack } from '../../tools/lib/isolated-stack.mjs'

test('screenshot selection rejects missing targets and prevents publishing a verification retry', t => {
  const run = (...args) => spawnSync(process.execPath, ['tools/screenshots.mjs', '--dry-run', ...args], {
    cwd: new URL('../../', import.meta.url), encoding: 'utf8'
  })
  const selected = run('--only', '23-admin-schedule,41-,42-')
  assert.equal(selected.status, 0, selected.stderr)
  assert.match(selected.stdout, /3\/32/)
  assert.notEqual(run('--only', '23-admin-schedule,missing-target').status, 0)
  const dir = mkdtempSync(join(tmpdir(), 'yz-verify-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'report.json')
  writeFileSync(file, JSON.stringify({ verify: true, selected: ['01-client-login.png'], failures: [] }))
  const retry = run('--failed-from', file)
  assert.notEqual(retry.status, 0)
  assert.match(retry.stderr, /--verify/)
  assert.notEqual(run('--verify', '--failed-from', file).status, 0)
})

test('browser pool bounds concurrency, preserves manifest order and drains failures', async () => {
  for (const input of ['0', '9', '1.5', '1x']) assert.throws(() => workers(input))
  let active = 0, peak = 0
  assert.deepEqual(await mapLimit([10, 1, 4], 2, async item => {
    peak = Math.max(peak, ++active)
    await delay(item)
    active--
    return item
  }), [10, 1, 4])
  assert.equal(peak, 2)
  let completed = 0
  await assert.rejects(mapLimit([1, 2, 3], 2, async n => {
    if (n === 1) throw Error('failed')
    await delay(5)
    completed++
  }), /failed/)
  assert.equal(completed, 2)
})

test('production allows only authorized sign-in and simulates the intended review locally', () => {
  const origin = targetOrigin('https://yuzhua-petclinic.top')
  assert.throws(() => targetOrigin(origin, true))
  for (const url of ['http://example.org', 'https://localhost@example.org', origin + '/unexpected']) {
    assert.throws(() => targetOrigin(url))
  }
  assert.equal(targetOrigin('http://127.0.0.1:8088/', true), 'http://127.0.0.1:8088')
  const decide = (method, path, flags) => requestDecision({ origin, role: 'user', ...flags }, method, origin + path)
  assert.equal(decide('GET', '/'), 'read')
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) assert.equal(decide(method, '/api/client/review'), 'block')
  assert.equal(decide('POST', '/api/client/auth/login'), 'block')
  assert.equal(decide('POST', '/api/client/auth/login', { login: true }), 'login')
  assert.equal(decide('POST', '/api/admin/auth/login', { login: true }), 'block')
  assert.equal(decide('POST', '/api/client/review', { review: true }), 'simulate')
  assert.equal(decide('POST', '/api/client/review', { review: true, role: 'admin' }), 'block')
  assert.equal(requestDecision({ origin }, 'GET', 'https://example.org'), 'block')
  const doctor = { consultationFee: 10, bookableRemain: 1 }
  assert.deepEqual(validateDoctors([doctor]), [doctor])
  assert.throws(() => validateDoctors([{ ...doctor, bookableRemain: 0 }]))
  assert.throws(() => validateDoctors([doctor, { ...doctor, consultationFee: 1 }]))
})

test('standalone flow refuses a shared volume, wrong port or separate API origin', () => {
  const project = 'yz-check-123-1'
  const base = 'http://127.0.0.1:18088'
  const services = {
    web: { ports: { '8080/tcp': [{ HostIp: '127.0.0.1', HostPort: '18088' }] } },
    db: { mounts: [{ Destination: '/var/lib/mysql', Name: project + '-mysql', Type: 'volume' }] },
    backend: { mounts: [{ Destination: '/app/uploads', Name: project + '-uploads', Type: 'volume' }] }
  }
  const verify = flags => validateStack({ project, base, apiBase: base + '/api', services, ...flags })
  verify()
  assert.throws(() => verify({ project: 'yuzhua' }))
  assert.throws(() => verify({ base: 'http://127.0.0.1:8088' }))
  assert.throws(() => verify({ apiBase: 'https://example.org/api' }))
  services.db.mounts[0].Name = 'yuzhua_mysql_data'
  assert.throws(() => verify())
})

test('nine probes validate the entry script, same-origin demo redirect and business responses', async t => {
  let invalid = false
  const server = createServer((req, res) => {
    const path = req.url
    if (path === '/') return res.end('<script type="module" src="/assets/index-abc.js"></script>')
    if (path === '/demo') {
      res.writeHead(301, { location: invalid ? 'https://example.org/demo/' : '/demo/' })
      return res.end()
    }
    if (path === '/demo/') return res.end('<a href="/admin/login?demo=doctor">doctor</a>')
    if (path.startsWith('/api/actuator/')) return res.end(JSON.stringify({ status: 'UP' }))
    if (path === '/healthz' || path === '/assets/index-abc.js') return res.end('ok')
    res.end(JSON.stringify({ code: invalid ? 500 : 200, data: { records: [{ bookableRemain: 1, consultationFee: 100 }] } }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const ok = await httpChecks(origin, true)
  assert.equal(ok.results.length, 9)
  assert.ok(ok.results.every(r => r.status === 'PASS'))
  invalid = true
  const bad = await httpChecks(origin, false)
  assert.deepEqual(bad.results.filter(r => r.status === 'FAIL').map(r => r.name), ['/', 'entry', '/demo', 'catalog', 'doctors'])
})
