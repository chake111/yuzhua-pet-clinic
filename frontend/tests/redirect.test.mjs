import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveSafeRedirect } from '../src/utils/redirect.ts'

test('拦截非字符串、外链、协议相对路径、反斜杠与控制字符', () => {
  const invalid = [
    null,
    undefined,
    123,
    '',
    '   ',
    'doctors',
    'https://evil.com/doctors',
    'http://evil.com',
    '//evil.com/path',
    '///evil.com',
    'javascript:alert(1)',
    'data:text/html,hi',
    '/\\evil.com',
    '/doctors\\evil',
    '/doctors\nSet-Cookie:a=1',
    '/doctors\r\n/evil',
    '/doctors\t/evil',
    '/doctors\0/evil',
    'https://yuzhua.invalid/doctors'
  ]
  for (const raw of invalid) {
    assert.equal(resolveSafeRedirect(raw, 'client', '/'), '/')
    assert.equal(resolveSafeRedirect(raw, 'admin', '/admin/dashboard'), '/admin/dashboard')
  }
})

test('拦截登录页自循环及变体路径', () => {
  const loops = [
    '/login',
    '/login/',
    '/login?redirect=%2Fmy-orders',
    '/login#top',
    '/admin/login',
    '/admin/login/',
    '/admin/login?redirect=%2Fadmin%2Fusers',
    '/admin/./login',
    '/foo/../login'
  ]
  for (const raw of loops) {
    assert.equal(resolveSafeRedirect(raw, 'client', '/'), '/')
    assert.equal(resolveSafeRedirect(raw, 'admin', '/admin/appointments'), '/admin/appointments')
  }
})

test('隔离客户端与管理后台路径前缀并保留合法查询与锚点', () => {
  assert.equal(resolveSafeRedirect('/appointments?tab=all#list', 'client', '/'), '/appointments?tab=all#list')
  assert.equal(resolveSafeRedirect('  /doctors/1?from=home  ', 'client', '/'), '/doctors/1?from=home')
  assert.equal(resolveSafeRedirect('/admin-guide', 'client', '/'), '/admin-guide')

  assert.equal(resolveSafeRedirect('/admin', 'client', '/'), '/')
  assert.equal(resolveSafeRedirect('/admin/', 'client', '/'), '/')
  assert.equal(resolveSafeRedirect('/admin/dashboard', 'client', '/'), '/')
  assert.equal(resolveSafeRedirect('/admin?tab=1', 'client', '/'), '/')
  assert.equal(resolveSafeRedirect('/admin#top', 'client', '/'), '/')

  assert.equal(resolveSafeRedirect('/admin', 'admin', '/admin/dashboard'), '/admin')
  assert.equal(
    resolveSafeRedirect('/admin/appointments?page=2#group', 'admin', '/admin/appointments'),
    '/admin/appointments?page=2#group'
  )
  assert.equal(resolveSafeRedirect('/', 'admin', '/admin/dashboard'), '/admin/dashboard')
  assert.equal(resolveSafeRedirect('/doctors', 'admin', '/admin/appointments'), '/admin/appointments')
  assert.equal(resolveSafeRedirect('/admin-guide', 'admin', '/admin/dashboard'), '/admin/dashboard')
})
