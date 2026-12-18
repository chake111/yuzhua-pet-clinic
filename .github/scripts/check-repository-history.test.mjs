import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { approvedCommentRemoval, historyViolations } from './check-repository-history.mjs'

const old = ['docs/test-evidence/20260101-run/nested/result.log', 'docs/test-evidence/README.md']

test('rejects modifying, adding to, or removing files in an archived run', () => {
  for (const file of [old[0], 'docs/test-evidence/20260101-run/extra.log']) {
    assert.deepEqual(historyViolations(old, [file]), [file])
  }
  assert.deepEqual(historyViolations(old, [old[0], 'docs/test-evidence/20260102-run/result.log']), [old[0]])
})

test('allows a new run with the same day or a common name prefix and allows the evidence index', () => {
  assert.deepEqual(historyViolations(old, ['docs/test-evidence/20260101-run-2/result.log', old[1]]), [])
})

test('独立克隆可用本地基线，旧目录的未跟踪文件也会触发检查', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'clinic-history-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = { ...process.env, DIFF_BASE: '' }
  const entry = fileURLToPath(new URL('./check-repository-history.mjs', import.meta.url))
  const check = () => spawnSync(process.execPath, [entry], { cwd, env, encoding: 'utf8' })
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  git('init', '-q')
  const run = join(cwd, 'docs/test-evidence/20260101-run')
  mkdirSync(run, { recursive: true })
  writeFileSync(join(run, 'result.txt'), 'PASS')
  git('add', '.')
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'test: 归档基线')
  assert.equal(check().status, 0)
  writeFileSync(join(run, 'more.txt'), 'new')
  const invalid = check()
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /more\.txt/)
})

test('归档注释删除仅接受指定文件和方向一致的两个版本', () => {
  const file = 'docs/test-evidence/20261211-agent-context/evaluate.py'
  const before = 'b97cb23d14f972c94528b0ed90c10cc7e2550ff6'
  const after = 'f66d322d69657c63353a70c6d0025b0f6b5ce100'
  assert.ok(approvedCommentRemoval(file, before, after))
  assert.ok(!approvedCommentRemoval(file, after, before))
  assert.ok(!approvedCommentRemoval(file, before, '0'.repeat(40)))
  assert.ok(!approvedCommentRemoval(file + '.bak', before, after))
})
