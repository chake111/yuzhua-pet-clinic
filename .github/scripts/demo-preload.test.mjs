import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as flush } from 'node:timers/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const html = readFileSync(new URL('../../deploy/demo/index.html', import.meta.url), 'utf8')

test('Landing skips preloading on save-data and slow-2g and reveals sections once', async () => {
  for (const connection of [{ saveData: true }, { effectiveType: 'slow-2g' }, { effectiveType: '4g' }]) {
    const requests = []
    const observers = []
    const section = { querySelectorAll: () => [], classList: { add: name => { section.name = name } } }
    class Observer {
      constructor(callback) { this.callback = callback }
      observe(el) { this.target = el; observers.push(this) }
      unobserve(el) { assert.equal(el, this.target); this.target = null }
    }
    const window = {
      IntersectionObserver: Observer,
      matchMedia: () => ({ matches: false }),
      setTimeout: callback => callback(),
      async fetch(url) { requests.push(url); return { ok: false } }
    }
    const document = { documentElement: { classList: { add() {} } }, readyState: 'complete', querySelector: () => null,
      querySelectorAll: s => s === '.rise' ? [section] : [] }
    for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      runInNewContext(script, { window, document, navigator: { connection }, IntersectionObserver: Observer })
    }
    await flush()
    assert.deepEqual(requests, connection.effectiveType === '4g' ? ['/demo-preload.json'] : [])
    const observer = observers.find(o => o.target === section)
    observer.callback([{ target: section, isIntersecting: true }])
    assert.equal(section.name, 'in')
    assert.equal(observer.target, null)
  }
  assert.match(html, /\.paper\s*\{\s*animation:\s*laid 180ms/)
  assert.match(html, /@keyframes laid\s*\{\s*from\s*\{[^}]*translateY\(8px\)/)
  assert.match(html, /\.js \.rise\s*\{[^}]*translateY\(12px\)/)
})

test('第二屏截图延后取固定地址，入口资源读完后再取媒体', async () => {
  const images = [...html.matchAll(/<img\b[^>]*\bdata-shot="([^"]+)"[^>]*>/g)]
  assert.ok(images.length)
  for (const [tag] of images) assert.match(tag, /\bsrc="data:image\//)

  const shots = [images[0][1], 'unregistered-image'].map(key => ({
    getAttribute: () => key, removeAttribute() {}, src: ''
  }))
  const pending = new Map()
  const requests = []
  class Observer { observe() {} }
  const window = {
    IntersectionObserver: Observer,
    matchMedia: () => ({ matches: true }),
    setTimeout: callback => callback(),
    async fetch(url, options) {
      if (url === '/demo-preload.json') return { ok: true, json: () => ({ assets: ['/media.webp', '/app.js', '/app.css'] }) }
      requests.push({ url, mode: options.mode, credentials: options.credentials })
      return { ok: true, arrayBuffer: () => new Promise(resolve => pending.set(url, resolve)) }
    }
  }
  const document = { readyState: 'complete', querySelector: () => null, querySelectorAll: selector => selector === 'img[data-shot]' ? shots : [] }
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    runInNewContext(script, { window, document, navigator: {}, IntersectionObserver: Observer })
  }
  await flush()
  assert.deepEqual(requests, ['/app.js', '/app.css'].map(url => ({ url, mode: 'cors', credentials: 'same-origin' })))
  pending.get('/app.js')()
  await flush()
  assert.equal(shots[0].src, '')
  assert.equal(requests.length, 2)
  pending.get('/app.css')()
  await flush()
  assert.match(shots[0].src, /^agent-assets\/[\w-]+\.webp/)
  assert.equal(shots[1].src, '')
  assert.equal(requests[2]?.url, '/media.webp')
  pending.get('/media.webp')()
})
