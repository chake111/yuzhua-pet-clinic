import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { launchBrowser } from './lib/playwright-launch.mjs'
import { httpChecks, requestDecision, targetOrigin } from './lib/verification-policy.mjs'

const { values: opts } = parseArgs({ options: {
  'base-url': { type: 'string' }, out: { type: 'string', default: 'output/workflow-governance/verify' },
  commit: { type: 'string' }, 'session-dir': { type: 'string' }, 'allow-login': { type: 'boolean' },
  'http-only': { type: 'boolean' }, 'skip-https-headers': { type: 'boolean' }
} })
const origin = targetOrigin(opts['base-url'], opts['skip-https-headers'])
if (opts.commit && !/^[0-9a-f]{40}$/.test(opts.commit)) throw Error('需要完整提交 SHA')
if (!opts['http-only'] && Boolean(opts['session-dir']) === Boolean(opts['allow-login'])) {
  throw Error('请选择 --session-dir <授权会话目录> 或 --allow-login（登录将更新最后登录时间）')
}

const { results, doctors } = await httpChecks(origin, opts['skip-https-headers'])
const roles = { user: [390, '/'], doctor: [1440, '/admin/my-schedule'], admin: [1280, '/admin/dashboard'] }

async function verifyRole(browser, role) {
  const [width, landing] = roles[role]
  const checks = []
  const policy = { origin, role, login: Boolean(opts['allow-login']), review: false }
  let simulated = 0
  let current = '创建独立会话'
  const record = (name, status = 'PASS') => checks.push({ role, name, status })
  let context
  try {
    context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
      storageState: opts['session-dir'] ? join(opts['session-dir'], role + '.json') : undefined })
    await context.routeWebSocket(/.*/, socket => {
      record('拦截意外 WebSocket', 'FAIL')
      return socket.close()
    })
    await context.route('**/*', async route => {
      const request = route.request()
      const decision = requestDecision(policy, request.method(), request.url())
      if (decision === 'read') return route.continue()
      if (decision === 'login') {
        policy.login = false
        record('演示登录会更新最后登录时间', 'LOGIN')
        const response = await route.fetch({ maxRedirects: 0 }).catch(() => null)
        if (response?.status() === 200) return route.fulfill({ response })
      }
      if (decision === 'simulate') {
        policy.review = false
        let body
        try { body = request.postDataJSON() } catch { /* 按意外写入拦截 */ }
        if (body?.rating === 4 && !body.content) {
          simulated++
          return route.fulfill({ json: { code: 200, data: null } })
        }
      }
      record('已拦截未授权请求 ' + request.method(), 'FAIL')
      return route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.on('pageerror', () => record('页面脚本异常', 'FAIL'))
    page.on('dialog', dialog => dialog.accept())
    async function visit(path, selector) {
      current = '页面 ' + path.split('?')[0].replace(/\/\d+/g, '/id')
      await page.goto(origin + path, { waitUntil: 'domcontentloaded' })
      await page.locator(selector).first().waitFor()
      assert.equal(new URL(page.url()).pathname, path.split('?')[0])
      assert.equal(await page.locator('.load-failure').count(), 0)
      record(current)
    }
    async function fit(pixels) {
      current = '横向溢出检查 ' + pixels + 'px ' + new URL(page.url()).pathname.replace(/\/\d+/g, '/id')
      await page.setViewportSize({ width: pixels, height: 900 })
      await page.evaluate(async () => { await document.fonts.ready; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      record(current)
    }
    const responseFor = async (pathname, action, params = {}) => {
      const [response] = await Promise.all([page.waitForResponse(res => {
        const url = new URL(res.url())
        return url.pathname === '/api' + pathname && Object.entries(params).every(([k,v]) => url.searchParams.get(k) === v)
      }), action()])
      if (pathname === '/admin/appointment/page' && params.payStatus === '0') {
        const query = new URL(response.url()).searchParams
        assert.ok(!query.get('start') && !query.get('end'))
      }
      const body = await response.json()
      assert.equal(body.code, 200)
      return body.data
    }
    const shortcut = async code => {
      await page.keyboard.press('Control+k')
      const input = page.getByRole('textbox', { name: '查找功能' })
      await input.fill(code)
      await input.press('Enter')
    }
    if (policy.login) {
      current = '演示入口与预填'
      await page.goto(origin + '/demo/')
      if (role === 'user') await fit(width)
      const link = page.locator('a[href*="demo=' + role + '"]').first()
      await link.click()
      assert.ok(await page.getByPlaceholder('请输入密码', { exact: true }).inputValue())
      record('演示入口与预填')
      current = '登录与角色落地页'
      await page.getByRole('button', { name: '登录', exact: true }).click()
      await page.waitForURL(url => url.pathname === landing)
      assert.equal(policy.login, false)
    } else {
      current = '验证授权会话'
      await page.goto(origin + landing)
    }
    await page.waitForURL(url => url.pathname === landing)
    record(current)
    if (role === 'user') {
      const search = page.getByLabel('搜索医生', { exact: true })
      await search.fill('验收')
      await page.locator('search .el-input__clear').click()
      assert.equal(await search.inputValue(), '')
      record('清空首页搜索')
      await fit(390)
      await visit('/doctors?hasSlots=1&sort=fee_asc', '.result[aria-busy="false"]')
      await fit(320)
      await fit(390)
      const doctor = doctors?.[0]
      if (doctor) {
        current = '可用号源'
        const slots = await responseFor('/client/catalog/doctors/' + doctor.id + '/schedules',
          () => page.goto(origin + '/book/' + doctor.id))
        const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())
        const slot = slots.find(s => s.workDate > day && s.status === 1 && s.remainNum > 0)
        if (slot) {
          await visit('/book/' + doctor.id + '?scheduleId=' + slot.id, '.slot.on')
          await fit(390)
          current = '挂号选时与草稿恢复'
          const symptom = page.getByRole('textbox', { name: '症状描述' })
          await symptom.fill('验收草稿')
          await page.waitForFunction(() => Object.values(sessionStorage).some(value => value.includes('验收草稿')))
          await page.reload()
          await page.getByRole('dialog', { name: '恢复草稿' }).getByRole('button', { name: '恢复', exact: true }).click()
          await page.locator('.slot.on').waitFor()
          assert.equal(await symptom.inputValue(), '验收草稿')
          record(current)
          current = '断网与重连提示'
          await context.setOffline(true)
          await page.locator('.pc-offline-bar').waitFor()
          await context.setOffline(false)
          await page.locator('.pc-offline-bar').waitFor({ state: 'hidden' })
          record(current)
        } else record('无未来可用号源', 'SKIPPED_NO_FIXTURE')
      } else record('无可预约医生', 'SKIPPED_NO_FIXTURE')
      await visit('/me/orders', '.list[aria-busy="false"]')
      await fit(390)
      const orders = await responseFor('/client/appointment/page',
        () => visit('/me/orders?tab=finished', '.list[aria-busy="false"]'), { status: '2' })
      if (!orders.records.some(o => o.status === 2 && o.isReviewed !== 1)) {
        record('当前页无可评价订单', 'SKIPPED_NO_FIXTURE')
      } else {
        current = '三星空评提示与焦点'
        await page.locator('a[href^="/review/"]').first().click()
        const stars = page.locator('.el-rate').first().locator('.el-rate__item')
        const submit = page.getByRole('button', { name: '提交评价' })
        await stars.nth(2).click()
        await submit.click()
        await page.getByRole('alert').filter({ hasText: '三星及以下请填写评语' }).waitFor()
        assert.ok(await page.getByLabel('就诊体验').evaluate(el => el === document.activeElement))
        record(current)
        current = '四星空评本地拦截'
        await stars.nth(3).click()
        policy.review = true
        await responseFor('/client/review', () => submit.click())
        assert.equal(simulated, 1)
        record(current)
      }
    } else if (role === 'doctor') {
      current = '未来七天排班'
      await page.getByRole('button', { name: '未来 7 天' }).click()
      await page.waitForURL(url => Date.parse(url.searchParams.get('end')) - Date.parse(url.searchParams.get('start')) === 6 * 86400000)
      record(current)
      await fit(1440)
      await visit('/admin/dashboard', '.queue a[href="/admin/consult"]')
      assert.match(await page.locator('.queue a[href="/admin/consult"]').innerText(), /问诊待接诊 \d+.*有未读消息 \d+/)
      record('待接诊与未读分别计数')
      for (const n of ['0', '1']) {
        current = n === '0' ? '待支付筛选' : '接诊中已支付筛选'
        const orders = await responseFor('/admin/appointment/page',
          () => page.goto(origin + '/admin/appointments?status=' + n + '&payStatus=' + n), { status: n, payStatus: n })
        record(current)
        if (n === '1' && !orders.records.length) record('无接诊中门诊', 'SKIPPED_NO_FIXTURE')
      }
      current = '未回复评价快捷入口'
      await responseFor('/admin/review/page', () => shortcut('whfpj'), { status: '1', replied: 'false' })
      record(current)
      const sessions = await responseFor('/admin/consult/sessions',
        () => visit('/admin/consult', '[aria-label="问诊会话列表"][aria-busy="false"] .el-table'))
      if (!sessions.records.some(s => s.status === 1)) record('当前页无进行中问诊', 'SKIPPED_NO_FIXTURE')
      await fit(1440)
      current = '移动导航和 Esc'
      await page.setViewportSize({ width: 390, height: 844 })
      await page.locator('.fold').click()
      await page.getByRole('navigation', { name: '后台导航' }).waitFor()
      await page.keyboard.press('Escape')
      await page.locator('.side').waitFor({ state: 'hidden' })
      record(current)
    } else {
      await page.locator('.pending:not(.sk-pending)').first().waitFor()
      await fit(1280)
      current = '批量排班弹窗与取消'
      await shortcut('plpb')
      const dialog = page.getByRole('dialog', { name: '批量排班' })
      await dialog.getByRole('button', { name: '取消' }).click()
      await dialog.waitFor({ state: 'hidden' })
      record(current)
      current = '周排班列数'
      await page.getByRole('button', { name: '周排班' }).click()
      await page.locator('.week-grid thead th').first().waitFor()
      assert.equal(await page.locator('.week-grid thead th').count(), 8)
      record(current)
      for (const path of ['doctors', 'records', 'consult-records']) await visit('/admin/' + path, '.el-table')
    }
  } catch (error) {
    record(current + ' (' + error.name + ')', 'FAIL')
  } finally {
    await context?.close()
  }
  return checks
}

if (!opts['http-only'] && !results.some(r => r.status === 'FAIL')) {
  const { browser } = await launchBrowser()
  try {
    const groups = await Promise.all(Object.keys(roles).map(role => verifyRole(browser, role)))
    results.push(...groups.flat())
  } finally {
    await browser.close()
  }
}
const status = results.some(r => r.status === 'FAIL') ? 'FAIL'
  : results.some(r => r.status === 'SKIPPED_NO_FIXTURE') ? 'PARTIAL' : 'PASS'
const report = { time: new Date().toISOString(), origin, expectedCommit: opts.commit, status, results }
mkdirSync(opts.out, { recursive: true })
writeFileSync(join(opts.out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
writeFileSync(join(opts.out, 'report.md'), ['# 站点验收 ' + status, '', origin, report.time, '候选提交 ' + (opts.commit || '未指定'),
  '', '| 角色 | 检查 | 结果 |', '| --- | --- | --- |', ...results.map(r => '| ' + (r.role ?? 'HTTP') + ' | ' + r.name + ' | ' + r.status + ' |'), ''].join('\n'))
console.table(results)
if (status === 'FAIL') process.exitCode = 1
