import assert from 'node:assert/strict'
import { existsSync, statSync } from 'node:fs'
import { launchBrowser } from '../../tools/lib/playwright-launch.mjs'
import { withPreview } from '../../tools/lib/preview.mjs'

// 在 frontend 下构建后运行 node tests/route-assets.browser.mjs。每条路由独立打开，汇总实际请求的 JS 和 CSS 预压缩体积。
const pages = [
  ['/', '.doctor'],
  ['/login', '#login-username'],
  ['/admin/login', '#login-username'],
  ['/doctors', '.filter']
]

function bytes(path) {
  const asset = new URL('../dist' + path, import.meta.url)
  const compressed = new URL(asset.href + '.gz')
  return statSync(existsSync(compressed) ? compressed : asset).size
}

async function measure(browser, base, path, selector) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const assets = new Set()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    const url = new URL(response.url())
    if (url.origin !== base || !/^\/assets\/.*\.(js|css)$/.test(url.pathname)) return
    if (response.ok()) assets.add(url.pathname)
    else errors.push(url.pathname + ' HTTP ' + response.status())
  })
  await page.route('**/api/**', route => {
    const key = new URL(route.request().url()).pathname.split('/').at(-1)
    const data = {
      home: { doctors: [{ id: 1, name: '李医生', rating: 4.5, reviewCount: 2 }], departments: [], notices: [] },
      doctors: { records: [], total: 0 }
    }
    return route.fulfill({ json: { code: 200, data: data[key] ?? [] } })
  })
  await page.goto(base + path, { waitUntil: 'networkidle' })
  await page.locator(selector).first().waitFor()
  assert.deepEqual(errors, [])
  assert.ok(assets.size)
  const total = Array.from(assets).reduce((sum, file) => sum + bytes(file), 0)
  console.log(path, assets.size, 'assets', total, 'bytes', (total / 1024).toFixed(2), 'KiB')
  await page.close()
}

await withPreview(undefined, async base => {
  const { browser } = await launchBrowser({ headless: true })
  try {
    for (const [path, selector] of pages) await measure(browser, base, path, selector)
  } finally {
    await browser.close()
  }
})
