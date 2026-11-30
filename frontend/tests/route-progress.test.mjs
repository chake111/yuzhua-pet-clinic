import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createMemoryHistory,
  createRouter,
  NavigationFailureType,
  START_LOCATION
} from 'vue-router'
import {
  finishRouteProgress,
  handleRouteAfterEach,
  routeProgressActive,
  startRouteProgress
} from '../src/utils/routeProgress.ts'

test('初值为 false，start 幂等且 finish 正确复位', () => {
  assert.equal(routeProgressActive.value, false)

  startRouteProgress()
  assert.equal(routeProgressActive.value, true)
  startRouteProgress()
  assert.equal(routeProgressActive.value, true)

  finishRouteProgress()
  assert.equal(routeProgressActive.value, false)
})

test('重叠导航取消不提前熄灭进度条，完成与其他失败正确复位', async () => {
  const Stub = { template: '<div />' }
  let readyAResolve
  let readyBResolve
  const readyA = new Promise((resolve) => { readyAResolve = resolve })
  const readyB = new Promise((resolve) => { readyBResolve = resolve })
  let releaseA
  let releaseB

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Stub },
      {
        path: '/slow-a',
        component: () => new Promise((resolve) => {
          releaseA = () => resolve(Stub)
          readyAResolve()
        })
      },
      {
        path: '/slow-b',
        component: () => new Promise((resolve) => {
          releaseB = () => resolve(Stub)
          readyBResolve()
        })
      },
      { path: '/guard-abort', component: Stub, beforeEnter: () => false }
    ]
  })

  router.beforeEach((_to, from) => {
    if (from !== START_LOCATION) startRouteProgress()
  })
  router.afterEach((_to, _from, failure) => {
    handleRouteAfterEach(failure)
  })
  router.onError(() => {
    finishRouteProgress()
  })

  await router.push('/')
  await router.isReady()
  assert.equal(routeProgressActive.value, false)

  const navA = router.push('/slow-a')
  await readyA
  assert.equal(routeProgressActive.value, true)

  const navB = router.push('/slow-b')
  await readyB
  releaseA()
  const failA = await navA
  assert.equal(failA?.type, NavigationFailureType.cancelled)
  assert.equal(routeProgressActive.value, true)

  releaseB()
  const failB = await navB
  assert.equal(failB, undefined)
  assert.equal(routeProgressActive.value, false)

  const abortFailure = await router.push('/guard-abort')
  assert.equal(abortFailure?.type, NavigationFailureType.aborted)
  assert.equal(routeProgressActive.value, false)

  startRouteProgress()
  const dupFailure = await router.push('/slow-b')
  assert.equal(dupFailure?.type, NavigationFailureType.duplicated)
  assert.equal(routeProgressActive.value, false)
})

test('守卫重定向后最终完成正确复位，不泄露状态', async () => {
  const Stub = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Stub },
      { path: '/login', component: Stub },
      { path: '/secret', component: Stub, meta: { auth: true } }
    ]
  })

  router.beforeEach((to) => {
    if (to.meta.auth) return { path: '/login', query: { redirect: to.fullPath } }
    return true
  })
  router.beforeEach((_to, from) => {
    if (from !== START_LOCATION) startRouteProgress()
  })
  router.afterEach((_to, _from, failure) => {
    handleRouteAfterEach(failure)
  })

  await router.push('/')
  await router.isReady()
  assert.equal(routeProgressActive.value, false)

  await router.push('/secret')
  assert.equal(router.currentRoute.value.path, '/login')
  assert.equal(routeProgressActive.value, false)
})
