import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { parseArgs } from 'node:util'
import assert from 'node:assert/strict'
import { freePort } from './lib/preview.mjs'
import { verifyStack } from './lib/isolated-stack.mjs'

const { values } = parseArgs({ options: { compare: { type: 'boolean' }, only: { type: 'string' } } })
const suites = ['screenshots', 'skeleton', 'verify', 'flow']
if (values.only && !suites.includes(values.only)) throw Error('Invalid isolated suite')
const selected = name => !values.only || values.only === name
const root = resolve(import.meta.dirname, '..')
const project = 'yz-check-' + randomBytes(8).toString('hex')
const out = join(root, 'output/workflow-governance', project)
mkdirSync(out, { recursive: true })
const port = await freePort()
const base = 'http://127.0.0.1:' + port
const override = join(out, 'compose.override.yml')
const emptyEnv = join(out, 'empty.env')
writeFileSync(emptyEnv, '')
writeFileSync(override, [
  'services:', '  web:', '    ports: !override', '      - "127.0.0.1:' + port + ':8080"',
  '  db:', '    volumes:', '      - ./tools/screenshots.prepare.sql:/docker-entrypoint-initdb.d/03-shots.sql:ro',
  '  backend:', '    environment:', '      YUZHUA_PAY_TIMEOUT_MINUTES: "600"', ''
].join('\n'))
const secret = () => randomBytes(32).toString('hex')
const env = {
  ...process.env, COMPOSE_PROJECT_NAME: project, COMPOSE_PROFILES: '',
  YUZHUA_MYSQL_ROOT_PASSWORD: secret(), YUZHUA_DB_PASSWORD: secret(), YUZHUA_JWT_SECRET: secret(),
  YUZHUA_MYSQL_VOLUME: project + '-mysql', YUZHUA_UPLOADS_VOLUME: project + '-uploads',
  YUZHUA_BACKEND_IMAGE: project + '-backend:local', YUZHUA_WEB_IMAGE: project + '-web:local',
  YUZHUA_ALLOWED_ORIGINS: base, YUZHUA_DEMO_PASSWORD: '123456', DEMO_PASSWORD: '123456',
  DOCTOR_USER: 'doctor11', CLIENT_USER: 'zhangsan', ADMIN_USER: 'admin'
}
const compose = (...args) => execFileSync('docker', ['compose', '--env-file', emptyEnv, '-p', project,
  '-f', 'compose.yaml', '-f', override, ...args], { cwd: root, env, encoding: 'utf8', stdio: args[0] === 'config' ? 'pipe' : 'inherit' })
const config = JSON.parse(compose('config', '--format', 'json'))
assert.equal(config.name, project)
assert.equal(config.volumes.mysql_data.name, env.YUZHUA_MYSQL_VOLUME)
assert.equal(config.volumes.uploads_data.name, env.YUZHUA_UPLOADS_VOLUME)
assert.deepEqual(config.services.web.ports.map(p => [p.host_ip, String(p.published)]), [['127.0.0.1', String(port)]])
const timings = []
function run(script, ...args) {
  const start = Date.now()
  let exit = 1
  try {
    execFileSync(process.execPath, ['tools/' + script + '.mjs', ...args], { cwd: root, env, stdio: 'inherit' })
    exit = 0
  } finally {
    timings.push({ script, args, ms: Date.now() - start, exit })
    writeFileSync(join(out, 'timings.json'), JSON.stringify(timings, null, 2) + '\n')
  }
}
console.log('Isolated output', out)
try {
  compose('up', '-d', '--build', '--wait', '--wait-timeout', '360', 'web')
  verifyStack(base, base + '/api', project)
  const captureTime = new Date().toISOString()
  let reference
  for (const workers of values.compare ? ['1', '4'] : ['4']) {
    if (selected('screenshots')) {
      const report = join(out, 'screenshots-' + workers + '.json')
      run('screenshots', '--base', base, '--workers', workers, '--verify', '--report', report,
        ...(values.compare ? ['--capture-time', captureTime] : []))
      const sample = JSON.parse(readFileSync(report, 'utf8'))
      const dimensions = report => report.results.map(r => [r.file, r.size])
      assert.equal(sample.results.length, 32)
      if (reference) {
        assert.equal(sample.snapshot, reference.snapshot)
        assert.deepEqual(dimensions(sample), dimensions(reference))
        const changed = sample.results.filter((r, i) => r.sha256 !== reference.results[i].sha256).map(r => r.file)
        const comparison = { captureTime, identical: sample.results.length - changed.length, changed }
        writeFileSync(join(out, 'screenshots-compare.json'), JSON.stringify(comparison, null, 2) + '\n')
        console.log('PNG SHA-256 对照', comparison)
      }
      reference = sample
    }
    if (selected('skeleton')) {
      const dir = join(out, 'skeleton-' + workers)
      run('skeleton_check', '--base-url', base, '--workers', workers, '--out', dir,
        ...(values.compare && workers === '4' ? ['--compare', join(out, 'skeleton-1/summary.json')] : []))
      const report = JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'))
      assert.equal(report.assertions.passed, 4)
    }
  }
  if (selected('verify')) run('prod-verify', '--base-url', base, '--allow-login', '--skip-https-headers', '--out', join(out, 'verify'))
  if (selected('flow')) run('main_flow_browser', '--standalone', '--base-url', base)
} finally {
  compose('down', '--volumes')
  for (const tag of [env.YUZHUA_BACKEND_IMAGE, env.YUZHUA_WEB_IMAGE]) {
    try {
      execFileSync('docker', ['image', 'rm', tag], { stdio: 'pipe' })
    } catch {
      console.warn('未清理或未创建本轮临时镜像', tag)
    }
  }
}
