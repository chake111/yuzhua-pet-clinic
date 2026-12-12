import { spawnSync, execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const { values } = parseArgs({ options: {
  repo: { type: 'string', default: '.' }, out: { type: 'string', default: 'output/workflow-governance/mysql' },
  label: { type: 'string' }, tmpfs: { type: 'boolean' }, rounds: { type: 'string', default: '3' }
} })
const cwd = resolve(values.repo, 'backend')
if (!/^[\w-]+$/.test(values.label ?? '')) throw Error('Specify --label')
if (!/^[1-3]$/.test(values.rounds)) throw Error('Expected --rounds 1, 2 or 3')
const out = resolve(values.out, values.label)
mkdirSync(resolve(out, '..'), { recursive: true })
mkdirSync(out)
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
const windows = process.platform === 'win32'
const results = []
const hash = s => createHash('sha256').update(s).digest('hex')
const fixture = () => hash(['MySqlITSupport', 'SchemaReplayIT'].map(name =>
  readFileSync(join(cwd, 'src/test/java/com/yuzhua/it/' + name + '.java'), 'utf8')).join('\n'))
const source = fixture()
const args = ['--batch-mode', '--no-transfer-progress', '-Dit.mysql.tmpfs=' + Boolean(values.tmpfs), 'verify']
function verifyBytecode() {
  const javap = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'javap') : 'javap'
  for (const name of ['MySqlITSupport', 'SchemaReplayIT']) {
    const code = execFileSync(javap, ['-p', '-v', '-cp', 'target/test-classes', 'com.yuzhua.it.' + name], { cwd, encoding: 'utf8' })
    const source = readFileSync(join(cwd, 'src/test/java/com/yuzhua/it/' + name + '.java'), 'utf8')
    for (const token of ['DELETE FROM', 'TRUNCATE TABLE', 'it.mysql.tmpfs', 'withTmpFs']) {
      assert.equal(code.includes(token), source.includes(token), 'Stale test bytecode in ' + name + ' for ' + token)
    }
    if (values.tmpfs) assert.ok(code.includes('withTmpFs'))
  }
}
for (let i = 1; i <= Number(values.rounds); i++) {
  assert.equal(source, fixture())
  const start = Date.now()
  const run = spawnSync(windows ? 'mvn.cmd' : 'mvn', args, { cwd, shell: windows, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const ms = Date.now() - start
  const log = run.stdout + '\n' + run.stderr
  writeFileSync(join(out, i + '.log'), log)
  if (run.status !== 0) throw run.error ?? Error('verify failed, see ' + out)
  verifyBytecode()
  assert.equal(source, fixture())
  const suites = [...log.matchAll(/Tests run: (\d+), Failures: 0, Errors: 0, Skipped: 0, Time elapsed: ([\d.]+) s -- in com.yuzhua.it.(\w+IT)/g)]
  assert.equal(suites.reduce((sum, s) => sum + Number(s[1]), 0), 46)
  const directory = join(cwd, 'target/failsafe-reports')
  const cases = readdirSync(directory).filter(f => /^TEST-.*IT\.xml$/.test(f)).flatMap(file =>
    [...readFileSync(join(directory, file), 'utf8').matchAll(/<testcase\b[^>]*\bname="([^"]+)"/g)].map(m => file + ':' + m[1])).sort()
  assert.equal(new Set(cases).size, 46)
  const identity = hash(JSON.stringify(cases))
  if (results.length) assert.equal(identity, results[0].identity)
  if (values.label !== 'M0') {
    const reference = JSON.parse(readFileSync(resolve(values.out, 'M0/summary.json'), 'utf8'))
    assert.equal(identity, reference.results[0].identity)
  }
  results.push({ ms, identity, logHash: hash(log), itMs: Math.round(suites.reduce((sum, s) => sum + Number(s[2]), 0) * 1000),
    startup: [...log.matchAll(/Container mysql:8.0 started in PT([\d.]+)S/g)].map(m => Number(m[1])) })
  console.log(values.label, i, ms, results.at(-1).itMs)
  writeFileSync(join(out, 'summary.json'), JSON.stringify({ sha, source, args, results }, null, 2) + '\n')
}
