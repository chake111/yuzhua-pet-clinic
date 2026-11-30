import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createViewLoader, resolveViewPhase } from '../src/utils/loadingPhase.ts'

function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

test('resolveViewPhase 完整覆盖 5 种视图阶段与刷新失败保留规则', () => {
  assert.equal(resolveViewPhase({ loading: true, loadedOnce: false, failed: false, hasData: false }), 'initial')
  assert.equal(resolveViewPhase({ loading: true, loadedOnce: false, failed: true, hasData: false }), 'initial')
  assert.equal(resolveViewPhase({ loading: true, loadedOnce: true, failed: false, hasData: true }), 'refreshing')
  assert.equal(resolveViewPhase({ loading: true, loadedOnce: true, failed: false, hasData: false }), 'refreshing')
  assert.equal(resolveViewPhase({ loading: false, loadedOnce: false, failed: true, hasData: false }), 'failed')
  assert.equal(resolveViewPhase({ loading: false, loadedOnce: false, failed: true, hasData: true }), 'failed')
  assert.equal(resolveViewPhase({ loading: false, loadedOnce: true, failed: false, hasData: true }), 'ready')
  assert.equal(resolveViewPhase({ loading: false, loadedOnce: true, failed: true, hasData: true }), 'ready')
  assert.equal(resolveViewPhase({ loading: false, loadedOnce: true, failed: false, hasData: false }), 'empty')
  assert.equal(resolveViewPhase({ loading: false, loadedOnce: true, failed: true, hasData: false }), 'empty')
})

test('createViewLoader 支持默认与首载初始态，首载失败后重试直接回到 initial', async () => {
  const idle = createViewLoader()
  assert.equal(idle.loading.value, false)
  assert.equal(idle.loadedOnce.value, false)
  assert.equal(idle.failed.value, false)

  const loader = createViewLoader(true)
  assert.equal(loader.loading.value, true)
  assert.equal(resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: false
  }), 'initial')

  const first = createDeferred()
  const p1 = loader.run(() => first.promise)
  first.reject(new Error('network'))
  assert.equal(await p1, undefined)
  assert.equal(loader.loading.value, false)
  assert.equal(loader.loadedOnce.value, false)
  assert.equal(loader.failed.value, true)
  assert.equal(resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: false
  }), 'failed')

  const retry = createDeferred()
  const p2 = loader.run(() => retry.promise)
  assert.equal(loader.loading.value, true)
  assert.equal(loader.failed.value, false)
  assert.equal(loader.loadedOnce.value, false)
  assert.equal(resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: false
  }), 'initial')

  retry.resolve(['ok'])
  assert.deepEqual(await p2, ['ok'])
  assert.equal(loader.loading.value, false)
  assert.equal(loader.loadedOnce.value, true)
  assert.equal(loader.failed.value, false)
})

test('createViewLoader 竞态丢弃过期成功与过期失败响应，刷新失败保留旧数据', async () => {
  const loader = createViewLoader()
  let items = []

  const d1 = createDeferred()
  const d2 = createDeferred()
  const p1 = loader.run(() => d1.promise)
  const p2 = loader.run(() => d2.promise)

  d2.resolve(['fresh'])
  const r2 = await p2
  if (r2) items = r2
  assert.deepEqual(items, ['fresh'])
  assert.equal(loader.loading.value, false)
  assert.equal(loader.loadedOnce.value, true)

  d1.resolve(['stale'])
  assert.equal(await p1, undefined)
  assert.deepEqual(items, ['fresh'])

  const staleFail = createDeferred()
  const latestOk = createDeferred()
  const p3 = loader.run(() => staleFail.promise)
  const p4 = loader.run(() => latestOk.promise)
  staleFail.reject(new Error('stale fail'))
  assert.equal(await p3, undefined)
  assert.equal(loader.loading.value, true)
  assert.equal(loader.failed.value, false)

  latestOk.resolve(['v2'])
  const r4 = await p4
  if (r4) items = r4
  assert.deepEqual(items, ['v2'])
  assert.equal(loader.loading.value, false)
  assert.equal(loader.failed.value, false)

  const refreshFail = createDeferred()
  const p5 = loader.run(() => refreshFail.promise)
  assert.equal(resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: items.length > 0
  }), 'refreshing')

  refreshFail.reject(new Error('refresh fail'))
  const r5 = await p5
  if (r5) items = r5
  assert.equal(r5, undefined)
  assert.deepEqual(items, ['v2'])
  assert.equal(loader.loading.value, false)
  assert.equal(loader.loadedOnce.value, true)
  assert.equal(loader.failed.value, true)
  assert.equal(resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: items.length > 0
  }), 'ready')
})

test('createViewLoader reset 复位状态并使在途请求失效', async () => {
  const loader = createViewLoader()
  const d = createDeferred()
  const pending = loader.run(() => d.promise)
  assert.equal(loader.loading.value, true)

  loader.reset()
  assert.equal(loader.loading.value, false)
  assert.equal(loader.loadedOnce.value, false)
  assert.equal(loader.failed.value, false)

  d.resolve(['late'])
  assert.equal(await pending, undefined)
  assert.equal(loader.loadedOnce.value, false)
})
