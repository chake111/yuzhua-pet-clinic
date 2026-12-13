import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

// 仅供独立模拟容器和绑定回环地址的测试节点使用。
export const ports = (process.env.TEST_PORTS ?? '18471,18472').split(',').map(Number)
assert.equal(ports.length, 2)
assert.ok(ports.every(p => Number.isInteger(p) && p >= 1024 && p <= 65535))
export const base = ports.map(port => 'http://127.0.0.1:' + port + '/api')

export function sql(statement) {
  assert.ok(process.env.MYSQL_PWD, '请传入独立模拟数据库容器密码 MYSQL_PWD')
  const database = process.env.BENCH_DB_CONTAINER
  assert.match(database ?? '', /^yz-check-booking[0-9]+-db-1$/, '请指定独立压测库 BENCH_DB_CONTAINER')
  const result = spawnSync('docker', ['exec', '-i', '-e', 'MYSQL_PWD', database,
    'mysql', '--default-character-set=utf8mb4', '-uroot', '-N', '-B', 'yuzhua'], {
    encoding: 'utf8', input: statement, timeout: 20000
  })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

export async function http(index, path, token, body, key, method) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = 'Bearer ' + token
  if (key) headers['Idempotency-Key'] = key
  const started = performance.now()
  const response = await fetch(base[index] + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'), headers,
    signal: AbortSignal.timeout(90000),
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const reply = await response.json()
  return { ...reply, elapsed: performance.now() - started }
}
export async function ok(...args) {
  const reply = await http(...args)
  assert.equal(reply.code, 200, reply.msg)
  return reply.data
}

export async function login(node = 0, username = 'zhangsan', role = 'client') {
  return (await ok(node, '/' + role + '/auth/login', undefined, { username, password: '123456' })).token
}

export function slot(capacity) {
  const [id, date] = sql(`
    SET @day = (SELECT DATE_ADD(MAX(work_date), INTERVAL 1 DAY) FROM doctor_schedule WHERE doctor_id=1);
    INSERT INTO doctor_schedule (doctor_id, clinic_id, work_date, period, start_time, end_time, total_num, remain_num)
    VALUES(1, 1, @day, 1, '09:00:00', '12:00:00', ${capacity}, ${capacity});
    SELECT LAST_INSERT_ID(), @day;`).split('\t')
  return { id: Number(id), date }
}
export async function version(row) {
  const slots = await ok(0, '/client/catalog/doctors/1/schedules?from=' + row.date + '&days=1')
  const selected = slots.find(s => s.id === row.id)
  assert.ok(selected?.conditionVersion)
  return selected.conditionVersion
}
