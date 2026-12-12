import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const meta = 'frontend/tests/meta/'
const release = meta + 'release-config.test.mjs'
const startup = meta + 'startup.test.mjs'
const demo = '.github/scripts/demo-preload.test.mjs'
const nginx = 'deploy/nginx/default.conf'
const ci = '.github/workflows/'
const cases = [
  [578, release, 'Nginx separates', nginx, '31536000, immutable', '3600'],
  [578, release, 'Nginx separates', nginx, 'location /.vite/ {\n        return 404;', 'location /.vite/ {\n        return 200;'],
  [579, release, 'Web build publishes', nginx, 'gzip_static on;', 'gzip_static off;'],
  [580, release, 'Compose accepts', 'compose.yaml', 'YUZHUA_WEB_IMAGE', 'OTHER_IMAGE'],
  [581, release, 'PR validation remains', ci + 'ci.yml', 'contents: read', 'contents: write'],
  [582, release, 'Scheduled scans keep', ci + 'security.yml', 'vuln,misconfig,secret', 'vuln,misconfig'],
  [582, release, 'Scheduled scans keep', ci + 'security.yml', '[java-kotlin, javascript-typescript]', '[java-kotlin]'],
  [583, release, 'Trivy exceptions', '.github/CODEOWNERS', '/.trivy*', '/.trivy.yaml'],
  [584, '.github/scripts/run-check.test.mjs', 'L0 excludes', 'frontend/package.json',
    '"test:fast": "node --test tests/*.test.mjs"', '"test:fast": "node --test tests/*.test.mjs tests/meta/*.test.mjs"'],
  [598, demo, 'Landing skips', 'deploy/demo/index.html', 'conn.saveData === true', 'false'],
  [598, demo, 'Landing skips', 'deploy/demo/index.html', 'io.unobserve(entry.target);', ''],
  [599, startup, 'Home prefetch', 'frontend/index.html', 'b.code===200', 'true'],
  [600, startup, 'Boot shell', 'frontend/index.html', 'class="boot-shell"', 'class="boot-shell"><h1>test</h1'],
  [601, startup, 'Superseded navigation', 'frontend/src/components/RouteProgressBar.vue', 'height: 2px;', 'height: 3px;'],
  [603, release, 'Deployment requires', ci + 'deploy.yml', 'name: production', 'name: preview'],
  [604, meta + 'status-dictionary.test.mjs', 'Status dictionaries', 'frontend/src/views/client/Login.vue',
    '<script setup lang="ts">', '<script setup lang="ts">\nconst duplicate = {0:"未支付",1:"已支付"};'],
  [613, release, 'Schema uses', 'sql/01_schema.sql', 'CREATE TABLE `department` (', 'CREATE TABLE `department` (\n  `icon_color` VARCHAR(12),'],
  [614, release, 'WebSocket access logs', nginx, '$request_method $uri $status', '$request_method $request_uri $status'],
  [615, release, 'Smoke exhaustion', ci + 'deploy.yml', 'test "$ok" -eq 1', 'true'],
  [619, '.github/scripts/run-check.test.mjs', 'CI runs repository', '.github/scripts/frontend-ci.mjs',
    "'--self-test'", "'--skip-test'"],
  [619, '.github/scripts/run-check.test.mjs', 'CI runs repository', '.github/scripts/frontend-ci.mjs',
    "'--mode', 'enforce'", "'--mode', 'advisory'"],
  [394, meta + 'design-structure.test.mjs', '品牌、动作', 'frontend/src/styles/main.css', '--color-primary: #ff385c;', '--color-primary: #ff385d;'],
  [421, 'frontend/tests/nginx-headers.test.mjs', 'default.conf', nginx, 'limit_conn ws_conn 32;', 'limit_conn ws_conn 33;'],
]

const runner = `
import fs from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { syncBuiltinESMExports } from 'node:module'
const [file, input, before, after] = JSON.parse(process.env.PROBE)
const original = fs.readFileSync
let hits = 0
fs.readFileSync = function (path, ...args) {
  const value = original.call(this, path, ...args)
  if (typeof value !== 'string' || typeof path === 'number') return value
  if (resolve(path instanceof URL ? fileURLToPath(path) : path) !== resolve(input)) return value
  const source = value.replaceAll('\\r\\n', '\\n')
  if (!source.includes(before)) throw new Error('unmatched input')
  hits++
  return source.replace(before, () => after)
}
syncBuiltinESMExports()
await import(pathToFileURL(resolve(file)).href)
process.on('exit', () => { if (hits === 0) process.exitCode = 99 })
`

function exercise(file, input, before, after, title, negative) {
  const env = { ...process.env, PROBE: JSON.stringify([file, input, before, after]) }
  delete env.NODE_TEST_CONTEXT
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval', runner],
    { cwd: root, env, encoding: 'utf8', timeout: 60000 })
  const log = child.stdout || ''
  const outcome = log.split(/\r?\n/).find(s => /^(?:not )?ok \d+ - /.test(s) && s.includes(title))
  assert.equal(child.status, negative ? 1 : 0, child.stderr || log.slice(-700))
  assert.ok(outcome?.startsWith(negative ? 'not ok ' : 'ok '), title + ' ' + log.slice(-450))
  if (negative) assert.match(log, /ERR_ASSERTION/, log.slice(-700))
}

for (const [key, file, title, input, before, after] of cases) {
  exercise(file, input, before, before, title, false)
  exercise(file, input, before, after, title, true)
  console.log('DETECTED', key, input, JSON.stringify(before), '->', JSON.stringify(after))
}
exercise('frontend/tests/nginx-headers.test.mjs', nginx, '31536000, immutable', '3600', 'default.conf', false)
console.log('CONTROL 421 stayed green for a broken asset TTL detected by 578')
