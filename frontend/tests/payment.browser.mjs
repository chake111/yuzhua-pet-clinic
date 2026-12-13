import assert from 'node:assert/strict'
import { launchBrowser } from '../../tools/lib/playwright-launch.mjs'

const base = new URL(process.argv[2] || process.env.PAYMENT_TEST_URL || 'http://127.0.0.1:5189')
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname))
const { browser } = await launchBrowser({ headless: true })
try {
  for (const channel of ['MOCK', 'ALIPAY', 'UNAVAILABLE', undefined]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(12000)
    await page.addInitScript(() => {
      localStorage.setItem('yuzhua_client_token', 'isolated-payment-test')
      localStorage.setItem('yuzhua_client_user', JSON.stringify({ id: 1, nickname: '付款回归' }))
    })
    const order = { id: 99, orderNo: 'B99', petId: 1, userId: 1, doctorId: 1, departmentId: 1,
      petName: '布丁', doctorName: '陈医生', amount: 60, appointmentDate: '2099-10-22',
      period: 1, startTime: '09:00:00', endTime: '12:00:00', payStatus: 0, status: 0, queueNo: 1,
      serverTime: new Date().toISOString(), payDeadline: new Date(Date.now() + 1800000).toISOString(),
      paymentEnabled: true, paymentChannel: channel, checkinStatus: 'NOT_CHECKED_IN', paymentState: 'UNPAID' }
    const attempts = []
    let count = 0
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname
      let data = null
      if (path.endsWith('/appointment/page')) data = { total: 1, records: [order] }
      else if (path.endsWith('/payments')) {
        attempts.push(route.request().postDataJSON())
        const checkoutUrl = channel !== 'ALIPAY' ? '/pay-mock/checkout/example' :
          'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>').toString('base64')
        data = { channel: channel ?? 'MOCK', payNo: 'P99', amount: 60, appointmentId: 99, status: 'PENDING', checkoutUrl }
      } else if (path.endsWith('/payments/P99')) {
        count++
        data = { status: count >= 2 ? 'PAID' : 'PENDING', payNo: 'P99', appointmentId: 99 }
      } else if (path.endsWith('/pay')) errors.push('独立支付误入旧支付接口')
      else if (path.endsWith('/unread')) data = 0
      else if (path.endsWith('/pet')) data = []
      return route.fulfill({ json: { code: 200, msg: '', data } })
    })
    await page.goto(new URL('/me/orders',base).href)
    await page.getByRole('button', { name: '支付', exact: true }).click()
    const dialog = page.getByRole('dialog')
    assert.equal(await dialog.getByRole('radio').count(), 0)
    if (channel === 'UNAVAILABLE') {
      await dialog.getByText(/收银台暂不可用/).waitFor()
      assert.equal(await dialog.getByRole('button', { name: /确认支付/ }).count(), 0)
      assert.deepEqual(attempts, [])
      assert.deepEqual(errors, [])
      await page.close()
      console.log('PASS 全部渠道停用时禁止发起支付')
      continue
    }
    const label = channel === 'ALIPAY' ? '支付宝' : '在线收银台'
    await dialog.getByText(label + ' · 本次操作不会扣款').waitFor()
    assert.doesNotMatch(await dialog.innerText(), /模拟|沙箱|测试|演示|示例|MOCK/)
    await dialog.getByRole('button', { name: /确认支付/ }).click()
    if (channel !== 'ALIPAY') await dialog.getByRole('link', { name: '进入收银台' }).waitFor()
    else await dialog.getByAltText('使用支付宝扫码').waitFor()
    assert.match(await dialog.innerText(), /不会扣款/)
    assert.doesNotMatch(await dialog.innerText(), /模拟|沙箱|测试|演示|示例|MOCK/)
    assert.equal(await dialog.getByText('预约已生效').count(), 0)
    await dialog.getByText('预约已生效').waitFor()
    assert.deepEqual(attempts, [{ appointmentId: 99, channel: channel ?? 'MOCK' }])
    assert.ok(count >= 2)
    assert.deepEqual(errors, [])
    console.log('PASS', channel ?? '旧版预约响应', '查询确认后显示成功')
    await page.close()
  }
} finally {
  await browser.close()
}
