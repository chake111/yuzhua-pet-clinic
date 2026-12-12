import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseRunning, prState, readPR, sqlChanges, validManifest } from '../../tools/release-preflight.mjs'

const head = 'a'.repeat(40)
const base = 'b'.repeat(40)
const digest = 'sha256:' + '3'.repeat(64)
const id = 'sha256:' + '4'.repeat(64)
const pr = { state: 'OPEN', isDraft: true, headRefOid: head, baseRefOid: base, baseRefName: 'main' }
const checks = ['backend', 'frontend', 'compose-build-and-smoke', 'Trivy FS Scan'].map(name => ({ name, bucket: 'pass' }))

test('PR polling retries interrupted reads twice and preserves authorization and check errors', async () => {
  const pauses = []
  const wait = async ms => pauses.push(ms)
  const interrupted = Object.assign(Error('gh'), { stderr: 'Post "https://api.github.com/graphql": EOF\n' })
  assert.equal(await readPR(async () => {
    if (pauses.length < 2) throw interrupted
    return 'ok'
  }, wait), 'ok')
  assert.deepEqual(pauses, [1000, 2000])
  await assert.rejects(readPR(async () => { throw interrupted }, wait), interrupted)
  for (const stderr of ['HTTP 403', 'required check failed']) {
    const fatal = Object.assign(Error('gh'), { stderr, code: 1 })
    await assert.rejects(readPR(async () => { throw fatal }, wait), fatal)
  }
  assert.deepEqual(pauses, [1000, 2000, 1000, 2000])
  const timeout = Object.assign(Error('gh'), { stderr: '', code: null, killed: true, signal: 'SIGTERM' })
  await assert.rejects(readPR(async () => { throw timeout }, wait), timeout)
  assert.deepEqual(pauses.slice(4), [1000, 2000])
  const cancelled = Object.assign(Error('gh'), { stderr: '', code: null, killed: false, signal: 'SIGTERM' })
  await assert.rejects(readPR(async () => { throw cancelled }, wait), cancelled)
  assert.equal(pauses.length, 6)
})

test('PR readiness requires all required checks at the reviewed head and base', () => {
  const status = (changes, list = checks) => prState({ ...pr, ...changes }, list, head, base)
  assert.equal(status({}), 'READY_FOR_REVIEW')
  assert.equal(status({}, checks.slice(1)), 'PENDING')
  for (const bucket of ['fail', 'skipping', 'cancel']) assert.equal(status({}, [...checks, { name: 'extra', bucket }]), 'FAILED')
  assert.equal(status({ headRefOid: base }), 'CHANGED')
  assert.equal(status({ baseRefOid: head }), 'CHANGED')
  assert.equal(status({ isDraft: false }), 'CHECKS_PASSED')
  assert.equal(status({ isDraft: false, reviewDecision: 'APPROVED', mergeStateStatus: 'CLEAN' }), 'READY_TO_MERGE')
})

test('deployment source matches main push, run attempt, SHA and both digests', () => {
  const run = { id: 42, run_attempt: 2, event: 'push', head_sha: head, head_branch: 'main', conclusion: 'success',
    head_repository: { full_name: 'chake111/yuzhua-pet-clinic' } }
  const data = { commit: head, run_id: '42', run_attempt: '2', backend: digest, web: digest }
  assert.ok(validManifest(data, run, head))
  for (const change of [{ run_attempt: 1 }, { head_sha: base }, { conclusion: 'failure' }, { event: 'workflow_dispatch' },
    { head_repository: { full_name: 'fork/repo' } }]) assert.equal(validManifest(data, { ...run, ...change }, head), false)
  assert.equal(validManifest({ ...data, backend: 'latest' }, run, head), false)
  const report = [base, digest, id, id, digest, id, id]
  assert.equal(parseRunning(report.join('\n')).commit, base)
  assert.throws(() => parseRunning(report.slice(0, -1).join('\n')))
  assert.throws(() => parseRunning([...report.slice(0, -1), digest].join('\n')))
})

test('migration review detects rollback, divergent and modified schema', () => {
  for (const [ancestor, direction] of [[base, 'forward'], [head, 'rollback'], ['other', 'diverged']]) {
    const change = sqlChanges(base, head, cmd => cmd === 'merge-base' ? ancestor : 'D\tsql/migrations/a.sql\nM\tsql/01_schema.sql')
    assert.equal(change.direction, direction)
    assert.equal(change.changes.length, 2)
  }
})
