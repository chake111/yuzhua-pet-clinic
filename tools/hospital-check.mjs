// 仅用于本机独立的空库样本。创建虚构宠主、宠物和一笔模拟退款。
import assert from 'node:assert/strict'
import { randomBytes, randomInt } from 'node:crypto'
import { loadPlaywright } from './lib/playwright-launch.mjs'

const base = process.env.CLINIC_TEST_URL
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/)
const browser = await loadPlaywright().chromium.launch({ headless: true })
const errors = []
async function open(path) {
  const page = await browser.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(base + path)
  return page
}
async function api(page, path, data, expected = 200) {
  const token = await page.evaluate(kind => localStorage.getItem('yuzhua_' + kind + '_token'),
    path.startsWith('admin/') ? 'admin' : 'client')
  const response = await page.request.fetch(base + '/api/' + path, {
    method: data ? 'POST' : 'GET', data,
    headers: { 'X-Yuzhua-Demo': '1', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
  })
  const result = await response.json()
  const allowed = Array.isArray(expected) ? expected : [expected]
  assert.ok(allowed.includes(result.code), path + ' ' + result.code + ' ' + result.msg)
  return result.data
}
async function login(path, username, landing, password = '123456') {
  const page = await open(path)
  assert.equal(await page.locator('#login-password').inputValue(), '')
  await page.locator('#login-username').fill(username)
  await page.locator('#login-password').fill(password)
  await page.locator('button[type=submit]').click()
  await page.waitForURL(base + landing)
  return page
}
try {
  const owner = await open('/register')
  // 退役期间旧服务仍会返回关闭状态。会话签发和重置始终应被拒绝。
  for (const path of ['workspaces', 'session', 'reset']) {
    const response = await owner.request.post(base + '/api/demo/' + path, {
      data: path === 'session' ? { role: 'HQ_ADMIN' } : {}, headers: { 'X-Yuzhua-Demo': '1' }
    })
    const denied = [401, 403, 404, 405]
    if (denied.includes(response.status())) continue
    const result = await response.json()
    if (path === 'workspaces' && result.code === 200) {
      assert.deepEqual(result.data, { enabled: false, id: 1 })
    } else assert.ok(denied.includes(result.code), path)
  }
  assert.equal((await owner.context().cookies()).length, 0)
  await owner.locator('input[name=username]').waitFor()
  assert.equal(await owner.locator('[aria-label=演示空间]').count(), 0)
  const username = 'owner' + randomBytes(5).toString('hex')
  const password = 'T' + randomBytes(6).toString('hex')
  const fields = { username, nickname: '测试宠主', phone: '139' + randomInt(10000000, 100000000), password, confirm: password }
  for (const [name, value] of Object.entries(fields)) await owner.locator('input[name=' + name + ']').fill(value)
  await owner.getByRole('button', { name: '注册并登录' }).click()
  await owner.waitForURL(base + '/me/pets')
  await api(owner, 'client/pet', { name: '豆花', species: '猫' })
  const [pet] = await api(owner, 'client/pet')
  const second = await login('/login', username, '/', password)
  assert.equal((await api(second, 'client/pet'))[0].id, pet.id)
  console.log('PASS 注册、跨浏览器读取宠物、禁用身份切换与重置')
  const clinics = await api(owner, 'client/catalog/clinics')
  assert.equal(clinics.length, 3)
  const imaging = (await api(owner, 'client/catalog/services')).find(item => item.name === '影像检查')
  assert.ok(imaging)
  const imagingDoctors = await api(owner, 'client/catalog/doctors?clinicId=3&departmentId=6&serviceItemId=' + imaging.id)
  assert.ok(imagingDoctors.records.some(item => item.id === 8 && item.clinicId === 3))
  const slots = await api(owner, 'client/catalog/doctors/3/schedules')
  const slot = slots.find(s => s.workDate > s.serverTime.slice(0, 10) && s.remainNum > 0)
  assert.ok(slot?.conditionVersion, '城东分院无可预约排班')
  assert.equal(slot.clinicId, 2)
  const order = await api(owner, 'client/appointment', {
    doctorId: 3, petId: pet.id, scheduleId: slot.id, symptom: '复诊', conditionVersion: slot.conditionVersion
  })
  assert.equal(order.doctorId, 3)
  assert.equal(order.paymentChannel, 'MOCK')
  const detail = 'appointment/' + order.id
  assert.equal((await api(second, 'client/' + detail)).id, order.id)
  const other = await login('/login', 'zhangsan', '/')
  await api(other, 'client/' + detail, undefined, [403, 404])
  const wrongRole = await open('/doctor/login')
  await wrongRole.locator('#login-username').fill('service01')
  await wrongRole.locator('#login-password').fill('123456')
  await wrongRole.locator('button[type=submit]').click()
  await wrongRole.getByText(/请使用医生账号登录/).waitFor()
  assert.equal(await wrongRole.evaluate(() => localStorage.getItem('yuzhua_admin_token')), null)
  const [doctor, east, main, hq] = await Promise.all([
    login('/doctor/login', 'doctor03', '/admin/appointments'),
    login('/admin/login', 'service02', '/admin/appointments'),
    login('/admin/login', 'service01', '/admin/appointments'),
    login('/admin/login', 'admin', '/admin/dashboard')
  ])
  for (const page of [east, hq, doctor]) assert.equal((await api(page, 'admin/' + detail)).id, order.id)
  await api(main, 'admin/' + detail, undefined, [403, 404])
  for (const page of [east, hq, main]) await api(page, 'admin/stats/dashboard')
  console.log('PASS 三院排班、医生与院务入口、跨院与跨宠主隔离、总部查单')
  await second.goto(base + '/order/' + order.id)
  await second.getByText(/城东分院.*康宁路/).waitFor()
  await second.goto(base + '/me/orders')
  await second.getByRole('button', { name: '支付', exact: true }).click()
  const dialog = second.getByRole('dialog')
  await dialog.getByText(/在线收银台.*本次操作不会扣款/).waitFor()
  assert.equal(await dialog.getByRole('radio').count(), 0)
  await dialog.getByRole('button', { name: /去收银台/ }).click()
  await second.waitForURL(url => /^\/pay-mock\/checkout\/[0-9a-f]{48}$/.test(url.pathname))
  assert.equal(await second.title(), '愈爪收银台')
  assert.match(await second.locator('main').innerText(), /本次操作不会扣款/)
  assert.doesNotMatch(await second.locator('main').innerText(), /模拟|测试|演示|虚构|示例|沙箱|MOCK/)
  await second.getByRole('button', { name: '确认付款' }).click()
  await second.getByRole('heading', { name: '支付成功' }).waitFor()
  await second.reload()
  assert.equal(await second.getByRole('button', { name: '确认付款' }).count(), 0)
  await second.getByRole('link', { name: '查看预约' }).click()
  await second.waitForURL(base + '/order/' + order.id + '#receipt')
  await second.getByText('支付成功，预约已生效').waitFor()
  assert.equal(second.context().pages().length, 1)
  assert.equal((await api(east, 'admin/' + detail)).payStatus, 1)
  await api(doctor, 'admin/' + detail + '/accept', {}, [400, 409])
  await api(owner, 'client/' + detail + '/cancel', {})
  const end = Date.now() + 30000
  while ((await api(second, 'client/' + detail)).payStatus !== 2) {
    assert.ok(Date.now() < end, '等待退款超时')
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  assert.equal((await api(hq, 'admin/' + detail)).payStatus, 2)
  assert.deepEqual(errors, [])
  console.log('PASS 后台选渠道、模拟收款、禁止提前接诊、另一设备取消、总部退款同步')
} finally {
  await browser.close()
}
