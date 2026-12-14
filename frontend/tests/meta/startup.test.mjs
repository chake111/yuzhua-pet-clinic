import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { createMemoryHistory, createRouter, isNavigationFailure, NavigationFailureType } from 'vue-router'
import { finishRouteProgress, handleRouteAfterEach, routeProgressActive, startRouteProgress } from '../../src/utils/routeProgress.ts'

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const html = read('index.html')

test('Home prefetch starts in the head only on root and handles failed HTTP, application and network results', async () => {
  const script = html.split('</head>')[0].match(/<script>([^]*?)<\/script>/)[1]
  const data = { doctors: [1] }
  for (const [pathname, response, expected] of [
    ['/', { ok: true, json: () => ({ code: 200, data }) }, data],
    ['/', { ok: false, json: () => ({ code: 200, data }) }, null],
    ['/', { ok: true, json: () => ({ code: 403, data }) }, null],
    ['/', new Error('offline'), null],
    ['/login'], ['/admin/login'], ['/book/1']
  ]) {
    const window = { location: { pathname } }
    const calls = []
    runInNewContext(script, { window, async fetch(url, init) {
      calls.push([url, init.credentials])
      if (response instanceof Error) throw response
      return response
    } })
    assert.deepEqual(calls, pathname === '/' ? [['/api/client/catalog/home', 'same-origin']] : [])
    assert.equal(await window.__YUZHUA_HOME_PREFETCH__?.promise, expected)
  }
})

test('Home waits for authenticated requests in demo tabs or when storage access is denied', () => {
  const script = html.split('</head>')[0].match(/<script>([^]*?)<\/script>/)[1]
  for (const sessionStorage of [
    { getItem: key => key === 'yuzhua_showcase' ? 'active' : null },
    { getItem() { throw new Error('storage disabled') } }
  ]) {
    const window = { location: { pathname: '/' }, sessionStorage }
    runInNewContext(script, { window })
    assert.equal(window.__YUZHUA_HOME_PREFETCH__, undefined)
  }
})

test('Boot shell is noninteractive without page headings or client navigation', () => {
  const shell = html.split('<div id="app">')[1].split('<script')[0]
  assert.match(shell, /class="boot-shell"/)
  assert.match(shell, /\.boot-shell\s*\{[^}]*pointer-events:\s*none/)
  assert.doesNotMatch(shell, /<(?:h1|button|nav|input|a)\b|tabindex=/i)
  for (const view of ['Home', 'Login']) assert.doesNotMatch(read('src/views/client/' + view + '.vue'), /v-loading/)
})

test('Superseded navigation leaves progress active until the newer route settles', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:name', component: {} }] })
  const waits = new Map(['/a', '/b'].map(path => [path, { entered: Promise.withResolvers(), leave: Promise.withResolvers() }]))
  router.beforeEach(async to => {
    startRouteProgress()
    const wait = waits.get(to.path)
    wait.entered.resolve()
    await wait.leave.promise
  })
  router.afterEach((_to, _from, failure) => handleRouteAfterEach(failure))
  const first = router.push('/a')
  await waits.get('/a').entered.promise
  const second = router.push('/b')
  await waits.get('/b').entered.promise
  waits.get('/a').leave.resolve()
  assert.ok(isNavigationFailure(await first, NavigationFailureType.cancelled))
  assert.equal(routeProgressActive.value, true)
  waits.get('/b').leave.resolve()
  await second
  assert.equal(routeProgressActive.value, false)
  startRouteProgress()
  finishRouteProgress()
  assert.equal(routeProgressActive.value, false)
  const css = read('src/components/RouteProgressBar.vue')
  assert.match(read('src/App.vue'), /<RouteProgressBar\s*\/>/)
  assert.match(css, /\.route-progress\s*\{[^}]*height:\s*2px;[^}]*pointer-events:\s*none;/)
  assert.match(css, /\.route-progress\.is-active\s*\{[^}]*opacity \.15s var\(--ease\) 150ms/)
  assert.match(css, /prefers-reduced-motion: reduce[^]*animation:\s*none/)
})
