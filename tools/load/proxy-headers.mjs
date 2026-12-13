import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

const local = '127.0.0.1'
const forged = '192.0.2.115'
const headers = {
  forwarded: 'for=' + forged, 'x-forwarded-for': forged, 'x-real-ip': forged,
  'x-forwarded-host': 'other.example', 'x-forwarded-port': '4333', 'x-forwarded-proto': 'https',
  cookie: 'yz-space=simulated'
}

function metadata(req) {
  const h = req.headers
  return JSON.stringify({
    ip: h['x-forwarded-for'], real: h['x-real-ip'], scheme: h['x-forwarded-proto'],
    forwarded: h.forwarded, forwardedHost: h['x-forwarded-host'], forwardedPort: h['x-forwarded-port'],
    host: h.host, origin: h.origin, cookieBound: h.cookie === 'yz-space=simulated'
  })
}

function backend() {
  const app = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(metadata(req))
  })
  app.on('upgrade', (req, socket) => {
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] +
      '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.end([
      'HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade',
      'Sec-WebSocket-Accept: ' + accept, 'X-Test-Headers: ' + Buffer.from(metadata(req)).toString('base64'),
      '', ''
    ].join('\r\n'))
  })
  return app
}

function upgrade(origin) {
  return new Promise((resolve, reject) => {
    const req = request(origin + '/api/ws/consult', {headers: {
      ...headers, origin, connection: 'Upgrade', upgrade: 'websocket',
      'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13'
    }})
    req.on('error', reject)
    req.on('response', res => { res.resume(); reject(new Error('WS ' + res.statusCode)) })
    req.on('upgrade', (res, socket) => {
      socket.destroy()
      resolve(JSON.parse(Buffer.from(res.headers['x-test-headers'], 'base64').toString()))
    })
    req.setTimeout(12000, () => req.destroy(new Error('upgrade timeout')))
    req.end()
  })
}

async function check(port, edge) {
  const host = local + ':' + port
  const origin = 'http://' + host
  const response = await fetch(origin + '/api/demo/workspaces', {
    method: 'POST', headers: { ...headers, origin }, signal: AbortSignal.timeout(12000)
  })
  assert.equal(response.status, 200)
  const rest = await response.json()
  const ws = await upgrade(origin)
  for (const item of [rest, ws]) {
    assert.equal(item.cookieBound, true)
    assert.equal(item.host, host)
    assert.equal(item.origin, origin)
    assert.equal(item.forwarded, undefined)
    assert.equal(item.ip, item.real)
    assert.equal(item.ip, edge ? response.headers.get('x-test-source') : local)
    assert.equal(item.ip.includes(forged), false)
    assert.equal(item.scheme, edge ? 'http' : undefined)
    assert.equal(item.forwardedHost, edge ? local : undefined)
    assert.equal(item.forwardedPort, edge ? String(port) : undefined)
  }
  console.log((edge ? '两层 Nginx' : 'Vite') + ' REST 与 WS 均保留同源地址和演示 Cookie，来源只取连接地址。')
}

if (process.argv[2] === 'echo') {
  assert.equal(process.env.PROXY_TEST_FIXTURE, 'proxy-only')
  backend().listen(8081, '0.0.0.0')
} else if (process.argv[2] === 'edge') {
  await check(15479, true)
} else {
  const app = backend().listen(0, local)
  await once(app, 'listening')
  process.env.BROWSER = 'none'
  process.env.VITE_BACKEND = 'http://' + local + ':' + app.address().port
  const { createServer: vite } = await import('../../frontend/node_modules/vite/dist/node/index.js')
  const root = fileURLToPath(new URL('../../frontend', import.meta.url))
  const server = await vite({ root, server: { open: false, host: local, port: 15479, strictPort: true } })
  try {
    await server.listen()
    await check(15479, false)
  } finally {
    await server.close()
    app.close()
  }
}
