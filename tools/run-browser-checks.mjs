import { spawn } from 'node:child_process'
import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { mapLimit, workers } from './lib/task-pool.mjs'
import { withPreview } from './lib/preview.mjs'

const { values } = parseArgs({ options: {
  'skip-build': { type: 'boolean' }, only: { type: 'string' }, port: { type: 'string' },
  workers: { type: 'string', default: '4' }
} })
const count = workers(values.workers)
if (values.only !== undefined && !['payment', 'design'].includes(values.only)) throw Error('Expected --only payment|design')
const suites = values.only ? [values.only] : ['payment', 'design']
const cwd = resolve(import.meta.dirname, '..')
function run(command, args) {
  const start = Date.now()
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, shell: command.endsWith('.cmd'), stdio: 'inherit' })
    child.once('error', reject)
    child.once('close', status => {
      console.log(args[0] + ' ' + (Date.now() - start) + 'ms exit=' + status)
      if (status === 0) resolve()
      else reject(Error(args[0] + ' failed'))
    })
  })
}

if (!values['skip-build']) await run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--prefix', 'frontend', 'run', 'build'])
await withPreview(values.port === undefined ? undefined : Number(values.port), async address => {
  const payment = Math.min(4, Math.max(1, count - (suites.length - 1)))
  await mapLimit(suites, count, suite => run(process.execPath, suite === 'payment'
    ? ['frontend/tests/payment-ticket.browser.mjs', '--base-url', address, '--workers', String(payment)]
    : ['frontend/tests/design-rules.browser.mjs', address]))
})
