import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearDrafts, draftStore, expireDrafts } from '../src/utils/drafts.ts'

test('草稿按端、账号和对象隔离，两小时失效，主动退出清除', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1 })
  const storage = {}
  globalThis.sessionStorage = Object.assign(storage, {
    getItem: k => storage[k], setItem: (k, v) => { storage[k] = v }, removeItem: k => { delete storage[k] }
  })
  storage.yuzhua_draft_v1_admin_bad='bad'
  storage.yuzhua_draft_v1_admin_old=JSON.stringify({expires:1})
  storage.yuzhua_draft_v1_admin_current=JSON.stringify({expires:100})
  expireDrafts()
  assert.equal(storage.yuzhua_draft_v1_admin_bad,undefined)
  assert.equal(storage.yuzhua_draft_v1_admin_old,undefined)
  t.mock.timers.tick(99)
  assert.equal(storage.yuzhua_draft_v1_admin_current,undefined)
  const a = draftStore('admin', 2, 'order:3')
  const b = draftStore('admin', 3, 'order:3')
  const c = draftStore('client', 2, 'order:3')
  a.save('x', 'y')
  assert.deepEqual(a.read(), { data: 'x', baseline: 'y', expires: 7200100 })
  assert.equal(c.read(), null)
  assert.equal(b.read(), null)
  b.save('b')
  clearDrafts('admin', 2)
  assert.equal(b.read(), null)
  assert.equal(a.read().data, 'x')
  t.mock.timers.tick(3600000)
  a.save('x','y')
  t.mock.timers.tick(3600000)
  assert.equal(Object.keys(storage).filter(k=>k.startsWith('yuzhua_draft_')).length,0)
  a.save('x','y')
  assert.equal(a.read(), null)
  a.save('saved')
  clearDrafts('admin')
  assert.equal(a.read(), null)
  delete globalThis.sessionStorage
  a.save('disabled')
  assert.equal(a.read(), null)
})
