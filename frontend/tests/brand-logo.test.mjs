import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

let repo = new URL('../../', import.meta.url)
while (!existsSync(new URL('deploy/demo/index.html', repo))) {
  const parent = new URL('../', repo)
  if (parent.href === repo.href) throw new Error('找不到落地页源文件')
  repo = parent
}
const { stageDemo } = await import(new URL('frontend/tools/postbuild-assets.mjs', repo))
const canonical = 'frontend/src/assets/logo.svg'
const read = (file) => readFileSync(new URL(file, repo), 'utf8')

test('启动屏、落地页和演示视频共用产品的 SVG 标志', () => {
  assert.equal(existsSync(new URL('deploy/demo/agent-assets/logo.svg', repo)), false)
  assert.match(read('frontend/index.html'), /%BRAND_LOGO%/)
  assert.ok(read('deploy/demo/index.html').includes('../../' + canonical))
  assert.equal(JSON.parse(read('tools/demo-video/storyboard.json')).visualTheme.assets.logo, canonical)
})

test('已发布的预览使用当前标志', () => {
  const svg = read(canonical).replaceAll('\r\n', '\n').trim()
  assert.equal(read('docs/screenshots/.brand-sha256').trim(), createHash('sha256').update(svg).digest('hex'), '请运行 npm run brand:refresh 更新预览')
})

test('落地页使用本次构建的 Logo 和带内容版本的延迟截图', () => {
  const dist = mkdtempSync(join(tmpdir(), 'yuzhua-demo-'))
  try {
    mkdirSync(join(dist, '.vite'))
    writeFileSync(join(dist, '.vite/manifest.json'), JSON.stringify({
      'src/assets/logo.svg': { file: 'assets/logo-next.svg' }
    }))
    stageDemo(dist)
    const html = readFileSync(join(dist, 'demo/index.html'), 'utf8')
    assert.equal(html.match(/(?:href|src)="\/assets\/logo-next\.svg"/g)?.length, 2)
    for (const [, file, version] of html.matchAll(/return 'agent-assets\/([\w-]+\.webp)\?v=([a-f0-9]+)'/g)) {
      const bytes = readFileSync(join(dist, 'demo/agent-assets', file))
      assert.equal(version, createHash('sha256').update(bytes).digest('hex').slice(0, 12))
    }
    assert.equal(html.match(/return 'agent-assets\/[\w-]+\.webp\?v=/g)?.length, 5)
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
})
