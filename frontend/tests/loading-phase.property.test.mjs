import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { createViewLoader, resolveViewPhase } from '../src/utils/loadingPhase.ts'
import { pbtOptions } from './helpers/pbt.mjs'

function makeDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function settleOp(entry, outcomes) {
  if (entry.ok) {
    entry.deferred.resolve(entry.value)
  } else {
    entry.deferred.reject(new Error(`fail-${entry.index}`))
  }
  return entry.runPromise.then((res) => {
    outcomes[entry.index] = res
  })
}

test('属性：resolveViewPhase 状态机在任意布尔组合下满足阶段优先级不变量', () => {
  fc.assert(
    fc.property(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(), (loading, loadedOnce, failed, hasData) => {
      const phase = resolveViewPhase({ loading, loadedOnce, failed, hasData })
      if (loading) {
        assert.equal(phase, loadedOnce ? 'refreshing' : 'initial')
      } else if (failed && !loadedOnce) {
        assert.equal(phase, 'failed')
      } else {
        assert.equal(phase, hasData ? 'ready' : 'empty')
      }
    }),
    pbtOptions()
  )
})

test('属性：乱序完成请求仅最新序号生效，过期成功与过期失败均被丢弃且刷新失败保留已加载态', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.record({ ok: fc.boolean(), value: fc.integer({ min: 1, max: 1000 }) }), {
        minLength: 2,
        maxLength: 8
      }),
      fc.integer({ min: 0, max: 10000 }),
      async (specs, permSeed) => {
        const loader = createViewLoader()
        const entries = specs.map((spec, index) => {
          const deferred = makeDeferred()
          const runPromise = loader.run(() => deferred.promise)
          return { ...spec, index, deferred, runPromise }
        })
        assert.equal(loader.loading.value, true)

        const order = entries.map((_, idx) => idx)
        for (let i = order.length - 1; i > 0; i--) {
          const j = (permSeed + i * 7) % (i + 1)
          ;[order[i], order[j]] = [order[j], order[i]]
        }

        const outcomes = new Array(entries.length)
        const latestIndex = entries.length - 1
        for (const idx of order) {
          await settleOp(entries[idx], outcomes)
        }

        for (let i = 0; i < latestIndex; i++) {
          assert.equal(outcomes[i], undefined)
        }
        const latest = entries[latestIndex]
        assert.equal(outcomes[latestIndex], latest.ok ? latest.value : undefined)
        assert.equal(loader.loading.value, false)
        assert.equal(loader.loadedOnce.value, latest.ok)
        assert.equal(loader.failed.value, !latest.ok)
      }
    ),
    pbtOptions()
  )
})

test('属性：首载成功后刷新失败保留 loadedOnce 与 ready 阶段，reset 使在途请求失效', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 1, max: 500 }),
      fc.boolean(),
      async (initialValue, rejectStale) => {
        const loader = createViewLoader()
        const okVal = await loader.run(async () => initialValue)
        assert.equal(okVal, initialValue)
        assert.equal(loader.loadedOnce.value, true)

        const refreshFail = await loader.run(async () => {
          throw new Error('refresh-error')
        })
        assert.equal(refreshFail, undefined)
        assert.equal(loader.loadedOnce.value, true)
        assert.equal(loader.failed.value, true)
        assert.equal(
          resolveViewPhase({
            loading: loader.loading.value,
            loadedOnce: loader.loadedOnce.value,
            failed: loader.failed.value,
            hasData: true
          }),
          'ready'
        )

        const inflight = makeDeferred()
        const pending = loader.run(() => inflight.promise)
        loader.reset()
        assert.equal(loader.loading.value, false)
        assert.equal(loader.loadedOnce.value, false)
        assert.equal(loader.failed.value, false)

        if (rejectStale) inflight.reject(new Error('stale'))
        else inflight.resolve(999)
        assert.equal(await pending, undefined)
        assert.equal(loader.loadedOnce.value, false)
        assert.equal(loader.failed.value, false)
      }
    ),
    pbtOptions()
  )
})
