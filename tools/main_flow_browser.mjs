import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { launchBrowser, withFailureTrace } from './lib/playwright-launch.mjs'
import { verifyStack } from './lib/isolated-stack.mjs'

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
  if (!argv.includes('--standalone')) throw new Error('必须提供 --standalone')
  const base = (readFlag(argv, '--base-url') || process.env.MAIN_FLOW_URL || 'http://127.0.0.1:8088').replace(/\/+$/, '')
  const apiBase = (readFlag(argv, '--api-url') || `${base}/api`).replace(/\/+$/, '')
  return { base, apiBase }
}

function shanghaiDate(offsetDays = 0) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date(Date.now() + 86400000 * offsetDays))
}

function shanghaiTime(offsetMinutes = 0) {
  const date = new Date(Date.now() + offsetMinutes * 60_000)
  const zone = { timeZone: 'Asia/Shanghai' }
  const day = new Intl.DateTimeFormat('en-CA', zone).format(date)
  const time = new Intl.DateTimeFormat('en-GB', { ...zone, timeStyle: 'medium', hour12: false }).format(date)
  return day + ' ' + time
}

function createApiClient(apiBase, tokens) {
  return async function api(who, method, path, body) {
    const headers = { 'Content-Type': 'application/json', ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}) }
    const res = await fetch(apiBase + path, {
      method, redirect: 'error',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const r = await res.json()
    assert.equal(r.code, 200, `${path}: ${r.msg}`)
    return r.data
  }
}

async function ensureSchedule(api) {
  const today = shanghaiDate()
  const until = shanghaiDate(29)
  const page = await api('admin', 'GET',
    `/admin/schedule/page?doctorId=1&start=${today}&end=${until}&pageNum=1&pageSize=100`)
  const slots = page.records
  const open = slots.find(s => s.status === 1 && s.remainNum > 0 &&
    s.checkinOpenAt <= shanghaiTime() && shanghaiTime(10) < s.bookingCutoff)
  if (open) return open

  // 隔离库以当前时钟开放报到，优先使用当天足以完成支付、核实和到院的空班次。
  const occupied = new Set(slots.map(s => s.workDate + ':' + s.period))
  for (let offset = 0; offset < 30; offset++) {
    const workDate = shanghaiDate(offset)
    for (const period of [1, 2, 3]) {
      const [startTime, endTime] = PERIOD_HOURS[period]
      if (occupied.has(workDate + ':' + period) || workDate + ' ' + endTime <= shanghaiTime(120)) continue
      return api('admin', 'POST', '/admin/schedule', {
        doctorId: 1, workDate, period, startTime, endTime, totalNum: 10, status: 1,
        bookingCutoff: shanghaiTime(20), checkinOpenAt: shanghaiTime(-2), checkinDeadline: workDate + ' ' + endTime
      })
    }
  }
  throw new Error('隔离排班没有可用的报到窗口')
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
  await menu.getByRole('link', { name: '我的预约', exact: true }).click()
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
  await api('doctor01', 'POST', `/admin/appointment/${order.id}/check-in`)
  const checked = await api('doctor01', 'GET', `/admin/appointment/${order.id}`)
  assert.ok(checked.checkedInAt, '到院报到应已写入')
  console.log('PASS API-check-in', order.id)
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
  await u.getByRole('button', { name: '确认发送' }).click()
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
  await d.locator('[role="dialog"] .el-select').click()
  await d.getByRole('option').first().click()
  await d.getByRole('button', { name: '发送建议', exact: true }).click()
  const original = u.getByRole('link', { name: '预约原医生', exact: true }).last()
  await original.waitFor()
  const referral = new URL(await original.getAttribute('href'), base)
  for (const field of ['petId', 'referralId', 'serviceItemId']) assert.ok(Number(referral.searchParams.get(field)) > 0)
  await u.getByRole('link', { name: '查找附近医生', exact: true }).last().waitFor()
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
  verifyStack(opts.base, opts.apiBase)
  mkdirSync(OUT_DIR, { recursive: true })
  const tokens = {}
  const errors = []
  const results = []
  const api = createApiClient(opts.apiBase, tokens)
  for (const who of ['admin', 'doctor01', 'zhangsan']) {
    tokens[who] = (await api(who, 'POST', `/${who === 'zhangsan' ? 'client' : 'admin'}/auth/login`, { username: who, password: '123456' })).token
  }
  const petName = '浏览器测试' + Date.now().toString(36)
  await api('zhangsan', 'POST', '/client/pet', { name: petName, species: '猫' })
  const sch = await ensureSchedule(api)

  const { browser } = await launchBrowser({ headless: true })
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
