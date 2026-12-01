import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { launchBrowser, withFailureTrace } from './lib/playwright-launch.mjs'

const OUT_DIR = 'output/playwright/main-flow-20261021'
const PERIOD_HOURS = {
  1: ['08:30:00', '12:00:00'],
  2: ['13:30:00', '17:30:00'],
  3: ['18:00:00', '22:00:00']
}

function readFlag(argv, name) {
  const eqPrefix = `${name}=`
  const eqArg = argv.find((arg) => arg.startsWith(eqPrefix))
  if (eqArg) return eqArg.slice(eqPrefix.length)
  const idx = argv.indexOf(name)
  if (idx < 0) return undefined
  if (idx + 1 >= argv.length) throw new Error(`${name} requires a value`)
  return argv[idx + 1]
}

function parseOptions(argv) {
  if (argv.includes('--standalone')) {
    const base = (readFlag(argv, '--base-url') || process.env.MAIN_FLOW_URL || 'http://127.0.0.1:8088').replace(/\/+$/, '')
    const apiBase = (readFlag(argv, '--api-url') || `${base}/api`).replace(/\/+$/, '')
    return { standalone: true, base, apiBase }
  }
  const configPath = readFlag(argv, '--config')
  if (!configPath) throw new Error('必须提供 --config <path> 或 --standalone')
  const cfg = JSON.parse(readFileSync(configPath, 'utf8'))
  execFileSync(process.env.PYTHON || 'python', ['tools/qa_env.py', 'instance', '--config', configPath], { stdio: 'inherit' })
  const base = process.env.MAIN_FLOW_URL || 'http://127.0.0.1:5197'
  assert.equal(base, 'http://127.0.0.1:5197')
  return { standalone: false, base, apiBase: cfg.api.replace(/\/+$/, '') }
}

function shanghaiDate(offsetDays = 0) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date(Date.now() + 86400000 * offsetDays))
}

function shanghaiHour() {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', hour12: false }).format(new Date()))
}

function createApiClient(apiBase, tokens) {
  return async function api(who, method, path, body) {
    const headers = { 'Content-Type': 'application/json', ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}) }
    const res = await fetch(apiBase + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const r = await res.json()
    assert.equal(r.code, 200, `${path}: ${r.msg}`)
    return r.data
  }
}

function createScheduleSlot(api, workDate, period) {
  const [startTime, endTime] = PERIOD_HOURS[period]
  return api('admin', 'POST', '/admin/schedule', {
    doctorId: 1, workDate, period, startTime, endTime, totalNum: 10, status: 1
  })
}

function pickOpenSlot(occupied, start) {
  for (let offset = 6; offset >= 1; offset--) {
    const workDate = shanghaiDate(offset)
    const freePeriod = [3, 2, 1].find((period) => !occupied.has(`${workDate}:${period}`))
    if (freePeriod) return { workDate, period: freePeriod }
  }
  if (shanghaiHour() < 21 && !occupied.has(`${start}:3`)) {
    return { workDate: start, period: 3 }
  }
  return null
}

async function ensureSchedule(api, standalone) {
  const today = shanghaiDate(0)
  if (!standalone) {
    const schedules = await api('zhangsan', 'GET', '/client/catalog/doctors/1/schedules')
    const sch = schedules.find((s) => s.status === 1 && s.remainNum > 0 && s.workDate > today)
    if (sch) return sch
    return createScheduleSlot(api, shanghaiDate(3), 3)
  }
  const end = shanghaiDate(6)
  const adminPage = await api('admin', 'GET', `/admin/schedule/page?doctorId=1&start=${today}&end=${end}&pageNum=1&pageSize=50`)
  const occupied = new Set((adminPage?.records || []).map((r) => `${r.workDate}:${r.period}`))
  const openSlot = pickOpenSlot(occupied, today)
  if (openSlot) return createScheduleSlot(api, openSlot.workDate, openSlot.period)
  const schedules = await api('zhangsan', 'GET', '/client/catalog/doctors/1/schedules')
  const fallback = schedules.filter((s) => s.status === 1 && s.remainNum > 0 && s.workDate > today).at(-1)
  if (!fallback) throw new Error('standalone 模式无法创建或找到可用的未来排班')
  return fallback
}

const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

async function login(page, base, side, who) {
  await page.goto(base + (side === 'admin' ? '/admin/login' : '/login'))
  await page.getByPlaceholder('请输入登录账号').fill(who)
  await page.getByPlaceholder('请输入密码', { exact: true }).fill('123456')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForURL((url) => !url.pathname.endsWith('/login'))
}

async function verifyClientMenuPopover(page, base) {
  await page.goto(`${base}/`)
  await page.locator('h1:has-text("为爱宠，找到合适的医生")').waitFor()
  assert.equal(new URL(page.url()).pathname, '/')
  const searchInput = page.locator('search form input[type="search"]')
  await searchInput.waitFor()
  await searchInput.fill('陈明远')
  await searchInput.press('Enter')
  await page.waitForURL('**/doctors?keyword=%E9%99%88%E6%98%8E%E8%BF%9C')
  await page.goto(`${base}/`)
  const trigger = page.locator('header.top button.me')
  const menu = page.locator('#client-user-menu')
  await trigger.waitFor()
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  await trigger.click()
  await menu.waitFor({ state: 'visible' })
  await page.waitForFunction(() => document.querySelector('header.top button.me')?.getAttribute('aria-expanded') === 'true')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.querySelector('header.top button.me')?.getAttribute('aria-expanded') === 'false')
  await trigger.click()
  await menu.waitFor({ state: 'visible' })
  await menu.getByRole('button', { name: '我的预约', exact: true }).click()
  await page.waitForURL('**/me/orders')
  await menu.waitFor({ state: 'hidden' })
}

async function runAppointmentFlow({ u, d, base, api, petName, scheduleId }) {
  await u.goto(`${base}/book/1?scheduleId=${scheduleId}`)
  await u.locator('label.pet').filter({ has: u.getByRole('radio', { name: petName, exact: true }) }).click()
  await u.getByRole('textbox', { name: '症状描述' }).fill('浏览器主流程：食欲下降两天')
  const created = u.waitForResponse((r) => r.url().endsWith('/api/client/appointment') && r.request().method() === 'POST')
  await u.getByRole('button', { name: '提交挂号' }).click()
  const result = await (await created).json()
  assert.equal(result.code, 200)
  const order = result.data
  await u.getByRole('button', { name: /确认支付/ }).click()
  await u.getByRole('button', { name: '查看预约', exact: true }).click()
  await u.waitForURL(`**/order/${order.id}`)
  assert.equal((await api('zhangsan', 'GET', `/client/appointment/${order.id}`)).payStatus, 1)
  console.log('PASS UI-book-pay', order.id)
  await d.goto(`${base}/admin/workbench/${order.id}`)
  await d.getByRole('button', { name: '开始接诊', exact: true }).click()
  await d.locator('.el-form-item').filter({ hasText: '诊断结论' }).locator('textarea').fill('浏览器验证诊断')
  await d.getByRole('button', { name: '保存病历', exact: true }).click()
  await d.getByRole('button', { name: '保存病历', exact: true }).waitFor()
  await d.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '保存病历' && b.disabled))
  await d.getByRole('button', { name: '结束就诊', exact: true }).click()
  await d.getByRole('button', { name: '确认结束', exact: true }).click()
  await d.getByRole('dialog').waitFor({ state: 'hidden' })
  await u.goto(`${base}/review/${order.id}`)
  await u.getByRole('button', { name: '提交评价', exact: true }).click()
  await u.waitForURL(`**/order/${order.id}`)
  assert.equal((await api('zhangsan', 'GET', `/client/appointment/${order.id}`)).isReviewed, 1)
  await u.screenshot({ path: `${OUT_DIR}/appointment-completed.png`, fullPage: true })
  console.log('PASS UI-record-finish-review')
}

async function runConsultFlow({ u, d, base, api, petName }) {
  await u.goto(`${base}/consult/new/1`)
  await u.locator('label.pet').filter({ has: u.getByRole('radio', { name: petName, exact: true }) }).click()
  await u.getByRole('textbox', { name: '症状描述' }).fill('浏览器双端问诊')
  const consultation = u.waitForResponse((r) => r.url().endsWith('/api/client/consult/sessions') && r.request().method() === 'POST')
  await u.getByRole('button', { name: '发起问诊', exact: true }).click()
  const cr = await (await consultation).json()
  assert.equal(cr.code, 200)
  const id = cr.data.id
  await u.waitForURL(`**/consult/${id}`)
  await d.goto(`${base}/admin/consult/${id}`)
  await d.getByRole('button', { name: '接诊', exact: true }).click()
  await u.getByRole('textbox', { name: '问诊消息' }).fill('主人消息验证')
  await u.getByRole('button', { name: '发送消息' }).click()
  await d.getByText('主人消息验证', { exact: true }).waitFor()
  await u.locator('.reply-tools input[type="file"]').setInputFiles({
    name: 'tiny.png',
    mimeType: 'image/png',
    buffer: Buffer.from(TINY_PNG_BASE64, 'base64')
  })
  const shot = u.locator('button.shot').first()
  await shot.waitFor()
  await shot.click()
  const viewer = u.locator('.el-image-viewer__wrapper')
  await viewer.waitFor({ state: 'visible' })
  await u.locator('.el-image-viewer__close').click()
  await viewer.waitFor({ state: 'hidden' })
  assert.equal(await u.evaluate(() => document.activeElement === document.querySelector('button.shot')), true)
  await d.getByRole('textbox', { name: '问诊回复' }).fill('医生回复验证')
  await d.getByRole('button', { name: '发送消息' }).click()
  await u.getByText('医生回复验证', { exact: true }).waitFor()
  await d.getByRole('button', { name: '建议到院', exact: true }).click()
  await d.getByRole('button', { name: '发送建议', exact: true }).click()
  await u.getByRole('button', { name: /挂号|预约/ }).last().waitFor()
  await u.reload()
  await u.getByText('医生回复验证', { exact: true }).waitFor()
  await d.setViewportSize({ width: 390, height: 844 })
  await d.screenshot({ path: `${OUT_DIR}/consult-mobile.png`, fullPage: true })
  await d.getByRole('button', { name: '结束问诊', exact: true }).click()
  await d.getByPlaceholder('记录本次沟通要点、观察事项及到院建议（选填）').fill('观察食欲，必要时到院')
  await d.getByRole('button', { name: '确认结束', exact: true }).click()
  await d.getByRole('dialog').waitFor({ state: 'hidden' })
  await u.reload()
  await u.getByText('医生回复验证', { exact: true }).waitFor()
  assert.equal((await api('zhangsan', 'GET', `/client/consult/sessions/${id}`)).status, 2)
  assert.equal(await u.getByRole('button', { name: '发送消息' }).count(), 0)
  console.log('PASS UI-consult-send-reload-close', id)
}

async function dumpFailureText(pages) {
  for (const [name, page] of pages) {
    const text = await page.locator('body').innerText().catch(() => '')
    writeFileSync(`${OUT_DIR}/${name}-failure.txt`, text)
  }
}

async function main() {
  const opts = parseOptions(process.argv.slice(2))
  mkdirSync(OUT_DIR, { recursive: true })
  const tokens = {}
  const errors = []
  const results = []
  const api = createApiClient(opts.apiBase, tokens)
  for (const who of ['admin', 'zhangsan']) {
    tokens[who] = (await api(who, 'POST', `/${who === 'admin' ? 'admin' : 'client'}/auth/login`, { username: who, password: '123456' })).token
  }
  const petName = '浏览器测试' + Date.now().toString(36)
  await api('zhangsan', 'POST', '/client/pet', { name: petName, species: '猫' })
  const sch = await ensureSchedule(api, opts.standalone)

  const { browser } = await launchBrowser()
  const owner = await browser.newContext({ viewport: { width: 1365, height: 900 } })
  const doctor = await browser.newContext({ viewport: { width: 1365, height: 900 } })
  const u = await owner.newPage()
  const d = await doctor.newPage()
  for (const page of [u, d]) {
    page.setDefaultTimeout(15000)
    page.on('pageerror', (e) => errors.push(e.message))
  }
  try {
    await withFailureTrace(owner, 'main-flow-owner', () => withFailureTrace(doctor, 'main-flow-doctor', async () => {
      await login(u, opts.base, 'client', 'zhangsan')
      await login(d, opts.base, 'admin', 'doctor01')
      console.log('PASS UI-login')
      await verifyClientMenuPopover(u, opts.base)
      console.log('PASS UI-client-popover')
      await runAppointmentFlow({ u, d, base: opts.base, api, petName, scheduleId: sch.id })
      results.push('appointment')
      await runConsultFlow({ u, d, base: opts.base, api, petName })
      results.push('consultation')
      assert.deepEqual(errors, [])
    }))
  } catch (e) {
    await dumpFailureText([['owner', u], ['doctor', d]])
    console.error(e)
    process.exitCode = 1
  } finally {
    console.log(JSON.stringify({ results, pageErrors: errors }))
    await browser.close().catch(() => {})
  }
}

await main()
