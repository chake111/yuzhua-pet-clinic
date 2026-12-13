import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { stripVTControlCharacters } from 'node:util'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
export async function freePort() {
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const { port } = socket.address()
  await new Promise(resolve => socket.close(resolve))
  return port
}

export async function withPreview(port, run) {
  const target = port ?? await freePort()
  if (!Number.isInteger(target) || target < 1 || target > 65535) throw Error('Invalid preview port')
  const address = 'http://127.0.0.1:' + target
  const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1',
    '--port', String(target), '--strictPort'], { cwd: join(root, 'frontend'), env: { ...process.env, BROWSER: 'none' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  const stopped = new Promise(resolve => {
    preview.once('error', error => { log += error.message; resolve() })
    preview.once('close', resolve)
  })
  for (const stream of [preview.stdout, preview.stderr]) stream.on('data', chunk => { log += chunk })
  try {
    const deadline = Date.now() + 30_000
    while (preview.pid && preview.exitCode === null && Date.now() < deadline) {
      if (stripVTControlCharacters(log).includes(address + '/')) {
        const response = await fetch(address, { signal: AbortSignal.timeout(1000) }).catch(() => null)
        await response?.body?.cancel()
        if (response?.ok && preview.exitCode === null) return await run(address)
      }
      await delay(200)
    }
    throw Error('Vite preview failed to start\n' + log)
  } finally {
    if (preview.pid && preview.exitCode === null && preview.signalCode === null) preview.kill()
    await stopped
    const dir = join(root, 'output/playwright')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'vite-preview-' + target + '.log'), log)
  }
}
