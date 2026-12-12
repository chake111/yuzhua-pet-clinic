import assert from 'node:assert/strict'
import { launchBrowser } from '../../tools/lib/playwright-launch.mjs'
import { DEPT_ICONS } from '../src/utils/deptIcons.ts'

const address = process.argv[2]
assert.ok(address, '需要运行中的预览地址')
const { browser } = await launchBrowser()
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
await context.addInitScript(() => {
  for (const side of ['admin', 'client']) {
    localStorage.setItem('yuzhua_' + side + '_token', 'design-test')
    localStorage.setItem('yuzhua_' + side + '_user', JSON.stringify({ id: 1, role: sessionStorage.getItem('fixtureRole') || 'ADMIN', nickname: '测试' }))
  }
})
const page = await context.newPage()
page.setDefaultTimeout(5_000)
const doctor = { id: 1, name: '陈医生', status: 1, consultationFee: 60, departmentName: '内科' }
const slots = [0, 3].map((remainNum, i) => ({
  id: i + 10, workDate: '2099-10-' + (21 + i), startTime: '09:00:00', endTime: '12:00:00', period: 1, status: 1, remainNum
}))
const departments = DEPT_ICONS.map((icon, i) => ({ id: i + 1, name: icon.label, icon: icon.key }))
const review = { id: 1, rating: 4, attitudeScore: 5, effectScore: 3, status: 1, appointmentId: 9,
  petName: '奶糖', orderNo: 'ORDER-2026', appointmentDate: '2026-10-12', content: '已收到' }
let failPets = true
let closed = false
let role = 'ADMIN'
let emptyAppointments = false
let saveFails = true
const appointment = { id: 9, doctorId: 1, petName: '奶糖', userName: '宠主甲', orderNo: 'ORDER-2026',
  appointmentDate: '2099-10-22', startTime: '10:30', endTime: '11:00', status: 1, payStatus: 1, symptom: '很长的症状'.repeat(30) }
const history = [{ id: 1, sessionId: 1, senderRole: 'DOCTOR', senderName: '陈医生',
  msgType: 'TEXT', content: '测试消息', createTime: '2026-12-11T10:00:00+08:00' }]
let messages = 0
const firstChat = Promise.withResolvers()
await page.routeWebSocket('**/ws/**', socket => {
  socket.onMessage(raw => {
    const frame = JSON.parse(String(raw))
    if (frame.type === 'AUTH') {
      socket.send(JSON.stringify({ type: 'READY', name: '测试' }))
      if (frame.sessionId) socket.send(JSON.stringify({ type: 'HISTORY', sessionId: frame.sessionId, messages: history }))
    }
    if (frame.type === 'JOIN') socket.send(JSON.stringify({ type: 'HISTORY', sessionId: frame.sessionId, messages: history }))
    if (frame.type === 'CHAT') {
      messages++
      firstChat.resolve(frame)
      socket.send(JSON.stringify({ type: 'ACK', sessionId: 1, requestId: frame.requestId,
        message: { id: 80, sessionId: 1, content: frame.content, msgType: 'TEXT' } }))
    }
  })
})
await page.route('**/api/**', async route => {
  const p = new URL(route.request().url()).pathname
  let data = null
  let code = 200
  if (p.endsWith('/catalog/home')) data = { departments, doctors: [], notices: [] }
  else if (p.endsWith('/departments')) data = departments
  else if (p.endsWith('/doctors')) data = { records: [doctor], total: 1 }
  else if (p.endsWith('/doctors/1')) data = doctor
  else if (p.endsWith('/schedules')) data = slots
  else if (p.endsWith('/pet')) {
    if (failPets) code = 500
    else data = [{ id: 1, name: '奶糖', species: '猫' }, { id: 2, name: '芝麻', species: '犬' }]
  } else if (p.includes('/reviews') || p.endsWith('/review/page')) data = { records: [review], total: 1 }
  else if (p.endsWith('/sessions/1')) data = { id: 1, status: closed ? 2 : 1, petName: '奶糖', doctorName: doctor.name }
  else if (p.endsWith('/appointment/page')) {
    const records = emptyAppointments ? [] : [appointment, { ...appointment, id: 8, startTime: '09:00', status: 0 }]
    data = { records, total: records.length }
  } else if (p.endsWith('/appointment/9') && p.includes('/record/')) {
    if (route.request().method() === 'POST') {
      if (saveFails) code = 500
      else data = { id: 4, ...route.request().postDataJSON() }
    }
  } else if (p.endsWith('/appointment/9')) data = appointment
  else if (p.endsWith('/profile')) data = { id: 1, role, nickname: '测试' }
  else if (p.endsWith('/page') || p.endsWith('/sessions')) data = { records: [], total: 0 }
  else if (p.endsWith('/unread')) data = 0
  return route.fulfill({ json: { code, data, msg: code === 200 ? '' : '测试的临时错误' } })
})

try {
  await page.goto(address)
  const cards = page.locator('#home-departments a')
  await cards.first().waitFor()
  assert.equal(await cards.count(), 6)
  const expand = page.locator('[aria-controls="home-departments"]')
  await expand.click()
  assert.equal(await expand.getAttribute('aria-expanded'), 'true')
  assert.deepEqual(await cards.allTextContents().then(labels => labels.map(l => l.trim())), departments.map(d => d.name))
  assert.equal(await cards.locator('svg[aria-hidden="true"]').count(), 10)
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
  console.log('PASS home: six/all/six labelled department links')

  await page.goto(address + '/doctors')
  const filter = page.locator('.doctor-list .filter')
  await page.getByText('共 1 位医生').waitFor()
  for (const [width, columns] of [[279, 1], [390, 2], [700, 2]]) {
    await page.setViewportSize({ width, height: 844 })
    assert.equal(await filter.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), columns)
    assert.ok(await filter.evaluate(el => [...el.children].every(child => child.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1)))
  }
  assert.equal(await page.locator('.doctor-list .result').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 2)
  await page.getByText('评分', { exact: true }).first().click()
  await page.waitForURL(url => url.searchParams.get('sort') === 'rating')
  assert.ok(await page.getByRole('radio', { name: '评分' }).isChecked())
  await page.setViewportSize({ width: 390, height: 844 })
  console.log('PASS doctor list: responsive grid and selected sort reach URL')

  await page.goto(address + '/doctor/1')
  const dateButtons = page.locator('.date-strip button')
  await dateButtons.first().waitFor()
  assert.equal(await dateButtons.nth(1).getAttribute('aria-pressed'), 'true')
  const book = page.getByRole('link', { name: '立即挂号' })
  assert.match(await book.getAttribute('href'), /scheduleId=11/)
  await dateButtons.first().click()
  assert.doesNotMatch(await book.getAttribute('href'), /scheduleId=/)
  await page.locator('.slot:disabled').first().waitFor()
  assert.ok((await page.locator('.cta-bar').innerText()).includes('到院问诊费'))
  assert.ok(await page.locator('.date-strip').evaluate(el => getComputedStyle(el).scrollSnapType.startsWith('x')))
  const order = await page.getByRole('heading').allTextContents()
  assert.ok(order.indexOf('近期号源') >= 0 && order.indexOf('近期号源') < order.indexOf('医生简介'), order.join(' / '))
  for (const [width, display] of [[320, 'flex'], [195, 'grid']]) {
    await page.setViewportSize({ width, height: 844 })
    const bar = page.locator('.doctor-detail .cta-bar')
    assert.equal(await bar.evaluate(el => getComputedStyle(el).display), display)
    assert.ok(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  }
  await page.setViewportSize({ width: 390, height: 844 })
  console.log('PASS doctor: next available day, unavailable day, fee and booking link')

  await page.goto(address + '/book/1')
  await page.locator('.block-fail').waitFor()
  assert.equal(await page.locator('.booking-page .who').isVisible(), true)
  assert.equal(await page.locator('.date-strip button').count(), 2)
  await page.getByRole('button', { name: '提交挂号' }).click()
  await page.locator('#booking-slot-error').waitFor()
  assert.ok(await page.locator('section.invalid').first().evaluate(el => el.contains(document.activeElement)))
  assert.ok(await page.locator('#booking-slot-error').evaluate(el => getComputedStyle(el).position === 'static'))
  failPets = false
  await page.locator('.block-fail button').click()
  const pets = page.getByRole('radio')
  await pets.first().waitFor({ state: 'attached' })
  await pets.first().focus()
  await page.keyboard.press('ArrowDown')
  assert.equal(await pets.nth(1).isChecked(), true)
  assert.equal(await pets.nth(1).evaluate(el => el === document.activeElement), true)
  await page.locator('.date-strip button').nth(1).click()
  await page.locator('.slot:enabled').first().click()
  assert.ok((await page.locator('.selection').innerText()).includes('芝麻'))
  slots[1].remainNum = 0
  await page.reload()
  await page.getByRole('button', { name: '提交挂号' }).waitFor()
  assert.equal(await page.getByRole('button', { name: '提交挂号' }).isDisabled(), true)
  assert.ok((await page.locator('.selection').innerText()).includes('约满'))
  console.log('PASS booking: independent pets retry and native keyboard choice')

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

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(address + '/admin/reviews')
  const dims = page.locator('.score')
  await dims.first().waitFor()
  for (const [i, label] of ['综合评分','服务态度','诊疗效果'].entries()) {
    const score = dims.nth(i)
    assert.ok((await score.innerText()).includes(label))
    assert.match(await score.innerText(), /[345]/)
    assert.equal(await score.locator('[aria-hidden="true"]').count(), 1)
  }
  assert.equal(await page.locator('.rev .chip').filter({ hasText: '显示中' }).count(), 0)
  assert.ok((await page.locator('.rev .visit').innerText()).includes('奶糖'))
  assert.ok((await page.locator('.rev .visit').innerText()).includes('2026-10-12'))
  assert.match(await page.locator('.rev .order').getAttribute('href'), /appointment\/9/)
  assert.ok((await page.locator('.rev .order').innerText()).includes(review.orderNo))
  console.log('PASS reviews: three labelled dimensions and decorative bars')

  role = 'DOCTOR'
  await page.evaluate(() => sessionStorage.setItem('fixtureRole', 'DOCTOR'))
  await page.goto(address + '/admin/appointments')
  const rows = page.locator('.appt-row')
  await rows.first().waitFor()
  assert.ok(/day=|start=/.test(page.url()))
  assert.equal(await rows.count(), 2)
  assert.ok((await rows.first().innerText()).includes('09:00'))
  assert.ok((await rows.last().innerText()).includes(appointment.symptom))
  assert.equal(await rows.last().getByText('已支付', { exact: true }).count(), 0)
  assert.ok((await rows.last().innerText()).includes('单号'))
  assert.ok(await rows.last().locator('.sym').evaluate(el => getComputedStyle(el).whiteSpace !== 'nowrap'
    && el.scrollHeight <= el.clientHeight + 1))
  assert.ok(await rows.last().getByRole('link', { name: '继续接诊' }).isVisible())
  const status = rows.last().locator('.chip').first()
  assert.ok((await status.innerText()).trim())
  assert.equal(await status.locator('.dot').getAttribute('aria-hidden'), 'true')
  emptyAppointments = true
  await page.reload()
  await page.getByRole('button', { name: '查看未来 7 天' }).click()
  await page.waitForURL(url => url.searchParams.has('start') && url.searchParams.has('end'))
  console.log('PASS appointments: dated doctor list, sorted actions, empty week navigation')

  await page.goto(address + '/admin/workbench/9')
  const diagnosis = page.locator('section[aria-labelledby="diagnosis-title"] textarea')
  await diagnosis.fill('回归检查')
  await page.getByRole('button', { name: '结束就诊', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '保存并结束' }).waitFor()
  assert.ok(await dialog.getByRole('button', { name: '放弃修改并结束' }).isVisible())
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  const failure = page.waitForResponse(res => res.url().endsWith('/record/appointment/9') && res.request().method() === 'POST')
  await page.getByRole('button', { name: '保存病历' }).click()
  assert.equal((await (await failure).json()).code, 500)
  assert.equal(await diagnosis.inputValue(), '回归检查')
  saveFails = false
  await page.getByRole('button', { name: '保存病历' }).click()
  await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(el => el.textContent.includes('保存病历') && el.disabled))
  console.log('PASS workbench: save/discard choice, failed save preserves diagnosis, successful retry')
} finally {
  await browser.close()
}
