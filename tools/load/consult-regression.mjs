import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { base, http, login, ok, sql, slot, version } from './local-fixture.mjs'

const sockets = new Set()
function connect(node, token, sessionId) {
  const socket = new WebSocket(base[node].replace('http:', 'ws:') + '/ws/consult')
  sockets.add(socket)
  const frames = []
  socket.onopen = () => socket.send(JSON.stringify({ type: 'AUTH', token, sessionId }))
  socket.onmessage = event => frames.push(JSON.parse(event.data))
  socket.onclose = event => frames.push({ type: 'CLOSED', reason: event.reason })
  async function next(type, predicate = () => true) {
    const deadline = Date.now() + 20000
    while (Date.now() < deadline) {
      const i = frames.findIndex(item => item.type === type && predicate(item))
      if (i >= 0) return frames.splice(i, 1)[0]
      const failure = frames.find(item => item.type === 'ERROR' || item.type === 'CLOSED')
      if (failure) throw new Error('等待 ' + type + ' 时收到 ' + (failure.msg || failure.reason))
      await new Promise(resolve => setTimeout(resolve, 30))
    }
    throw new Error('等待 ' + type + ' 超时，已收类型为 ' + frames.map(f => f.type).join(','))
  }
  function send(type, data = {}) {
    socket.send(JSON.stringify({ type, sessionId, ...data }))
  }
  async function chat(content, msgType = 'TEXT', clientMessageId = randomUUID(), serviceItemId) {
    const requestId = randomUUID()
    send('CHAT', { content, msgType, clientMessageId, requestId, serviceItemId })
    const ack = await next('ACK', f => f.requestId === requestId)
    return ack.message
  }
  return { next, send, chat, socket }
}

async function referral(doctorToken, token, suggestion) {
  const row = slot(1)
  const body = { doctorId: 1, petId: 1, symptom: '转诊测试', scheduleId: row.id,
    conditionVersion: await version(row), referralId: suggestion.id, serviceItemId: 1, shareSummary: true }
  const key = randomUUID()
  const create = await ok(0, '/client/appointment', token, body, key)
  const path = '/admin/consult/referral/' + create.id + '/summary'
  assert.ok(!await ok(1, path, doctorToken))
  assert.equal((await ok(1, '/client/appointment/resolve', token, undefined, key, 'POST')).id, create.id)
  assert.ok(!await ok(1, '/client/appointment/resolve', await login(1, 'lisi'), undefined, key, 'POST'))
  const id = Number(create.id)
  assert.ok(Number.isSafeInteger(id))
  sql('UPDATE appointment SET status=1, pay_status=1, checked_in_at=NOW(), accept_time=NOW() WHERE id=' + id)
  assert.equal((await ok(1, path, doctorToken)).summary, '小结测试')
  await ok(0, '/client/consult/referral/' + suggestion.id + '/revoke', token, {})
  assert.ok(!await ok(1, path, doctorToken))
  console.log('授权小结仅接诊后可见，撤销后隐藏。跨用户恢复隔离通过。')
}

async function run() {
  const token = await login()
  const doctor = await login(1, 'doctor01', 'admin')
  const admin = await login(1, 'admin', 'admin')
  const room = await ok(0, '/client/consult/sessions', token, { petId: 1, doctorId: 1, symptom: '本地模拟会话' })
  const user = connect(0, token, room.id)
  const doc = connect(1, doctor, room.id)
  await Promise.all([user.next('HISTORY'), doc.next('HISTORY')])
  await ok(1, '/admin/consult/' + room.id + '/accept', doctor, {})
  await user.next('SESSION', frame => frame.status === 1)
  const request = randomUUID()
  const text = await user.chat('模拟消息', 'TEXT', request)
  assert.equal((await doc.next('MSG', f => f.message.id === text.id)).message.content, '模拟消息')
  assert.equal((await user.chat('模拟消息', 'TEXT', request)).id, text.id)
  assert.equal(sql("SELECT COUNT(*) FROM consult_message WHERE client_message_id='" + request + "'"), '1')
  doc.send('READ')
  await user.next('READ', f => f.readMessageIds.includes(text.id))
  console.log('跨节点接诊、消息、同键重放、已读回执通过。')
  const image = await user.chat('/api/uploads/seed/pet-01.jpg', 'IMAGE')
  await doc.next('MSG', f => f.message.id === image.id)
  const suggestion = await doc.chat('建议模拟到院', 'SUGGEST', randomUUID(), 1)
  await user.next('MSG', f => f.message.id === suggestion.id)
  await ok(1, '/admin/consult/' + room.id + '/close', doctor, { summary: '小结测试' })
  await user.next('SESSION', frame => frame.status === 2)
  await ok(1, '/admin/consult/message/' + image.id + '/hidden', admin, { hidden: 1, reason: '模拟屏蔽' }, undefined, 'PATCH')
  await user.next('MESSAGE_VISIBILITY', frame => frame.messageId === image.id && frame.hidden === 1)
  const newUser = connect(1, token, room.id)
  const history = await newUser.next('HISTORY')
  assert.ok(history.messages.some(item => item.id === text.id))
  assert.ok(!history.messages.some(item => item.id === image.id))
  assert.equal((await user.next('CLOSED')).reason, 'replaced')
  newUser.send('PING')
  await newUser.next('PONG')
  console.log('跨节点图片、到院建议、结束后屏蔽、顶号、重连历史通过。')
  await referral(doctor, token, suggestion)
  await ok(0, '/admin/consult/' + room.id + '/moderate', admin, { moderateStatus: 2, reason: '模拟处置' }, undefined, 'PATCH')
  await newUser.next('MODERATION')
  assert.equal((await http(0, '/client/consult/' + room.id + '/messages', token)).code, 404)
  console.log('跨节点处置清退、查询拒绝通过。')
}

try {
  await run()
} finally {
  sockets.forEach(ws => ws.close())
}
