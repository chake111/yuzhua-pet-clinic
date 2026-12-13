import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { createToast, toast } from '../src/utils/toast.ts'

function fixture(t) {
  const messages = []
  globalThis.document = { body: {} }
  t.after(() => { delete globalThis.document })
  const render = t.mock.fn(async item => {
    const close = t.mock.fn()
    messages.push({ item, close })
    return { close }
  })
  return { messages, toast: createToast(render) }
}

test('无 DOM 或空消息时安全返回 undefined', t => {
  assert.equal(toast('无 DOM 提示'), undefined)
  const view = fixture(t)
  assert.equal(view.toast('    '), undefined)
  assert.equal(view.toast({}), undefined)
  assert.equal(view.messages.length, 0)
})

test('同类型同文案合并，超出三条关闭最早的一条，保留提示语义', async t => {
  const { messages, toast } = fixture(t)
  const error = toast.error('提交失败')
  toast.warning('注意库存')
  const info = toast.info('已更新')
  assert.equal(toast.info('已更新'), info)
  assert.deepEqual(messages.map(m => m.item.role), ['alert', 'alert', 'status'])
  toast.success('已更新')
  await Promise.resolve()
  assert.equal(messages[0].close.mock.callCount(), 1)
  error.close()
  assert.equal(messages[0].close.mock.callCount(), 1)
  toast({ type: 'invalid', message: '默认类型', duration: 0 })
  assert.equal(messages[4].item.type, 'info')
  assert.equal(messages[1].close.mock.callCount(), 1)
  for (const { item } of messages) item.close()
})

test('显示后计时，暂停、恢复和手动关闭不会重复移除', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { messages, toast } = fixture(t)
  const error = toast.error('失败')
  const info = toast.info('提示')
  const permanent = toast({ message: '常驻', duration: 0 })
  await Promise.resolve()
  t.mock.timers.tick(2999)
  assert.equal(messages[1].close.mock.callCount(), 0)
  info.pause()
  t.mock.timers.tick(1501)
  assert.equal(messages[0].close.mock.callCount(), 1)
  assert.equal(messages[1].close.mock.callCount(), 0)
  info.resume()
  t.mock.timers.tick(3000)
  assert.equal(messages[1].close.mock.callCount(), 1)
  assert.equal(messages[2].close.mock.callCount(), 0)
  permanent.close()
  error.close()
  assert.equal(messages[0].close.mock.callCount(), 1)
  assert.equal(messages[2].close.mock.callCount(), 1)
})

// Node 不加载样式和弹层。保留 Vue 的 VNode 以及生产代码的延迟导入。
function stubDialogs(t) {
  const modules = {
    'element-plus': 'export const ElButton = {}, ElMessage = options => options',
    './messageBox.ts': 'export const ElMessageBox = {}'
  }
  const moduleUrl = source => 'data:text/javascript,' + encodeURIComponent(source)
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (!context.parentURL?.includes('/src/utils/')) return next(name, context)
      const source = name.endsWith('/style/css') ? '' : modules[name]
      if (source === undefined) return next(name, context)
      return { shortCircuit: true, url: moduleUrl(source) }
    }
  })
  t.after(() => hooks.deregister())
  return moduleUrl(modules['./messageBox.ts'])
}

test('消息渲染避开断网条，支持键盘暂停和关闭', async t => {
  stubDialogs(t)
  const { showMessage } = await import('../src/utils/showMessage.ts')
  const { toast } = fixture(t)
  const entry = toast.warning('号源已变动')
  globalThis.document.querySelector = selector => selector === '.pc-offline-bar' ? {} : null
  const options = showMessage(entry)
  assert.equal(options.offset, 48)
  assert.equal(options.role, 'alert')
  assert.equal(options.type, 'warning')
  assert.equal(options.duration, 0)
  assert.equal(options.onFocusin, entry.pause)
  assert.equal(options.onFocusout, entry.resume)
  assert.equal(options.onMouseenter, entry.pause)
  assert.equal(options.onMouseleave, entry.resume)
  const [message, button] = options.message().children
  assert.equal(message, '号源已变动')
  assert.equal(button.props['aria-label'], '关闭提示')
  assert.equal(button.props.onClick, entry.close)
  assert.equal(options.onClose, entry.close)
  globalThis.document.querySelector = () => null
  assert.equal(showMessage(entry).offset, 20)
  button.props.onClick()
})

test('确认、取消和关闭弹窗分别返回三种结果，异常继续上抛', async t => {
  const dialog = stubDialogs(t)
  const { confirmation } = await import('../src/utils/confirmation.ts')
  const { ElMessageBox } = await import(dialog)
  const ask = () => confirmation.ask('保存当前草稿？', '离开页面', '保存', '放弃')
  ElMessageBox.confirm = t.mock.fn(async () => {})
  assert.equal(await ask(), true)
  assert.deepEqual(ElMessageBox.confirm.mock.calls[0].arguments, ['保存当前草稿？', '离开页面', {
    confirmButtonText: '保存', cancelButtonText: '放弃', distinguishCancelAndClose: true, closeOnClickModal: false
  }])
  for (const [action, expected] of [['cancel', false], ['close', undefined]]) {
    ElMessageBox.confirm = () => Promise.reject(action)
    assert.equal(await ask(), expected)
  }
  ElMessageBox.confirm = () => Promise.reject(new Error('加载弹窗失败'))
  await assert.rejects(ask, /加载弹窗失败/)
})
