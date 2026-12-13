import assert from 'node:assert/strict'
import { test } from 'node:test'

import { resolveDemoPreset } from '../src/utils/demoPreset.ts'

test('合法角色按登录侧返回对应演示账号且忽略口令', () => {
  assert.deepEqual(resolveDemoPreset('client', 'user', 'DemoPass#2026'), {
    username: 'zhangsan'
  })
  assert.deepEqual(resolveDemoPreset('admin', 'doctor', 'DemoPass#2026'), {
    username: 'doctor03'
  })
  assert.deepEqual(resolveDemoPreset('admin', 'admin', 'DemoPass#2026'), {
    username: 'admin'
  })
  assert.deepEqual(resolveDemoPreset('client', ' USER ', 'DemoPass#2026'), {
    username: 'zhangsan'
  })
})

test('跨端角色严格隔离，禁止用户端预填后台账号或反向越界', () => {
  assert.equal(resolveDemoPreset('client', 'admin', 'DemoPass#2026'), null)
  assert.equal(resolveDemoPreset('client', 'doctor', 'DemoPass#2026'), null)
  assert.equal(resolveDemoPreset('admin', 'user', 'DemoPass#2026'), null)
  assert.equal(resolveDemoPreset('unknown', 'user', 'DemoPass#2026'), null)
})

test('入口仅预填账号，即使传入口令也不返回密码', () => {
  assert.deepEqual(resolveDemoPreset('admin', 'reception'), { username: 'service02' })
  assert.deepEqual(resolveDemoPreset('client', 'user'), {
    username: 'zhangsan'
  })
  assert.deepEqual(resolveDemoPreset('admin', 'doctor', ''), {
    username: 'doctor03'
  })
  assert.deepEqual(resolveDemoPreset('admin', 'admin', null), {
    username: 'admin'
  })
})

test('非字符串、数组、空值、未知角色与原型属性名一律返回 null', () => {
  for (const invalid of [undefined, null, '', '   ', ['user'], ['admin', 'doctor'], 123, {}, 'root', 'toString', 'constructor']) {
    assert.equal(resolveDemoPreset('client', invalid, 'DemoPass#2026'), null)
    assert.equal(resolveDemoPreset('admin', invalid, 'DemoPass#2026'), null)
  }
})
