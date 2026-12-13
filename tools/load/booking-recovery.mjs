import assert from 'node:assert/strict'
import { launchBrowser } from '../lib/playwright-launch.mjs'

const { browser } = await launchBrowser({ headless: true })
const page = await browser.newPage()
const web = 'http://127.0.0.1:15473'
page.setDefaultTimeout(35000)
page.on('dialog', dialog => dialog.accept())
page.on('pageerror', e => console.error('页面异常', e.message))
const symptoms = page.getByLabel('症状描述', { exact: true })
const pick = id => page.locator('label.pet:has(input[value="' + id + '"])').click()
async function checkPetSwitch(path, text) {
  await page.goto(web + path)
  await pick(3)
  assert.equal(await symptoms.inputValue(), '')
  await symptoms.fill(text)
  await page.locator('.el-checkbox').first().click()
  assert.equal(await page.locator('input[type=checkbox]').first().isChecked(), true)
  await pick(4)
  assert.equal(await symptoms.inputValue(), '')
  assert.equal(await page.locator('input[type=checkbox]').first().isChecked(), false)
  await symptoms.fill('另一只宠物的症状')
  await pick(3)
  await page.getByRole('dialog', { name: '恢复草稿' }).getByRole('button', { name: '恢复', exact: true }).click()
  assert.equal(await symptoms.inputValue(), text)
  assert.equal(await page.locator('input[type=checkbox]').first().isChecked(), false)
}
try {
  const login = await page.request.post(web + '/api/client/auth/login', { data: { username: 'lisi', password: '123456' } })
  const account = (await login.json()).data
  assert.ok(account.token)
  await page.addInitScript(owner => {
    localStorage.setItem('yuzhua_client_token', owner.token)
    localStorage.setItem('yuzhua_client_user', JSON.stringify(owner))
  }, account)
  await checkPetSwitch('/consult/new/1', '问诊草稿')
  await checkPetSwitch('/book/1', '预约草稿')
  console.log('问诊、挂号切换宠物、恢复草稿和清空授权通过。')
  let requests = 0
  let expected = ''
  await page.route('**/api/client/appointment', async route => {
    requests++
    expected = route.request().headers()['idempotency-key']
    assert.ok(expected)
    const response = await route.fetch()
    const data = await response.json()
    assert.equal(data.code, 200, data.msg)
    await route.abort('failed')
  })
  const keys = []
  page.on('request', request => {
    if (request.url().endsWith('/client/appointment/resolve')) keys.push(request.headers()['idempotency-key'])
  })
  await page.locator('button.slot:enabled').first().click()
  await page.getByRole('button', { name: '提交挂号' }).click()
  await page.getByText('已找到上次预约').waitFor()
  await page.goto(web + '/book/2')
  await page.getByText('已找到上次预约').waitFor()
  await page.reload()
  await page.getByText('已找到上次预约').waitFor()
  assert.equal(requests, 1)
  assert.deepEqual(keys, [expected, expected, expected])
  await page.getByText('继续付款').waitFor()
  await page.getByText('取消原单').click()
  await page.getByRole('dialog', { name: '取消原单' }).getByRole('button', { name: '确定' }).click()
  await page.getByText('已找到上次预约').waitFor({ state: 'hidden' })
  console.log('真实写单后丢弃响应、切医生、刷新、同键恢复及取消原单通过。')
} finally {
  await browser.close()
}
