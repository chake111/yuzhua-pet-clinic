import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { toast } from '../src/utils/toast.ts'

const originalDocumentDesc = Object.getOwnPropertyDescriptor(globalThis, 'document')
const originalSetTimeoutDesc = Object.getOwnPropertyDescriptor(globalThis, 'setTimeout')
const originalClearTimeoutDesc = Object.getOwnPropertyDescriptor(globalThis, 'clearTimeout')

function restoreGlobal(name, desc) {
  if (desc) {
    Object.defineProperty(globalThis, name, desc)
  } else {
    delete globalThis[name]
  }
}

function createMockDocument() {
  const created = []
  const bodyChildren = []

  const makeEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      children: [],
      attrs: {},
      style: {},
      isConnected: true,
      parentNode: null,
      _text: '',
      setAttribute(k, v) { this.attrs[k] = String(v) },
      getAttribute(k) { return this.attrs[k] ?? null },
      appendChild(child) {
        child.parentNode = this
        child.isConnected = true
        this.children.push(child)
        return child
      },
      remove() {
        this.isConnected = false
        if (this.parentNode && Array.isArray(this.parentNode.children)) {
          const idx = this.parentNode.children.indexOf(this)
          if (idx >= 0) this.parentNode.children.splice(idx, 1)
        }
        const bIdx = bodyChildren.indexOf(this)
        if (bIdx >= 0) bodyChildren.splice(bIdx, 1)
      },
      set textContent(v) { this._text = v },
      get textContent() { return this._text }
    }
    return el
  }

  const doc = {
    body: {
      children: bodyChildren,
      appendChild(child) {
        child.parentNode = doc.body
        child.isConnected = true
        bodyChildren.push(child)
        return child
      }
    },
    createElement(tag) {
      const el = makeEl(tag)
      created.push(el)
      return el
    },
    created,
    bodyChildren
  }
  return doc
}

let timerSeq = 0
let scheduledTimers = []
let clearedTimers = []

beforeEach(() => {
  timerSeq = 0
  scheduledTimers = []
  clearedTimers = []
  globalThis.setTimeout = (fn, ms) => {
    const id = ++timerSeq
    scheduledTimers.push({ id, fn, ms })
    return id
  }
  globalThis.clearTimeout = (id) => {
    clearedTimers.push(id)
  }
})

after(() => {
  restoreGlobal('document', originalDocumentDesc)
  restoreGlobal('setTimeout', originalSetTimeoutDesc)
  restoreGlobal('clearTimeout', originalClearTimeoutDesc)
})

test('无 DOM 或空消息时安全返回 undefined', () => {
  delete globalThis.document
  assert.equal(toast('无 DOM 提示'), undefined)

  globalThis.document = createMockDocument()
  assert.equal(toast('   '), undefined)
  assert.equal(toast({ message: '' }), undefined)
})

test('懒建 .pc-toast-host 容器并在 document 切换或脱树时重建', () => {
  const doc1 = createMockDocument()
  globalThis.document = doc1

  const h1 = toast.info('第一条')
  const h2 = toast.success('第二条')
  assert.equal(doc1.bodyChildren.length, 1)
  const host1 = doc1.bodyChildren[0]
  assert.equal(host1.className, 'pc-toast-host')
  assert.equal(host1.children.length, 2)

  host1.isConnected = false
  const h3 = toast.info('重连后')
  assert.equal(doc1.bodyChildren.length, 2)
  const host1b = doc1.bodyChildren[1]
  assert.notEqual(host1b, host1)
  assert.equal(host1b.children.length, 1)

  const doc2 = createMockDocument()
  globalThis.document = doc2
  const h4 = toast.error('新文档')
  assert.equal(doc2.bodyChildren.length, 1)
  const host2 = doc2.bodyChildren[0]
  assert.notEqual(host2, host1b)
  assert.equal(host2.className, 'pc-toast-host')
  assert.equal(host2.children.length, 1)

  h1?.close()
  h2?.close()
  h3?.close()
  h4?.close()
})

test('按消息类型设置 role="alert" 与 role="status" 且手动 close 清理定时器', () => {
  const doc = createMockDocument()
  globalThis.document = doc

  const errHandle = toast.error('提交失败')
  const warnHandle = toast.warning('注意库存')
  const infoHandle = toast.info('已更新')
  const host = doc.bodyChildren[0]
  assert.equal(host.children[0].getAttribute('role'), 'alert')
  assert.equal(host.children[1].getAttribute('role'), 'alert')
  assert.equal(host.children[2].getAttribute('role'), 'status')
  assert.equal(scheduledTimers[0].ms, 4500)
  assert.equal(toast.info('已更新'), infoHandle)
  assert.equal(host.children.length, 3)
  const okHandle = toast.success('保存成功')
  const fallbackHandle = toast({ message: '默认类型', type: 'invalid', duration: 0 })

  assert.equal(host.children.length, 3)
  assert.equal(host.getAttribute('aria-live'), 'polite')
  assert.equal(host.children[2].className, 'el-message el-message--info is-center')
  assert.equal(host.children[1].getAttribute('role'), 'status')
  assert.equal(scheduledTimers.length, 5)
  errHandle?.close()
  assert.ok(clearedTimers.includes(scheduledTimers[0].id))
  scheduledTimers[4].fn()
  assert.equal(host.children.length, 2)

  warnHandle?.close()
  infoHandle?.close()
  okHandle?.close()
  fallbackHandle?.close()
})
