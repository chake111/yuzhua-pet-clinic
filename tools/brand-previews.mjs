import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const demoShots = [
  { source: '03-client-home.png', name: 'client-home', width: 430, height: 860, crop: [430, 860] },
  { source: '30-doctor-consult.png', name: 'doctor-consult', width: 1000, height: 458, crop: [1000, 458] },
  { source: '21-admin-dashboard.png', name: 'admin-dashboard', width: 720, height: 575 },
  { source: '06-client-booking.png', name: 'client-booking', width: 430, height: 499 },
  { source: '09-client-consult.png', name: 'client-consult', width: 438, height: 490, crop: [876, 980] }
]

export function logoDigest(svg) {
  return createHash('sha256').update(svg.replaceAll('\r\n', '\n').trim()).digest('hex')
}

export async function verifyCaptureLogo(browser, base, svg) {
  const page = await browser.newPage({ javaScriptEnabled: false })
  try {
    await page.goto(base + '/login')
    const icon = await page.locator('link[rel="icon"]').evaluate(link => link.href)
    const response = await page.request.get(icon)
    if (!response.ok() || logoDigest(await response.text()) !== logoDigest(svg)) {
      throw new Error('截图服务的页签标志与工作区不一致。请先用当前 SVG 构建或启动前端。')
    }
  } finally {
    await page.close()
  }
}

export async function renderDemoPreviews(browser, root, tempDir) {
  const page = await browser.newPage({ reducedMotion: 'reduce', deviceScaleFactor: 1 })
  const demo = join(root, 'deploy', 'demo')
  const preview = join(tempDir, 'deploy/demo')
  const logoDir = join(tempDir, 'frontend/src/assets')
  const assets = join(preview, 'agent-assets')
  const evidence = join(tempDir, 'agent-shots')
  mkdirSync(assets, { recursive: true })
  mkdirSync(logoDir, { recursive: true })
  copyFileSync(join(demo, 'index.html'), join(preview, 'index.html'))
  copyFileSync(join(root, 'frontend/src/assets/logo.svg'), join(logoDir, 'logo.svg'))
  copyFileSync(join(demo, 'agent-assets/tuantuan.webp'), join(assets, 'tuantuan.webp'))
  mkdirSync(evidence)
  try {
    for (const shot of demoShots) {
      const png = readFileSync(join(tempDir, shot.source)).toString('base64')
      const webp = await page.evaluate(async ({ png, shot }) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + png
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = shot.width
        canvas.height = shot.height
        const ctx = canvas.getContext('2d')
        ctx.imageSmoothingQuality = 'high'
        const [w, h] = shot.crop || [img.width, img.height]
        ctx.drawImage(img, 0, 0, w, h, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/webp', 0.84).split(',')[1]
      }, { png, shot })
      writeFileSync(join(assets, shot.name + '.webp'), Buffer.from(webp, 'base64'))
    }

    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await page.setViewportSize({ width, height })
      await page.goto(pathToFileURL(join(preview, 'index.html')).href)
      await page.locator('#top img').evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())))
      await page.screenshot({ path: join(evidence, `viewport-${width}x${height}.png`) })
    }
    await page.locator('.paper.next').evaluate(el => el.scrollIntoView())
    const screenshot = page.locator('.phone-shot img')
    await page.waitForFunction(() => document.querySelector('.phone-shot img').currentSrc.endsWith('/client-home.webp'))
    await screenshot.evaluate(img => img.decode())
    await page.screenshot({ path: join(evidence, 'viewport-390-second-paper.png') })
  } finally {
    await page.close()
  }
}
