import assert from 'node:assert/strict'
import test from 'node:test'
import { currentDemo, demoRole, endDemo, roles, saveDemo } from '../src/utils/demoPreset.ts'
import { getToken } from '../src/utils/token.ts'

test('体验链接只在对应角色的登录页生效', () => {
  for (const [role, item] of Object.entries(roles)) {
    assert.equal(demoRole(item.entry, role.toLowerCase()), role)
    assert.equal(demoRole(item.entry, role), role)
    assert.equal(demoRole('/', role), null)
  }
  for (const input of [undefined, null, ['user'], ' admin ', '__proto__', 'constructor', 'user', 'doctor']) {
    assert.equal(demoRole('/admin/login', input), null)
  }
  assert.equal(demoRole('/login', 'admin'), null)
})

test('当前标签页切换角色后不混用后台与宠主令牌，退出恢复原登录', t => {
  const data = new Map()
  globalThis.sessionStorage = {
    getItem: key => data.get(key), setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k)
  }
  globalThis.localStorage = { getItem: () => 'ordinary' }
  globalThis.location = { replace: t.mock.fn() }
  t.after(() => {
    delete globalThis.sessionStorage
    delete globalThis.localStorage
    delete globalThis.location
  })
  assert.equal(currentDemo(), null)
  assert.throws(() => saveDemo('USER', { typ: 'CLIENT' }))
  assert.throws(() => saveDemo('ADMIN', { typ: 'CLIENT', token: 'bad' }))
  saveDemo('USER', { typ: 'CLIENT', token: 'sample' })
  assert.equal(getToken(), 'sample')
  assert.equal(getToken('admin'), '')
  saveDemo('RECEPTION', { typ: 'ADMIN', token: 'desk' })
  assert.equal(currentDemo().role, 'RECEPTION')
  assert.equal(getToken('client'), '')
  assert.equal(getToken('admin'), 'desk')
  endDemo()
  assert.equal(location.replace.mock.calls[0].arguments[0], '/demo/')
  assert.equal(getToken('admin'), 'ordinary')
  data.set('yuzhua_showcase', 'invalid')
  assert.equal(currentDemo(), null)
})
