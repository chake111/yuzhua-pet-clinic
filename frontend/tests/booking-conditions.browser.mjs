import assert from 'node:assert/strict'
import { launchBrowser } from '../../tools/lib/playwright-launch.mjs'

const base = process.argv[2]
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/)
const { browser } = await launchBrowser({ headless: true })
const clinic = { id: 2, name: '城东分院', address: '康宁路 18 号', status: 1, latitude: 31, longitude: 121 }
const slot = { id: 10, clinicId: 2, doctorId: 3, workDate: '2099-12-02', period: 1, startTime: '09:00:00',
  endTime: '12:00:00', status: 1, remainNum: 5, clinicAddress: clinic.address, checkinDeadline: '2099-12-02T11:40:00' }
const owner = { id: 1, nickname: '测试宠主' }
const order = { id: 99, orderNo: 'B99', petId: 7, userId: 1, doctorId: 3, departmentId: 2, petName: '豆包',
  doctorName: '测试医生', amount: 100, appointmentDate: slot.workDate, payStatus: 1, status: 0, scheduleId: slot.id,
  clinicName: clinic.name, addressSnapshot: '示例地址 · ' + clinic.address, currentAddress: '测试路 9 号', clinicPhone: '00000000' }

try {
  for (const scenario of ['refresh', 'pending', 'missing', 'stopped', 'refunded']) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(8000)
    let price = 100
    const submitted = []
    const errors = []
    page.on('pageerror', err => errors.push(err.message))
    const box = page.getByRole('dialog')
    async function answer(expected, accept = false) {
      const current = box.filter({ hasText: expected })
      await current.waitFor()
      await current.getByRole('button', { name: accept ? '确定' : '取消', exact: true }).click()
      await current.waitFor({ state: 'hidden' })
    }
    await page.addInitScript(({ scenario, owner }) => {
      localStorage.setItem('yuzhua_client_token', 'test')
      localStorage.setItem('yuzhua_client_user', JSON.stringify(owner))
      Object.defineProperty(navigator, 'geolocation', { value: {
        getCurrentPosition(done, fail) {
          if (scenario === 'pending') window.completeLocation = () => done({ coords: { latitude: 32, longitude: 121 } })
          else fail({ code: 1 })
        }
      } })
    }, { scenario, owner })
    await page.route('**/api/**', route => {
      const req = route.request()
      const key = new URL(req.url()).pathname.split('/').at(-1)
      if (key === 'appointment' && req.method() === 'POST') {
        submitted.push(req.postDataJSON())
        return route.fulfill({ json: { code: 400, msg: '已记录提交' } })
      }
      if (key === 'clinics' && ['missing', 'stopped'].includes(scenario)) {
        return route.fulfill({ json: { code: 500, msg: '目录异常' } })
      }
      const data = {
        profile: owner, clinics: [clinic], unread: 0,
        3: { id: 3, name: '测试医生', status: 1, clinicId: 2, consultationFee: 100 },
        pet: [{ id: 7, userId: 1, name: '豆包', species: '猫' }],
        schedules: scenario === 'stopped' ? [] : [{ ...slot, consultationFee: price, conditionVersion: String(price) }],
        99: scenario === 'refunded' ? { ...order, currentAddress: clinic.address, clinicPhone: '演示专用', status: 3, payStatus: 0, cancelBy: 'SYSTEM', refundStatus: 'REFUNDED' } : order
      }[key] ?? null
      return route.fulfill({ json: { code: 200, data } })
    })
    if (['stopped', 'refunded'].includes(scenario)) {
      await page.goto(base + '/order/99')
      await page.getByText('就诊信息', { exact: true }).waitFor()
      const content = await page.locator('body').innerText()
      assert.match(content, /城东分院.*康宁路 18 号/)
      assert.doesNotMatch(content, /示例地址|演示专用/)
      if (scenario === 'stopped') {
        assert.match(content, /现址已变更为 测试路 9 号/)
        assert.equal(await page.locator('a[href="tel:00000000"]').count(), 1)
      } else {
        assert.doesNotMatch(content, /现址已变更/)
        assert.equal(await page.locator('a[href^="tel:"]').count(), 0)
      }
      if (scenario === 'refunded') {
        assert.match(content, /已原路退回/)
        assert.doesNotMatch(content, /未支付/)
      }
    } else {
      await page.goto(base + '/book/3?petId=7&scheduleId=10')
      const submit = page.getByRole('button', { name: '提交挂号' })
      await page.getByRole('textbox', { name: '症状描述' }).fill('复诊')
      if (scenario === 'refresh') {
        price = 180
        await page.getByRole('button', { name: '刷新号源' }).click()
        await page.locator('.cta-info').getByText(/180\.00/).waitFor()
        await submit.click()
        await answer(/100\.00.*180\.00/)
        assert.equal(submitted.length, 0)
        await submit.click()
        await box.waitFor()
        await submit.dispatchEvent('click')
        assert.equal(await box.count(), 1)
        await Promise.all([page.waitForResponse('**/api/client/appointment'), answer(/确认按当前条件挂号/, true)])
        assert.deepEqual(submitted.map(r => r.conditionVersion), ['180'])
      } else {
        await submit.click()
        if (scenario === 'pending') {
          await box.getByText(/定位中/).waitFor()
          await page.evaluate(() => window.completeLocation())
          await box.getByRole('button', { name: '确定' }).click()
          await answer(/111\.2 公里.*报到截止/)
        } else {
          await page.getByText(/请刷新号源，核对院区地址/).waitFor()
        }
        assert.equal(submitted.length, 0)
      }
    }
    assert.deepEqual(errors, [])
    await page.close()
    console.log('PASS', scenario)
  }
} finally {
  await browser.close()
}
