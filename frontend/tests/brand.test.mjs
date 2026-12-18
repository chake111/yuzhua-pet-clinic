import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BRAND } from '../src/brand.ts'

const LEGACY_NAME = ['宠物医院预约', '问诊系统'].join('')

test('品牌常量不含旧名', () => {
  for (const [key, value] of Object.entries(BRAND)) {
    assert.equal(typeof value, 'string', `${key} 应为字符串`)
    assert.ok(!value.includes(LEGACY_NAME), `${key} 仍包含旧名：${value}`)
  }
})