import assert from 'node:assert/strict'
import { test } from 'node:test'
import { historyViolations } from './check-repository-history.mjs'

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
