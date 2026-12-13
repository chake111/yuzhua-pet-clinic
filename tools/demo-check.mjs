import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { loadPlaywright } from './lib/playwright-launch.mjs'

const base = process.env.CLINIC_TEST_URL || 'http://127.0.0.1:15362'
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/)
const browser = await loadPlaywright().chromium.launch({ headless: true })
try {
  async function visitor() {
    const page = await (await browser.newContext()).newPage()
    page.setDefaultTimeout(40000)
    page.on('pageerror', error => console.error(error.message))
    await page.goto(base + '/login')
    await page.getByRole('button', { name: /宠主/ }).first().waitFor()
    return page
  }
  async function call(page, path, body, token, method) {
    const response = await page.request.fetch(base + '/api/' + path, {
      headers: { 'X-Yuzhua-Demo': '1', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      method: method || (body ? 'POST' : 'GET'), data: body
    })
    return response.json()
  }
  const [a, b] = await Promise.all([visitor(), visitor()])
  a.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0, 100)) })
  a.on('response', r => { if (r.status() >= 400) console.error(r.status(), new URL(r.url()).pathname) })
  const roles = ['OWNER', 'DOCTOR', 'CLINIC_ADMIN', 'HQ_ADMIN']
  const accounts = []
  for (const page of [a, b]) {
    const sessions = []
    for (const role of roles) {
      const result = await call(page, 'demo/session', { role })
      assert.equal(result.code, 200, role + ' ' + result.msg)
      sessions.push(result.data)
    }
    accounts.push(sessions)
    assert.equal((await call(page, 'client/auth/register', {})).code, 403)
    for (const staff of sessions.slice(1)) {
      const profile = await call(page, 'admin/auth/profile', undefined, staff.token)
      assert.equal(profile.code, 200, profile.msg)
    }
    const home = await call(page, 'client/catalog/home')
    assert.equal(home.code, 200, home.msg)
  }
  const [left, right] = accounts
  for (const i of roles.keys()) assert.notEqual(left[i].id, right[i].id)
  const mine = await call(a, 'client/pet', undefined, left[0].token)
  const theirs = await call(b, 'client/pet', undefined, right[0].token)
  assert.equal(mine.data.length, 2)
  assert.notEqual(mine.data[0].id, theirs.data[0].id)
  assert.equal((await call(a, 'client/pet', undefined, right[0].token)).code, 401)
  assert.equal((await call(b, 'client/pet', undefined, left[0].token)).code, 401)
  console.log('PASS two spaces, eight identities, public home, registration and cross-space token isolation')
  const clinics = (await call(a, 'client/catalog/clinics')).data
  assert.equal(clinics.length, 3)
  const [main, east, south] = clinics
  const list = await call(a, 'client/catalog/doctors?clinicOrder=' + south.id + '&clinicOrder=' + east.id + '&pageSize=2')
  assert.equal(list.code, 200, list.msg)
  assert.deepEqual(list.data.records.map(row => row.clinicId), [south.id, east.id])
  const doctor = left[1].doctorId
  const schedule = await call(a, 'client/catalog/doctors/' + doctor + '/schedules')
  const slot = schedule.data.find(s => s.workDate > s.serverTime.slice(0, 10))
  assert.ok(slot?.conditionVersion)
  const images = await uploadBookingImage()
  async function uploadBookingImage() {
    const sample = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    const sign = await call(a, 'common/upload/presign', {
      purpose: 'BOOKING', clinicId: main.id, contentType: 'image/png', size: sample.length,
      sha256: createHash('sha256').update(sample).digest('hex')
    }, left[0].token)
    if (sign.code === 501 && !process.env.REQUIRE_FULL_STACK) return undefined
    assert.equal(sign.code, 200, sign.msg)
    assert.match(sign.data.url, /^\/storage\/tmp\//)
    const upload = await fetch(base + sign.data.url, { method: 'PUT', body: sample, redirect: 'error' })
    assert.equal(upload.ok, true, '临时对象上传失败 ' + upload.status)
    const version = upload.headers.get('etag').replaceAll('"', '')
    const confirmed = await call(a, 'common/upload/confirm', { id: sign.data.id, etag: version }, left[0].token)
    assert.equal(confirmed.code, 200, confirmed.msg)
    const path = confirmed.data.url.slice('/api/'.length)
    const access = await call(a, path, undefined, left[0].token)
    assert.equal(access.code, 200, access.msg)
    assert.match(access.data.url, /^\/storage\/protected\//)
    const image = await fetch(base + access.data.url, { redirect: 'error' })
    assert.equal(image.ok, true)
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), sample)
    assert.notEqual((await call(b, path, undefined, right[0].token)).code, 200)
    return confirmed.data.url
  }
  const form = { images, doctorId: doctor, petId: mine.data[0].id, scheduleId: slot.id,
    symptom: '演示复诊', conditionVersion: slot.conditionVersion, shareHistory: true }
  const mismatch = await call(a, 'client/appointment', { ...form, conditionVersion: 'stale' }, left[0].token)
  assert.equal(mismatch.code, 400, mismatch.msg)
  const booking = await call(a, 'client/appointment', form, left[0].token)
  assert.equal(booking.code, 200, booking.msg)
  if (images) {
    const path = images.slice('/api/'.length)
    assert.equal((await call(a, path, undefined, left[1].token)).code, 200)
    assert.notEqual((await call(b, path, undefined, right[0].token)).code, 200)
    console.log('PASS presign, PUT, confirm, byte match, appointment binding and isolated reads')
  }
  const replay = await call(b, 'client/appointment/' + booking.data.id, undefined, right[0].token)
  assert.notEqual(replay.code, 200)
  const eastLogin = await call(a, 'demo/session', { role: 'CLINIC_ADMIN', clinicId: east.id })
  assert.equal(eastLogin.data.clinicId, east.id)
  assert.equal(left[2].clinicId, main.id)
  for (const [token, expected] of [[left[2].token, 1], [eastLogin.data.token, 0], [left[3].token, 2]]) {
    const pets = await call(a, 'admin/pet/page', undefined, token)
    assert.equal(pets.code, 200, pets.msg)
    assert.equal(pets.data.total, expected)
    const stats = await call(a, 'admin/stats/dashboard', undefined, token)
    assert.equal(stats.code, 200, stats.msg)
    assert.equal(stats.data.totalUsers, 0)
  }
  const auths = await call(a, 'client/clinical-grants', undefined, left[0].token)
  assert.equal(auths.data.length, 1)
  assert.equal((await call(a, 'client/clinical-grants/' + auths.data[0].id + '/revoke', {}, left[0].token)).code, 200)
  assert.equal((await call(a, 'client/clinical-grants', undefined, left[0].token)).data.length, 0)
  console.log('PASS clinic order, stale quote, booking, scoped pets, clinic statistics and grant revocation')
  if (process.env.REQUIRE_FULL_STACK) assert.equal(booking.data.paymentEnabled, true)
  async function pay(appointmentId) {
    const attempt = () => call(a, 'client/payments', { appointmentId, channel: 'MOCK' }, left[0].token)
    const first = await attempt()
    assert.equal(first.code, 200, first.msg)
    assert.equal((await attempt()).data.payNo, first.data.payNo)
    assert.match(first.data.checkoutUrl, /^\/pay-mock\/checkout\/[0-9a-f]+$/)
    const checkout = await a.context().newPage()
    await checkout.goto(base + first.data.checkoutUrl)
    await checkout.getByRole('button', { name: '确认模拟付款' }).click()
    await checkout.close()
    async function waitStatus(expected) {
      const stop = Date.now() + 30000
      do {
        const current = await call(a, 'client/payments/' + first.data.payNo, undefined, left[0].token)
        assert.equal(current.code, 200, current.msg)
        if (current.data.status === expected) return
        await new Promise(resolve => setTimeout(resolve, 500))
      } while (Date.now() < stop)
      assert.fail('payment status did not reach ' + expected)
    }
    await waitStatus('PAID')
    return waitStatus
  }
  async function verifyVisit() {
    // 使用服务端时间选择已开放报到、可正常挂号的当日时段，留两分钟运行窗口。
    const today = schedule.data.find(s => s.checkinOpenAt <= s.serverTime &&
      Date.parse(s.bookingCutoff) - Date.parse(s.serverTime) > 120000 &&
      s.serverTime.slice(11,16) >= s.startTime.slice(0,5))
    if (!today) {
      if (process.env.REQUIRE_VISIT) assert.fail('当前服务端时间无可接诊排班')
      console.log('SKIP 当日完诊，当前服务端时间无可接诊排班')
      return
    }
    const must = async (path, body, actor = 0, method) => {
      const result = await call(a, path, body, left[actor].token, method)
      assert.equal(result.code, 200, path + ' ' + result.msg)
      return result.data
    }
    const current = await must('client/appointment', { ...form, images: undefined, shareHistory: false,
      scheduleId: today.id, conditionVersion: today.conditionVersion })
    await pay(current.id)
    const orderPath = 'admin/appointment/' + current.id
    assert.notEqual((await call(a, orderPath + '/accept', {}, left[1].token)).code, 200)
    assert.notEqual((await call(a, orderPath + '/check-in', {}, eastLogin.data.token)).code, 200)
    await must(orderPath + '/check-in', {}, 2)
    await must(orderPath + '/accept', {}, 1)
    const records = 'admin/record/appointment/' + current.id
    await must(records, { chiefComplaint: '演示复诊', diagnosis: '模拟病历' }, 1)
    await must(orderPath + '/finish', {}, 1)
    const record = await must('client/appointment/' + current.id + '/record')
    assert.equal(record.diagnosis, '模拟病历')
    console.log('PASS 当日付款，拒绝提前接诊和跨院报到，前台报到，医生接诊、病历与完诊，宠主查询')
    const review = { appointmentId: current.id, rating: 2 }
    assert.notEqual((await call(a, 'client/review', review, left[0].token)).code, 200)
    review.content = '演示评价'
    const submitted = await must('client/review', review)
    assert.notEqual((await call(a, 'client/review', review, left[0].token)).code, 200)
    const path = 'client/catalog/doctors/' + doctor
    for (const stage of ['published', 'hidden', 'restored']) {
      const count = Number(stage !== 'hidden')
      if (stage !== 'published') await must('admin/review/' + submitted.id + '/status', { status: count }, 3, 'PATCH')
      const [profile, feed, ranked] = await Promise.all([
        must(path), must(path + '/reviews'), must('client/catalog/doctors?sort=rating')
      ])
      assert.equal(feed.total, count)
      if (count) assert.equal(ranked.records[0].id, doctor)
      for (const view of [profile, ranked.records.find(d => d.id === doctor)]) {
        assert.equal(view.reviewCount, count)
        assert.equal(view.rating, count ? 2 : 5)
      }
    }
    console.log('PASS 低评分说明、重复评价拦截、隐藏与恢复后详情和医生列表统计')
  }
  if (booking.data.paymentEnabled) {
    const waitStatus = await pay(booking.data.id)
    const orderPath = 'admin/appointment/' + booking.data.id
    assert.notEqual((await call(a, orderPath + '/accept', {}, left[1].token)).code, 200)
    assert.notEqual((await call(a, orderPath + '/check-in', {}, left[2].token)).code, 200)
    const cancel = await call(a, 'client/appointment/' + booking.data.id + '/cancel', {}, left[0].token)
    assert.equal(cancel.code, 200, cancel.msg)
    await waitStatus('REFUNDED')
    console.log('PASS repeat payment, mock checkout, future visit refused, channel refund')
    await verifyVisit()
  }
  const extra = await call(a, 'client/appointment', { ...form, petId: mine.data[1].id, images: undefined,
    shareHistory: false }, left[0].token)
  assert.equal(extra.code, 200, extra.msg)
  const suspend = () => call(a, 'admin/schedule/' + slot.id + '/cancel-clinic', { reason: '演示停诊' }, left[2].token)
  const suspended = await suspend()
  assert.equal(suspended.code, 200, suspended.msg)
  assert.deepEqual(suspended.data.closed, [extra.data.id])
  assert.deepEqual((await suspend()).data.closed, [])
  if (booking.data.paymentEnabled) {
    assert.notEqual((await call(a, 'client/payments', { appointmentId: extra.data.id,
      channel: 'MOCK' }, left[0].token)).code, 200)
  }
  for (const label of ['宠主', '接诊医生', '院区前台', '总部管理员']) {
    if (label !== '宠主') await a.getByRole('button', { name: /切换身份/ }).click()
    const issued = a.waitForResponse(r => r.url().endsWith('/demo/session') && r.request().method() === 'POST')
    await a.locator('.demo-picker').getByRole('button', { name: new RegExp(label) }).click()
    const session = await (await issued).json()
    assert.equal(session.code, 200, session.msg)
    await a.waitForFunction(expected => {
      const stored = localStorage.getItem(expected.typ === 'ADMIN' ? 'yuzhua_admin_user' : 'yuzhua_client_user')
      return stored && JSON.parse(stored).id === expected.id
    }, { id: session.data.id, typ: session.data.typ })
    await a.locator('.demo-picker').waitFor({ state: 'hidden' })
    await a.waitForURL(base + (label === '宠主' ? '/' : '/admin/dashboard'))
    await a.getByRole('button', { name: /切换身份/ }).waitFor()
    if (label === '宠主') {
      await a.getByRole('region', { name: '停诊通知' }).getByRole('link').first().click()
      await a.waitForURL(base + '/order/' + extra.data.id)
      await a.getByRole('link', { name: /改约同科室/ }).waitFor()
      console.log('PASS cancelled clinic prevents collection, notifies visitor and offers rebooking')
    }
    console.log('PASS', label, new URL(a.url()).pathname)
  }
  assert.equal((await call(a, 'demo/reset', {})).code, 200)
  assert.equal((await call(a, 'client/pet', undefined, left[0].token)).code, 401)
  assert.equal((await call(b, 'client/pet', undefined, right[0].token)).code, 200)
  console.log('PASS reset, stale credential rejected and second visitor retained')
} finally {
  await browser.close()
}
