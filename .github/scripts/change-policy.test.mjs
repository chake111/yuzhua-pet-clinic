import assert from 'node:assert/strict'
import { test } from 'node:test'
import { invalidCommit, migrationViolations } from './change-policy.mjs'

test('校验主题中的中文与完整消息中的跳过标记', () => {
  for (const message of ['fix(ui)!: 修正时间', 'test: 添加闰年边界\n\n上下文']) {
    assert.equal(invalidCommit(message), false)
  }
  for (const message of ['fix: update\n\n中文正文', '修改时间', 'fix: 修正时间\n\n[skip ci]']) {
    assert.equal(invalidCommit(message), true)
  }
})

test('新增迁移要有真实日期、说明和配套建表脚本', () => {
  const valid = 'sql/migrations/20240229_visit_index.sql'
  assert.deepEqual(migrationViolations([valid], ['sql/01_schema.sql']), [])
  assert.ok(migrationViolations([valid], []).length)
  for (const file of ['20260229_visit.sql', '20260001_visit.sql', '20260101_.sql', 'visit.sql']) {
    assert.ok(migrationViolations(['sql/migrations/' + file], ['sql/01_schema.sql']).length)
  }
  assert.deepEqual(migrationViolations([], ['sql/01_schema.sql']), [])
})
