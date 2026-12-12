#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { mapLimit, workers } from './lib/task-pool.mjs'

const { positionals, values } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options: {
  serial: { type: 'boolean' }, workers: { type: 'string', default: '2' }
} })
const [level] = positionals
if (positionals.length !== 1 || !['l1', 'l2'].includes(level)) {
  console.error('Usage: node tools/run-check.mjs l1|l2 [--serial | --workers 1|2|3]')
  process.exit(2)
}
const count = values.serial ? 1 : workers(values.workers)
if (count > 3) throw Error('At most three check chains')
const root = path.resolve(import.meta.dirname, '..')
const windows = process.platform === 'win32'
const node = process.execPath
const cmd = name => name + (windows ? '.cmd' : '')
const step = (command, args, cwd = root, env = process.env) => ({ command, args, cwd, env })
const npm = script => step(cmd('npm'), ['--prefix', 'frontend', 'run', script])
const mvn = args => step(cmd('mvn'), args, path.join(root, 'backend'))
const coverage = lang => step(node, ['tools/check-diff-coverage.mjs', '--lang', lang,
  ...(lang === 'java' ? ['--jacoco', 'backend/target/site/jacoco/jacoco.xml'] : ['--lcov', 'frontend/coverage/lcov.info']),
  '--min', '80', ...(process.env.DIFF_BASE ? ['--base', process.env.DIFF_BASE] : [])])
const runner = process.env.FRONTEND_MUTATION_RUNNER || 'files'
const mutation = lang => step(node, ['tools/run-incremental-mutation.mjs', '--lang', lang, '--mode', 'enforce',
  ...(lang === 'ts' ? ['--runner', runner] : [])])

function repositoryChecks() {
  const env = { ...process.env }
  if (windows) {
    const gitExecPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()
    const gitTools = path.resolve(gitExecPath, '../../../usr/bin')
    if (existsSync(path.join(gitTools, 'bash.exe'))) {
      const key = Object.keys(env).find(k => k.toLowerCase() === 'path') ?? 'Path'
      env[key] = gitTools + path.delimiter + (env[key] ?? '')
    }
  }
  return [
    step(node, ['--test', '.github/scripts/*.test.mjs'], root, env),
    step(node, ['.github/scripts/check-workflow-policy.mjs']),
    step(node, ['.github/scripts/check-repository-history.mjs']),
    step(node, ['.github/scripts/check-deploy-contract.mjs']),
    step(node, ['.github/scripts/check-deploy-image-sync.mjs', '--self-test']),
    step(windows ? 'wsl.exe' : 'python3', [...(windows ? ['--exec', 'python3'] : []), '.github/scripts/deploy-release.test.py']),
    ...(level === 'l2' ? [step(cmd('npx'), ['--yes', 'jscpd'])] : []),
    step('docker', ['compose', 'config', '--quiet'])
  ]
}

const results = []
let exit = 0
async function run({ command, args, cwd, env }) {
  const name = (command === node ? 'node' : command) + ' ' + args.join(' ')
  console.log('\n> ' + name)
  const start = performance.now()
  let code = 1
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd, env, shell: windows && command.endsWith('.cmd'), stdio: 'inherit' })
      child.once('error', reject)
      child.once('close', value => resolve(value ?? 1))
    })
  } catch (error) {
    console.error(error.message)
  } finally {
    results.push({ name, ms: Math.round(performance.now() - start), code })
    if (code && !exit) exit = code
  }
}

const checks = level === 'l1'
  ? [[mvn(['test'])], ['api:check', 'typecheck', 'lint', 'style-guard', 'deadcode', 'test'].map(npm), repositoryChecks()]
  : [[mvn(['--batch-mode', '--no-transfer-progress', 'verify']), coverage('java')],
    [npm('verify:static'), npm('test:lcov-report'), coverage('ts'), npm('build'), npm('bundle-budget')], repositoryChecks()]

const started = performance.now()
async function chain(steps) {
  for (const task of steps) {
    if (exit) return
    await run(task)
  }
}
await mapLimit(checks, count, chain)
// 两个变异引擎独占重任务阶段，避免进程争用改变超时判定。
if (level === 'l2') await chain([mutation('java'), mutation('ts')])
console.table(results)
console.log(JSON.stringify({ level, workers: count, ms: Math.round(performance.now() - started), exit, results }))
process.exitCode = exit
