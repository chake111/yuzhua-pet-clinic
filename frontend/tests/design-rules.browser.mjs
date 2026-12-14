import assert from 'node:assert/strict'
import { launchBrowser } from '../../tools/lib/playwright-launch.mjs'
import { clinicToday, addClinicDays } from '../src/utils/clinicTime.ts'
import { dayLabel } from '../src/utils/format.ts'
import { DEPT_ICONS } from '../src/utils/deptIcons.ts'

const address = process.argv[2]
assert.ok(address, '需要运行中的预览地址')
const { browser } = await launchBrowser({ headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
await context.addInitScript(() => {
  for (const side of ['admin', 'client']) {
    if (side === 'client' && sessionStorage.getItem('guest')) {
      localStorage.removeItem('yuzhua_client_token')
      localStorage.removeItem('yuzhua_client_user')
      continue
    }
    localStorage.setItem('yuzhua_' + side + '_token', 'design-test')
    localStorage.setItem('yuzhua_' + side + '_user', JSON.stringify({ id: 1, role: sessionStorage.getItem('fixtureRole') || 'ADMIN', nickname: '测试' }))
  }
})
const page = await context.newPage()
page.setDefaultTimeout(12_000)

async function assertTokenColor(locator, property, token) {
  const [actual, expected] = await locator.evaluate(async (element, [key, name]) => {
    await Promise.all(element.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished))
    const probe = document.createElement('span')
    probe.style.color = 'var(--color-' + name + ')'
    element.append(probe)
    const result = [getComputedStyle(element)[key], getComputedStyle(probe).color]
    probe.remove()
    return result
  }, [property, token])
  assert.equal(actual, expected, property + ' must match --color-' + token)
}

async function assertSeparated(controls) {
  const rectangles = await controls.evaluateAll(items => items.map(el => el.getBoundingClientRect().toJSON()))
  assert.ok(rectangles.length >= 2)
  for (const [i, a] of rectangles.entries()) {
    assert.ok(a.width > 0 && a.height > 0)
    for (const b of rectangles.slice(i + 1)) {
      assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
        JSON.stringify({ a, b }))
    }
  }
}

const doctor = { id: 1, name: '陈医生', clinicId: 1, status: 1, consultationFee: 60, departmentName: '内科',
  rating: 4.5, reviewCount: 1, specialty: '口腔护理', title: '主治医师' }
const slots = [0, 3].map((remainNum, i) => ({
  id: i + 10, clinicId: 1, consultationFee: 60, conditionVersion: 'a'.repeat(64), workDate: '2099-10-' + (21 + i), startTime: '09:00:00', endTime: '12:00:00', period: 1, status: 1, remainNum
}))
const departments = DEPT_ICONS.map((icon, i) => ({ id: i + 1, name: icon.label, icon: icon.key }))
const review = { id: 1, rating: 4, attitudeScore: 5, effectScore: 3, status: 1, appointmentId: 9,
  petName: '奶糖', orderNo: 'ORDER-2026', appointmentDate: '2026-10-12', content: '已收到' }
let failPets = true
let closed = false
let listHasConsult = false
let role = 'ADMIN'
let emptyAppointments = false
let completedVisits = false
let saveFails = true
const releaseSave = Promise.withResolvers()
let acceptCount = 0
const accepted = Promise.withResolvers()
const releaseAccept = Promise.withResolvers()
let orderState = {}
const reviewLookups = []
const appointment = { id: 9, doctorId: 1, petName: '奶糖', userName: '宠主甲', orderNo: 'ORDER-2026', queueNo: 18,
  appointmentDate: '2099-10-22', startTime: '10:30', endTime: '11:00', status: 1, payStatus: 1, symptom: '很长的症状'.repeat(30) }
const history = [{ id: 1, sessionId: 1, senderRole: 'DOCTOR', senderName: '陈医生',
  msgType: 'TEXT', content: '测试消息', createTime: '2026-12-11T10:00:00+08:00' },
{ id: 2, sessionId: 1, senderRole: 'DOCTOR', senderName: '陈医生',
  msgType: 'SUGGEST', content: '建议到院', createTime: '2026-12-11T10:01:00+08:00' }]
let messages = 0
let delivery = 'ack'
const chatClientIds = []
const firstChat = Promise.withResolvers()
await page.routeWebSocket('**/ws/**', socket => {
  socket.onMessage(raw => {
    const frame = JSON.parse(String(raw))
    if (frame.type === 'AUTH') {
      socket.send(JSON.stringify({ type: 'READY', name: '测试' }))
      if (delivery === 'sync-failed') return socket.send(JSON.stringify({type:'ERROR',msg:'历史同步失败'}))
      if (frame.sessionId) socket.send(JSON.stringify({ type: 'HISTORY', sessionId: frame.sessionId, messages: history }))
    }
    if (frame.type === 'JOIN') socket.send(JSON.stringify({ type: 'HISTORY', sessionId: frame.sessionId, messages: history }))
    if (frame.type === 'CHAT') {
      messages++
      chatClientIds.push(frame.clientMessageId)
      firstChat.resolve(frame)
      if (delivery === 'lost') return socket.close()
      if (delivery === 'failed') {
        socket.send(JSON.stringify({type:'ERROR', requestId:frame.requestId, msg:'明确发送失败'}))
        return
      }
      socket.send(JSON.stringify({ type: 'ACK', sessionId: 1, requestId: frame.requestId,
        message: { id: 80, sessionId: 1, content: frame.content, msgType: 'TEXT' } }))
    }
  })
})
await page.route('**/api/**', async route => {
  const p = new URL(route.request().url()).pathname
  if (page.url().includes('/admin/reviews') && /\/(appointment|pet)\/\d+$/.test(p)) reviewLookups.push(p)
  let data = null
  let code = 200
  if (p.endsWith('/catalog/clinics')) data = [{ id: 1, name: '总院', address: '测试路', status: 1 }]
  else if (p.endsWith('/catalog/services')) data = [{ id: 8, name: '影像检查' }]
  else if (p.endsWith('/appointment/follow-ups') || p.endsWith('/appointment/refunds')) data = { records: [], total: 0 }
  else if (p.endsWith('/common/upload/presign')) code = 501
  else if (p.endsWith('/catalog/home')) data = { departments, doctors: [], notices: [] }
  else if (p.endsWith('/client/auth/login')) data = { id: 1, token: 'design-test', name: '测试' }
  else if (p.endsWith('/departments')) data = departments
  else if (p.endsWith('/doctors')) data = { records: [doctor], total: 12 }
  else if (p.endsWith('/doctors/1')) data = doctor
  else if (p.endsWith('/schedules')) data = slots
  else if (p.endsWith('/pet')) {
    if (failPets) code = 500
    else data = [{ id: 1, name: '奶糖', species: '猫' }, { id: 2, name: '芝麻', species: '犬' }]
  } else if (p.includes('/reviews') || p.endsWith('/review/page')) {
    const records = p.includes('/client/') ? [review, { ...review, id: 2 }] : [review]
    data = { records, total: records.length }
  }
  else if (p.endsWith('/sessions/1')) data = { id: 1, doctorId: 1, status: closed ? 2 : 1, petName: '奶糖', doctorName: doctor.name,
    userNickname: '宠主甲', userPhone: '13800000000', summary: '按时复诊', symptom: '食欲下降', images: '/uploads/symptom.png' }
  else if (p.endsWith('/sessions') && listHasConsult) data = { records: [{ id: 1, status: 1, doctorName: doctor.name, symptom: '食欲下降' }], total: 1 }
  else if (p.endsWith('/admin/schedule/page')) {
    const query = new URL(route.request().url()).searchParams
    const size = Number(query.get('pageSize'))
    const offset = (Number(query.get('pageNum')) - 1) * size
    const total = query.has('end') ? 101 : 0
    const records = Array.from({length:total},(_,i)=>({
      id:i+1, doctorId:i+1, doctorName:'医生'+(i+1), workDate:query.get('start'), period:1, status:1, remainNum:5
    })).slice(offset,offset+size)
    data = {records, total}
  }
  else if (p.endsWith('/doctor/page')) data = { records: [doctor], total: 1 }
  else if (p.endsWith('/admin/doctor/1')) data = { ...doctor, createTime: '2026-05-21T09:00:00+08:00' }
  else if (p.endsWith('/stats/dashboard')) data = { todayIncome: 60, todayOrders: 2, reviewPendingReply: 3, unpaidTimeoutRisk: 1, trend: [{ day: '2026-10-12', cnt: 2, income: 60 }] }
  else if (p.endsWith('/client/appointment/9')) data = { ...appointment, ...orderState }
  else if (p.endsWith('/appointment/8/accept')) {
    acceptCount++
    accepted.resolve()
    await releaseAccept.promise
  }
  else if (p.endsWith('/appointment/page')) {
    const records = emptyAppointments ? [] : [appointment, { ...appointment, id: 8, startTime: '09:00', status: 0, checkedInAt: '2099-10-22T08:42:00' }]
    if (completedVisits) {
      records.push({ ...appointment, id: 10, status: 2, appointmentDate: '2099-10-23' },
        { ...appointment, id: 11, status: 2, appointmentDate: '2099-10-23', recordId: 41 },
        { ...appointment, id: 12, status: 0, appointmentDate: '2099-10-23', payStatus: 0 },
        { ...appointment, id: 13, status: 3, appointmentDate: '2099-10-23', payStatus: 2 })
    }
    data = { records, total: records.length }
  } else if (p.endsWith('/appointment/9') && p.includes('/record/')) {
    if (route.request().method() === 'POST') {
      if (saveFails) {
        await releaseSave.promise
        code = 500
      }
      else data = { id: 4, ...route.request().postDataJSON() }
    }
  } else if (p.endsWith('/appointment/9')) data = { ...appointment, petId:1 }
  else if (p.endsWith('/pet/1/clinical')) data = {id:1,name:'奶糖',species:'猫',allergy:'测试过敏史'}
  else if (p.endsWith('/record/pet/1')) data = { records:[{id:1,doctorName:'其他医生',diagnosis:'复诊记录'}], total:1 }
  else if (p.endsWith('/profile')) data = { id: 1, role, nickname: '测试' }
  else if (p.endsWith('/page') || p.endsWith('/sessions')) data = { records: [], total: 0 }
  else if (p.endsWith('/unread')) data = 0
  return route.fulfill({ json: { code, data, msg: code === 200 ? '' : '测试的临时错误' } })
})

async function verifyLanding() {
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    await page.setViewportSize({ width, height })
    await page.goto(address + '/demo/')
    await page.locator('#top .stamp').waitFor()
    const ui = await page.evaluate(() => {
      const measure = selector => getComputedStyle(document.querySelector(selector))
      return {
        dog: [document.querySelector('.dog').naturalWidth, document.querySelector('.dog').naturalHeight],
        bottom: document.querySelector('#top').getBoundingClientRect().bottom,
        font: ['.intro', 'figcaption'].map(selector => [measure(selector).fontSize, measure(selector).lineHeight]),
        stamp: document.querySelector('.stamp').getBoundingClientRect().height,
        links: Array.from(document.querySelectorAll('.doors a, .text-go'), el => el.getBoundingClientRect().height),
        mask: measure('.doctor-shot img').maskImage,
        pageWidth: document.documentElement.scrollWidth,
        scroll: Array.from(document.querySelectorAll('.doctor-shot .shot-media, .admin-shot .shot-media'), el => {
          el.scrollLeft = 20
          return el.scrollLeft
        }),
        scripts: document.querySelectorAll('script[src], link[rel="stylesheet"]').length,
      }
    })
    assert.deepEqual(ui.dog, [680, 340])
    assert.ok(ui.bottom > 0 && ui.bottom <= height, JSON.stringify(ui))
    assert.deepEqual(ui.font, [['16px', '27.2px'], ['15px', '25.5px']])
    assert.ok(ui.stamp >= 48 && ui.links.length >= 3 && ui.links.every(h => h >= 44))
    assert.match(ui.mask, /86%.*94%/)
    assert.equal(ui.pageWidth, width)
    if (width === 390) assert.deepEqual(ui.scroll, [20, 20])
    assert.equal(ui.scripts, 0)
  }
  console.log('PASS landing: viewport, type, links, assets and contained mobile scrolling')
}

async function verifyPreloadError() {
  const key = 'yuzhua_preload_reload_at'
  const fire = () => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }))
  await page.goto(address)
  await page.locator('#home-departments a').first().waitFor()
  await page.evaluate(name => sessionStorage.removeItem(name), key)
  await Promise.all([page.waitForEvent('load'), page.evaluate(fire)])
  await page.locator('#home-departments a').first().waitFor()
  const stamp = await page.evaluate(name => Number(sessionStorage.getItem(name)), key)
  assert.ok(stamp > 0)
  await page.clock.setFixedTime(new Date(stamp + 30_000))
  assert.equal(await page.evaluate(fire), true)
  await page.clock.setFixedTime(new Date(stamp + 30_001))
  await Promise.all([page.waitForEvent('load'), page.evaluate(fire)])
  await page.locator('#home-departments a').first().waitFor()
  assert.equal(await page.evaluate(name => Number(sessionStorage.getItem(name)), key), stamp + 30_001)
  await page.evaluate(() => Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('storage denied') } }))
  assert.equal(await page.evaluate(fire), true)
  console.log('PASS preload: reload once per 30 seconds and tolerate blocked storage')
}

async function verifySymptomUploads() {
  failPets = false
  await page.goto(address + '/book/1')
  await page.locator('.pets .pet').first().click()
  const input = page.locator('.booking-page input[type=file]')
  const requests = []
  const images = '**/uploads/symptom-*.png'
  await page.route(images, route => route.fulfill({ contentType:'image/png', body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') }))
  let active = 0, peak = 0
  const upload = '**/api/common/upload'
  const names = Array.from({ length: 7 }, (_, i) => 'symptom-' + i + '.png')
  await page.route(upload, async route => {
    const file = route.request().postDataBuffer().toString().match(/filename="([^"]+)"/)?.[1]
    requests.push(file)
    active++
    peak = Math.max(peak, active)
    await new Promise(resolve => setTimeout(resolve, file === names[0] ? 150 : 30))
    active--
    await route.fulfill({ json: { code: 200, data: { url: '/uploads/' + file } } })
  })
  try {
    await input.setInputFiles(names.map(name => ({ name, mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') })))
    await page.locator('.img-up .thumb').nth(5).waitFor()
    await page.locator('.img-up .thumb[data-state=done]').nth(5).waitFor()
    assert.deepEqual(requests.sort(), names.slice(0, 6))
    assert.equal(peak, 2)
    await page.locator('.img-up .thumb').last().scrollIntoViewIfNeeded()
    await page.locator('.img-up .thumb img').nth(5).waitFor()
    assert.deepEqual(await page.locator('.img-up .thumb img').evaluateAll(images => images.map(img => img.src.split('/').pop())), names.slice(0, 6))
    assert.equal(await page.locator('.img-up .add').count(), 0)
    await page.locator('.img-up .del').first().click()
    await page.locator('.img-up .add').waitFor()
    assert.equal(await page.locator('.img-up .thumb').count(), 5)
  } finally {
    await page.unroute(images)
    await page.unroute(upload)
  }
  console.log('PASS uploads: seven selected, six ordered, two concurrent multipart posts, removing one frees a slot')
}

async function verifyHome() {
  await page.goto(address)
  const trigger = page.locator('header.top button.me')
  const menu = page.getByRole('menu')
  await trigger.click()
  await menu.getByRole('menuitem', { name: '我的预约' }).waitFor()
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  const search = page.locator('search input')
  await search.fill('清空搜索')
  await page.locator('search .el-input__clear').click()
  assert.equal(await search.inputValue(), '')
  assert.ok(await search.evaluate(el => document.activeElement === el))
  assert.equal(new URL(page.url()).pathname, '/')
  const cards = page.locator('#home-departments a')
  await cards.first().waitFor()
  assert.equal(await cards.count(), 6)
  const expand = page.locator('[aria-controls="home-departments"]')
  await expand.click()
  assert.equal(await expand.getAttribute('aria-expanded'), 'true')
  assert.deepEqual(await cards.allTextContents().then(labels => labels.map(l => l.trim())), departments.map(d => d.name))
  assert.equal(await cards.locator('svg[aria-hidden="true"]').count(), 10)
  assert.equal(await page.locator('#home-departments').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 3)
  assert.equal(await page.locator('.hero h1').evaluate(el => getComputedStyle(el).fontSize), '23px')
  assert.match(await page.locator('body').evaluate(el => getComputedStyle(el).fontFamily), /PingFang SC.*Microsoft YaHei/)
  assert.equal(await cards.first().locator('.ico').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)')
  await page.emulateMedia({ forcedColors: 'active' })
  const shape = cards.first().locator('svg path').first()
  assert.equal(await shape.evaluate(el => getComputedStyle(el).fill), 'none')
  assert.notEqual(await shape.evaluate(el => getComputedStyle(el).stroke), 'none')
  await page.emulateMedia({ forcedColors: 'none', reducedMotion: 'reduce' })
  assert.ok(await cards.first().locator('.nm').evaluate(el => getComputedStyle(el).color !== 'transparent'))
  await expand.click()
  assert.equal(await cards.count(), 6)
  assert.ok(await page.locator('.tab-indicator').evaluate(el => parseFloat(getComputedStyle(el).transitionDuration) < 0.001))
  assert.match(await page.locator('body').evaluate(el => getComputedStyle(el).fontFamily), /PingFang|YaHei|Hiragino/)
  const navigation = page.getByRole('navigation', { name: '主导航' })
  assert.deepEqual(await navigation.getByRole('link').allTextContents().then(names => names.map(n => n.trim())), ['首页','找医生','问诊','我的'])
  assert.equal(await navigation.locator('.tab').first().evaluate(el => getComputedStyle(el).fontSize), '14px')
  assert.equal(await navigation.locator('.tab').first().evaluate(el => getComputedStyle(el).minHeight), '64px')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  assert.equal(await navigation.locator('.tab-indicator').evaluate(el => getComputedStyle(el).transitionDuration), '0.28s')
  assert.equal(await navigation.locator('.tab').first().evaluate(el => getComputedStyle(el).transitionDuration), '0.2s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.ok(await navigation.locator('.tab').first().evaluate(el => parseFloat(getComputedStyle(el).transitionDuration) < 0.001))
  await assertSeparated(navigation.getByRole('link'))
  console.log('PASS home: six/all/six labelled department links')
}

async function verifyGuestRedirect() {
  await page.evaluate(() => sessionStorage.setItem('guest', '1'))
  slots.push({ ...slots[1], id: 12, period: 3, startTime: '18:00:00', endTime: '21:00:00', workDate: '2099-10-23' })
  try {
    await page.goto(address + '/doctor/1?petId=7&serviceItemId=4')
    await page.locator('.date-strip button').nth(2).click()
    await page.locator('.slot').filter({ hasText: '18:00' }).click()
    await page.waitForURL(url => url.pathname === '/login')
    const message = page.locator('.el-message').filter({ hasText: '请先登录后挂号' })
    assert.equal(await message.evaluate(el => getComputedStyle(el).position), 'fixed')
    const redirect = new URL(page.url()).searchParams.get('redirect')
    assert.equal(redirect, '/book/1?scheduleId=12&petId=7&serviceItemId=4')
    await page.goBack()
    const book = page.getByRole('link', { name: '立即挂号' })
    await book.waitFor()
    assert.equal(await book.getAttribute('href'), redirect)
    assert.equal(await page.locator('.date-strip button').nth(2).getAttribute('aria-pressed'), 'true')
    slots[2].remainNum = 0
    await page.reload()
    await page.getByText('原时段已不可预约，请重新选择。').waitFor()
    assert.doesNotMatch(await book.getAttribute('href'), /scheduleId=/)
  } finally {
    slots.pop()
  }
  for (const target of ['/book/1?scheduleId=11', '/consult/new/1']) {
    await page.goto(address + target)
    await page.waitForURL(url => url.pathname === '/login')
    assert.equal(new URL(page.url()).searchParams.get('redirect'), target)
    await page.locator('#login-username').fill('fixture')
    await page.locator('#login-password').fill('fixture-pass')
    await page.locator('button[type="submit"]').click()
    await page.waitForURL(address + target)
  }
  await page.evaluate(() => sessionStorage.removeItem('guest'))
  console.log('PASS guest: login preserves booking query and new consult destination')
}

async function resizeDoctorPage(width) {
  await page.setViewportSize({ width, height: 844 })
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

async function verifyDoctorList() {
  await page.goto(address + '/doctors')
  const filter = page.locator('.doctor-list .filter')
  await page.getByText('共 12 位医生').waitFor()
  for (const [width, columns] of [[279, 1], [320, 1], [390, 1], [640, 2], [700, 2]]) {
    await resizeDoctorPage(width)
    assert.equal(await filter.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), columns)
    assert.ok(await filter.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    const [sort, quick] = await filter.getByRole('radiogroup')
      .or(filter.getByRole('button', { name: '近7天有号' }))
      .evaluateAll(items => items.map(el => el.getBoundingClientRect().toJSON()))
    assert.ok(quick.height >= 44 && sort.height >= 44)
    if (columns === 2) assert.ok(Math.abs(sort.y - quick.y) < 2)
    else assert.ok(quick.y >= sort.y + sort.height)
  }
  assert.equal(await page.locator('.doctor-list .result').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 2)
  await page.getByRole('radio', { name: '评分' }).check()
  await page.waitForURL(url => url.searchParams.get('sort') === 'rating')
  assert.ok(await page.getByRole('radio', { name: '评分' }).isChecked())
  assert.equal(await filter.evaluate(el => getComputedStyle(el.firstElementChild).gridColumn), '1 / -1')
  assert.ok(await filter.evaluate(el => el.nextElementSibling.classList.contains('result')))
  await page.locator('.pager .btn-next').click()
  await page.waitForURL(url => url.searchParams.get('page') === '2' && url.searchParams.get('sort') === 'rating')
  await page.reload()
  await page.locator('.pager .btn-next:disabled').waitFor()
  assert.ok(await page.getByRole('radio', { name: '评分' }).isChecked())
  await page.setViewportSize({ width: 390, height: 844 })
  await filter.getByRole('button', { name: '近7天有号' }).click()
  await page.waitForURL(url => url.searchParams.get('hasSlots') === '1' && !url.searchParams.has('page'))
  const toggle = filter.getByRole('button', { name: /^筛选/ })
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await toggle.click()
  const panel = filter.getByRole('region', { name: '就诊筛选' })
  await panel.getByRole('button', { name: '影像检查' }).click()
  await panel.getByRole('button', { name: '明天' }).click()
  await panel.getByRole('button', { name: '下午' }).click()
  await page.waitForURL(url => url.searchParams.has('date') && url.searchParams.get('period') === '2')
  const day = panel.getByRole('combobox', { name: '选择其他就诊日期' })
  await panel.locator('.el-select__wrapper').click()
  const date = addClinicDays(clinicToday(), 12)
  const dates = page.getByRole('listbox')
  await dates.waitFor()
  assert.equal(await dates.getByRole('option').count(), 28)
  await dates.getByRole('option', { name: dayLabel(date), exact: true }).click()
  await page.waitForURL(url => url.searchParams.get('date') === date)
  await day.press('Enter')
  await dates.waitFor()
  await day.press('Escape')
  await dates.waitFor({ state: 'hidden' })
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  await day.press('Escape')
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.ok(await toggle.evaluate(el => document.activeElement === el))
  const link = new URL(await page.locator('.doctor .name').first().getAttribute('href'), address)
  assert.deepEqual(['date', 'period', 'serviceItemId'].map(k => link.searchParams.get(k)), [date, '2', '8'])
  await page.reload()
  const applied = filter.getByRole('group', { name: '已选条件' })
  await applied.getByRole('button', { name: /影像检查/ }).click()
  await page.waitForURL(url => !url.searchParams.has('serviceItemId') && url.searchParams.get('date') === date)
  await applied.getByRole('button', { name: '重置筛选' }).click()
  await page.waitForURL(url => url.search === '?sort=rating')
  await page.goto(address + '/doctors?serviceMode=ONLINE')
  await filter.getByRole('button', { name: '仅看在线' }).click()
  await page.waitForURL(url => url.searchParams.get('onlineOnly') === '1')
  assert.equal(await toggle.count(), 0)
  assert.equal(await filter.getByRole('radio', { name: /挂号费/ }).count(), 0)
  console.log('PASS doctor list: responsive controls, date range, applied filters, ordering and online mode')
}

async function verifyUnratedDoctor() {
  const original = { rating: doctor.rating, reviewCount: doctor.reviewCount }
  try {
    Object.assign(doctor, { rating: 5, reviewCount: 0 })
    for (const path of ['/doctors', '/doctor/1']) {
      await page.goto(address + path)
      await page.getByText('暂无评价', { exact: true }).first().waitFor()
      assert.equal(await page.getByRole('img', { name: '评分 5.0' }).count(), 0)
      assert.doesNotMatch(await page.locator('body').innerText(), /5\.0 分/)
    }
  } finally {
    Object.assign(doctor, original)
  }
  console.log('PASS unrated doctor: zero reviews never display as a five-star rating')
}

async function verifyDoctorDetail() {
  await page.goto(address + '/doctor/1')
  const dateButtons = page.locator('.date-strip button')
  await dateButtons.first().waitFor()
  assert.equal(await dateButtons.nth(1).getAttribute('aria-pressed'), 'true')
  assert.match(await dateButtons.nth(1).innerText(), /余 3/)
  assert.equal(await page.locator('.doctor-detail .who h1').evaluate(el => getComputedStyle(el).fontSize), '22px')
  const profile = page.locator('.doctor-detail .profile')
  assert.equal(await profile.locator('.profile-main .ava').count(), 1)
  for (const text of [doctor.title, doctor.departmentName, doctor.specialty, '4.5']) {
    assert.ok((await profile.innerText()).includes(text))
  }
  for (const section of ['.intro', '.revs']) {
    assert.ok(await page.locator('.doctor-detail ' + section).evaluate(el => !el.closest('.pc-card')))
  }
  assert.ok(await page.locator('.doctor-detail').evaluate(el => {
    const style = getComputedStyle(el)
    return style.paddingLeft === style.getPropertyValue('--page-margin').trim()
      && style.paddingLeft === style.paddingRight
  }))
  assert.ok(await page.locator('.slot.next').isEnabled())
  await assertTokenColor(page.locator('.slot.next'), 'borderTopColor', 'ink')
  const book = page.getByRole('link', { name: '立即挂号' })
  assert.match(await book.getAttribute('href'), /scheduleId=11/)
  await dateButtons.first().click()
  assert.doesNotMatch(await book.getAttribute('href'), /scheduleId=/)
  await page.locator('.slot:disabled').first().waitFor()
  assert.ok((await page.locator('.cta-bar').innerText()).includes('到院问诊费'))
  assert.ok((await page.locator('.profile').innerText()).includes(doctor.name))
  assert.equal(await page.locator('.cta-bar').evaluate(el => getComputedStyle(el).position), 'fixed')
  assert.equal(await page.locator('.slot:disabled .rm').first().innerText(), '约满')
  await assertTokenColor(page.locator('.slot:disabled').first(), 'backgroundColor', 'surface-soft')
  assert.equal(await page.locator('.slot:disabled').first().evaluate(el => getComputedStyle(el).borderTopStyle), 'solid')
  const detailReview = page.locator('.revs .rev').first()
  await detailReview.waitFor()
  assert.equal(await detailReview.evaluate(el => getComputedStyle(el).borderBottomStyle), 'solid')
  assert.match(await detailReview.innerText(), /服务态度\s*5\.0\s*·\s*诊疗效果\s*3\.0/)
  await assertTokenColor(detailReview.locator('.rev-meta b').first(), 'color', 'ink')
  assert.ok(await page.locator('.date-strip').evaluate(el => getComputedStyle(el).scrollSnapType.startsWith('x')))
  const order = await page.getByRole('heading').allTextContents()
  assert.ok(order.indexOf('近期号源') >= 0 && order.indexOf('近期号源') < order.indexOf('医生简介'), order.join(' / '))
  for (const [width, display] of [[320, 'flex'], [195, 'grid']]) {
    await resizeDoctorPage(width)
    const bar = page.locator('.doctor-detail .cta-bar')
    await assertSeparated(bar.locator('.consult, .go'))
    assert.equal(await bar.evaluate(el => getComputedStyle(el).display), display)
    assert.ok(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(await bar.evaluate(el => {
      const nav = document.querySelector('nav.tabs').getBoundingClientRect()
      const action = el.getBoundingClientRect()
      const card = document.querySelector('.doctor-detail .profile').getBoundingClientRect()
      return Math.abs(nav.left - action.left) <= 1 && Math.abs(nav.right - action.right) <= 1
        && Math.abs(card.left - el.querySelector('.fee').getBoundingClientRect().left) <= 1
        && Math.abs(card.right - el.querySelector('.go').getBoundingClientRect().right) <= 1
    }))
    if (width === 320) {
      assert.ok(await page.locator('.slot').first().evaluate(el => el.getBoundingClientRect().top < innerHeight))
    } else {
      assert.equal(await page.locator('.brand .txt').isVisible(), false)
      assert.ok(await profile.evaluate(el =>
        el.querySelector('.who').getBoundingClientRect().top >= el.querySelector('.ava').getBoundingClientRect().bottom))
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
  console.log('PASS doctor: next available day, unavailable day, fee and booking link')
}

async function verifyBooking() {
  await page.goto(address + '/book/1')
  await page.locator('.block-fail').waitFor()
  assert.equal(await page.locator('.booking-page .who').isVisible(), true)
  assert.equal(await page.locator('.booking-page .who').evaluate(el => el.closest('.pc-card') === null), true)
  assert.equal(await page.locator('.date-strip button').count(), 2)
  assert.match(await page.locator('.date-strip button').first().innerText(), /无号/)
  assert.equal(await page.locator('.date-strip button').first().evaluate(el => getComputedStyle(el).borderTopStyle), 'dashed')
  assert.match(await page.locator('.selection').innerText(), /请选择就诊时段/)
  assert.match(await page.locator('.date-strip button').last().innerText(), /3 个号/)
  assert.ok(await page.locator('.booking-page .slot:enabled').first().evaluate(el => el.getBoundingClientRect().bottom < innerHeight))
  assert.ok(await page.locator('.page-head').evaluate(el => {
    const back = el.querySelector('button').getBoundingClientRect()
    const heading = el.querySelector('h1').getBoundingClientRect()
    return heading.top < back.bottom && heading.bottom > back.top
  }))
  assert.ok(await page.locator('.booking-page .who-id b').evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 16))
  await page.getByRole('button', { name: '提交挂号' }).click()
  await page.locator('#booking-slot-error').waitFor()
  assert.ok(await page.locator('section.invalid').first().evaluate(el => el.contains(document.activeElement)))
  assert.ok(await page.locator('#booking-slot-error').evaluate(el => getComputedStyle(el).position === 'static'))
  for (const selector of ['#booking-slot-error', '.selection', '.block-fail .pc-muted']) {
    assert.equal(await page.locator(selector).evaluate(el => getComputedStyle(el).fontSize), '14px')
  }
  await page.locator('.booking-page .slot:enabled').first().click()
  assert.match(await page.locator('.selection').innerText(), /请选择宠物/)
  failPets = false
  await page.locator('.block-fail button').click()
  const pets = page.getByRole('radio')
  await pets.first().waitFor({ state: 'attached' })
  assert.ok(await page.locator('.pets .pet').evaluateAll(items =>
    items.every(el => getComputedStyle(el).borderTopStyle === 'none')
      && getComputedStyle(items[1], '::before').height === '1px'))
  await pets.first().focus()
  await page.keyboard.press('ArrowDown')
  assert.equal(await pets.nth(1).isChecked(), true)
  assert.equal(await pets.nth(1).evaluate(el => el === document.activeElement), true)
  await assertTokenColor(page.locator('.pets .pet.on'), 'backgroundColor', 'ink')
  await assertTokenColor(page.locator('.pets .pet.on .pn'), 'color', 'on-primary')
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(await page.locator('.pets .pet').evaluateAll(items => items[1].getBoundingClientRect().top >= items[0].getBoundingClientRect().bottom))
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.date-strip button').nth(1).click()
  await page.locator('.slot:enabled').first().click()
  assert.ok((await page.locator('.selection').innerText()).includes('芝麻'))
  await verifyBookingRetry()
  slots[1].remainNum = 0
  await page.reload()
  await page.getByRole('button', { name: '提交挂号' }).waitFor()
  assert.equal(await page.getByRole('button', { name: '提交挂号' }).isDisabled(), true)
  assert.ok((await page.locator('.selection').innerText()).includes('约满'))
  doctor.status = 0
  await page.reload()
  await page.locator('.booking-page .notice').waitFor()
  await assertTokenColor(page.locator('.booking-page .notice .dot'), 'backgroundColor', 'terminated')
  assert.equal(await page.locator('.booking-page .slot:enabled').count(), 0)
  doctor.status = 1
  console.log('PASS booking: independent pets retry and native keyboard choice')
}

async function confirmAnotherBooking() {
  const another = page.getByRole('button', { name: '另约一次' })
  await another.click()
  const box = page.getByRole('dialog', { name: '另约一次' })
  await box.getByText(/另约会新建订单/).waitFor()
  await box.getByRole('button', { name: '确定' }).click()
  await another.waitFor({ state: 'hidden' })
}

async function verifyBookingRetry() {
  const endpoint = '**/api/client/appointment'
  const attempts = []
  const failOrder = async route => {
    const request = route.request()
    attempts.push({ key: await request.headerValue('idempotency-key'), pet: request.postDataJSON().petId })
    await route.fulfill({ json: { code: 500, msg: '下单失败，请重试' } })
  }
  await page.route(endpoint, failOrder)
  try {
    const submit = page.getByRole('button', { name: '提交挂号' })
    await page.locator('.booking-page textarea').fill('食欲下降')
    for (let i = 0; i < 3; i++) {
      if (i === 2) {
        await confirmAnotherBooking()
        await page.locator('.pets .pet').first().click()
        assert.equal(await page.locator('.booking-page textarea').inputValue(), '')
        await page.locator('.booking-page textarea').fill('另一只宠物复查')
      }
      const response = page.waitForResponse(res => res.url().endsWith('/client/appointment') && res.request().method() === 'POST')
      if (i === 1) await page.getByRole('button', { name: '按原内容重试' }).click()
      else await submit.click()
      await response
      await page.waitForFunction(() => !document.querySelector('.booking-page .go.is-loading'))
    }
    assert.deepEqual(attempts.map(a => a.pet), [2, 2, 1])
    assert.ok(attempts.every(a => a.key && a.key.length <= 64))
    assert.equal(attempts[0].key, attempts[1].key)
    assert.notEqual(attempts[1].key, attempts[2].key)
    assert.equal(await page.locator('.booking-page textarea').inputValue(), '另一只宠物复查')
    await confirmAnotherBooking()
  } finally {
    await page.unroute(endpoint, failOrder)
  }
  console.log('PASS booking retry: failed request keeps the key until pet changes')
}

async function verifyListPayments() {
  const api = '**/api/client/appointment/**'
  const orders = [11,12].map(id=>({ ...appointment,id,orderNo:'TICKET-'+id,status:0,payStatus:0,
    amount:id,payDeadline:new Date(Date.now()+600000).toISOString() }))
  const paid = []
  let rechecked = 0
  await page.route(api,async route=>{
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/page')) return route.fulfill({json:{code:200,data:{records:orders,total:2}}})
    if (path.endsWith('/12/pay')) {
      paid.push(12)
      orders[1].payStatus=1
      return route.abort('failed')
    }
    if (path.endsWith('/12')) {
      rechecked++
      return route.fulfill({json:{code:200,data:orders[1]}})
    }
    return route.fallback()
  })
  try {
    await page.goto(address + '/me/orders')
    const pay = page.getByRole('button',{name:'支付',exact:true})
    const close = async selector=>{
      const reload = page.waitForResponse(res=>res.url().includes('/client/appointment/page'))
      await page.locator(selector).click()
      await reload
    }
    await pay.first().click()
    assert.equal(await page.locator('.ticket-order b').innerText(),'TICKET-11')
    await page.getByText(/本次操作不会扣款/).waitFor()
    await close('.ticket-later')
    assert.deepEqual(paid,[])
    await pay.last().click()
    await page.getByText('TICKET-12',{exact:true}).and(page.locator('.ticket-order b')).waitFor()
    await page.locator('.ticket-primary').click()
    await page.getByRole('heading',{name:'预约已生效'}).waitFor()
    await close('.ticket-primary')
    await pay.nth(1).waitFor({state:'hidden'})
    assert.deepEqual(paid,[12])
    assert.equal(rechecked,1)
  } finally {
    await page.unroute(api)
  }
  console.log('PASS order list: switching tickets, lost payment response, recheck and refresh')
}

async function verifyOrder() {
  await page.goto(address + '/me/orders')
  const entry = page.locator('.order a[href="/order/9"]').filter({ hasText: '详情' })
  await entry.focus()
  assert.ok(await entry.evaluate(el => el.tabIndex >= 0 && document.activeElement === el))
  await page.keyboard.press('Enter')
  await page.waitForURL(url => url.pathname === '/order/9')
  const rail = page.getByRole('list', { name: '预约进度' })
  await rail.waitFor()
  assert.match(await page.locator('.hero .yr').innerText(), /2099/)
  assert.match(await page.locator('.hero .slot').innerText(), /10:30/)
  assert.equal(await page.locator('.statusline .queue b').innerText(), '18')
  assert.equal(await page.locator('.detail dd.mono').last().innerText(), appointment.orderNo)
  assert.equal(await rail.getByRole('listitem').count(), 4)
  assert.ok((await page.locator('.sym').innerText()).includes(appointment.symptom))
  assert.match(await page.getByRole('link', { name: '医生主页' }).getAttribute('href'), /doctor\/1$/)
  assert.deepEqual(await page.locator('h2.sec').allTextContents().then(names => names.map(name => name.trim()).slice(0, 3)), ['就诊信息', '病情描述', '费用'])
  for (const [status, payStatus, outcome] of [[3, 2, '已取消'], [4, 1, '未到诊']]) {
    orderState = { status, payStatus }
    await page.reload()
    await rail.waitFor()
    assert.equal(await rail.locator('li').count(), 2)
    assert.equal(await rail.locator('li').last().innerText(), outcome)
    assert.equal(await rail.locator('.todo').count(), 0)
  }
  orderState = { status: 0, payStatus: 0, amount: 60, payDeadline: new Date(Date.now() + 600_000).toISOString() }
  await page.reload()
  const payment = page.getByRole('region', { name: '预约支付' })
  await payment.waitFor()
  assert.match(await payment.innerText(), /60/)
  assert.equal(await payment.evaluate(el => getComputedStyle(el).position), 'fixed')
  for (const name of ['取消预约', '立即支付']) assert.ok(await payment.getByRole('button', { name }).isEnabled())
  await assertSeparated(payment.getByRole('button'))
  console.log('PASS order: ordered journey, full symptom, named doctor link')
}

async function verifyConsultList() {
  for (const populated of [false, true]) {
    listHasConsult = populated
    await page.goto(address + '/consult')
    const create = page.getByRole('link', { name: '发起问诊' })
    await create.waitFor()
    assert.match(await create.getAttribute('href'), /doctors\?serviceMode=ONLINE$/)
    if (listHasConsult) {
      const last = page.locator('a[href="/consult/1"] .last')
      await last.waitFor()
      assert.equal(await last.evaluate(el => getComputedStyle(el).whiteSpace), 'nowrap')
    } else {
      assert.match(await page.locator('.el-empty__description').innerText(), /免费图文问诊/)
      const empty = page.locator('.el-empty__description p')
      await empty.waitFor()
      assert.equal(await empty.evaluate(el => getComputedStyle(el).fontSize), '14px')
    }
  }
  console.log('PASS consult list: start and detail links survive empty and populated results')
}

async function verifyConsult() {
  await page.goto(address + '/consult/1')
  const draft = page.getByRole('textbox', { name: '问诊消息' })
  await draft.fill('输入法草稿')
  const message = page.locator('.message-content').first()
  await message.waitFor()
  for (const [width, maxWidth] of [[390, '92%'], [900, '82%']]) {
    await page.setViewportSize({ width, height: 844 })
    await page.waitForFunction(expected => getComputedStyle(document.querySelector('.focus-room .message-content')).maxWidth === expected, maxWidth)
  }
  const box = page.locator('.focus-room .box')
  assert.equal(await box.evaluate(el => getComputedStyle(el).minHeight), '0px')
  assert.equal(await box.evaluate(el => getComputedStyle(el).overflowY), 'auto')
  assert.equal(await box.evaluate(el => getComputedStyle(el).scrollbarWidth), 'thin')
  assert.equal(await box.locator('.msg').last().evaluate(el => getComputedStyle(el).marginBottom), '0px')
  await assertTokenColor(box, 'backgroundColor', 'canvas')
  assert.match(await page.getByRole('link', { name: '预约原医生' }).getAttribute('href'), /book\/1$/)
  assert.ok(await page.getByRole('button', { name: '图片', exact: true }).isVisible())
  assert.equal(await page.getByRole('button', { name: '建议到院', exact: true }).count(), 0)
  const displayedRows = () => draft.evaluate(el => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)))
  assert.equal(await displayedRows(), 2)
  await draft.fill('一\n二\n三\n四\n五\n六')
  await page.waitForFunction(() => {
    const input = document.querySelector('.reply-composer textarea')
    return input.scrollHeight > input.clientHeight && Math.abs(input.clientHeight - 2 * parseFloat(getComputedStyle(input).minHeight)) <= 2
  })
  await draft.fill('输入法草稿')
  assert.equal(await message.locator('time').evaluate(el => getComputedStyle(el).opacity), '1')
  assert.ok(await message.evaluate(el => el.querySelector('.message-meta').nextElementSibling.classList.contains('bubble')))
  const send = page.getByRole('button', { name: '发送消息', exact: true })
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.reply-composer button')).at(-1)?.disabled === false)
  await draft.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  assert.equal(await draft.inputValue(), '输入法草稿')
  assert.equal(messages, 0)
  assert.ok(await send.isEnabled())
  await draft.press('Enter')
  await Promise.race([firstChat.promise, page.waitForTimeout(5_000).then(() => { throw Error('CHAT frame missing') })])
  assert.equal(messages, 1)
  closed = true
  await page.reload()
  await page.getByText('本次问诊已结束', { exact: false }).first().waitFor()
  assert.equal(await draft.count(), 0)
  console.log('PASS consult: composing Enter preserves draft, plain Enter sends, closed room has no composer')
}

async function verifyReviews() {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(address + '/admin/reviews')
  const dims = page.locator('.score')
  await dims.first().waitFor()
  for (const [i, label] of ['综合评分','服务态度','诊疗效果'].entries()) {
    const score = dims.nth(i)
    assert.ok((await score.innerText()).includes(label))
    assert.equal(Number(await score.locator('dd b').innerText()), [4, 5, 3][i])
    await assertTokenColor(score.locator('.bar i'), 'backgroundColor', 'ink')
    assert.equal(await score.locator('[aria-hidden="true"]').count(), 1)
  }
  assert.equal(await page.locator('.rev .chip').filter({ hasText: '显示中' }).count(), 0)
  assert.ok((await page.locator('.rev .visit').innerText()).includes('奶糖'))
  assert.ok((await page.locator('.rev .visit').innerText()).includes('2026-10-12'))
  assert.match(await page.locator('.rev .order').getAttribute('href'), /appointment\/9/)
  assert.ok((await page.locator('.rev .order').innerText()).includes(review.orderNo))
  assert.deepEqual(reviewLookups, [])
  const barWidths = await dims.locator('.bar').evaluateAll(bars => bars.map(bar => bar.clientWidth))
  assert.equal(new Set(barWidths).size, 1)
  assert.ok(barWidths[0] > 0)
  const hide = page.locator('.rev').getByRole('button', { name: '隐藏' })
  assert.doesNotMatch(await hide.getAttribute('class'), /warning|success|danger/)
  review.status = 0
  await page.reload()
  await page.locator('.rev .chip').filter({ hasText: '已隐藏' }).waitFor()
  assert.ok(await page.getByRole('button', { name: '恢复显示' }).isVisible())
  console.log('PASS reviews: three labelled dimensions and decorative bars')
}

async function verifyDepartmentChoices() {
  await page.goto(address + '/admin/departments')
  await page.getByRole('button', { name: '新增科室' }).click()
  const choices = page.getByRole('dialog').locator('.pick button')
  assert.deepEqual(await choices.evaluateAll(items => items.map(el => el.getAttribute('aria-label'))), departments.map(d => d.name))
  await choices.nth(1).click()
  assert.equal(await choices.nth(1).getAttribute('aria-pressed'), 'true')
  console.log('PASS department editor: every illustration has a selectable Chinese name')
}

async function verifyDoctorTable() {
  await page.goto(address + '/admin/doctors')
  const table = page.locator('.el-table')
  await table.getByRole('button', { name: '停诊' }).first().waitFor()
  assert.ok(await table.getByRole('columnheader', { name: '状态' }).first().isVisible())
  assert.ok(await table.getByRole('columnheader', { name: '操作' }).first().isVisible())
  assert.equal(await table.getByRole('columnheader', { name: /建档|创建时间/ }).count(), 0)
  assert.doesNotMatch(await table.getByRole('button', { name: '停诊' }).first().getAttribute('class'), /warning|success|danger/)
  await table.getByRole('button', { name: '编辑' }).first().click()
  const recorded = page.getByRole('dialog').getByText('2026-05-21', { exact: true })
  await recorded.waitFor()
  assert.equal(await recorded.evaluate(el => el.isContentEditable || el.matches('input, textarea')), false)
  console.log('PASS doctor table: state and action columns, neutral availability control')
}

async function verifyDashboard() {
  await page.goto(address + '/admin/dashboard')
  await page.getByRole('heading', { name: '今日概览' }).waitFor()
  const income = page.locator('.kpi .money')
  await income.waitFor()
  await assertTokenColor(income, 'color', 'ink')
  assert.match(await income.innerText(), /60/)
  assert.deepEqual(await page.locator('.pending-item b').allTextContents(), ['3', '1'])
  assert.ok(await page.locator('.kpi b').evaluateAll(items => {
    const sample = document.createElement('span')
    sample.style.color = 'var(--color-warning)'
    document.body.append(sample)
    const warning = getComputedStyle(sample).color
    sample.remove()
    return items.every(el => getComputedStyle(el).color !== warning)
  }))
  console.log('PASS dashboard: administrator overview, income and pending counts')
}

async function verifyAdminAppointments() {
  await page.goto(address + '/admin/appointments')
  await page.getByRole('columnheader', { name: '医生' }).first().waitFor()
  assert.equal(new URL(page.url()).searchParams.has('start'), false)
  assert.equal(await page.locator('.filter .el-select').count(), 3)

  console.log('PASS administrator appointments: cross-doctor search and unrestricted dates')
}

async function verifyConsultDrawer() {
  role = 'DOCTOR'
  await page.evaluate(() => sessionStorage.setItem('fixtureRole', 'DOCTOR'))
  for (const [width, direction] of [[700, 'btt'], [900, 'rtl']]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(address + '/admin/consult/1')
    await page.getByRole('button', { name: '资料与小结' }).click()
    const drawer = page.getByRole('dialog', { name: '病情资料' })
    await drawer.waitFor()
    assert.ok((await drawer.getAttribute('class')).split(' ').includes(direction))
    if (width > 700) assert.equal(await drawer.evaluate(el => getComputedStyle(el).width), '400px')
    assert.deepEqual(await drawer.getByRole('heading', { level: 2 }).allTextContents().then(names => names.slice(-4)), ['问诊小结','症状描述','症状照片','联系方式'])
    assert.equal(await drawer.locator('.gal .th').count(), 1)
    if (width === 700) assert.equal(await page.locator('aside.side').isVisible(), false)
    assert.doesNotMatch(await drawer.innerText(), /13800000000/)
    assert.match(await drawer.innerText(), /138\*+0000/)
    assert.match(await page.getByRole('link', { name: '返回问诊列表' }).getAttribute('href'), /admin\/consult$/)
  }
  console.log('PASS doctor consult: responsive drawer, summary first, masked contact and return link')
}

async function verifyAppointments() {
  closed = false
  await page.reload()
  await page.getByRole('button', { name: '建议到院', exact: true }).waitFor()
  await assertTokenColor(page.locator('.msg.mine .bubble').first(), 'backgroundColor', 'primary-soft')
  assert.match(await page.locator('.consult-page .identity').innerText(), /奶糖[\s\S]*宠主甲/)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(address + '/admin/appointments')
  const rows = page.locator('.appt-row')
  await rows.first().waitFor()
  assert.ok(/day=|start=/.test(page.url()))
  assert.equal(await rows.count(), 2)
  assert.ok((await rows.first().innerText()).includes('09:00'))
  assert.ok((await rows.last().innerText()).includes(appointment.symptom))
  assert.equal(await rows.last().getByText('已支付', { exact: true }).count(), 0)
  assert.ok((await rows.last().innerText()).includes('单号'))
  assert.match(await rows.last().innerText(), /主人/)
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await assertSeparated(rows.first().locator('.ops .el-button'))
    await assertSeparated(rows.last().locator('.ops .el-button'))
    assert.ok(await rows.evaluateAll(items => items.every(el => el.scrollWidth <= el.clientWidth + 1)))
  }
  assert.ok(await rows.last().locator('.sym').evaluate(el => getComputedStyle(el).whiteSpace !== 'nowrap'
    && el.scrollHeight <= el.clientHeight + 1))
  assert.ok(await rows.last().getByRole('link', { name: '继续接诊' }).isVisible())
  const status = rows.last().locator('.chip').first()
  assert.ok((await status.innerText()).trim())
  assert.equal(await status.locator('.dot').getAttribute('aria-hidden'), 'true')
  assert.equal(await rows.last().locator('.ops .el-button--primary').count(), 1)
  assert.doesNotMatch(await rows.last().innerText(), /陈医生|内科/)
  const accept = rows.first().getByRole('button', { name: '接诊', exact: true })
  await accept.click()
  await Promise.race([accepted.promise, page.waitForTimeout(5_000).then(() => { throw Error('accept request missing') })])
  try {
    await accept.dispatchEvent('click')
    assert.ok(await accept.evaluate(el => el.disabled || el.classList.contains('is-loading')))
    assert.ok(await rows.first().getByRole('button', { name: '取消', exact: true }).isDisabled())
  } finally {
    releaseAccept.resolve()
  }
  await page.waitForFunction(() => !document.querySelector('.appt-row .is-loading'))
  assert.equal(acceptCount, 1)
  await page.waitForURL(/\/admin\/workbench\/\d+/)
  completedVisits = true
  await page.goBack()
  await rows.nth(3).waitFor()
  assert.match(await page.getByRole('link', { name: '写病历', exact: true }).getAttribute('href'), /workbench\/10$/)
  assert.match(await page.getByRole('link', { name: '查看病历', exact: true }).getAttribute('href'), /workbench\/11$/)
  assert.equal(await rows.evaluateAll(items => new Set(items.map(item => item.parentElement)).size), 2)
  for (const label of ['未支付', '已退款']) {
    assert.equal(await rows.locator('.chip').filter({ hasText: label }).count(), 1)
  }
  completedVisits = false
  const today = new URL(page.url()).searchParams.get('start')
  assert.equal(new URL(page.url()).searchParams.get('end'), today)
  assert.equal(today, new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date()))
  emptyAppointments = true
  await page.reload()
  await page.getByRole('button', { name: '查看未来 7 天' }).click()
  await page.waitForURL(url => url.searchParams.get('start') === today && url.searchParams.get('end') !== today)
  assert.equal(Date.parse(new URL(page.url()).searchParams.get('end')) - Date.parse(today), 6 * 86_400_000)
  await page.getByRole('button', { name: '重置' }).click()
  await page.waitForURL(url => url.searchParams.get('start') === today && url.searchParams.get('end') === today)
  console.log('PASS appointments: dated doctor list, sorted actions, empty week navigation')
}

async function verifyRecordUpload() {
  const pattern = '**/api/common/upload'
  await page.route(pattern, route=>route.fulfill({json:{code:500,msg:'上传失败'}}))
  try {
    await page.locator('.img-up input[type=file]').setInputFiles({
      name:'test.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
    })
    const retry=page.locator('.img-up .retry:not(.is-loading)')
    await retry.waitFor()
    assert.ok(await retry.isEnabled())
    assert.ok(await page.getByRole('button',{name:'保存病历'}).isDisabled())
    await page.locator('.img-up .del').click()
    await page.locator('.img-up .thumb').waitFor({state:'hidden'})
  } finally {
    await page.unroute(pattern)
  }
}

async function verifyWorkbench() {
  await page.goto(address + '/admin/workbench/9')
  const diagnosis = page.locator('section[aria-labelledby="diagnosis-title"] textarea')
  await page.getByText('病历尚未填写', { exact: true }).waitFor()
  await page.locator('.clinical .alert').filter({hasText:'测试过敏史'}).waitFor()
  await page.getByRole('button',{name:/查看既往病历/}).click()
  await page.getByText(/诊断 · 复诊记录/).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({state:'hidden'})
  await verifyRecordUpload()
  await page.getByRole('button', { name: '结束就诊', exact: true }).click()
  await page.getByRole('dialog').getByText(/结束后仍可补写/).waitFor()
  await page.getByRole('dialog').getByRole('button', { name: '继续编辑' }).click()
  await diagnosis.fill('回归检查')
  await page.getByText('有未保存修改', { exact: true }).waitFor()
  await page.getByRole('button', { name: '结束就诊', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '保存并结束' }).waitFor()
  assert.ok(await dialog.getByRole('button', { name: '放弃修改并结束' }).isVisible())
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  const failure = page.waitForResponse(res => res.url().endsWith('/record/appointment/9') && res.request().method() === 'POST')
  await page.getByRole('button', { name: '保存病历' }).click()
  try {
    await page.getByText('正在保存…', { exact: true }).first().waitFor()
  } finally {
    releaseSave.resolve()
  }
  assert.equal((await (await failure).json()).code, 500)
  assert.equal(await diagnosis.inputValue(), '回归检查')
  await page.locator('a[href="/admin/appointments"]').first().click()
  await page.getByRole('button', { name: '放弃修改并离开' }).waitFor()
  await page.getByRole('button', { name: '继续编辑' }).click()
  assert.equal(await diagnosis.inputValue(), '回归检查')
  saveFails = false
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(el => el.textContent.includes('保存病历') && el.disabled))
  await page.getByText('病历已保存', { exact: true }).first().waitFor()
  console.log('PASS workbench: save/discard choice, failed save preserves diagnosis, successful retry')
}

async function verifyDeliveryAndDrafts() {
  closed = false
  await page.goto(address + '/consult/1')
  const input = page.getByRole('textbox', { name:'问诊消息' })
  await page.locator('.message-content').first().waitFor()
  await input.fill('临时保留的症状描述')
  delivery = 'sync-failed'
  await page.reload()
  const reconnect = page.getByRole('button',{name:'重新连接'})
  await reconnect.waitFor()
  delivery = 'ack'
  await reconnect.click()
  await page.locator('.message-content').first().waitFor()
  assert.equal(await input.inputValue(),'临时保留的症状描述')
  const before = messages
  delivery = 'failed'
  await input.press('Enter')
  const retry = page.getByRole('button', { name:'重发', exact:true })
  await retry.waitFor()
  delivery = 'ack'
  await retry.click()
  await retry.waitFor({state:'detached'})
  assert.equal(messages,before+2)
  delivery = 'lost'
  await input.fill('回执中断')
  await input.press('Enter')
  await page.getByText('结果待核对', {exact:true}).waitFor()
  await page.locator('.message-content').first().waitFor()
  await page.getByRole('button', { name: '同步记录' }).waitFor()
  assert.equal(messages,before+3)
  const lostId = chatClientIds.at(-1)
  assert.ok(lostId)
  delivery = 'ack'
  await retry.click()
  await retry.waitFor({state:'detached'})
  assert.equal(messages,before+4)
  assert.equal(chatClientIds.at(-1), lostId)
  delivery = 'lost'
  await input.fill('已核对，可移除')
  await input.press('Enter')
  await page.getByRole('button',{name:'移除提示'}).click()
  delivery = 'ack'
  await retry.waitFor({state:'detached'})
  assert.equal(messages,before+5)
  await page.evaluate(() => {
    Object.defineProperty(navigator,'onLine',{value:false,configurable:true})
    window.dispatchEvent(new Event('offline'))
  })
  await page.locator('.pc-offline-bar').waitFor()
  await page.evaluate(() => {
    delete navigator.onLine
    window.dispatchEvent(new Event('online'))
  })
  await page.locator('.pc-offline-bar').waitFor({state:'hidden'})
  const notification = page.getByRole('status').filter({ hasText: '网络已恢复' })
  await notification.getByRole('button', { name: '关闭提示' }).click()
  await notification.waitFor({ state: 'hidden' })
  console.log('PASS chat: tab draft, explicit retry, lost acknowledgement reuses key only on manual retry')
}

async function verifyNavigation() {
  await page.setViewportSize({width:390,height:844})
  await page.goto(address + '/admin/appointments')
  await page.locator('.fold').click()
  await page.getByRole('navigation',{name:'后台导航'}).waitFor()
  assert.ok(await page.locator('.main').evaluate(el=>el.clientWidth >= 360 && el.inert))
  await page.keyboard.press('Escape')
  await page.locator('.side').waitFor({state:'hidden'})
  await page.keyboard.press('Control+k')
  const command = page.getByRole('textbox',{name:'查找功能'})
  await command.fill('wzHH')
  assert.equal(await page.getByRole('button',{name:'批量排班'}).count(),0)
  await command.press('Enter')
  await page.waitForURL(/\/admin\/consult$/)
  await page.setViewportSize({width:1280,height:800})
  await page.addInitScript(()=>{
    if (location.pathname !== '/admin/consult/1') return
    window.roomShifts=[]
    new PerformanceObserver(list=>{
      for (const entry of list.getEntries()) for (const source of entry.sources) {
        if (source.node?.classList?.contains('consult-page') && source.previousRect.left!==source.currentRect.left) {
          window.roomShifts.push(source.currentRect.left-source.previousRect.left)
        }
      }
    }).observe({type:'layout-shift',buffered:true})
  })
  await page.goto(address + '/admin/consult/1')
  const sessions = page.getByRole('navigation',{name:'切换问诊'})
  await sessions.waitFor()
  assert.equal(await sessions.evaluate(el=>el.offsetWidth),280)
  await page.locator('.message-content').first().waitFor()
  assert.deepEqual(await page.evaluate(()=>window.roomShifts),[])
  await sessions.getByRole('button',{name:'刷新问诊列表'}).click()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth))
  await page.setViewportSize({width:390,height:844})
  await sessions.waitFor({state:'hidden'})
  await page.goto(address + '/book/1')
  await page.locator('.booking-page').waitFor()
  assert.equal(await page.getByRole('navigation',{name:'主导航'}).count(),0)
  role='ADMIN'
  await page.evaluate(()=>sessionStorage.setItem('fixtureRole','ADMIN'))
  await page.goto(address + '/admin/schedule?batch=1')
  await page.getByRole('dialog',{name:'批量排班'}).waitFor()
  await page.waitForURL(url=>!url.searchParams.has('batch'))
  await page.getByRole('dialog',{name:'批量排班'}).getByRole('button',{name:'取消'}).click()
  await page.locator('.el-dialog').waitFor({state:'hidden'})
  await page.getByRole('button',{name:'周排班'}).click()
  await page.locator('.week-grid tbody tr').first().waitFor()
  assert.equal(await page.locator('.week-grid tbody tr').count(),101)
  assert.equal(await page.locator('.el-pagination').count(),0)
  await page.goto(address + '/admin/reviews')
  await page.locator('.filter').first().waitFor()
  await page.keyboard.press('Control+k')
  await command.fill('whfpj')
  const filtered = page.waitForRequest(req=>{
    const url = new URL(req.url())
    return url.pathname.endsWith('/review/page') && url.searchParams.get('status')==='1' && url.searchParams.get('replied')==='false'
  })
  await command.press('Enter')
  await filtered
  console.log('PASS navigation: role-filtered keyboard commands, drawer, split view and focused forms')
}

async function verifyListSkeleton() {
  const { readFileSync } = await import('node:fs')
  const shots = JSON.parse(readFileSync(new URL('../../tools/screenshots.manifest.json', import.meta.url), 'utf8')).screenshots
  const ready = shots.find(shot => shot.path === '/doctors').waitFor
  const pattern = '**/api/**/doctors*'
  const pause = Promise.withResolvers()
  await page.route(pattern, async route => {
    await pause.promise
    await route.fallback()
  })
  try {
    await page.goto(address + '/doctors')
    await page.locator('.sk-doc-grid').waitFor()
    for (const [width, count, columns] of [[390, 3, 1], [1440, 6, 2]]) {
      await page.setViewportSize({ width, height: 844 })
      assert.equal(await page.locator('.sk-doc:visible').count(), count)
      assert.equal(await page.locator('.sk-doc-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), columns)
      assert.equal(await page.locator(ready).count(), 0)
      assert.equal(await page.locator('.result').getAttribute('aria-busy'), 'true')
      assert.doesNotMatch(await page.locator('.result-count').innerText(), /共\s*0/)
    }
  } finally {
    pause.resolve()
    await page.unroute(pattern)
  }
  await page.locator(ready).first().waitFor()
  await page.waitForFunction(() => document.querySelectorAll('[aria-busy="true"]').length === 0)
  assert.equal(await page.locator('.sk-doc-grid').count(), 0)
  await page.setViewportSize({ width: 390, height: 844 })
  console.log('PASS skeleton: real doctor data alone satisfies the screenshot selector at both widths')
}

async function verifyGuestForm() {
  let writes = 0
  const login = '**/api/client/auth/login'
  await page.route(login, async route => {
    if (route.request().method() === 'POST') writes++
    await route.fallback()
  })
  try {
    await page.evaluate(() => sessionStorage.setItem('guest', '1'))
    await page.goto(address + '/login')
    const password = page.locator('input[name=password]')
    await password.waitFor()
    assert.equal(await password.getAttribute('type'), 'password')
    assert.equal(await password.evaluate(el => getComputedStyle(el).fontSize), '16px')
    assert.equal(await page.locator('input[autocomplete=username]').inputValue(), '')
    assert.equal(await page.getByRole('button', { name: '一键体验宠主端' }).count(), 1)
    await password.fill('example')
    await page.locator('.el-input__password').click()
    assert.equal(await password.getAttribute('type'), 'text')
    await password.fill('')
    await password.blur()
    await page.locator('#login-password-error').waitFor()
    assert.equal(writes, 0)
  } finally {
    await page.unroute(login)
    await page.evaluate(() => sessionStorage.removeItem('guest'))
  }
  console.log('PASS guest form: ordinary login stays manual, mobile password can be revealed and validated')
}

async function verifyChartFailure() {
  const chunks = '**/assets/charts-*.js'
  let blocked = 0
  await page.route(chunks, async route => {
    blocked++
    await route.abort()
  })
  try {
    await page.evaluate(() => sessionStorage.setItem('yuzhua_preload_reload_at', String(Date.now())))
    await page.goto(address + '/admin/dashboard')
    const alert = page.locator('.cv-fallback[role=alert]').first()
    await alert.waitFor()
    assert.ok(blocked > 0)
    assert.match(await alert.innerText(), /图表加载失败/)
    assert.equal(await alert.getByRole('button', { name: '重试加载图表' }).isEnabled(), true)
    assert.match(await page.locator('.kpi .money').innerText(), /60/)
  } finally {
    await page.unroute(chunks)
    await page.evaluate(() => sessionStorage.removeItem('yuzhua_preload_reload_at'))
  }
  console.log('PASS chart failure: chunk failure keeps summary and exposes local retry')
}

async function verifyBookingIntent() {
  const orders = '**/api/client/appointment'
  const attempts = []
  slots.push({ ...slots[1], id: 12, remainNum: 2, startTime: '14:00:00', endTime: '16:00:00', period: 2 })
  slots[1].remainNum = 3
  await page.route(orders, async route => {
    const request = route.request()
    attempts.push({ key: await request.headerValue('idempotency-key'), slot: request.postDataJSON().scheduleId })
    if (attempts.length < 3) return route.abort('failed')
    await route.fulfill({ json: { code: 200, data: { ...appointment, status: 0, payStatus: 0, amount: 60 } } })
  })
  try {
    await page.goto(address + '/book/1')
    await page.locator('.pets .pet').first().click()
    const recovery = page.getByRole('dialog', { name: '恢复草稿' })
    await recovery.getByRole('button', { name: '恢复', exact: true }).click()
    const symptom = page.locator('.booking-page textarea')
    await page.waitForFunction(() => document.querySelector('.booking-page textarea')?.value === '另一只宠物复查')
    await symptom.fill('复诊')
    const submit = page.getByRole('button', { name: '提交挂号' })
    const choices = page.locator('.slot:enabled')
    await choices.first().click()
    for (let i = 0; i < 2; i++) {
      const failed = page.waitForEvent('requestfailed', req => req.url().endsWith('/client/appointment'))
      if (i === 0) await submit.click()
      else await page.getByRole('button', { name: '按原内容重试' }).click()
      await failed
      await page.waitForFunction(() => !document.querySelector('.booking-page .go.is-loading'))
    }
    await confirmAnotherBooking()
    await choices.last().click()
    await page.evaluate(() => {
      const generate = crypto.randomUUID.bind(crypto)
      window.issuedKeys = []
      crypto.randomUUID = () => {
        const key = generate()
        window.issuedKeys.push(key)
        return key
      }
    })
    await submit.click()
    await page.locator('.ticket-primary').waitFor()
    assert.deepEqual(attempts.map(a => a.slot), [11, 11, 12])
    assert.ok(attempts.every(a => a.key))
    assert.equal(attempts[0].key, attempts[1].key)
    assert.notEqual(attempts[1].key, attempts[2].key)
    const issued = await page.evaluate(() => window.issuedKeys)
    assert.equal(issued.length, 1)
    assert.equal(issued[0], attempts[2].key)
    assert.notEqual(issued[0], attempts[0].key)
    const pendingKey = await page.evaluate(() => JSON.parse(sessionStorage.getItem('yuzhua_booking_pending_v1_1')).key)
    assert.equal(pendingKey, issued[0])
  } finally {
    slots.pop()
    slots[1].remainNum = 0
    await page.unroute(orders)
  }
  console.log('PASS booking intent: transport retry reuses key, slot change and success rotate it')
}

try {
  await verifyHome()
  await verifyListSkeleton()
  await verifyGuestForm()
  await verifyGuestRedirect()
  await verifyDoctorList()
  await verifyUnratedDoctor()
  await verifyDoctorDetail()
  await verifyBooking()
  await verifyBookingIntent()
  await verifyOrder()
  await verifyListPayments()
  await verifyConsultList()
  await verifyConsult()
  await verifyReviews()
  await verifyDepartmentChoices()
  await verifyDoctorTable()
  await verifyChartFailure()
  await verifyDashboard()
  await verifyAdminAppointments()
  await verifyConsultDrawer()
  await verifyAppointments()
  await verifyWorkbench()
  await verifyNavigation()
  await verifyDeliveryAndDrafts()
  await verifySymptomUploads()
  await verifyLanding()
  await verifyPreloadError()
} finally {
  await browser.close()
}
