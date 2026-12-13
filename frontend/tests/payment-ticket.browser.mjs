import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { launchBrowser, withFailureTrace } from '../../tools/lib/playwright-launch.mjs'

const SCENARIOS = ['success', 'retry', 'lost-response', 'unknown', 'expired', 'missing', 'later', 'escape']
const EXPIRES_AFTER_MS = 1_500
const PAY_REQUEST_TIMEOUT_MS = 5_000
const CASES = [0, 1, 2, 3].flatMap((round) => SCENARIOS.map((scenario) => [round, scenario]))
const EXPECTED_SHOTS = new Set(['desktop.png', 'processing.png', 'retry.png', 'short-screen-long-error.png',
  'success-0.png', 'success-1.png', 'success-2.png', 'success-3.png'])

export function assertPaymentCoverage(passed, captured) {
  assert.equal(passed.size, 32, 'Expected 32 unique payment scenarios')
  assert.deepEqual(passed, new Set(CASES.map(([round, scenario]) => `${round}:${scenario}`)))
  assert.deepEqual(captured, EXPECTED_SHOTS)
}

async function capture(page, shots, name) {
  await page.evaluate(async () => {
    await Promise.all(
      document.getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {}))
    )
  })
  await page.screenshot({ path: fileURLToPath(new URL(name, shots.url)) })
  shots.captured.add(name)
}

function buildRouteResponse(url, method, scenario, round, state) {
  let data = null
  let code = 200
  let msg = ''
  if (url.endsWith('/demo/workspaces')) return { code, msg, data: { enabled: false, id: 1 } }
  if (url.endsWith('/catalog/clinics')) return { code, msg, data: [{ id: 1, name: '总院', address: '测试路', status: 1 }] }
  if (url.endsWith('/catalog/services')) return { code, msg, data: [] }
  if (url.endsWith('/appointment/99')) {
    if (scenario === 'unknown') { code = 500; msg = '暂不可用' }
    return { code, msg, data: state.order }
  }
  if (url.endsWith('/appointment') && method === 'POST') {
    state.order.payDeadline = scenario === 'missing' ? null : new Date(state.expiryDeadline ?? Date.now() + 1_800_000).toISOString()
    return { code, msg, data: state.order }
  }
  if (url.endsWith('/schedules')) {
    data = [{ id: 10, clinicId: 1, consultationFee: 60, conditionVersion: 'a'.repeat(64), workDate: '2099-10-22', period: 1, startTime: '09:00:00', endTime: '12:00:00', remainNum: 5, status: 1 }]
  } else if (url.endsWith('/doctors/1')) {
    data = { id: 1, name: '陈医生', clinicId: 1, status: 1, consultationFee: 60, departmentName: '内科' }
  } else if (url.endsWith('/pet')) {
    data = [{ id: 1, name: '奶糖', species: '猫' }]
  } else if (url.endsWith('/unread')) {
    data = 0
  }
  return { code, msg, data }
}

async function installOrderRoutes(page, base, scenario, round, state) {
  await page.route(`${base}/api/**`, async (route) => {
    const req = route.request()
    const url = new URL(req.url()).pathname
    if (url.endsWith('/pay')) {
      state.requests++
      await new Promise((resolve) => { state.release = resolve })
      if (scenario === 'success' || (scenario === 'retry' && state.requests > 1)) {
        state.order.payStatus = 1
        await route.fulfill({ json: { code: 200, msg: '', data: null } })
        return
      }
      const msg = round === 3
        ? '支付暂时未完成，预约信息已保留。请检查网络连接后重试，如仍无法完成，请稍后在预约详情中确认支付状态。'
        : '支付暂时未完成，请重试'
      if (scenario === 'lost-response') state.order.payStatus = 1
      await route.fulfill({ json: { code: 500, msg, data: null } })
      return
    }
    await route.fulfill({ json: buildRouteResponse(url, req.method(), scenario, round, state) })
  })
}

async function waitForRelease(state, round, scenario) {
  const deadline = performance.now() + PAY_REQUEST_TIMEOUT_MS
  while (!state.release && performance.now() < deadline) await delay(10)
  assert.ok(state.release, `Payment request timed out after ${PAY_REQUEST_TIMEOUT_MS} ms (round=${round}, scenario=${scenario})`)
}

async function verifyRetryFlow({ page, dialog, round, shots, beforePayment, state }) {
  await dialog.getByRole('button', { name: /重新支付/ }).waitFor()
  assert.ok(await dialog.getByText('奶糖', { exact: true }).isVisible())
  if (round === 0) {
    await dialog.getByRole('alert').waitFor()
    await capture(page, shots, 'retry.png')
  }
  if (round < 3) {
    assert.ok(Math.abs((await dialog.locator('.ticket-primary').boundingBox()).y - beforePayment.y) < 2, 'retry button stays in place')
  } else {
    await dialog.getByRole('alert').waitFor()
    await dialog.locator('.ticket-primary').scrollIntoViewIfNeeded()
    const box = await dialog.locator('.ticket-primary').boundingBox()
    assert.ok(box.y >= 0 && box.y + box.height <= 568, 'short viewport payment button is reachable')
    await capture(page, shots, 'short-screen-long-error.png')
  }
  state.release = null
  await dialog.getByRole('button', { name: /重新支付/ }).click()
  await waitForRelease(state, round, 'retry')
  state.release()
}

async function verifyPaymentInteraction({ page, dialog, scenario, round, shots, state }) {
  if (scenario === 'expired' || scenario === 'missing') {
    await dialog.getByRole('button', { name: '查看预约' }).waitFor()
    assert.equal(state.requests, 0)
    return
  }
  if (scenario === 'later' || scenario === 'escape') {
    if (scenario === 'later') await dialog.getByRole('button', { name: '稍后支付' }).click()
    else await page.keyboard.press('Escape')
    await page.waitForURL('**/order/99')
    assert.equal(state.requests, 0)
    return
  }
  const beforePayment = await dialog.locator('.ticket-primary').boundingBox()
  await dialog.getByRole('button', { name: /确认支付/ }).click()
  await page.waitForFunction(() => document.querySelector('.ticket-primary')?.disabled)
  await page.waitForFunction(() => document.querySelector('.ticket-close')?.disabled)
  await page.keyboard.press('Escape')
  assert.ok(await dialog.isVisible())
  await dialog.locator('.ticket-primary').evaluate((el) => el.click())
  await waitForRelease(state, round, scenario)
  assert.equal(state.requests, 1)
  if (round < 3) {
    assert.ok(Math.abs((await dialog.locator('.ticket-primary').boundingBox()).y - beforePayment.y) < 2, 'payment button stays in place while processing')
  }
  const animation = await dialog.locator('.ticket-spinner').evaluate((el) => getComputedStyle(el).animationName)
  assert.equal(animation, round === 2 ? 'none' : 'ticket-spin')
  if (round === 0 && scenario === 'success') await capture(page, shots, 'processing.png')
  state.release()
  if (scenario === 'retry') await verifyRetryFlow({ page, dialog, round, shots, beforePayment, state })
  await dialog.getByRole('button', { name: '查看预约' }).waitFor()
  const expectedText = scenario === 'unknown' ? '暂时无法确认支付结果，请查看预约后确认。' : '支付成功，请按预约时间到院'
  await dialog.getByText(expectedText).waitFor()
  if (scenario === 'success') {
    await capture(page, shots, `success-${round}.png`)
    await dialog.getByRole('button', { name: '查看预约' }).click()
    await page.waitForURL('**/order/99')
  }
}

async function runScenario({ browser, base, shots, round, scenario, simulateMissingRequest }) {
  const viewport = { width: round === 0 ? 1440 : round === 1 ? 390 : 320, height: round === 3 ? 568 : 900 }
  const context = await browser.newContext({ viewport, reducedMotion: round === 2 ? 'reduce' : 'no-preference' })
  try {
    await withFailureTrace(context, `payment-ticket-r${round}-${scenario}`, async () => {
      const page = await context.newPage()
      const expiryDeadline = scenario === 'expired' ? Date.now() + EXPIRES_AFTER_MS : null
      if (expiryDeadline !== null) await page.clock.setFixedTime(expiryDeadline - EXPIRES_AFTER_MS)
      const errors = []
      page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGE ERROR', e.message) })
      await context.addInitScript((omitRequest) => {
        localStorage.setItem('yuzhua_client_token', 'isolated-browser-test')
        localStorage.setItem('yuzhua_client_user', JSON.stringify({ id: 1, nickname: '测试' }))
        if (omitRequest) {
          const fetch = window.fetch.bind(window)
          window.fetch = (resource, options) => {
            const url = resource instanceof Request ? resource.url : String(resource)
            return url.endsWith('/pay') ? new Promise(() => {}) : fetch(resource, options)
          }
        }
      }, simulateMissingRequest)
      const state = {
        requests: 0,
        release: null,
        expiryDeadline,
        order: { id: 99, status: 0, payStatus: 0, orderNo: 'AP202610200028', amount: 60, petName: '奶糖', doctorName: '陈医生', queueNo: 6, appointmentDate: '2099-10-22', period: 1, startTime: '09:00:00', endTime: '12:00:00' }
      }
      await installOrderRoutes(page, base, scenario, round, state)
      await page.goto(`${base}/book/1?scheduleId=10`)
      console.log('scenario', round, scenario, page.url())
      await page.locator('textarea').waitFor({ timeout: 8000 }).catch(async (e) => { console.log(await page.locator('body').innerText()); throw e })
      await page.locator('textarea').fill('食欲下降两天')
      await page.getByRole('button', { name: '提交挂号' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.waitFor()
      assert.equal(await dialog.getByText('模拟支付', { exact: false }).count(), 0)
      assert.equal(await dialog.locator('.ticket-summary h3').innerText(), state.order.petName)
      assert.equal(await dialog.locator('.ticket-time').innerText(), '09:00–12:00')
      assert.match(await dialog.locator('.ticket-money').innerText(), /60/)
      assert.ok(await dialog.locator('.ticket-money').evaluate(el => {
        const sample = document.createElement('span')
        sample.style.color = 'var(--color-ink)'
        el.append(sample)
        const matches = getComputedStyle(el).color === getComputedStyle(sample).color
        sample.remove()
        return matches
      }))
      await page.waitForFunction(() => document.querySelector('.ticket-primary') === document.activeElement)
      await page.keyboard.press('Shift+Tab')
      assert.ok(await dialog.evaluate((el) => el.contains(document.activeElement)))
      await page.keyboard.press('Tab')
      if (expiryDeadline !== null) {
        await dialog.getByRole('button', { name: /确认支付/ }).waitFor()
        await page.clock.setFixedTime(expiryDeadline + 1)
      }
      if (round === 0 && scenario === 'success') await capture(page, shots, 'desktop.png')
      await verifyPaymentInteraction({ page, dialog, scenario, round, shots, state })
      assert.deepEqual(errors, [])
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    })
  } finally {
    await context.close().catch(() => {})
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    'base-url': { type: 'string', default: process.env.PAYMENT_TEST_URL || 'http://127.0.0.1:5189' },
    workers: { type: 'string', default: '1' },
    'simulate-missing-request': { type: 'boolean', default: false }
  } })
  const workers = Number(values.workers)
  assert.ok(/^[1-9]\d*$/.test(values.workers) && Number.isSafeInteger(workers), '--workers requires a positive integer')
  const base = values['base-url'].replace(/\/+$/, '')
  const simulateMissingRequest = values['simulate-missing-request']
  const shots = { url: new URL('../../output/playwright/payment-ticket/', import.meta.url), captured: new Set() }
  await mkdir(shots.url, { recursive: true })
  const cases = simulateMissingRequest ? [[0, 'success']] : CASES
  const queue = cases.values()
  const passed = new Set()
  const { browser } = await launchBrowser({ headless: true })
  try {
    const results = await Promise.allSettled(Array.from({ length: Math.min(workers, cases.length) }, async () => {
      for (const [round, scenario] of queue) {
        await runScenario({ browser, base, shots, round, scenario, simulateMissingRequest })
        console.log(`PASS round=${round} scenario=${scenario}`)
        passed.add(`${round}:${scenario}`)
      }
    }))
    const failures = results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason)
    if (failures.length) throw new AggregateError(failures, 'Payment browser regression failed')
    assert.ok(!simulateMissingRequest, 'The missing payment request fixture unexpectedly passed')
    assertPaymentCoverage(passed, shots.captured)
    console.log(`PASS ${passed.size} payment scenarios and ${shots.captured.size} screenshots (${workers} workers)`)
  } finally {
    await browser.close().catch(() => {})
  }
}

if (import.meta.main) await main()
