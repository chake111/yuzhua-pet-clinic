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
      if (url === '/api/demo/workspaces') {
        assert.equal(init.method, 'POST')
        assert.equal(init.headers['X-Yuzhua-Demo'], '1')
        return { ok: true, json: () => ({ code: 200, data: { enabled: true, id: 2 } }) }
      }
      if (response instanceof Error) throw response
      return response
    } })
    assert.deepEqual(calls, [['/api/demo/workspaces', 'same-origin']])
    await window.__YZ_SPACE__
    assert.deepEqual(calls.slice(1), pathname === '/' ? [['/api/client/catalog/home', 'same-origin']] : [])
    assert.equal(await window.__YUZHUA_HOME_PREFETCH__?.promise, expected)
  }
})

test('两个首次打开的同源标签页复用先完成的空间和 Cookie', async () => {
  const script = html.split('</head>')[0].match(/<script>([^]*?)<\/script>/)[1]
  let tail = Promise.resolve()
  const locks = {
    request(name, { signal }, run) {
      assert.equal(name, 'yz-space-init')
      assert.equal(signal.aborted, false)
      tail = tail.then(run)
      return tail
    }
  }
  const firstResponse = Promise.withResolvers()
  const seen = []
  let cookie
  function tab() {
    const window = { location: { pathname: '/login' }, navigator: { locks }, AbortSignal }
    runInNewContext(script, { window, async fetch(url, init) {
      assert.equal(url, '/api/demo/workspaces')
      assert.equal(init.credentials, 'same-origin')
      assert.equal(init.signal.aborted, false)
      seen.push(cookie)
      const id = cookie ?? seen.length
      if (!cookie) await firstResponse.promise
      cookie = id
      return { ok: true, json: () => ({ code: 200, data: { enabled: true, id } }) }
    } })
    return window.__YZ_SPACE__
  }
  const first = tab()
  const second = tab()
  await Promise.resolve()
  assert.deepEqual(seen, [undefined])
  firstResponse.resolve()
  const spaces = await Promise.all([first, second])
  assert.deepEqual(spaces.map(space => space.id), [1, 1])
  assert.deepEqual(seen, [undefined, 1])
})

test('等待空间锁和网络请求共用启动超时，禁用锁时仍可恢复空间', async () => {
  const script = html.split('</head>')[0].match(/<script>([^]*?)<\/script>/)[1]
  for (const stage of ['queue', 'fetch', 'blocked']) {
    const controller = new AbortController()
    const pending = signal => new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    const window = {
      location: { pathname: '/login' },
      AbortSignal: { timeout(ms) { assert.equal(ms, 10000); return controller.signal } },
      navigator: { locks: { request(name, { signal }, run) {
        if (stage === 'blocked') throw new DOMException('blocked', 'SecurityError')
        return stage === 'queue' ? pending(signal) : run()
      } } }
    }
    let requests = 0
    runInNewContext(script, { window, fetch(url, init) {
      requests++
      assert.equal(init.signal, controller.signal)
      if (stage === 'blocked') return Promise.resolve({ ok: true, json: () => ({ code: 200, data: { id: 42 } }) })
      return pending(init.signal)
    } })
    if (stage !== 'blocked') controller.abort()
    const result = await window.__YZ_SPACE__
    assert.equal(result?.id ?? null, stage === 'blocked' ? 42 : null)
    assert.equal(requests, stage === 'queue' ? 0 : 1)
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
