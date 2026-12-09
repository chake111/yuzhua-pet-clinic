import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'deploy-sync.sh')
const IMAGE_TAG = 'a'.repeat(40)

function setup({ paths = ['compose.yaml', 'sql/01_schema.sql', 'deploy/observability'], newCompose = 'new-compose\n', hashOverride = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-deploy-sync-'))
  const deployDir = path.join(root, 'deploy')
  const sourceDir = path.join(root, 'source')
  for (const dir of [
    path.join(deployDir, 'sql'),
    path.join(deployDir, 'deploy/observability'),
    path.join(deployDir, '.deploy-staging'),
    path.join(sourceDir, 'sql'),
    path.join(sourceDir, 'deploy/observability'),
  ]) {
    fs.mkdirSync(dir, { recursive: true })
  }
  fs.writeFileSync(path.join(deployDir, 'compose.yaml'), 'old-compose\n')
  fs.writeFileSync(path.join(deployDir, 'sql/01_schema.sql'), 'old-schema\n')
  fs.writeFileSync(path.join(deployDir, '.env'), 'server-secret\n')
  fs.writeFileSync(path.join(deployDir, '.deploy-manifest.json'), '{}\n')
  fs.writeFileSync(path.join(deployDir, 'deploy/observability/prometheus.yml'), 'old-prom\n')
  fs.writeFileSync(path.join(sourceDir, 'compose.yaml'), newCompose)
  fs.writeFileSync(path.join(sourceDir, '.env'), 'bundled-secret\n')
  fs.writeFileSync(path.join(sourceDir, 'sql/01_schema.sql'), 'new-schema\n')
  fs.writeFileSync(path.join(sourceDir, 'deploy/observability/prometheus.yml'), 'new-prom\n')

  const pathsFile = path.join(root, 'paths.txt')
  fs.writeFileSync(pathsFile, `${paths.join('\n')}\n`)
  const bundle = path.join(root, 'bundle.tgz')
  execFileSync('tar', [
    '--force-local',
    '-czf',
    bundle.replace(/\\/g, '/'),
    '-T',
    pathsFile.replace(/\\/g, '/'),
  ], { cwd: sourceDir })
  const digest = hashOverride || crypto.createHash('sha256').update(newCompose).digest('hex')
  const shaFile = path.join(root, 'compose.sha256')
  fs.writeFileSync(shaFile, `${digest}\n`)
  const manifest = path.join(root, 'manifest.json')
  fs.writeFileSync(manifest, `${JSON.stringify({ commit: IMAGE_TAG, composeSha256: digest, paths }, null, 2)}\n`)
  return { root, deployDir, bundle, pathsFile, shaFile, manifest }
}

function invoke(fixture) {
  return spawnSync('bash', [SCRIPT, fixture.bundle, fixture.pathsFile, fixture.shaFile, fixture.manifest, IMAGE_TAG], {
    env: { ...process.env, DEPLOY_PATH: fixture.deployDir },
    encoding: 'utf8',
  })
}

test('sync installs bundle, backs up old files and writes manifest without touching .env', () => {
  const fixture = setup()
  const result = invoke(fixture)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.readFileSync(path.join(fixture.deployDir, 'compose.yaml'), 'utf8'), 'new-compose\n')
  assert.equal(fs.readFileSync(path.join(fixture.deployDir, 'sql/01_schema.sql'), 'utf8'), 'new-schema\n')
  assert.equal(fs.readFileSync(path.join(fixture.deployDir, 'deploy/observability/prometheus.yml'), 'utf8'), 'new-prom\n')
  assert.equal(fs.readFileSync(path.join(fixture.deployDir, '.env'), 'utf8'), 'server-secret\n')
  const parsed = JSON.parse(fs.readFileSync(path.join(fixture.deployDir, '.deploy-manifest.json'), 'utf8'))
  assert.equal(parsed.commit, IMAGE_TAG)
  const oldSha = crypto.createHash('sha256').update('old-compose\n').digest('hex')
  assert.equal(fs.readFileSync(path.join(fixture.deployDir, `compose.yaml.bak-${oldSha}`), 'utf8'), 'old-compose\n')
})

test('compose sha mismatch aborts before any managed file changes', () => {
  const fixture = setup({ hashOverride: 'f'.repeat(64) })
  const result = invoke(fixture)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /compose contract mismatch/)
  assert.equal(fs.readFileSync(path.join(fixture.deployDir, 'compose.yaml'), 'utf8'), 'old-compose\n')
  assert.equal(fs.readFileSync(path.join(fixture.deployDir, '.deploy-manifest.json'), 'utf8'), '{}\n')
})

test('.env in manifest is refused', () => {
  const fixture = setup({ paths: ['compose.yaml', '.env'] })
  const result = invoke(fixture)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /must never contain \.env/)
  assert.equal(fs.readFileSync(path.join(fixture.deployDir, '.env'), 'utf8'), 'server-secret\n')
})

test('traversal path in manifest is refused', () => {
  const fixture = setup()
  fs.writeFileSync(fixture.pathsFile, '../outside.txt\n')
  const result = invoke(fixture)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /unsafe bundle path/)
  assert.equal(fs.readFileSync(path.join(fixture.deployDir, 'compose.yaml'), 'utf8'), 'old-compose\n')
})
