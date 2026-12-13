import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const base = process.env.CLINIC_TEST_URL
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/)
const width = Number(process.env.VISITORS_PER_ROUND || 2)
assert.ok(Number.isInteger(width) && width > 0 && width <= 4)
const rounds = Number(process.env.MIXED_LOAD_ROUNDS || 5)
assert.ok(Number.isInteger(rounds) && rounds >= 5 && rounds <= 50)
const all = []
const cookieSet = new Set()
const ids = new Set()
async function request(route, visitor, data, auth = false) {
  const start = performance.now()
  const headers = { 'X-Yuzhua-Demo': '1', 'Content-Type': 'application/json' }
  if (visitor) headers.cookie = visitor.cookie
  if (auth) headers.Authorization = 'Bearer ' + visitor.token
  const response = await fetch(base + '/api/' + route, {
    headers, method: data ? 'POST' : 'GET', body: data && JSON.stringify(data),
    signal: AbortSignal.timeout(30000), redirect: 'error'
  })
  assert.equal(response.status, 200)
  const envelope = await response.json()
  assert.equal(envelope.code, 200, route + ' ' + envelope.msg)
  return { value: envelope.data, ms: Math.round(performance.now() - start),
    cookie: response.headers.get('set-cookie')?.split(';')[0] }
}

const create = () => request('demo/workspaces', null, {})
async function identify(result) {
  assert.ok(result.value.enabled && result.cookie)
  assert.equal(cookieSet.has(result.cookie) || ids.has(result.value.id), false)
  ids.add(result.value.id)
  cookieSet.add(result.cookie)
  const login = await request('demo/session', result, { role: 'OWNER' })
  const user = { cookie: result.cookie, token: login.value.token }
  const pets = await request('client/pet', user, null, true)
  assert.equal(pets.value.length, 2)
  user.petId = pets.value[0].id
  all.push(user)
}
const p95 = values => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1]
for (let round = 1; round <= 5; round++) {
  // Keep creation below the single-origin limit of ten per minute.
  if ((round - 1) * width && (round - 1) * width % (Math.floor(10 / width) * width) === 0) {
    await delay(61000 - (Date.now() % 60000))
  }
  const results = await Promise.all(Array.from({ length: width }, create))
  await Promise.all(results.map(identify))
  console.log(JSON.stringify({ mode: 'create', round, visitors: width, ms: results.map(t => t.ms) }))
}
assert.equal(new Set(all.map(v => v.petId)).size, all.length)
for (let round = 1; round <= rounds; round++) {
  const samples = await Promise.all(all.map(async visitor => {
    const start = performance.now()
    const [home, pets, search] = await Promise.all([request('client/catalog/home', visitor),
      request('client/pet', visitor, null, true), request('client/catalog/doctors?hasSlots=true', visitor)])
    assert.ok(home.value)
    assert.equal(pets.value[0].id, visitor.petId)
    assert.ok(search.value.total > 0)
    return { elapsed: Math.round(performance.now() - start), home: home.ms, pets: pets.ms, doctors: search.ms }
  }))
  const ms = samples.map(s => s.elapsed)
  const routes = Object.fromEntries(['home', 'pets', 'doctors'].map(k => [k, p95(samples.map(s => s[k]))]))
  console.log(JSON.stringify({ mode: 'mixed', visitors: all.length, round, p95: p95(ms), ms, routes }))
}
