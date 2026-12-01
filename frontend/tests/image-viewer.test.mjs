import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import {
  closeImageViewer,
  closeImageViewerFor,
  imageViewer,
  onViewerSwitch,
  openImageViewer
} from '../src/utils/imageViewer.ts'

const originalDocumentDesc = Object.getOwnPropertyDescriptor(globalThis, 'document')
const originalHtmlElementDesc = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement')

function restoreGlobal(name, desc) {
  if (desc) {
    Object.defineProperty(globalThis, name, desc)
  } else {
    delete globalThis[name]
  }
}

class FakeHTMLElement {
  constructor(connected = true) {
    this.isConnected = connected
    this.focusCalls = []
  }
  focus(options) {
    this.focusCalls.push(options)
  }
}

beforeEach(() => {
  closeImageViewer()
  restoreGlobal('document', originalDocumentDesc)
  restoreGlobal('HTMLElement', originalHtmlElementDesc)
})

after(() => {
  closeImageViewer()
  restoreGlobal('document', originalDocumentDesc)
  restoreGlobal('HTMLElement', originalHtmlElementDesc)
})

test('打开记录 activeElement 并在关闭后归还焦点且清空引用', () => {
  globalThis.HTMLElement = FakeHTMLElement
  const trigger = new FakeHTMLElement(true)
  globalThis.document = { activeElement: trigger }

  openImageViewer(['/a.png', '/b.png'], 5, {
    captions: ['图一', '图二'],
    title: '病历附件',
    owner: 'record-1'
  })

  assert.equal(imageViewer.open, true)
  assert.deepEqual(imageViewer.urls, ['/a.png', '/b.png'])
  assert.deepEqual(imageViewer.captions, ['图一', '图二'])
  assert.equal(imageViewer.title, '病历附件')
  assert.equal(imageViewer.owner, 'record-1')
  assert.equal(imageViewer.index, 1)

  onViewerSwitch(0)
  assert.equal(imageViewer.index, 0)

  closeImageViewer()
  assert.equal(imageViewer.open, false)
  assert.deepEqual(imageViewer.urls, [])
  assert.deepEqual(trigger.focusCalls, [{ preventScroll: true }])

  closeImageViewer()
  assert.equal(trigger.focusCalls.length, 1)
})

test('触发元素已脱离 DOM 时关闭灯箱不抛错且不调用 focus', () => {
  globalThis.HTMLElement = FakeHTMLElement
  const trigger = new FakeHTMLElement(true)
  globalThis.document = { activeElement: trigger }

  openImageViewer('/only.png', -2, { captions: ['a', 'b'], owner: 'panel-a' })
  assert.deepEqual(imageViewer.captions, [''])
  assert.equal(imageViewer.index, 0)

  closeImageViewerFor('other-owner')
  assert.equal(imageViewer.open, true)

  trigger.isConnected = false
  closeImageViewerFor('panel-a')
  assert.equal(imageViewer.open, false)
  assert.equal(trigger.focusCalls.length, 0)
})

test('无 DOM 环境与空列表兜底安全执行', () => {
  delete globalThis.document
  delete globalThis.HTMLElement

  openImageViewer('  ,  ')
  assert.equal(imageViewer.open, false)

  openImageViewer('/a.png,/b.png')
  assert.equal(imageViewer.open, true)
  assert.deepEqual(imageViewer.urls, ['/a.png', '/b.png'])

  closeImageViewer()
  assert.equal(imageViewer.open, false)
})
