import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

const level = process.argv[2]
if (level !== 'l1' && level !== 'l2') {
  console.error('Usage: node tools/run-check.mjs l1|l2')
  process.exit(2)
}

const root = path.resolve(import.meta.dirname, '..')
const windows = process.platform === 'win32'
const npm = windows ? 'npm.cmd' : 'npm'
const mvn = windows ? 'mvn.cmd' : 'mvn'
const node = process.execPath

function run(command, args, cwd = root, env = process.env) {
  console.log(`\n> ${command} ${args.join(' ')}`)
  const result = spawnSync(command, args, {
    cwd,
    env,
    shell: windows && command.endsWith('.cmd'),
    stdio: 'inherit',
  })
  if (result.error) console.error(result.error.message)
  if (result.status !== 0) process.exit(result.status ?? 1)
}

function gateTests() {
  const env = { ...process.env }
  if (windows) {
    const gitExecPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()
    const gitTools = path.resolve(gitExecPath, '../../../usr/bin')
    if (existsSync(path.join(gitTools, 'bash.exe'))) {
      const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'Path'
      env[pathKey] = `${gitTools}${path.delimiter}${env[pathKey] ?? ''}`
    }
  }
  run(node, ['--test', '.github/scripts/*.test.mjs'], root, env)
  run(node, ['.github/scripts/check-workflow-policy.mjs'])
  run(node, ['.github/scripts/check-repository-history.mjs'])
  run(node, ['.github/scripts/check-deploy-contract.mjs'])
  run(node, ['.github/scripts/check-deploy-image-sync.mjs', '--self-test'])
  run(windows ? 'wsl.exe' : 'python3', [
    ...(windows ? ['--exec', 'python3'] : []), '.github/scripts/deploy-release.test.py',
  ])
}

if (level === 'l1') {
  run(mvn, ['test'], path.join(root, 'backend'))
  for (const step of ['api:check', 'typecheck', 'lint', 'style-guard', 'deadcode', 'test']) {
    run(npm, ['--prefix', 'frontend', 'run', step])
  }
  gateTests()
} else {
  run(mvn, ['--batch-mode', '--no-transfer-progress', 'verify'], path.join(root, 'backend'))
  run(npm, ['--prefix', 'frontend', 'run', 'verify'])
  run(npm, ['--prefix', 'frontend', 'run', 'test:lcov-report'])
  const base = process.env.DIFF_BASE ? ['--base', process.env.DIFF_BASE] : []
  run(node, ['tools/check-diff-coverage.mjs', '--lang', 'java', '--jacoco', 'backend/target/site/jacoco/jacoco.xml', '--min', '80', ...base])
  run(node, ['tools/check-diff-coverage.mjs', '--lang', 'ts', '--lcov', 'frontend/coverage/lcov.info', '--min', '80', ...base])
  for (const lang of ['java', 'ts']) {
    run(node, ['tools/run-incremental-mutation.mjs', '--lang', lang, '--mode', 'enforce'])
  }
  gateTests()
  run(windows ? 'npx.cmd' : 'npx', ['--yes', 'jscpd'])
}
run('docker', ['compose', 'config', '--quiet'])
