import assert from 'node:assert/strict'
import { launchBrowser } from '../../tools/lib/playwright-launch.mjs'

const base = process.argv[2]
assert.ok(base?.startsWith('http://127.0.0.1:'), '请使用本机预览服务')
const { browser } = await launchBrowser({ headless: true })
const current = { latitude: 31.124568, longitude: 121.221574 }
const clinics = [
  { id: 1, name: '南院', area: '南区', address: '演示路 1 号', latitude: 30, longitude: 121, status: 1 },
  { id: 2, name: '北院', area: '北区', address: '测试路 1 号', latitude: 31.1245, longitude: 121.2215, status: 1 },
  { id: 3, name: '停诊院区', area: '东区', address: '停诊路', status: 0, ...current }
]
const doctor = { id: 2, name: '测试医生', status: 1, clinicId: 2, rating: 4.8, departmentName: '内科' }
const desk = { id: 42, name: '测试前台', clinicId: 1, role: 'ADMIN' }
const lists = []
const api = []
const errors = []

async function uploadRecordImages(page) {
  const gif = Buffer.from('R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=', 'base64')
  const uploads = []
  const confirmed = []
  const held = []
  const pair = Promise.withResolvers()
  let counter = 0
  await page.route('**/api/common/upload/presign', route => {
    const id = String(++counter).padStart(32, '0')
    const request = route.request()
    uploads.push([request.postDataJSON().purpose, request.headers().authorization])
    return route.fulfill({ json: { code: 200, data: { id, url: '/storage/tmp/2/' + id + '?local' } } })
  })
  await page.route('**/storage/tmp/**', route => {
    const id = Number(new URL(route.request().url()).pathname.split('/').at(-1))
    const reply = () => route.fulfill({ status: id === 1 ? 503 : 200, headers: { etag: '"v' + id + '"' } })
    if (id > 2) return reply()
    held.push(reply)
    if (held.length === 2) pair.resolve()
  })
  await page.route('**/api/common/upload/confirm', route => {
    const id = route.request().postDataJSON().id
    const url = '/api/common/files/' + id + '/access'
    confirmed.push(url)
    return route.fulfill({ json: { code: 200, data: { url } } })
  })
  await page.route('**/api/common/files/*/access', route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-2)
    return route.fulfill({ json: { code: 200, data: { url: '/storage/protected/2/' + id + '?local' } } })
  })
  await page.route('**/storage/protected/**', route => route.fulfill({ contentType: 'image/gif', body: gif }))
  await page.locator('.img-up input[type=file]').setInputFiles([1, 2, 3].map(n => ({
    name: n + '.gif', mimeType: 'image/gif', buffer: gif
  })))
  const timer = setTimeout(() => pair.reject(new Error('未收到两张并行上传的图片')), 12_000)
  try { await pair.promise } finally { clearTimeout(timer) }
  assert.equal(await page.locator('.thumb[data-state=upload]').count(), 2)
  assert.equal(await page.locator('.thumb[data-state=queued]').count(), 1)
  assert.equal(held.length, 2)
  await Promise.all(held.map(reply => reply()))
  await page.locator('.thumb[data-state=done]').nth(1).waitFor()
  assert.equal(await page.getByRole('button', { name: '保存病历', exact: true }).isDisabled(), true)
  await page.locator('.img-up .retry:not(.is-loading)').click()
  await page.locator('.thumb[data-state=done]').nth(2).waitFor()
  assert.deepEqual(uploads, Array.from({ length: 4 }, () => ['RECORD', 'Bearer doctor-test']))
  assert.equal(new Set(confirmed).size, 3)
  return confirmed.sort()
}

async function verifyRecordRecovery() {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const account = { id: 77, name: '接诊医生', role: 'DOCTOR', doctorId: 2, clinicId: 2 }
  const visits = [301, 302].map((id, index) => ({
    id, status: 1, payStatus: 1, doctorId: 2, clinicId: 2, petId: id + 100,
    petName: index ? '示例宠物乙' : '示例宠物甲', petSpecies: '猫', queueNo: index + 1,
    startTime: '09:30:00', appointmentDate: '2099-12-02', period: 1, amount: 80
  }))
  const attempts = []
  const attachments = []
  const restored = []
  const saved = new Map()
  await context.addInitScript(user => {
    localStorage.setItem('yuzhua_admin_token', 'doctor-test')
    localStorage.setItem('yuzhua_admin_user', JSON.stringify(user))
  }, account)
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', dialog => dialog.accept())
  async function restore() {
    const box = page.getByRole('dialog', { name: '恢复草稿' })
    restored.push([new URL(page.url()).pathname, await box.innerText()])
    await box.getByRole('button', { name: '恢复', exact: true }).click()
    await box.waitFor({ state: 'hidden' })
  }
  await page.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const id = Number(path.split('/').at(-1))
    const response = {
      profile: account, unread: 0,
      sessions: { records: [], total: 0 }, clinical: { allergy: '模拟数据' },
      page: { total: visits.length, records: visits }
    }
    let data = response[path.split('/').at(-1)] ?? null
    if (path.includes('/admin/appointment/') && id) data = visits.find(v => v.id === id)
    if (path.includes('/admin/record/appointment/')) {
      if (request.method() === 'POST') {
        const attempt = request.postDataJSON()
        const first = !attempts.some(([previous]) => previous === id)
        attempts.push([id, attempt.diagnosis, attempt.chiefComplaint])
        attachments.push(attempt.images.split(',').filter(Boolean).sort())
        if (first) return route.fulfill({ json: { code: 500, msg: '模拟保存中断' } })
        saved.set(id, { ...attempt, id: id + 200 })
      }
      data = saved.get(id) ?? null
    }
    await route.fulfill({ json: { code: 200, data } })
  })
  const diagnosis = page.locator('section[aria-labelledby="diagnosis-title"] textarea')
  const complaint = page.locator('section[aria-labelledby="exam-title"] textarea').first()
  const save = page.getByRole('button', { name: '保存病历', exact: true })
  const path = id => '/admin/workbench/' + id
  let images
  for (const visit of visits) {
    await page.goto(base + path(visit.id))
    await page.locator('.patient-line b').filter({ hasText: visit.petName }).waitFor()
    assert.equal(await complaint.inputValue(), '')
    assert.equal(await diagnosis.inputValue(), '')
    await complaint.fill('主诉' + visit.id)
    await diagnosis.fill('诊断' + visit.id)
    assert.equal(await page.locator('.img-up .thumb').count(), 0)
    if (visit.id === 301) images = await uploadRecordImages(page)
    const failed = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/' + visit.id))
    await save.click()
    assert.equal((await (await failed).json()).code, 500)
    await page.getByText('有未保存修改', { exact: true }).waitFor()
    await page.reload()
    await restore()
    assert.equal(await diagnosis.inputValue(), '诊断' + visit.id)
    assert.equal(await complaint.inputValue(), '主诉' + visit.id)
    assert.equal(await page.locator('.img-up .thumb').count(), visit.id === 301 ? 3 : 0)
  }
  await page.goto(base + path(301))
  await restore()
  assert.equal(await diagnosis.inputValue(), '诊断301')
  await save.click()
  await page.locator('.save-state.saved').waitFor()
  await page.getByRole('button', { name: '今日队列' }).click()
  await page.locator('.queue-row').filter({ hasText: visits[1].petName }).click()
  await page.waitForURL(url => url.pathname === path(302))
  await page.locator('.patient-line b').filter({ hasText: visits[1].petName }).waitFor()
  await restore()
  assert.equal(await diagnosis.inputValue(), '诊断302')
  assert.equal(await complaint.inputValue(), '主诉302')
  await save.click()
  await page.locator('.save-state.saved').waitFor()
  await page.reload()
  await page.locator('.save-state.saved').waitFor()
  assert.equal(await diagnosis.inputValue(), '诊断302')
  assert.deepEqual(restored.map(([route]) => route), [301, 302, 301, 302].map(path))
  assert.ok(restored.every(([, msg]) => msg.includes('草稿')))
  assert.deepEqual(attempts, [301, 302, 301, 302].map(id => [id, '诊断' + id, '主诉' + id]))
  assert.deepEqual(attachments, [images, [], images, []])
  await context.close()
  console.log('双图并发、失败重试、病历刷新恢复、今日队列换患者隔离和成功清稿通过')
}

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  await context.addInitScript(() => {
    window.locationReads = 0
    Object.defineProperty(navigator, 'geolocation', { value: {
      getCurrentPosition(success, fail) {
        window.locationReads++
        window.located = success
        window.denied = fail
      }
    } })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    api.push([url.href, route.request().postData()])
    const suffix = url.pathname.split('/').at(-1)
    const response = {
      profile: desk, page: { records: [], total: 0 },
      9: { id: 9, handoverPending: true, checkedInAt: '2026-12-13T13:30:00', payStatus: 1, orderNo: 'IT-9', userPhone: '13900009001', clinicId: 1, status: 0,
        pet: { name: '测试宠物' }, symptom: '私有病情', images: '/api/uploads/private.gif' },
      clinics, services: [{ id: 8, name: '检测' }], departments: [],
      home: { doctors: [doctor], departments: [], notices: [] },
      doctors: { records: [doctor], total: 1 },
      2: doctor, reviews: { records: [], total: 0 },
      schedules: [{ id: 10, workDate: '2099-12-02', period: 1, startTime: '10:00:00',
        endTime: '11:00:00', status: 1, remainNum: 2 }]
    }
    if (suffix === 'doctors') lists.push(url.searchParams)
    await route.fulfill({ json: { code: 200, data: response[suffix] ?? null } })
  })

  await page.goto(base)
  await page.getByText(/正在定位/).waitFor()
  await page.evaluate(coords => window.located({ coords }), current)
  await page.getByText(/直线距离/).last().waitFor()
  await page.waitForFunction(() => document.querySelector('.doctor')?.textContent.includes('测试路'))
  assert.deepEqual(lists.at(-1).getAll('clinicOrder'), ['2', '1'])
  assert.equal(await page.getByText(/按当前位置推荐|所列院址/).count(), 0)
  await page.getByRole('link', { name: '查看全部 →' }).first().click()
  await page.waitForURL('**/doctors*')
  assert.equal(await page.evaluate(() => window.locationReads), 1)
  await page.getByRole('radio', { name: /挂号费/ }).check()
  await page.waitForURL(url => url.searchParams.get('sort') === 'fee_asc')
  await page.waitForFunction(() => document.querySelector('.doctor-list .result')?.getAttribute('aria-busy') === 'false')
  assert.equal(lists.at(-1).get('sort'), 'fee_asc')
  assert.equal(lists.at(-1).has('clinicOrder'), false)
  await page.getByRole('radio', { name: '综合' }).check()
  await page.waitForURL(url => !url.searchParams.has('sort'))
  await page.waitForFunction(() => document.querySelector('.doctor-list .result')?.getAttribute('aria-busy') === 'false')
  assert.deepEqual(lists.at(-1).getAll('clinicOrder'), ['2', '1'])
  const doctorsLocation = page.getByRole('region', { name: '就诊地点' })
  await doctorsLocation.getByRole('combobox').first().waitFor({ state: 'hidden' })
  await doctorsLocation.getByRole('button', { name: '全部院区' }).click()
  await doctorsLocation.getByRole('button', { name: '重新定位' }).click()
  await page.getByRole('combobox', { name: '优先区域' }).press('Enter')
  await page.getByRole('option', { name: '优先南区' }).click()
  await page.evaluate(coords => window.located({ coords }), current)
  await doctorsLocation.getByRole('button', { name: '南区' }).waitFor()
  await page.locator('.locations .el-select__selected-item').getByText('优先南区', { exact: true }).waitFor()
  assert.equal(await page.getByText('停诊院区').count(), 0)
  await page.getByRole('button', { name: '重新定位' }).click()
  await page.evaluate(() => window.denied({ code: 1 }))
  await page.getByText(/网站设置/).waitFor()
  const simulate = page.getByRole('button', { name: '模拟位置' })
  assert.equal(await simulate.count(), 0, '医院模式不展示模拟定位入口')

  await page.goto(base)
  const picker = page.getByRole('region', { name: '就诊地点' })
  const trigger = picker.getByRole('button', { name: '全部院区' })
  const clinic = picker.getByRole('combobox', { name: '到诊院区' })
  await trigger.waitFor()
  await page.evaluate(() => window.denied({ code: 1 }))
  await clinic.waitFor({ state: 'hidden' })
  await trigger.click()
  await picker.getByText('定位权限已关闭').waitFor()
  await picker.getByRole('button', { name: '重新定位' }).click()
  await picker.getByRole('combobox', { name: '优先区域' }).press('Enter')
  await page.getByRole('option', { name: '优先北区' }).click()
  await picker.locator('.el-select').filter({ has: page.getByRole('combobox', { name: '到诊院区' }) }).click()
  await page.getByRole('option', { name: '北院' }).waitFor()
  assert.deepEqual(await page.getByRole('option').allTextContents(), ['全部院区', '北院'])
  await page.getByRole('option', { name: '北院' }).click()
  await page.evaluate(coords => window.located({ coords }), current)
  await picker.getByRole('button', { name: '完成' }).click()
  await clinic.waitFor({ state: 'hidden' })
  await picker.getByRole('button', { name: '北院' }).click()
  await clinic.waitFor()
  await picker.locator('.el-select__selected-item').getByText('北院', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await clinic.waitFor({ state: 'hidden' })
  assert.ok(await picker.getByRole('button', { name: '北院' }).evaluate(el => el === document.activeElement))
  await page.getByRole('searchbox', { name: '搜索医生' }).fill('内科')
  await page.getByRole('button', { name: '搜索', exact: true }).click()
  await page.waitForURL('**/doctors*')
  await page.getByRole('link', { name: doctor.name }).waitFor()
  assert.equal(lists.at(-1).get('clinicId'), '2')
  await picker.getByRole('button', { name: '北院' }).waitFor()
  await clinic.waitFor({ state: 'hidden' })
  assert.equal(lists.at(-1).get('keyword'), '内科')
  assert.equal(await page.evaluate(() => window.locationReads), 2)

  await page.goto(base + '/doctors?serviceMode=ONLINE')
  await page.getByRole('heading', { name: /全院医生/ }).waitFor()
  await page.getByRole('link', { name: doctor.name }).click()
  await page.getByText('图文问诊 免费').waitFor()
  assert.equal(await page.evaluate(() => window.locationReads), 0)
  assert.equal(lists.at(-1).has('clinicOrder'), false)
  assert.equal(lists.at(-1).get('serviceMode'), 'ONLINE')
  assert.equal(await page.getByText('立即挂号').count(), 0)

  await page.goto(base + '/doctors?referralId=6&petId=7&serviceItemId=8')
  await page.getByRole('link', { name: doctor.name }).click()
  const map = await page.getByRole('link', { name: '查看地图' }).getAttribute('href')
  assert.equal(new URL(map).searchParams.get('name'), '北院（请勿前往）')
  assert.equal(new URL(map).searchParams.get('position'), '121.2215,31.1245')
  const booking = await page.getByRole('link', { name: '立即挂号' }).getAttribute('href')
  const params = new URL(booking, base).searchParams
  assert.deepEqual([params.get('referralId'), params.get('petId'), params.get('serviceItemId')], ['6', '7', '8'])
  const persisted = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]))
  for (const value of Object.values(current)) assert.equal((JSON.stringify(api) + persisted).includes(String(value)), false)
  await page.addInitScript(user => {
    localStorage.setItem('yuzhua_admin_token', 'test')
    localStorage.setItem('yuzhua_admin_user', JSON.stringify(user))
  }, desk)
  await page.goto(base + '/admin/appointment/9')
  await page.getByText('13900009001').waitFor()
  await page.getByText(/本场已停诊/).waitFor()
  assert.equal(await page.getByRole('button', { name: /到院报到|开始接诊|取消预约单/ }).count(), 0)
  assert.equal(await page.getByText(/私有病情|病历管理|问诊记录/).count(), 0)
  for (const path of ['/admin/records', '/admin/consult-records']) {
    const appointments = page.waitForResponse('**/api/admin/appointment/page?*')
    await page.goto(base + path)
    await page.waitForURL('**/admin/appointments')
    assert.equal((await appointments).status(), 200)
    await page.waitForLoadState('networkidle')
  }
  assert.equal(api.some(([url]) => /\/api\/admin\/(record|consult)|private\.gif/.test(url)), false)
  await context.close()
  await verifyRecordRecovery()
  assert.deepEqual(errors, [])
  console.log('附近推荐、定位异常、手选竞态、全院问诊、转诊上下文、坐标隐私和前台权限通过')
} finally {
  await browser.close()
}
