import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as flush } from 'node:timers/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const html = readFileSync(new URL('../../deploy/demo/index.html', import.meta.url), 'utf8')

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
