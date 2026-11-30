import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TRACE_ROOT = join(REPO_ROOT, 'output', 'playwright')

function collectCandidates() {
  const candidates = [
    process.env.PLAYWRIGHT_PACKAGE,
    'playwright',
    join(process.cwd(), 'node_modules', 'playwright'),
    resolve(REPO_ROOT, 'frontend', 'node_modules', 'playwright')
  ]
  if (process.env.APPDATA) {
    candidates.push(join(process.env.APPDATA, 'npm', 'node_modules', 'playwright'))
  }
  try {
    const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm'
    const globalRoot = execFileSync(npmBin, ['root', '-g'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
    if (globalRoot) candidates.push(join(globalRoot, 'playwright'))
  } catch {
    // 原因: 离线或精简环境可能缺少全局 npm，回退到已收集候选路径
  }
  return [...new Set(candidates.filter(Boolean))]
}

export function loadPlaywright() {
  const require = createRequire(import.meta.url)
  for (const candidate of collectCandidates()) {
    try {
      const mod = require(candidate)
      if (mod?.chromium) return { chromium: mod.chromium, source: candidate }
    } catch {
      // 原因: 按优先级逐项探测本地或全局 Playwright 安装位置
    }
  }
  throw new Error('无法加载 Playwright，请设置 PLAYWRIGHT_PACKAGE 指向已安装的 playwright 目录')
}

function resolveChannel(channel) {
  const requested = channel !== undefined ? channel : process.env.PLAYWRIGHT_CHANNEL
  if (requested === undefined) {
    return process.platform === 'win32' ? 'msedge' : undefined
  }
  if (requested === '' || requested === 'chromium') return undefined
  return requested
}

export async function launchBrowser({ headless = true, channel } = {}) {
  const { chromium, source } = loadPlaywright()
  const targetChannel = resolveChannel(channel)
  if (!targetChannel) {
    const browser = await chromium.launch({ headless })
    return { browser, channel: 'chromium', source }
  }
  try {
    const browser = await chromium.launch({ channel: targetChannel, headless })
    return { browser, channel: targetChannel, source }
  } catch (error) {
    const msg = error instanceof Error ? error.message.split('\n')[0] : String(error)
    console.warn(`[browser] ${targetChannel} 启动失败，回退 chromium: ${msg}`)
    const browser = await chromium.launch({ headless })
    return { browser, channel: 'chromium', source }
  }
}

function buildTracePrefix(label) {
  const safe = String(label || 'trace').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'trace'
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return `${safe}-${stamp}`
}

async function saveFailureArtifacts(context, label) {
  mkdirSync(TRACE_ROOT, { recursive: true })
  const prefix = buildTracePrefix(label)
  const tracePath = join(TRACE_ROOT, `${prefix}-trace.zip`)
  await context.tracing.stop({ path: tracePath }).catch(() => {})
  const pages = typeof context.pages === 'function' ? context.pages() : []
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]
    if (page?.isClosed?.()) continue
    const shotPath = join(TRACE_ROOT, `${prefix}-page-${i + 1}.png`)
    await page.screenshot({ path: shotPath, fullPage: true })
      .catch(() => page.screenshot({ path: shotPath, fullPage: false }).catch(() => {}))
  }
  console.error(`[trace] failure artifacts saved under ${TRACE_ROOT} (${prefix})`)
}

export async function withFailureTrace(context, label, fn) {
  await context.tracing.start({ screenshots: true, snapshots: true })
  try {
    const result = await fn()
    await context.tracing.stop()
    return result
  } catch (error) {
    await saveFailureArtifacts(context, label)
    throw error
  }
}
