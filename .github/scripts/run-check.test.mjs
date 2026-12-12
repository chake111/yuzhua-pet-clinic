import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const root = new URL('../../', import.meta.url)
const read = file => readFileSync(new URL(file, root), 'utf8')
const scripts = JSON.parse(read('frontend/package.json')).scripts
const staticChecks = ['api:check', 'typecheck', 'lint', 'style-guard', 'deadcode']
const gates = [
  'node --test .github/scripts/*.test.mjs',
  'node .github/scripts/check-workflow-policy.mjs',
  'node .github/scripts/check-repository-history.mjs',
  'node .github/scripts/check-deploy-contract.mjs',
  'node .github/scripts/check-deploy-image-sync.mjs --self-test',
  'python3 .github/scripts/deploy-release.test.py',
]
const compose = 'docker compose config --quiet'

function trace(level, platform, fail = '', base = '', serial = false, runner = '') {
  const entry = JSON.parse(read('package.json')).scripts['check:' + level]
  assert.equal(entry, 'node tools/run-check.mjs ' + level)
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval', `
    import cp from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    import { basename } from 'node:path'
    import { writeSync } from 'node:fs'
    Object.defineProperty(process, 'platform', { value: process.argv[2] })
    cp.execFileSync = () => '/git/mingw64/libexec/git-core'
    const { EventEmitter } = await import('node:events')
    cp.spawn = (file, args, options) => {
      const cmd = file === process.execPath ? 'node' : file.replace(/\\.cmd$/, '')
      if (cmd === 'mvn' && basename(options.cwd) !== 'backend') throw Error(options.cwd)
      if (options.shell !== file.endsWith('.cmd')) throw Error(file)
      writeSync(1, 'TRACE ' + [cmd, ...args].join(' ') + '\\n')
      const child = new EventEmitter()
      setImmediate(() => child.emit('close', args.includes(process.env.FAIL_STEP) ? 13 : 0))
      return child
    }
    syncBuiltinESMExports()
    process.argv = ['node', 'tools/run-check.mjs', process.argv[1], ...(process.env.SERIAL === 'true' ? ['--serial'] : [])]
    await import('./tools/run-check.mjs')
  `, level, platform], { cwd: root, env: { ...process.env, DIFF_BASE: base, FAIL_STEP: fail, SERIAL: String(serial), FRONTEND_MUTATION_RUNNER: runner }, encoding: 'utf8' })
  assert.equal(child.status, fail ? 13 : 0, child.stderr)
  return child.stdout.split(/\r?\n/).filter(line => line.startsWith('TRACE '))
    .map(line => line.slice(6).replace(/^wsl\.exe --exec /, ''))
}

test('L0 excludes repository meta tests and frontend verify includes them before building', () => {
  assert.equal(scripts['test:fast'], 'node --test tests/*.test.mjs')
  assert.equal(scripts.test, scripts['test:fast'] + ' tests/meta/*.test.mjs')
  assert.equal(scripts['verify:static'], staticChecks.map(name => 'npm run ' + name).join(' && '))
  assert.equal(scripts.verify, 'npm run verify:static && npm run test && npm run build && npm run bundle-budget')
  for (const name of ['arch/ArchitectureRulesTest', 'arch/BrandSourceTest', 'contract/OpenApiContractTest', 'contract/EndpointAuthMatrixTest']) {
    const source = read('backend/src/test/java/com/yuzhua/' + name + '.java')
    const declaration = source.indexOf('class ' + name.split('/')[1])
    assert.ok(declaration > 0 && /^@Tag\("meta"\)\s*$/m.test(source.slice(0, declaration)), name)
  }
})

test('L1 runs the complete check set on Windows and Linux in bounded chains', () => {
  const expected = ['mvn test', ...[...staticChecks, 'test'].map(step => 'npm --prefix frontend run ' + step), ...gates, compose]
  for (const os of ['linux', 'win32']) {
    const steps = trace('l1', os)
    assert.deepEqual(steps.toSorted(), expected.toSorted())
    assert.deepEqual(steps.slice(0, 2), expected.slice(0, 2))
    assert.deepEqual(trace('l1', os, '', '', true), expected)
  }
})

test('L2 runs LCOV once and keeps coverage, build, mutation, repository and compose gates', () => {
  for (const [os, base, runner] of [['linux', 'feature-base', ''], ['win32', '', 'command']]) {
    const tail = base ? ' --base ' + base : ''
    const expected = [
      'mvn --batch-mode --no-transfer-progress verify',
      'node tools/check-diff-coverage.mjs --lang java --jacoco backend/target/site/jacoco/jacoco.xml --min 80' + tail,
      'npm --prefix frontend run verify:static',
      'npm --prefix frontend run test:lcov-report',
      'node tools/check-diff-coverage.mjs --lang ts --lcov frontend/coverage/lcov.info --min 80' + tail,
      'npm --prefix frontend run build', 'npm --prefix frontend run bundle-budget',
      ...gates, 'npx --yes jscpd', compose,
      'node tools/run-incremental-mutation.mjs --lang java --mode enforce',
      'node tools/run-incremental-mutation.mjs --lang ts --mode enforce --runner ' + (runner || 'files')
    ]
    assert.deepEqual(trace('l2', os, '', base, true, runner), expected)
    const parallel = trace('l2', os, '', base, false, runner)
    assert.deepEqual(parallel.toSorted(), expected.toSorted())
    assert.deepEqual(parallel.slice(-2), expected.slice(-2))
  }
  assert.equal(JSON.parse(read('.jscpd.json')).threshold, 3)
})

test('the first failure drains active tasks and skips remaining gates', () => {
  assert.deepEqual(trace('l2', 'linux', 'verify', '', true), ['mvn --batch-mode --no-transfer-progress verify'])
  for (const fail of ['verify:static', 'test:lcov-report', 'bundle-budget', '.github/scripts/*.test.mjs', 'jscpd', 'compose']) {
    const steps = trace('l2', 'win32', fail)
    assert.ok(steps.some(s => s.includes(fail)))
    assert.ok(!steps.some(s => s.includes('mutation.mjs')))
  }
  assert.ok(trace('l2', 'linux', 'java').some(s => s.includes('jacoco')))
  assert.ok(trace('l1', 'win32', 'lint').some(s => s.endsWith('lint')))
})

test('CI runs repository tests before policy, deployment and image self-checks', async () => {
  const ci = read('.github/workflows/ci.yml')
  assert.match(ci, /frontend-ci\.mjs --mode checks/)
  assert.match(ci, /frontend-ci\.mjs --mode mutation/)
  const runner = read('.github/scripts/frontend-ci.mjs')
  const source = runner.slice(runner.indexOf('const chains ='), runner.indexOf('const queue ='))
  const commands = []
  const chains = runInNewContext(source + '\nchains', {
    npm: async () => {},
    paymentRegression: async () => {},
    mode: 'checks', node: 'node', mutationRunner: 'command', base: 'base',
    run: async (_, executable, args) => { commands.push([executable, ...args].join(' ')) },
  })
  const groups = []
  for (const chain of chains) {
    const start = commands.length
    await chain()
    const checks = commands.slice(start).filter(cmd => cmd.includes('.github/scripts/'))
    if (checks.length) groups.push(checks)
  }
  assert.deepEqual(groups, [gates])
  assert.ok(commands.includes('npx --yes jscpd'))
  assert.ok(commands.includes('node tools/check-diff-coverage.mjs --lang ts --lcov frontend/coverage/lcov.info --base base --min 80'))
  assert.ok(!commands.some(c => c.includes('mutation.mjs')))
  const mutation = runInNewContext(source + '\nchains', {
    mode: 'mutation', node: 'node', mutationRunner: 'files',
    run: async (_, executable, args) => [executable, ...args].join(' '),
  })
  assert.equal(mutation.length, 1)
  assert.equal(await mutation[0](), 'node tools/run-incremental-mutation.mjs --lang ts --mode enforce --runner files')
})
