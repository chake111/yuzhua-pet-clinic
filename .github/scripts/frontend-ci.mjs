import { spawn } from 'node:child_process'
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'

const root = fileURLToPath(new URL('../../', import.meta.url))
const frontend = join(root, 'frontend')
const output = join(root, 'output')
const node = process.execPath
const workers = Number(process.env.FRONTEND_CHECK_WORKERS ?? '1')
const paymentWorkers = process.env.PAYMENT_WORKERS ?? '1'
const mutationRunner = process.env.FRONTEND_MUTATION_RUNNER ?? 'command'
const missingPayment = process.env.FRONTEND_FAILURE_CASE === 'payment'
const base = process.env.DIFF_BASE || 'HEAD~1'
const results = []

if (![1, 2, 4].includes(workers)) throw new Error('FRONTEND_CHECK_WORKERS requires 1, 2 or 4')

async function run(label, command, args, cwd = root) {
  const started = performance.now()
  const chunks = []
  let status = 1
  try {
    status = await new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
      child.stdout.on('data', (chunk) => chunks.push(chunk))
      child.stderr.on('data', (chunk) => chunks.push(chunk))
      child.once('error', reject)
      child.once('close', (code) => resolve(code ?? 1))
    })
    if (status !== 0) throw new Error(`${label} exited with ${status}`)
  } finally {
    const ms = Math.round(performance.now() - started)
    results.push({ label, ms, status })
    console.log(`::group::${label} (${(ms / 1000).toFixed(2)}s)`)
    process.stdout.write(Buffer.concat(chunks))
    console.log('::endgroup::')
  }
}

function npm(script) {
  return run(script, 'npm', ['run', script], frontend)
}

async function paymentRegression() {
  const address = 'http://127.0.0.1:4173'
  const logPath = join(output, 'playwright', 'vite-preview.log')
  mkdirSync(join(output, 'playwright'), { recursive: true })
  const fd = openSync(logPath, 'w')
  let preview
  try {
    preview = spawn(node, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
      cwd: frontend, stdio: ['ignore', fd, fd]
    })
  } finally {
    closeSync(fd)
  }
  const stopped = new Promise((resolve) => {
    preview.once('error', resolve)
    preview.once('close', resolve)
  })
  try {
    const deadline = performance.now() + 30_000
    while (preview.exitCode === null && performance.now() < deadline) {
      if (stripVTControlCharacters(readFileSync(logPath, 'utf8')).includes(address)) {
        const response = await fetch(address, { signal: AbortSignal.timeout(1_000) }).catch(() => null)
        await response?.body?.cancel()
        if (response?.ok && preview.exitCode === null) {
          await run('payment', node, ['frontend/tests/payment-ticket.browser.mjs', '--base-url', address, '--workers', paymentWorkers,
            ...(missingPayment ? ['--simulate-missing-request'] : [])])
          await run('design-rules', node, ['frontend/tests/design-rules.browser.mjs', address])
          return
        }
      }
      await delay(250)
    }
    throw new Error(`Vite preview failed to start\n${readFileSync(logPath, 'utf8')}`)
  } finally {
    if (preview.pid && preview.exitCode === null && preview.signalCode === null) preview.kill()
    await stopped
  }
}

const chains = [
  async () => {
    await npm('build')
    await npm('bundle-budget')
    await paymentRegression()
  },
  () => run('stryker', node, ['tools/run-incremental-mutation.mjs', '--lang', 'ts', '--mode', 'enforce', '--runner', mutationRunner]),
  async () => {
    await npm('test:lcov-report')
    await run('diff-coverage', node, ['tools/check-diff-coverage.mjs', '--lang', 'ts', '--lcov', 'frontend/coverage/lcov.info', '--base', base, '--min', '80'])
  },
  () => npm('lint'),
  () => npm('typecheck'),
  async () => {
    await npm('api:check')
    await npm('style-guard')
    await npm('deadcode')
  },
  async () => {
    await run('repository-tests', node, ['--test', '.github/scripts/*.test.mjs'])
    await run('workflow-policy', node, ['.github/scripts/check-workflow-policy.mjs'])
    await run('repository-history', node, ['.github/scripts/check-repository-history.mjs'])
    await run('deploy-contract', node, ['.github/scripts/check-deploy-contract.mjs'])
    await run('deploy-image-sync', node, ['.github/scripts/check-deploy-image-sync.mjs', '--self-test'])
    await run('deploy-rollback', 'python3', ['.github/scripts/deploy-release.test.py'])
  },
  () => run('jscpd', 'npx', ['--yes', 'jscpd'])
]

const queue = chains.values()
await Promise.all(Array.from({ length: workers }, async () => {
  for (const chain of queue) {
    try {
      await chain()
    } catch (error) {
      console.error(error.message)
      process.exitCode = 1
    }
  }
}))

const timings = {
  workers, paymentWorkers: Number(paymentWorkers), mutationRunner,
  mutationWorkers: Number(process.env.STRYKER_CONCURRENCY ?? '4'),
  cacheMode: process.env.FRONTEND_CACHE_MODE ?? 'warm',
  npmCacheHit: process.env.NPM_CACHE_HIT === 'true',
  playwrightCacheHit: process.env.PLAYWRIGHT_CACHE_HIT === 'true',
  tasks: results
}
mkdirSync(output, { recursive: true })
writeFileSync(join(output, 'frontend-ci-timings.json'), `${JSON.stringify(timings, null, 2)}\n`)
if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = results.map(({ label, ms, status }) => `| ${label} | ${(ms / 1000).toFixed(2)} | ${status} |`)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## 前端任务耗时\n\n| 任务 | 秒 | 退出码 |\n| --- | ---: | ---: |\n${rows.join('\n')}\n`)
}
