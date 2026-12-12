import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearDrafts, draftStore } from '../src/utils/drafts.ts'

test('草稿按端、账号和对象隔离，两小时失效，主动退出清除', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1 })
  const storage = {}
  globalThis.sessionStorage = Object.assign(storage, {
    getItem: k => storage[k], setItem: (k, v) => { storage[k] = v }, removeItem: k => { delete storage[k] }
  })
  const a = draftStore('admin', 2, 'order:3')
  const b = draftStore('admin', 3, 'order:3')
  const c = draftStore('client', 2, 'order:3')
  a.save('x', 'y')
  assert.deepEqual(a.read(), { data: 'x', baseline: 'y', expires: 7200001 })
  assert.equal(c.read(), null)
  assert.equal(b.read(), null)
  b.save('b')
  clearDrafts('admin', 2)
  assert.equal(b.read(), null)
  assert.equal(a.read().data, 'x')
  t.mock.timers.tick(7200000)
  assert.equal(a.read(), null)
  a.save('saved')
  clearDrafts('admin')
  assert.equal(a.read(), null)
  delete globalThis.sessionStorage
  a.save('disabled')
  assert.equal(a.read(), null)
})
