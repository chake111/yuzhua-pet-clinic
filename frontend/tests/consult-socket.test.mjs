import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isServerFrame } from '../src/utils/consultSocket.ts'

test('isServerFrame 精准识别 11 种合法 WS 服务端帧并拒绝残缺或未知帧', () => {
  assert.equal(isServerFrame({ type: 'READY', name: 'u1' }), true)
  assert.equal(isServerFrame({ type: 'HISTORY', sessionId: 9, messages: [] }), true)
  assert.equal(
    isServerFrame({ type: 'ACK', sessionId: 9, requestId: '1', message: { id: 1, sessionId: 9, content: 'hi' } }),
    true
  )
  assert.equal(isServerFrame({ type: 'MESSAGE_VISIBILITY', sessionId: 9, messageId: 10, hidden: 1 }), true)
  assert.equal(isServerFrame({ type: 'ERROR', msg: '会话已关闭', requestId: '2' }), true)
  assert.equal(isServerFrame({ type: 'PONG' }), true)

  assert.equal(isServerFrame(null), false)
  assert.equal(isServerFrame({ type: 'UNKNOWN' }), false)
  assert.equal(isServerFrame({ type: 'ACK', requestId: '1', message: { id: 1 } }), false)
  assert.equal(isServerFrame({ type: 'HISTORY', sessionId: '9', messages: [] }), false)
  assert.equal(isServerFrame({ type: 'PRESENCE', sessionId: 9, doctorOnline: 'yes' }), false)
})
