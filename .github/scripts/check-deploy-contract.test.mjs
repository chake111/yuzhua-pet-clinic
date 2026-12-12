import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { analyzeDeployContract, runDeployContractCheck } from './check-deploy-contract.mjs'

const nginxConf = 'server {\n    listen 8080;\n    server_name _;\n}\n'
const webDockerfile = [
  'FROM nginx:1.30-alpine',
  'USER nginx',
  'RUN nginx \\',
  ' && wget -q -O /dev/null http://127.0.0.1:8080/healthz \\',
  ' && nginx -s quit',
  'HEALTHCHECK --interval=30s \\',
  '  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1',
  '',
].join('\n')
const composeYaml = [
  'services:',
  '  web:',
  '    ports:',
  '      - "127.0.0.1:8088:8080"',
  '    healthcheck:',
  '      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]',
  '  db:',
  '    volumes:',
  '      - ./sql/01_schema.sql:/docker-entrypoint-initdb.d/01_schema.sql:ro',
  '',
].join('\n')
const bundle = { schemaVersion: 1, paths: ['compose.yaml', 'sql/01_schema.sql'] }

function input(overrides = {}) {
  return {
    nginxConf,
    webDockerfile,
    composeYaml,
    bundle,
    fileExists: () => true,
    ...overrides,
  }
}

test('最终运行阶段分别使用 app 和 nginx，站点监听 8080', () => {
  const root = new URL('../../', import.meta.url)
  for (const [path, user] of [['backend/Dockerfile', 'app'], ['deploy/web/Dockerfile', 'nginx']]) {
    const dockerfile = readFileSync(new URL(path, root), 'utf8')
    const stage = dockerfile.split(/^[ \t]*FROM[ \t]+/im).at(-1)
    const users = [...stage.matchAll(/^[ \t]*USER[ \t]+(\S+)/gim)]
    assert.equal(users.at(-1)?.[1], user, path)
  }
  const contract = runDeployContractCheck({ repoDir: fileURLToPath(root) })
  assert.ok(contract.ok, contract.errors.join('\n'))
  assert.deepEqual(contract.ports.nginx, [8080])
})

test('consistent contract passes all four port checks', () => {
  const result = analyzeDeployContract(input())
  assert.equal(result.ok, true)
  assert.deepEqual(result.ports, {
    nginx: [8080],
    dockerHealthcheck: [8080],
    dockerBuildProbe: [8080],
    composeTarget: [8080],
    composeHealthcheck: [8080],
  })
})

test('nginx listen port drift is rejected', () => {
  const result = analyzeDeployContract(input({ nginxConf: nginxConf.replace('listen 8080', 'listen 8081') }))
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((error) => error.startsWith('PORT-MISMATCH')))
})

test('compose published target port drift is rejected', () => {
  const result = analyzeDeployContract(input({ composeYaml: composeYaml.replace('8088:8080', '8088:8081') }))
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((error) => error.startsWith('PORT-MISMATCH')))
})

test('Dockerfile build probe drift is rejected', () => {
  const drifted = webDockerfile.replace('RUN nginx \\\n && wget -q -O /dev/null http://127.0.0.1:8080', 'RUN nginx \\\n && wget -q -O /dev/null http://127.0.0.1:8081')
  const result = analyzeDeployContract(input({ webDockerfile: drifted }))
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((error) => error.startsWith('PORT-MISMATCH')))
})

test('bind mount missing from deploy bundle is rejected', () => {
  const withObservability = `${composeYaml}      - ./deploy/observability/prometheus.yml:/etc/prometheus/prometheus.yml:ro\n`
  const result = analyzeDeployContract(input({ composeYaml: withObservability }))
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((error) => error.includes('BUNDLE-MISSING') && error.includes('deploy/observability')))
})

test('privileged container port is rejected even when all ports agree', () => {
  const normalized = (text) => text.replace(/8080/g, '80')
  const result = analyzeDeployContract(input({
    nginxConf: normalized(nginxConf),
    webDockerfile: normalized(webDockerfile),
    composeYaml: normalized(composeYaml),
  }))
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((error) => error.startsWith('PORT-PRIVILEGED')))
  assert.equal(result.errors.some((error) => error.startsWith('PORT-MISMATCH')), false)
})

test('missing bundle file is rejected', () => {
  const result = analyzeDeployContract(input({ fileExists: () => false }))
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((error) => error.startsWith('BUNDLE-FILE-MISSING')))
})

test('ambiguous listen directive is rejected', () => {
  const duplicated = nginxConf.replace('    listen 8080;', '    listen 8080;\n    listen 8081;')
  const result = analyzeDeployContract(input({ nginxConf: duplicated }))
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((error) => error.startsWith('PORT-AMBIGUOUS')))
})
