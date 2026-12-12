import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { evidenceErrors } from './readme-evidence.mjs'

test('实测数据要链接存在的原始输出，保留配置阈值', () => {
  const valid = 'docs/test-evidence/20261201-load/results.json'
  const exists = file => file === valid
  assert.deepEqual(evidenceErrors('覆盖率门禁要求 80%。', exists), [])
  assert.deepEqual(evidenceErrors('默认 30 req/s。', exists), [])
  assert.deepEqual(evidenceErrors(`实测 QPS 42。[原始输出](${valid})`, exists), [])
  for (const link of ['', '[报告](docs/test-evidence/run/README.md)', '[原始输出](docs/test-evidence/../file.json)']) {
    assert.ok(evidenceErrors('实测 QPS 42。' + link, exists).length)
  }
})

test('README 的实测段落可定位到仓库内的原始结果', () => {
  const root = new URL('../../', import.meta.url)
  const markdown = readFileSync(new URL('README.md', root), 'utf8')
  const errors = evidenceErrors(markdown, file => statSync(new URL(file, root), { throwIfNoEntry: false })?.isFile())
  assert.deepEqual(errors, [])
})
