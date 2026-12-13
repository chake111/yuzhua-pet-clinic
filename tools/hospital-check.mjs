// 仅用于本机独立的空库样本。创建虚构宠主、模拟收款与退款，取消一场空闲门诊。
// REQUIRE_HANDOVER=true 另选一场当日空闲门诊，在完诊和第二次报到后整场停诊。
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomInt } from 'node:crypto'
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
async function api(page, path, data, expected = 200, method, kind = path.startsWith('admin/') ? 'admin' : 'client') {
  const token = await page.evaluate(kind => localStorage.getItem('yuzhua_' + kind + '_token'),
    kind)
  const response = await page.request.fetch(base + '/api/' + path, {
    method: method || (data ? 'POST' : 'GET'), data,
    headers: token ? { Authorization: 'Bearer ' + token } : {}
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
  const intro = await open('/demo/')
  const internalTerms = /模拟|测试|演示|虚构|示例|沙箱|MOCK/
  assert.doesNotMatch(await intro.locator('body').innerText(), internalTerms)
  assert.doesNotMatch(await intro.locator('meta[name="description"]').getAttribute('content'), internalTerms)
  await intro.close()
  const owner = await open('/register')
  for (const path of ['workspaces', 'session', 'reset']) {
    const response = await owner.request.post(base + '/api/demo/' + path, {
      data: { role: 'HQ_ADMIN' }, headers: { 'X-Yuzhua-Demo': '1' }
    })
    assert.ok([401, 403, 404, 405].includes(response.status()) ||
      [401, 403, 404, 405].includes((await response.json()).code), path)
  }
  assert.equal((await owner.context().cookies()).length, 0)
  await owner.locator('input[name=username]').waitFor()
  assert.doesNotMatch(await owner.locator('body').innerText(), internalTerms)
  assert.equal(await owner.locator('[aria-label=演示空间]').count(), 0)
  const username = 'owner' + randomBytes(5).toString('hex')
  const password = 'T' + randomBytes(6).toString('hex')
  const fields = { username, nickname: '林晓', phone: '139' + randomInt(10000000, 100000000), password, confirm: password }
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
  for (const site of clinics) assert.doesNotMatch(site.address + site.phone, internalTerms)
  const imaging = (await api(owner, 'client/catalog/services')).find(item => item.name === '影像检查')
  assert.ok(imaging)
  const imagingDoctors = await api(owner, 'client/catalog/doctors?clinicId=3&departmentId=6&serviceItemId=' + imaging.id)
  assert.ok(imagingDoctors.records.some(item => item.id === 8 && item.clinicId === 3))
  const other = await login('/login', 'zhangsan', '/')
  const slots = await api(owner, 'client/catalog/doctors/3/schedules')
  const slot = slots.find(s => s.workDate > s.serverTime.slice(0, 10) && s.remainNum > 0 && s.totalNum === s.remainNum)
  assert.ok(slot?.conditionVersion, '城东分院无可预约排班')
  assert.equal(slot.clinicId, 2)
  const images = await uploadBookingImage(owner, other, slot.clinicId)
  const form = { doctorId: 3, petId: pet.id, scheduleId: slot.id, symptom: '复诊', conditionVersion: slot.conditionVersion }
  await api(owner, 'client/appointment', { ...form, conditionVersion: 'stale' }, 400)
  const order = await api(owner, 'client/appointment', { ...form, images, shareHistory: true })
  assert.equal(order.doctorId, 3)
  assert.equal(order.paymentChannel, 'MOCK')
  const detail = 'appointment/' + order.id
  assert.equal((await api(second, 'client/' + detail)).id, order.id)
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
  await api(doctor, images.slice('/api/'.length), undefined, 200, undefined, 'admin')
  await api(other, images.slice('/api/'.length), undefined, [403, 404])
  const grants = await api(owner, 'client/clinical-grants')
  assert.equal(grants.length, 1)
  await api(owner, 'client/clinical-grants/' + grants[0].id + '/revoke', {})
  assert.equal((await api(owner, 'client/clinical-grants')).length, 0)
  console.log('PASS 旧报价、图片直传与绑定、越权读取、按次病历授权和撤销')
  for (const page of [east, hq, doctor]) assert.equal((await api(page, 'admin/' + detail)).id, order.id)
  await api(main, 'admin/' + detail, undefined, [403, 404])
  for (const page of [east, hq, main]) await api(page, 'admin/stats/dashboard')
  console.log('PASS 三院排班、医生与院务入口、跨院与跨宠主隔离、总部查单')
  await second.goto(base + '/order/' + order.id)
  await second.getByText(/城东分院.*康宁路/).waitFor()
  assert.doesNotMatch(await second.locator('body').innerText(), internalTerms)
  await second.goto(base + '/me/orders')
  await second.getByRole('button', { name: '支付', exact: true }).click()
  const dialog = second.getByRole('dialog')
  await dialog.getByText(/在线收银台.*本次操作不会扣款/).waitFor()
  assert.equal(await dialog.getByRole('radio').count(), 0)
  await dialog.getByRole('button', { name: /去收银台/ }).click()
  await second.waitForURL(url => /^\/pay-mock\/checkout\/[0-9a-f]{48}$/.test(url.pathname))
  assert.equal(await second.title(), '愈爪收银台')
  assert.match(await second.locator('main').innerText(), /本次操作不会扣款/)
  assert.doesNotMatch(await second.locator('main').innerText(), internalTerms)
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
  await hq.getByText('按就诊日统计已支付订单', { exact: true }).waitFor()
  await hq.getByRole('button', { name: /渠道待核账/ }).click()
  const refunds = hq.getByRole('dialog')
  await refunds.getByText('含已退款').click()
  const entry = refunds.locator('article').filter({ hasText: order.orderNo })
  await entry.getByRole('link').waitFor()
  assert.match(await entry.innerText(), /在线收银台/)
  assert.doesNotMatch(await hq.locator('body').innerText(), internalTerms)
  console.log('PASS 后台选渠道、确认付款、禁止提前接诊、另一设备取消、总部退款同步')
  await verifyVisit(owner, hq, pet.id)
  const extra = await api(owner, 'client/appointment', form)
  const suspend = () => api(east, 'admin/schedule/' + slot.id + '/cancel-clinic', { reason: '临时停诊' })
  assert.deepEqual((await suspend()).closed, [extra.id])
  assert.deepEqual((await suspend()).closed, [])
  await api(owner, 'client/payments', { appointmentId: extra.id, channel: 'MOCK' }, [400, 409])
  await owner.goto(base + '/')
  await owner.getByRole('region', { name: '停诊通知' }).getByRole('link').first().click()
  await owner.waitForURL(base + '/order/' + extra.id)
  await owner.getByRole('link', { name: /改约同科室/ }).waitFor()
  console.log('PASS 整场停诊、重复操作、停止收款、宠主通知及改约入口')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

async function uploadBookingImage(owner, other, clinicId) {
  const sample = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  const sign = await api(owner, 'common/upload/presign', {
    purpose: 'BOOKING', clinicId, contentType: 'image/png', size: sample.length,
    sha256: createHash('sha256').update(sample).digest('hex')
  })
  assert.match(sign.url, /^\/storage\/tmp\//)
  const upload = await fetch(base + sign.url, { method: 'PUT', body: sample, redirect: 'error' })
  assert.equal(upload.ok, true)
  const etag = upload.headers.get('etag').replaceAll('"', '')
  const confirmed = await api(owner, 'common/upload/confirm', { id: sign.id, etag })
  const path = confirmed.url.slice('/api/'.length)
  const access = await api(owner, path)
  assert.match(access.url, /^\/storage\/protected\//)
  const image = await fetch(base + access.url, { redirect: 'error' })
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), sample)
  await api(other, path, undefined, [403, 404])
  return confirmed.url
}

async function verifyVisit(owner, hq, petId) {
  const handover = process.env.REQUIRE_HANDOVER === 'true'
  const doctors = await api(owner, 'client/catalog/doctors?pageSize=30')
  for (const doctor of doctors.records) {
    const path = 'client/catalog/doctors/' + doctor.id
    const slots = await api(owner, path + '/schedules')
    const slot = slots.find(s => s.status === 1 && s.remainNum > 0 &&
      (!handover || (s.remainNum === s.totalNum && s.remainNum >= 2)) && s.checkinOpenAt <= s.serverTime &&
      s.workDate === s.serverTime.slice(0, 10) && s.serverTime.slice(11, 16) >= s.startTime.slice(0, 5) &&
      Date.parse(s.bookingCutoff) - Date.parse(s.serverTime) > 120000)
    if (!slot) continue
    const staff = (prefix, id) => login('/' + (prefix === 'doctor' ? 'doctor' : 'admin') + '/login',
      prefix + String(id).padStart(2, '0'), '/admin/appointments')
    const physician = await staff('doctor', doctor.id)
    const reception = await staff('service', slot.clinicId)
    const elsewhere = await staff('service', slot.clinicId === 1 ? 2 : 1)
    const arrive = id => checkIn(owner, physician, reception, elsewhere, doctor.id, slot, id)
    const order = await arrive(petId)
    const target = 'admin/appointment/' + order.id
    await api(physician, target + '/accept', {})
    await api(physician, 'admin/record/appointment/' + order.id, { chiefComplaint: '复诊', diagnosis: '复诊记录' })
    await api(physician, target + '/finish', {})
    assert.equal((await api(owner, 'client/appointment/' + order.id + '/record')).diagnosis, '复诊记录')
    const before = (await api(owner, path + '/reviews')).total
    const review = { appointmentId: order.id, rating: 2 }
    await api(owner, 'client/review', review, 400)
    review.content = '复诊评价'
    const submitted = await api(owner, 'client/review', review)
    await api(owner, 'client/review', review, [400, 409])
    for (const status of [undefined, 0, 1]) {
      if (status !== undefined) await api(hq, 'admin/review/' + submitted.id + '/status', { status }, 200, 'PATCH')
      const expected = before + (status ?? 1)
      assert.equal((await api(owner, path + '/reviews')).total, expected)
      const profile = await api(owner, path)
      const ranked = await api(owner, 'client/catalog/doctors?sort=rating&pageSize=30')
      const listed = ranked.records.find(d => d.id === doctor.id)
      assert.equal(profile.reviewCount, expected)
      assert.equal(listed.reviewCount, expected)
      assert.equal(listed.rating, profile.rating)
    }
    console.log('PASS 重复付款、跨院报到拦截、接诊、病历、完诊、评价与审核')
    if (handover) {
      await api(owner, 'client/pet', { name: '芝麻', species: '猫' })
      const second = (await api(owner, 'client/pet')).find(p => p.name === '芝麻')
      await verifyHandover(owner, physician, reception, hq, await arrive(second.id))
      assert.equal((await api(owner, 'client/appointment/' + order.id)).status, 2)
    }
    return
  }
  if (handover) assert.fail('交接验收需要当日已开诊、尚无预约且至少有两个号的排班')
  if (process.env.REQUIRE_VISIT === 'true') assert.fail('当前服务端时间无可接诊排班')
  console.log('SKIP 当前无可接诊排班，跳过当日完诊与评价')
}

async function checkIn(owner, physician, reception, elsewhere, doctorId, slot, petId) {
  const order = await api(owner, 'client/appointment', { doctorId, petId, scheduleId: slot.id,
    conditionVersion: slot.conditionVersion, symptom: '复诊' })
  const pay = () => api(owner, 'client/payments', { appointmentId: order.id, channel: 'MOCK' })
  const attempt = await pay()
  assert.equal((await pay()).payNo, attempt.payNo)
  assert.match(attempt.checkoutUrl, /^\/pay-mock\/checkout\/[0-9a-f]+$/)
  const checkout = await open(attempt.checkoutUrl)
  await checkout.getByRole('button', { name: '确认付款' }).click()
  const deadline = Date.now() + 30000
  while ((await api(owner, 'client/payments/' + attempt.payNo)).status !== 'PAID') {
    assert.ok(Date.now() < deadline, '等待收款超时')
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  const target = 'admin/appointment/' + order.id
  await api(physician, target + '/accept', {}, [400, 409])
  await api(elsewhere, target + '/check-in', {}, [403, 404])
  await api(reception, target + '/check-in', {})
  return order
}

async function verifyHandover(owner, physician, reception, hq, order) {
  const detail = 'appointment/' + order.id
  const target = 'admin/' + detail
  const result = await api(reception, 'admin/schedule/' + order.scheduleId + '/cancel-clinic', { reason: '设备检修' })
  assert.deepEqual(result.manual, [order.id])
  const pending = await api(owner, 'client/' + detail)
  assert.equal(pending.handoverPending, true)
  assert.equal(pending.payStatus, 1)
  await api(physician, target + '/accept', {}, 400)
  await api(owner, 'client/' + detail + '/cancel', {}, 400)
  await api(reception, target + '/cancel', { reason: '设备检修' }, 400)
  await api(reception, target + '/follow-up', { note: '设备检修', cancel: true }, 400)

  await reception.goto(base + '/admin/appointments')
  await reception.getByRole('button', { name: /停诊处理/ }).click()
  const card = reception.getByRole('dialog').locator('article').filter({ hasText: order.orderNo })
  await card.getByText('登记后可取消并退款').waitFor()
  assert.equal(await card.getByRole('button', { name: '取消并退款' }).count(), 0)
  const note = '已联系，下班前回访'
  const reason = '诊室设备检修，本次门诊取消'
  const submit = async (title, value, confirm) => {
    await card.getByRole('button', { name: title }).click()
    const box = reception.getByRole('dialog', { name: title })
    await box.getByRole('textbox').fill(value)
    await box.getByRole('button', { name: confirm }).click()
  }
  await submit('登记联系结果', note, '保存记录')
  await card.getByText(note).waitFor()
  await submit('取消并退款', reason, '确认取消预约')
  const deadline = Date.now() + 30000
  while ((await api(hq, target)).payStatus !== 2) {
    assert.ok(Date.now() < deadline, '总部核实停诊退款超时')
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  const refunded = await api(owner, 'client/' + detail)
  assert.equal(refunded.status, 3)
  assert.equal(refunded.refundStatus, 'REFUNDED')
  assert.equal(refunded.handoverPending, false)
  assert.ok(refunded.cancelReason.includes(reason))
  assert.ok(!JSON.stringify(refunded).includes(note))
  await owner.goto(base + '/order/' + order.id)
  await owner.getByRole('link', { name: /改约同科室/ }).click()
  await owner.waitForURL(url => url.pathname === '/doctors')
  assert.equal(Number(new URL(owner.url()).searchParams.get('petId')), order.petId)
  console.log('PASS 已报到停诊、交接前拦截、登记与退款、备注隔离、携带原宠物改约')
}
