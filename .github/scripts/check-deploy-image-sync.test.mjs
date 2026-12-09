import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyzeImageSync } from './check-deploy-image-sync.mjs'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-deploy-image-sync.mjs')
const BACKEND_ID = 'sha256:'.concat('a'.repeat(64))
const WEB_ID = 'sha256:'.concat('b'.repeat(64))

function input(overrides = {}) {
  return {
    services: {
      backend: { expected: BACKEND_ID, actual: BACKEND_ID },
      web: { expected: WEB_ID, actual: WEB_ID },
    },
    ...overrides,
  }
}

function assertCodes(result, codes) {
  assert.equal(result.ok, false)
  assert.deepEqual(result.errors.map((error) => error.split(' ')[0]), codes)
}

function runCli(json) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'image-sync-'))
  const file = path.join(dir, 'image-sync.json')
  fs.writeFileSync(file, typeof json === 'string' ? json : `${JSON.stringify(json)}\n`)
  return spawnSync(process.execPath, [SCRIPT, file], { encoding: 'utf8' })
}

test('matching image ids pass', () => {
  const result = analyzeImageSync(input())
  assert.equal(result.ok, true)
  assert.deepEqual(result.errors, [])
})

test('only the drifted service is reported', () => {
  const result = analyzeImageSync(input({
    services: {
      backend: { expected: BACKEND_ID, actual: BACKEND_ID },
      web: { expected: WEB_ID, actual: 'sha256:'.concat('c'.repeat(64)) },
    },
  }))
  assertCodes(result, ['IMAGE-SYNC-MISMATCH:'])
  assert.match(result.errors[0], /^IMAGE-SYNC-MISMATCH: web /)
})

test('missing container is reported as missing, not mismatch', () => {
  const result = analyzeImageSync(input({
    services: {
      backend: { expected: BACKEND_ID, actual: '' },
      web: { expected: WEB_ID, actual: WEB_ID },
    },
  }))
  assertCodes(result, ['IMAGE-SYNC-MISSING:'])
  assert.match(result.errors[0], /^IMAGE-SYNC-MISSING: backend /)
})

test('empty expected image id is rejected', () => {
  const result = analyzeImageSync(input({
    services: {
      backend: { expected: BACKEND_ID, actual: BACKEND_ID },
      web: { expected: '', actual: WEB_ID },
    },
  }))
  assertCodes(result, ['IMAGE-SYNC-INVALID:'])
  assert.match(result.errors[0], /^IMAGE-SYNC-INVALID: web /)
})

test('expected image id that is not a docker image id is rejected', () => {
  const result = analyzeImageSync(input({
    services: {
      backend: { expected: 'yuzhua-backend:local', actual: BACKEND_ID },
      web: { expected: WEB_ID, actual: WEB_ID },
    },
  }))
  assertCodes(result, ['IMAGE-SYNC-INVALID:'])
  assert.match(result.errors[0], /^IMAGE-SYNC-INVALID: backend /)
})

test('service missing from the report is rejected instead of skipped', () => {
  const result = analyzeImageSync({ services: { backend: { expected: BACKEND_ID, actual: BACKEND_ID } } })
  assertCodes(result, ['IMAGE-SYNC-INVALID:'])
  assert.match(result.errors[0], /^IMAGE-SYNC-INVALID: web /)
})

test('error detail keeps both ids so drift can be diagnosed', () => {
  const drifted = 'sha256:'.concat('c'.repeat(64))
  const result = analyzeImageSync(input({
    services: {
      backend: { expected: BACKEND_ID, actual: BACKEND_ID },
      web: { expected: WEB_ID, actual: drifted },
    },
  }))
  assert.match(result.errors[0], new RegExp(`web expected=${WEB_ID} actual=${drifted}$`))
})

test('id comparison ignores the sha256 prefix', () => {
  const result = analyzeImageSync(input({
    services: {
      backend: { expected: 'a'.repeat(64), actual: BACKEND_ID },
      web: { expected: WEB_ID, actual: 'b'.repeat(64) },
    },
  }))
  assert.equal(result.ok, true)
})

test('cli exits 0 and prints passed on a consistent report', () => {
  const result = runCli(input().services)
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /\[check-deploy-image-sync\] passed/)
})

test('cli exits 1 and prints every error on drift', () => {
  const result = runCli({
    backend: { expected: BACKEND_ID, actual: '' },
    web: { expected: WEB_ID, actual: 'sha256:'.concat('c'.repeat(64)) },
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /IMAGE-SYNC-MISSING: backend/)
  assert.match(result.stderr, /IMAGE-SYNC-MISMATCH: web/)
})

test('cli rejects unparsable input', () => {
  const result = runCli('{not json')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /IMAGE-SYNC-INPUT/)
})

test('cli self-test runs without an input file', () => {
  const output = execFileSync(process.execPath, [SCRIPT, '--self-test'], { encoding: 'utf8' })
  assert.match(output, /\[check-deploy-image-sync\] self-test passed/)
})
