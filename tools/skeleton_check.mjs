#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const DEFAULT_BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:8088').replace(/\/+$/, '')
const DEFAULT_DELAY_MS = 2500
const DEFAULT_WS_DELAY_MS = 1600
const WEAK_NET_RTT_MS = 280
const WEAK_NET_BYTES_PER_SEC = Math.floor(38.7 * 1024)
const CONSULT_FAKE_EMPTY_RE = /还没有消息|暂无消息|暂无聊天记录/
const ZERO_COUNT_RE = /共\s*0\s*条/
const CLIENT_VIEWPORT = { width: 430, height: 932 }
const ADMIN_VIEWPORT = { width: 1440, height: 900 }

function printUsage() {
  console.log([
    '用法: node tools/skeleton_check.mjs [选项]',
    '',
    '选项:',
    '  --mode <verify|baseline>       运行模式，默认 verify（baseline 只采集不因断言失败退出非零）',
    '  --base-url, --base <url>       目标站点地址，默认 $BASE_URL 或 http://127.0.0.1:8088',
    '  --out <dir>                    输出目录（写入 summary.json 与 shots/*.png）',
    '  --compare <baseline.json>      与基线 summary.json 对比 CLS 与容器高度差',
    '  --delay-ms <ms>                接口延迟毫秒数，默认 2500',
    '  --ws-delay-ms <ms>             问诊 WS HISTORY 延迟毫秒数，默认 1600',
    '  --client-user <name>           宠主账号，默认 zhangsan',
    '  --admin-user <name>            管理员账号，默认 admin',
    '  --doctor-user <name>           医生账号，默认 doctor11',
    '  --password <pwd>               演示密码，默认 123456',
    '  --dry-run                      校验参数并打印抽样清单，不启动浏览器',
    '  --help                         打印帮助'
  ].join('\n'))
}

function readFlag(argv, names) {
  for (const name of names) {
    const idx = argv.indexOf(name)
    if (idx >= 0 && idx + 1 < argv.length) return argv[idx + 1]
  }
  return undefined
}

function parsePositiveInt(raw, fallback, label) {
  if (raw === undefined) return fallback
  const n = Number.parseInt(raw, 10)
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${label} 必须为正整数: ${raw}`)
  return n
}

function parseArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true }
  const mode = readFlag(argv, ['--mode']) || 'verify'
  if (mode !== 'verify' && mode !== 'baseline') {
    throw new Error(`--mode 只支持 verify 或 baseline，收到: ${mode}`)
  }
  const baseUrl = (readFlag(argv, ['--base-url', '--base']) || DEFAULT_BASE_URL).replace(/\/+$/, '')
  const outDir = resolve(readFlag(argv, ['--out']) || join('output', 'playwright', `skeleton-check-${mode}`))
  const comparePath = readFlag(argv, ['--compare'])
  const resolvedCompare = comparePath ? resolve(comparePath) : null
  if (resolvedCompare && !existsSync(resolvedCompare)) {
    throw new Error(`--compare 基线文件不存在: ${resolvedCompare}`)
  }
  const password = readFlag(argv, ['--password']) || process.env.DEMO_PASSWORD || '123456'
  return {
    help: false,
    dryRun: argv.includes('--dry-run'),
    mode,
    baseUrl,
    outDir,
    shotsDir: join(outDir, 'shots'),
    comparePath: resolvedCompare,
    delayMs: parsePositiveInt(readFlag(argv, ['--delay-ms']), DEFAULT_DELAY_MS, '--delay-ms'),
    wsDelayMs: parsePositiveInt(readFlag(argv, ['--ws-delay-ms']), DEFAULT_WS_DELAY_MS, '--ws-delay-ms'),
    roles: {
      client: { login: '/login', username: readFlag(argv, ['--client-user']) || process.env.CLIENT_USER || 'zhangsan', password },
      admin: { login: '/admin/login', username: readFlag(argv, ['--admin-user']) || process.env.ADMIN_USER || 'admin', password },
      doctor: { login: '/admin/login', username: readFlag(argv, ['--doctor-user']) || process.env.DOCTOR_USER || 'doctor11', password }
    }
  }
}

function loadPlaywright() {
  const require = createRequire(import.meta.url)
  const candidates = [process.env.PLAYWRIGHT_PACKAGE, 'playwright'].filter(Boolean)
  if (process.env.APPDATA) {
    candidates.push(join(process.env.APPDATA, 'npm', 'node_modules', 'playwright'))
  }
  try {
    const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm'
    const globalRoot = execFileSync(npmBin, ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (globalRoot) candidates.push(join(globalRoot, 'playwright'))
  } catch {
    // 原因: 离线或精简环境可能缺少全局 npm，回退到已收集候选路径
  }
  for (const candidate of candidates) {
    try {
      const mod = require(candidate)
      if (mod?.chromium) return { chromium: mod.chromium, source: candidate }
    } catch {
      // 原因: 按优先级逐项探测全局或本地 Playwright 安装位置
    }
  }
  throw new Error('无法加载 Playwright，请设置 PLAYWRIGHT_PACKAGE 指向已安装的 playwright 目录')
}

async function launchBrowser(chromium) {
  const channel = process.env.PLAYWRIGHT_CHANNEL || 'msedge'
  try {
    const browser = await chromium.launch({ channel, headless: true })
    return { browser, channel }
  } catch (error) {
    console.warn(`[browser] ${channel} 启动失败，回退 chromium: ${error.message.split('\n')[0]}`)
    const browser = await chromium.launch({ headless: true })
    return { browser, channel: 'chromium' }
  }
}

function createDeferred() {
  let resolveFn
  const promise = new Promise((res) => { resolveFn = res })
  return { promise, resolve: (val) => resolveFn(val) }
}

function waitWithTimeout(promise, ms) {
  return Promise.race([
    promise.then(() => true),
    new Promise((res) => setTimeout(() => res(false), ms))
  ])
}

async function loginRole(browser, baseUrl, roleName, cfg) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  try {
    await page.goto(`${baseUrl}${cfg.login}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.getByPlaceholder('请输入登录账号').fill(cfg.username)
    await page.getByPlaceholder('请输入密码', { exact: true }).fill(cfg.password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 20000 })
    await page.waitForTimeout(300)
    const state = await context.storageState()
    console.log(`[login] ${roleName} -> ${cfg.username}`)
    return state
  } finally {
    await context.close()
  }
}

function readTokenFromState(state, key) {
  for (const origin of state.origins || []) {
    const item = (origin.localStorage || []).find((entry) => entry.name === key)
    if (item?.value) return item.value
  }
  return ''
}

async function discoverConsultSessionId(baseUrl, token, apiPath) {
  if (!token) return 1
  try {
    const res = await fetch(`${baseUrl}${apiPath}?pageNum=1&pageSize=20`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    const body = await res.json()
    const records = body?.data?.records || []
    const chosen = records.find((s) => s.status === 1 && s.lastMessage) || records.find((s) => s.lastMessage) || records[0]
    return typeof chosen?.id === 'number' ? chosen.id : 1
  } catch {
    return 1
  }
}

const STATIC_CLIENT_SPECS = [
  {
    id: 'client-home', path: '/', role: 'client', viewport: CLIENT_VIEWPORT,
    apiPattern: /\/api\/client\/catalog\/home(?:\?|$)/, containerSelector: '.home', steadySelector: '.doctors article.doctor',
    chromeChecks: [
      { label: '页标题', selector: '.hero h1', interactive: false },
      { label: '搜索输入框', selector: 'input[aria-label="搜索医生"]', interactive: true },
      { label: '搜索按钮', selector: '.hero button:has-text("搜索")', interactive: true }
    ]
  },
  {
    id: 'client-doctors', path: '/doctors', role: 'client', viewport: CLIENT_VIEWPORT,
    apiPattern: /\/api\/client\/catalog\/doctors(?:\?|$)/, containerSelector: '.doctor-list', steadySelector: '.result article.doctor',
    chromeChecks: [
      { label: '页标题', selector: '.doctor-list h1', interactive: false },
      { label: '搜索输入框', selector: 'input[aria-label="搜索医生"]', interactive: true },
      { label: '搜索按钮', selector: '.filter button:has-text("搜索")', interactive: true }
    ]
  },
  {
    id: 'client-doctor-detail', path: '/doctor/1', role: 'client', viewport: CLIENT_VIEWPORT,
    apiPattern: /\/api\/client\/catalog\/doctors\/1(?:\?|$)/, containerSelector: '.doctor-detail', steadySelector: '.doctor-detail .profile h1',
    chromeChecks: [
      { label: '顶栏返回首页', selector: 'header.top a.brand', interactive: true },
      { label: '底栏主导航', selector: 'nav.tabs button.tab', interactive: true },
      { label: '页内返回键', selector: '.doctor-detail button.back', interactive: true, optional: true },
      { label: '页内静态标题', selector: '.doctor-detail .page-head h1', interactive: false, optional: true }
    ]
  },
  {
    id: 'client-booking', path: '/book/1', role: 'client', viewport: CLIENT_VIEWPORT,
    apiPattern: /\/api\/client\/catalog\/doctors\/1(?:\?|$)/, containerSelector: '.booking-page', steadySelector: '.booking-page .who',
    chromeChecks: [
      { label: '页标题', selector: '.booking-page h1', interactive: false },
      { label: '返回键', selector: '.booking-page button.back', interactive: true }
    ]
  },
  {
    id: 'client-consult-list', path: '/consult', role: 'client', viewport: CLIENT_VIEWPORT,
    apiPattern: /\/api\/client\/consult\/sessions(?:\?|$)/, containerSelector: '.pc-narrow', steadySelector: 'a.row',
    chromeChecks: [
      { label: '页标题', selector: '.list-heading h1', interactive: false },
      { label: '发起问诊 CTA', selector: '.list-heading button:has-text("发起问诊")', interactive: true }
    ]
  },
  {
    id: 'client-my-orders', path: '/me/orders', role: 'client', viewport: CLIENT_VIEWPORT,
    apiPattern: /\/api\/client\/appointment\/page(?:\?|$)/, containerSelector: '.wrap', steadySelector: 'article.order',
    chromeChecks: [
      { label: '页标题', selector: '.wrap h1', interactive: false },
      { label: '状态筛选 Tab', selector: '.el-tabs__item', interactive: true }
    ]
  }
]

function buildClientSpecs(clientSessionId) {
  return [
    ...STATIC_CLIENT_SPECS,
    {
      id: 'client-consult-room', path: `/consult/${clientSessionId}`, role: 'client', viewport: CLIENT_VIEWPORT,
      apiPattern: /\/api\/client\/consult\/sessions\/\d+(?:\?|$)/, containerSelector: '.page', steadySelector: '.box .msg, .box .sys',
      isConsultRoom: true,
      chromeChecks: [
        { label: '页标题', selector: 'header.head h1', interactive: false },
        { label: '返回键', selector: 'header.head button.back', interactive: true }
      ]
    }
  ]
}

function buildAdminSpecs(doctorSessionId) {
  return [
    {
      id: 'admin-appointments', path: '/admin/appointments', role: 'admin', viewport: ADMIN_VIEWPORT,
      apiPattern: /\/api\/admin\/appointment\/page(?:\?|$)/, containerSelector: '.page', steadySelector: '.el-table__row',
      isAdminTable: true,
      chromeChecks: [
        { label: '页标题', selector: '.admin-page-heading h1', interactive: false },
        { label: '状态筛选框', selector: '.filter .el-select', interactive: true },
        { label: '重置按钮', selector: '.filter button:has-text("重置")', interactive: true }
      ]
    },
    {
      id: 'admin-doctors', path: '/admin/doctors', role: 'admin', viewport: ADMIN_VIEWPORT,
      apiPattern: /\/api\/admin\/doctor\/page(?:\?|$)/, containerSelector: '.page', steadySelector: '.el-table__row',
      isAdminTable: true,
      chromeChecks: [
        { label: '页标题', selector: '.admin-page-heading h1', interactive: false },
        { label: '关键词搜索框', selector: '.filter input', interactive: true },
        { label: '新增医生 CTA', selector: '.filter button:has-text("新增医生")', interactive: true }
      ]
    },
    {
      id: 'admin-pets', path: '/admin/pets', role: 'admin', viewport: ADMIN_VIEWPORT,
      apiPattern: /\/api\/admin\/pet\/page(?:\?|$)/, containerSelector: '.page', steadySelector: '.el-table__row',
      isAdminTable: true,
      chromeChecks: [
        { label: '页标题', selector: '.admin-page-heading h1', interactive: false },
        { label: '关键词搜索框', selector: '.filter input', interactive: true }
      ]
    },
    {
      id: 'admin-dashboard', path: '/admin/dashboard', role: 'admin', viewport: ADMIN_VIEWPORT,
      apiPattern: /\/api\/admin\/stats\/dashboard(?:\?|$)/, containerSelector: '.page', steadySelector: 'div.cv canvas',
      steadyCanvasCount: 4,
      chromeChecks: [
        { label: '页标题', selector: '.admin-page-heading h1', interactive: false },
        { label: '侧栏导航项', selector: '.side .el-menu-item', interactive: true }
      ]
    },
    {
      id: 'admin-consult-room', path: `/admin/consult/${doctorSessionId}`, role: 'doctor', viewport: ADMIN_VIEWPORT,
      apiPattern: /\/api\/admin\/consult\/sessions\/\d+(?:\?|$)/, containerSelector: '.consult-page', steadySelector: '.box .msg, .box .sys',
      isConsultRoom: true,
      chromeChecks: [
        { label: '页标题', selector: '.consult-page header.head h1', interactive: false },
        { label: '返回键', selector: '.consult-page header.head button.back', interactive: true }
      ]
    }
  ]
}

function buildSampleSpecs(consultIds) {
  return [...buildClientSpecs(consultIds.client), ...buildAdminSpecs(consultIds.doctor)]
}

async function installClsObserver(page) {
  await page.addInitScript(() => {
    window.__skCls = { total: 0, entries: [] }
    if (typeof PerformanceObserver === 'undefined') return
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) {
            window.__skCls.total += entry.value
            window.__skCls.entries.push({ value: entry.value, startTime: Math.round(entry.startTime) })
          }
        }
      })
      observer.observe({ type: 'layout-shift', buffered: true })
    } catch {
      // 原因: 不支持 layout-shift 的环境下保持零值读数不中断主流程
    }
  })
}

async function readCls(page) {
  return page.evaluate(() => ({
    total: Number((window.__skCls?.total || 0).toFixed(4)),
    entryCount: window.__skCls?.entries?.length || 0
  }))
}

async function checkSingleChromeItem(page, item) {
  const locator = page.locator(item.selector).first()
  if ((await locator.count()) === 0) {
    if (item.optional) return { label: item.label, selector: item.selector, skipped: true, passed: true }
    return { label: item.label, selector: item.selector, passed: false, reason: '加载期未渲染目标元素' }
  }
  const info = await locator.evaluate((el, interactive) => {
    const rect = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    const visible = rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity) > 0
    if (!visible) return { visible: false, hitMatches: false, obscuredByMask: false, enabled: false, hitTag: 'hidden' }
    if (rect.top < 0 || rect.bottom > window.innerHeight) {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
    }
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    const obscuredByMask = Boolean(hit?.closest('.el-loading-mask'))
    const wrapper = el.tagName === 'INPUT' ? el.closest('.el-input__wrapper') : null
    const hitMatches = Boolean(hit && (el === hit || el.contains(hit) || (wrapper && wrapper.contains(hit))))
    const disabled = Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true' || el.classList.contains('is-disabled')
    const enabled = interactive ? (!disabled && style.pointerEvents !== 'none') : true
    const hitTag = hit ? `${hit.tagName.toLowerCase()}.${[...hit.classList].join('.')}` : 'none'
    return { visible, hitMatches, obscuredByMask, enabled, hitTag }
  }, item.interactive)

  const reasons = []
  if (!info.visible) reasons.push('元素不可见')
  if (info.obscuredByMask) reasons.push('被 .el-loading-mask 遮挡')
  else if (!info.hitMatches) reasons.push(`命中点被其他元素遮挡 (${info.hitTag})`)
  if (!info.enabled) reasons.push('控件不可点击或已禁用')
  return { label: item.label, selector: item.selector, passed: reasons.length === 0, reason: reasons.join('；') || undefined }
}

async function measureHeights(page, containerSelector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)
    const containerHeight = el ? Math.round(el.getBoundingClientRect().height) : 0
    const docHeight = Math.round(Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0))
    return { containerHeight, docHeight }
  }, containerSelector)
}

async function inspectLoadingDom(page, containerSelector) {
  return page.evaluate((sel) => {
    const masks = [...document.querySelectorAll('.el-loading-mask')].filter((el) => {
      const s = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && (r.height > 0 || Boolean(el.querySelector('.el-loading-spinner')))
    })
    const root = document.querySelector(sel) || document.body
    const emptyTextEl = document.querySelector('.el-table__empty-text')
    const visibleEmptyBoxes = [...document.querySelectorAll('.el-empty')].filter((el) => el.getBoundingClientRect().height > 0).length
    return {
      loadingMaskCount: masks.length,
      skCount: document.querySelectorAll('.sk').length,
      rootText: (root?.innerText || '').replace(/\s+/g, ' ').trim(),
      summaryText: (document.querySelector('.admin-list-summary')?.innerText || '').replace(/\s+/g, ' ').trim(),
      tableEmptyText: (emptyTextEl?.innerText || '').replace(/\s+/g, ' ').trim(),
      tableSkCount: document.querySelectorAll('.el-table .sk').length,
      visibleEmptyBoxes
    }
  }, containerSelector)
}

async function attachApiDelay(page, delayMs, targetPattern) {
  const hit = createDeferred()
  let resolved = false
  let inFlight = 0
  let lastFinishedAt = Date.now()

  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const pathname = new URL(req.url()).pathname
    const isBackground = /\/(?:auth\/profile|consult\/unread)(?:\?|$)/.test(pathname)
    if (req.method() !== 'GET' || pathname.startsWith('/api/uploads/') || isBackground) {
      await route.continue()
      return
    }
    inFlight += 1
    if (!resolved && targetPattern.test(pathname)) {
      resolved = true
      hit.resolve(pathname)
    }
    try {
      await new Promise((res) => setTimeout(res, delayMs))
      await route.continue().catch(() => {})
    } finally {
      inFlight -= 1
      lastFinishedAt = Date.now()
    }
  })

  async function waitIdle(timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (inFlight === 0 && Date.now() - lastFinishedAt >= 250) return true
      await new Promise((res) => setTimeout(res, 100))
    }
    return false
  }
  return { hit, waitIdle }
}

function isHistoryFrame(msg) {
  if (typeof msg !== 'string') return false
  try {
    return JSON.parse(msg)?.type === 'HISTORY'
  } catch {
    return false
  }
}

async function attachConsultWsDelay(page, wsDelayMs) {
  const historyHit = createDeferred()
  const timers = new Set()
  const clearAll = () => {
    for (const t of timers) clearTimeout(t)
    timers.clear()
  }
  if (typeof page.routeWebSocket !== 'function') {
    return { historyHit, cleanup: clearAll }
  }
  await page.routeWebSocket(/\/api\/ws\/consult/, (ws) => {
    const server = ws.connectToServer()
    let open = true
    ws.onClose(() => {
      open = false
      clearAll()
    })
    ws.onMessage((msg) => {
      if (open) server.send(msg)
    })
    server.onMessage((msg) => {
      if (!isHistoryFrame(msg)) {
        if (open) ws.send(msg)
        return
      }
      historyHit.resolve(true)
      const timer = setTimeout(() => {
        timers.delete(timer)
        if (!open) return
        try {
          ws.send(msg)
        } catch {
          // 原因: 页面在延迟窗口内关闭时 WebSocket 已断开，忽略发送异常
        }
      }, wsDelayMs)
      timers.add(timer)
    })
  })
  return { historyHit, cleanup: clearAll }
}

async function waitForSteadyState(page, spec, apiGate) {
  if (spec.steadyCanvasCount) {
    await page.waitForFunction(
      (minCount) => document.querySelectorAll('div.cv canvas').length >= minCount && document.querySelectorAll('[aria-busy="true"]').length === 0,
      spec.steadyCanvasCount,
      { timeout: 25000 }
    )
  } else {
    await page.waitForSelector(spec.steadySelector, { state: 'visible', timeout: 25000 })
    await page.waitForFunction(() => document.querySelectorAll('[aria-busy="true"]').length === 0, { timeout: 20000 })
  }
  await apiGate.waitIdle(15000)
  await page.waitForTimeout(300)
}

function evaluateAdminTableEmptyCheck(spec, dom) {
  const hasZeroCount = ZERO_COUNT_RE.test(dom.summaryText) || ZERO_COUNT_RE.test(dom.rootText)
  const hasEmptyText = dom.tableEmptyText.length > 0
  const reasons = []
  if (hasZeroCount) reasons.push('首载出现「共 0 条」')
  if (hasEmptyText) reasons.push(`首载透出表格空态文案「${dom.tableEmptyText.slice(0, 30)}」`)
  if (dom.tableSkCount === 0) reasons.push('首载表格 #empty 未渲染 .sk 骨架行')
  return {
    id: `${spec.id}:table-empty`,
    path: spec.path,
    passed: reasons.length === 0,
    reason: reasons.join('；') || undefined,
    tableSkCount: dom.tableSkCount
  }
}

function evaluateConsultEmptyCheck({ spec, phaseLabel, text, emptyCount, skCount }) {
  const fakeMatch = text.match(CONSULT_FAKE_EMPTY_RE)
  const reasons = []
  if (fakeMatch) reasons.push(`${phaseLabel}出现假空态文案「${fakeMatch[0]}」`)
  if (emptyCount > 0) reasons.push(`${phaseLabel}渲染了 .el-empty 空态组件`)
  if (skCount === 0) reasons.push(`${phaseLabel}未渲染 .sk 问诊骨架`)
  return {
    id: `${spec.id}:${phaseLabel}`,
    path: spec.path,
    passed: reasons.length === 0,
    reason: reasons.join('；') || undefined,
    skCount
  }
}

async function inspectConsultWsWindow(page, spec, wsGate, shotsDir) {
  const wsSeen = await waitWithTimeout(wsGate.historyHit.promise, 12000)
  if (!wsSeen) {
    return {
      check: { id: `${spec.id}:ws-sync`, path: spec.path, passed: false, reason: '未截获问诊 WS HISTORY 帧' },
      shot: null
    }
  }
  await page.waitForSelector('.box', { state: 'visible', timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(250)
  const wsDom = await page.evaluate(() => {
    const box = document.querySelector('.box')
    const boxText = (box?.innerText || '').replace(/\s+/g, ' ').trim()
    const emptyCount = [...(box?.querySelectorAll('.el-empty') || [])].filter((el) => el.getBoundingClientRect().height > 0).length
    const skCount = box ? box.querySelectorAll('.sk').length : 0
    return { boxText, emptyCount, skCount }
  })
  const shotRel = `shots/${spec.id}-ws-sync.png`
  await page.screenshot({ path: join(shotsDir, `${spec.id}-ws-sync.png`), fullPage: false }).catch(() => {})
  return {
    check: evaluateConsultEmptyCheck({ spec, phaseLabel: 'ws-sync', text: wsDom.boxText, emptyCount: wsDom.emptyCount, skCount: wsDom.skCount }),
    shot: shotRel
  }
}

function buildChromeCheckResult(spec, chromeItems, apiStarted, loadingMaskCount) {
  const failures = chromeItems.filter((c) => !c.passed).map((c) => `${c.label}: ${c.reason}`)
  if (!apiStarted) failures.push('未截获目标页面初始数据请求')
  if (loadingMaskCount > 0) failures.push(`加载期残留 ${loadingMaskCount} 个 .el-loading-mask 遮罩`)
  return {
    id: spec.id,
    path: spec.path,
    passed: failures.length === 0,
    reason: failures.join('；') || undefined,
    items: chromeItems,
    loadingMaskCount
  }
}

function buildPageMetric({ spec, cls, loadingHeights, steadyHeights, loadingDom, loadingShotRel, wsSyncShot }) {
  return {
    id: spec.id,
    path: spec.path,
    role: spec.role,
    viewport: spec.viewport,
    cls: cls.total,
    clsEntryCount: cls.entryCount,
    containerSelector: spec.containerSelector,
    loadingHeightPx: loadingHeights.containerHeight,
    steadyHeightPx: steadyHeights.containerHeight,
    heightDeltaPx: Math.abs(steadyHeights.containerHeight - loadingHeights.containerHeight),
    docLoadingHeightPx: loadingHeights.docHeight,
    docSteadyHeightPx: steadyHeights.docHeight,
    docHeightDeltaPx: Math.abs(steadyHeights.docHeight - loadingHeights.docHeight),
    loadingSkCount: loadingDom.skCount,
    loadingMaskCount: loadingDom.loadingMaskCount,
    loadingShot: loadingShotRel,
    ...(wsSyncShot ? { wsSyncShot } : {})
  }
}

async function runPageSample(opts) {
  const { browser, baseUrl, spec, storageState, delayMs, wsDelayMs, shotsDir } = opts
  const context = await browser.newContext({ viewport: spec.viewport, storageState })
  const page = await context.newPage()
  page.setDefaultTimeout(25000)
  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(`${spec.id}: ${err.message}`))
  await installClsObserver(page)
  const apiGate = await attachApiDelay(page, delayMs, spec.apiPattern)
  const wsGate = spec.isConsultRoom ? await attachConsultWsDelay(page, wsDelayMs) : null

  try {
    await page.goto(`${baseUrl}${spec.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    const apiStarted = await waitWithTimeout(apiGate.hit.promise, 12000)
    await page.waitForTimeout(250)

    const chromeItems = []
    for (const item of spec.chromeChecks) {
      chromeItems.push(await checkSingleChromeItem(page, item))
    }
    const loadingDom = await inspectLoadingDom(page, spec.containerSelector)
    const loadingHeights = await measureHeights(page, spec.containerSelector)
    const loadingShotRel = `shots/${spec.id}-loading.png`
    await page.screenshot({ path: join(shotsDir, `${spec.id}-loading.png`), fullPage: false }).catch(() => {})
    const chromeCheck = buildChromeCheckResult(spec, chromeItems, apiStarted, loadingDom.loadingMaskCount)

    const emptyChecks = []
    if (spec.isAdminTable) emptyChecks.push(evaluateAdminTableEmptyCheck(spec, loadingDom))
    let wsSyncShot = null
    if (spec.isConsultRoom) {
      emptyChecks.push(evaluateConsultEmptyCheck({
        spec, phaseLabel: 'api-delay', text: loadingDom.rootText, emptyCount: loadingDom.visibleEmptyBoxes, skCount: loadingDom.skCount
      }))
      const wsResult = await inspectConsultWsWindow(page, spec, wsGate, shotsDir)
      emptyChecks.push(wsResult.check)
      wsSyncShot = wsResult.shot
    }

    await waitForSteadyState(page, spec, apiGate)
    const steadyHeights = await measureHeights(page, spec.containerSelector)
    const cls = await readCls(page)
    const metric = buildPageMetric({ spec, cls, loadingHeights, steadyHeights, loadingDom, loadingShotRel, wsSyncShot })
    console.log(
      `[page] ${spec.id.padEnd(21)} chrome=${chromeCheck.passed ? 'PASS' : 'FAIL'} ` +
      `cls=${metric.cls.toFixed(4)} height=${metric.loadingHeightPx}->${metric.steadyHeightPx}px (Δ${metric.heightDeltaPx}px)`
    )
    return { chromeCheck, emptyChecks, metric, pageErrors }
  } finally {
    wsGate?.cleanup()
    await context.close().catch(() => {})
  }
}

async function runReducedMotionCheck(browser, baseUrl, roleStates, delayMs) {
  const targets = [
    { id: 'reduced-home', path: '/', role: 'client', viewport: CLIENT_VIEWPORT, apiPattern: /\/api\/client\/catalog\/home(?:\?|$)/ },
    { id: 'reduced-doctors', path: '/doctors', role: 'client', viewport: CLIENT_VIEWPORT, apiPattern: /\/api\/client\/catalog\/doctors(?:\?|$)/ },
    { id: 'reduced-admin-appointments', path: '/admin/appointments', role: 'admin', viewport: ADMIN_VIEWPORT, apiPattern: /\/api\/admin\/appointment\/page(?:\?|$)/ }
  ]
  const checks = []
  for (const target of targets) {
    const context = await browser.newContext({ viewport: target.viewport, storageState: roleStates[target.role], reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(20000)
    const apiGate = await attachApiDelay(page, delayMs, target.apiPattern)
    try {
      await page.goto(`${baseUrl}${target.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await waitWithTimeout(apiGate.hit.promise, 10000)
      await page.waitForTimeout(350)
      const res = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll('.sk')]
        const animated = nodes.map((el) => getComputedStyle(el).animationName).filter((name) => name && name !== 'none')
        return { skCount: nodes.length, animatedNames: [...new Set(animated)] }
      })
      const reasons = []
      if (res.skCount === 0) reasons.push('首载未找到 .sk 骨架元素')
      if (res.animatedNames.length > 0) reasons.push(`reduced-motion 下仍存在动画: ${res.animatedNames.join(', ')}`)
      checks.push({ id: target.id, path: target.path, skCount: res.skCount, animatedNames: res.animatedNames, passed: reasons.length === 0, reason: reasons.join('；') || undefined })
      console.log(`[reduced-motion] ${target.path} sk=${res.skCount} animated=${res.animatedNames.length} -> ${reasons.length === 0 ? 'PASS' : 'FAIL'}`)
    } finally {
      await context.close().catch(() => {})
    }
  }
  return { passed: checks.every((c) => c.passed), checks }
}

async function installRouteProgressProbe(page) {
  await page.evaluate(() => {
    const el = document.querySelector('.route-progress')
    const probe = {
      exists: Boolean(el),
      sawActive: false,
      maxOpacityWhileActive: 0,
      watchingOverlap: false,
      droppedDuringOverlap: false,
      isActiveNow: false,
      opacityNow: 0
    }
    window.__rpProbe = probe
    if (!el) return
    const sample = () => {
      const active = el.classList.contains('is-active')
      const opacity = parseFloat(getComputedStyle(el).opacity) || 0
      probe.isActiveNow = active
      probe.opacityNow = opacity
      if (active) {
        probe.sawActive = true
        if (opacity > probe.maxOpacityWhileActive) probe.maxOpacityWhileActive = opacity
      } else if (probe.watchingOverlap) {
        probe.droppedDuringOverlap = true
      }
    }
    new MutationObserver(sample).observe(el, { attributes: true, attributeFilter: ['class', 'style'] })
    const tick = () => {
      sample()
      requestAnimationFrame(tick)
    }
    tick()
  })
}

async function readRouteProgressProbe(page) {
  return page.evaluate(() => {
    const p = window.__rpProbe
    if (!p) return { exists: false, sawActive: false, maxOpacityWhileActive: 0, droppedDuringOverlap: false, isActiveNow: false, opacityNow: 0 }
    return {
      exists: p.exists,
      sawActive: p.sawActive,
      maxOpacityWhileActive: Number(p.maxOpacityWhileActive.toFixed(3)),
      droppedDuringOverlap: p.droppedDuringOverlap,
      isActiveNow: p.isActiveNow,
      opacityNow: Number(p.opacityNow.toFixed(3))
    }
  })
}

async function configureCdpNetwork(context, page, throttle) {
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  if (throttle) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: WEAK_NET_RTT_MS,
      downloadThroughput: WEAK_NET_BYTES_PER_SEC,
      uploadThroughput: WEAK_NET_BYTES_PER_SEC
    })
  }
  return cdp
}

async function waitForFadeOut(page, timeoutMs = 2500) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const state = await readRouteProgressProbe(page)
    if (!state.isActiveNow && state.opacityNow < 0.01) return state
    await page.waitForTimeout(80)
  }
  return readRouteProgressProbe(page)
}

async function runRouteProgressThrottleCheck(browser, baseUrl, shotsDir) {
  const context = await browser.newContext({ viewport: CLIENT_VIEWPORT })
  const page = await context.newPage()
  page.setDefaultTimeout(45000)
  try {
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForSelector('.doctors article.doctor', { state: 'visible', timeout: 25000 })
    if ((await page.locator('.route-progress').count()) === 0) {
      console.log('[route-progress] weak-net-show -> FAIL (未找到 .route-progress)')
      return { id: 'route-progress-weak-net', passed: false, reason: '未找到 .route-progress 元素' }
    }
    await configureCdpNetwork(context, page, true)
    await installRouteProgressProbe(page)

    let shotTaken = false
    const navDone = page.waitForURL('**/doctors', { timeout: 45000 })
    await page.locator('nav.tabs button:has-text("找医生")').first().click()
    const pollEnd = Date.now() + 12000
    while (Date.now() < pollEnd) {
      const state = await readRouteProgressProbe(page)
      if (state.isActiveNow && state.opacityNow > 0.2) {
        await page.screenshot({ path: join(shotsDir, 'route-progress-active.png'), fullPage: false }).catch(() => {})
        shotTaken = true
        break
      }
      if (new URL(page.url()).pathname === '/doctors') break
      await page.waitForTimeout(80)
    }

    await navDone
    const after = await waitForFadeOut(page)
    const reasons = []
    if (!after.sawActive) reasons.push('弱网异步路由切换未触发 .route-progress.is-active')
    if (after.maxOpacityWhileActive <= 0) reasons.push('激活超 150ms 后 opacity 未大于 0')
    if (after.isActiveNow) reasons.push('导航完成后 .route-progress 未移除 .is-active')
    if (after.opacityNow >= 0.01) reasons.push(`导航完成后未淡出，opacity=${after.opacityNow}`)

    console.log(`[route-progress] weak-net-show active=${after.sawActive} maxOpacity=${after.maxOpacityWhileActive} finalOpacity=${after.opacityNow} -> ${reasons.length === 0 ? 'PASS' : 'FAIL'}`)
    return {
      id: 'route-progress-weak-net',
      passed: reasons.length === 0,
      reason: reasons.join('；') || undefined,
      maxOpacityWhileActive: after.maxOpacityWhileActive,
      finalOpacity: after.opacityNow,
      shot: shotTaken ? 'shots/route-progress-active.png' : null
    }
  } finally {
    await context.close().catch(() => {})
  }
}

async function attachOverlapChunkGate(page, baseUrl) {
  const origin = new URL(baseUrl).origin
  const gateA = createDeferred()
  const gateB = createDeferred()
  const navAHit = createDeferred()
  const navBHit = createDeferred()
  const pendingAUrls = new Set()
  const allADone = createDeferred()
  let phase = 'idle'
  let heldA = 0
  let heldB = 0

  const markFinished = (req) => {
    if (!pendingAUrls.delete(req.url())) return
    if (phase === 'drainingA' && pendingAUrls.size === 0) allADone.resolve(true)
  }
  page.on('requestfinished', markFinished)
  page.on('requestfailed', markFinished)

  await page.route('**/*', async (route) => {
    const reqUrl = route.request().url()
    const parsed = new URL(reqUrl)
    const isChunk = parsed.origin === origin && !parsed.pathname.startsWith('/api/') && /\.(?:js|mjs|css|vue)$/i.test(parsed.pathname)
    if (!isChunk || phase === 'idle' || phase === 'pass') {
      await route.continue()
      return
    }
    if (phase === 'navA') {
      heldA += 1
      pendingAUrls.add(reqUrl)
      navAHit.resolve(true)
      await gateA.promise
    } else if (phase === 'navB' || /DoctorList/i.test(parsed.pathname)) {
      heldB += 1
      navBHit.resolve(true)
      await gateB.promise
    }
    await route.continue().catch(() => {})
  })

  return {
    setPhase: (next) => { phase = next },
    navAHit,
    navBHit,
    allADone,
    releaseA: () => {
      phase = 'drainingA'
      gateA.resolve(true)
      if (pendingAUrls.size === 0) allADone.resolve(true)
    },
    releaseB: () => {
      phase = 'pass'
      gateB.resolve(true)
    },
    counts: () => ({ heldA, heldB })
  }
}

async function runRouteProgressOverlapCheck(browser, baseUrl) {
  const context = await browser.newContext({ viewport: CLIENT_VIEWPORT })
  const page = await context.newPage()
  page.setDefaultTimeout(45000)
  let gate = null

  try {
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForSelector('.doctors article.doctor', { state: 'visible', timeout: 25000 })
    if ((await page.locator('.route-progress').count()) === 0) {
      console.log('[route-progress] overlap-cancel -> FAIL (未找到 .route-progress)')
      return { id: 'route-progress-overlap-cancel', passed: false, reason: '未找到 .route-progress 元素' }
    }

    await configureCdpNetwork(context, page, false)
    gate = await attachOverlapChunkGate(page, baseUrl)
    await installRouteProgressProbe(page)

    const noticesLink = page.locator('a[href="/notices"]').first()
    await noticesLink.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    gate.setPhase('navA')
    await noticesLink.click()
    await waitWithTimeout(gate.navAHit.promise, 8000)
    await page.waitForTimeout(220)
    await page.evaluate(() => { if (window.__rpProbe) window.__rpProbe.watchingOverlap = true })

    gate.setPhase('navB')
    await page.locator('nav.tabs button:has-text("找医生")').first().click()
    await waitWithTimeout(gate.navBHit.promise, 8000)

    gate.releaseA()
    await waitWithTimeout(gate.allADone.promise, 8000)
    await page.waitForTimeout(350)

    const duringOverlap = await readRouteProgressProbe(page)
    const pathnameBeforeB = new URL(page.url()).pathname
    await page.evaluate(() => { if (window.__rpProbe) window.__rpProbe.watchingOverlap = false })

    const navBDone = page.waitForURL('**/doctors', { timeout: 45000 })
    gate.releaseB()
    await navBDone
    const after = await waitForFadeOut(page)
    const { heldA, heldB } = gate.counts()

    const reasons = []
    if (heldA === 0) reasons.push('未拦截到导航 A 异步分包')
    if (heldB === 0) reasons.push('未拦截到导航 B 异步分包')
    if (pathnameBeforeB !== '/') reasons.push(`导航 B 尚未释放即提前跳转至 ${pathnameBeforeB}`)
    if (duringOverlap.droppedDuringOverlap || !duringOverlap.isActiveNow) reasons.push('导航 A 取消后提前清除了 .route-progress.is-active')
    if (after.isActiveNow || after.opacityNow >= 0.01) reasons.push(`导航 B 完成后进度条未正确淡出 (active=${after.isActiveNow}, opacity=${after.opacityNow})`)

    console.log(`[route-progress] overlap-cancel heldA=${heldA} heldB=${heldB} dropped=${duringOverlap.droppedDuringOverlap} finalOpacity=${after.opacityNow} -> ${reasons.length === 0 ? 'PASS' : 'FAIL'}`)
    return {
      id: 'route-progress-overlap-cancel',
      passed: reasons.length === 0,
      reason: reasons.join('；') || undefined,
      heldA,
      heldB,
      droppedDuringOverlap: duringOverlap.droppedDuringOverlap,
      finalOpacity: after.opacityNow
    }
  } finally {
    gate?.releaseA()
    gate?.releaseB()
    await context.close().catch(() => {})
  }
}

function buildComparison(currentSummary, baselinePath) {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
  const baseById = new Map((baseline.metrics || []).map((m) => [m.id, m]))
  const pages = currentSummary.metrics.map((cur) => {
    const prev = baseById.get(cur.id)
    if (!prev) {
      return {
        id: cur.id, path: cur.path, baselineCls: null, currentCls: cur.cls, clsDelta: null,
        baselineHeightDeltaPx: null, currentHeightDeltaPx: cur.heightDeltaPx, heightDeltaChangePx: null
      }
    }
    return {
      id: cur.id, path: cur.path, baselineCls: prev.cls, currentCls: cur.cls,
      clsDelta: Number((cur.cls - prev.cls).toFixed(4)),
      baselineLoadingHeightPx: prev.loadingHeightPx, currentLoadingHeightPx: cur.loadingHeightPx,
      baselineSteadyHeightPx: prev.steadyHeightPx, currentSteadyHeightPx: cur.steadyHeightPx,
      baselineHeightDeltaPx: prev.heightDeltaPx, currentHeightDeltaPx: cur.heightDeltaPx,
      heightDeltaChangePx: cur.heightDeltaPx - prev.heightDeltaPx
    }
  })
  return {
    baselineFile: baselinePath,
    baselineGeneratedAt: baseline.generatedAt || null,
    baselineAssertionsPassed: baseline.assertions?.passed ?? null,
    currentAssertionsPassed: currentSummary.assertions.passed,
    pages
  }
}

function printReport(summary) {
  console.log(`\n=== 骨架屏弱网校验摘要 (mode=${summary.mode}, base=${summary.baseUrl}) ===`)
  console.log(`硬断言分组通过: ${summary.assertions.passed}/${summary.assertions.total} (pageErrors=${summary.pageErrors.length})`)
  for (const [name, group] of Object.entries(summary.assertions.groups)) {
    console.log(`  - ${name}: ${group.passed ? 'PASS' : 'FAIL'}`)
    for (const check of group.checks.filter((c) => !c.passed)) {
      console.log(`      ✗ ${check.id}: ${check.reason}`)
    }
  }
  console.log('\n| 页面 | CLS | 首载容器高 px | 稳态容器高 px | Δ高 px | .sk 数 | 遮罩数 |')
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |')
  for (const m of summary.metrics) {
    console.log(`| ${m.path} | ${m.cls.toFixed(4)} | ${m.loadingHeightPx} | ${m.steadyHeightPx} | ${m.heightDeltaPx} | ${m.loadingSkCount} | ${m.loadingMaskCount} |`)
  }
  if (!summary.comparison) return
  console.log('\n=== 基线对照（改前 vs 改后）===')
  console.log('| 页面 | 基线 CLS | 当前 CLS | ΔCLS | 基线 Δ高 px | 当前 Δ高 px | Δ高变化 px |')
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |')
  for (const row of summary.comparison.pages) {
    const bCls = row.baselineCls == null ? '—' : row.baselineCls.toFixed(4)
    const dCls = row.clsDelta == null ? '—' : `${row.clsDelta >= 0 ? '+' : ''}${row.clsDelta.toFixed(4)}`
    const bH = row.baselineHeightDeltaPx == null ? '—' : String(row.baselineHeightDeltaPx)
    const dH = row.heightDeltaChangePx == null ? '—' : `${row.heightDeltaChangePx >= 0 ? '+' : ''}${row.heightDeltaChangePx}`
    console.log(`| ${row.path} | ${bCls} | ${row.currentCls.toFixed(4)} | ${dCls} | ${bH} | ${row.currentHeightDeltaPx} | ${dH} |`)
  }
}

function assembleSummary({ opts, channel, consultIds, groups, metrics, pageErrors }) {
  const groupList = Object.values(groups)
  const passedGroups = groupList.filter((g) => g.passed).length
  const summary = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    mode: opts.mode,
    baseUrl: opts.baseUrl,
    delayMs: opts.delayMs,
    wsDelayMs: opts.wsDelayMs,
    browserChannel: channel,
    consultSessions: consultIds,
    overallPassed: passedGroups === groupList.length && pageErrors.length === 0,
    assertions: {
      total: groupList.length,
      passed: passedGroups,
      failed: groupList.length - passedGroups,
      groups
    },
    metrics,
    comparison: null,
    pageErrors
  }
  if (opts.comparePath) {
    summary.comparison = buildComparison(summary, opts.comparePath)
  }
  return summary
}

async function runSuite(browser, opts) {
  const roleStates = {}
  for (const [roleName, cfg] of Object.entries(opts.roles)) {
    roleStates[roleName] = await loginRole(browser, opts.baseUrl, roleName, cfg)
  }
  const consultIds = {
    client: await discoverConsultSessionId(opts.baseUrl, readTokenFromState(roleStates.client, 'yuzhua_client_token'), '/api/client/consult/sessions'),
    doctor: await discoverConsultSessionId(opts.baseUrl, readTokenFromState(roleStates.doctor, 'yuzhua_admin_token'), '/api/admin/consult/sessions')
  }
  console.log(`[consult] clientSession=${consultIds.client} doctorSession=${consultIds.doctor}`)

  const chromeChecks = []
  const emptyChecks = []
  const metrics = []
  const pageErrors = []
  for (const spec of buildSampleSpecs(consultIds)) {
    const result = await runPageSample({
      browser, baseUrl: opts.baseUrl, spec, storageState: roleStates[spec.role],
      delayMs: opts.delayMs, wsDelayMs: opts.wsDelayMs, shotsDir: opts.shotsDir
    })
    chromeChecks.push(result.chromeCheck)
    emptyChecks.push(...result.emptyChecks)
    metrics.push(result.metric)
    pageErrors.push(...result.pageErrors)
  }

  const reducedMotionStatic = await runReducedMotionCheck(browser, opts.baseUrl, roleStates, opts.delayMs)
  const rpThrottle = await runRouteProgressThrottleCheck(browser, opts.baseUrl, opts.shotsDir)
  const rpOverlap = await runRouteProgressOverlapCheck(browser, opts.baseUrl)
  const groups = {
    staticChromeClickable: { passed: chromeChecks.every((c) => c.passed), checks: chromeChecks },
    noFakeEmptyState: { passed: emptyChecks.every((c) => c.passed), checks: emptyChecks },
    reducedMotionStatic,
    routeProgressBar: { passed: rpThrottle.passed && rpOverlap.passed, checks: [rpThrottle, rpOverlap] }
  }
  return { consultIds, groups, metrics, pageErrors }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    printUsage()
    return
  }
  if (opts.dryRun) {
    const drySpecs = buildSampleSpecs({ client: 1, doctor: 1 })
    console.log(`[dry-run] mode=${opts.mode} baseUrl=${opts.baseUrl} outDir=${opts.outDir} delayMs=${opts.delayMs} wsDelayMs=${opts.wsDelayMs}`)
    for (const s of drySpecs) console.log(`  - ${s.id} [${s.role}] ${s.path} (${s.viewport.width}x${s.viewport.height})`)
    return
  }

  mkdirSync(opts.shotsDir, { recursive: true })
  const { chromium, source } = loadPlaywright()
  console.log(`[playwright] ${source}`)
  const { browser, channel } = await launchBrowser(chromium)
  console.log(`[browser] ${channel} | mode=${opts.mode} | base=${opts.baseUrl}`)

  try {
    const suite = await runSuite(browser, opts)
    const summary = assembleSummary({ opts, channel, ...suite })
    const summaryPath = join(opts.outDir, 'summary.json')
    writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8')
    printReport(summary)
    console.log(`\n摘要已写入: ${summaryPath}`)
    if (opts.mode === 'verify' && !summary.overallPassed) process.exitCode = 1
  } finally {
    await browser.close().catch(() => {})
  }
}

main().catch((error) => {
  console.error(`\nERROR: ${error.message}`)
  process.exitCode = 1
})
