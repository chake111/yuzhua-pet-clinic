import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isServerFrame } from '../src/utils/consultSocket.ts'

const FRONTEND_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const SCRIPT_PATH = resolve(FRONTEND_ROOT, 'tools', 'api-schema.mjs')
const scratch = mkdtempSync(join(tmpdir(), 'api-schema-check-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const SAMPLE_SPEC = {
  openapi: '3.1.0',
  info: { title: 'Yuzhua Smoke', version: '1.0.0' },
  paths: {
    '/client/ping': {
      get: {
        operationId: 'ping',
        responses: {
          200: {
            description: 'OK',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/PingResult' }
              }
            }
          }
        }
      }
    }
  },
  components: {
    schemas: {
      PingResult: {
        type: 'object',
        required: ['code', 'msg'],
        properties: {
          code: { type: 'integer', format: 'int32' },
          msg: { type: 'string' }
        }
      }
    }
  }
}

test('api-schema.mjs --write 生成 LF 文件且 --check 一致通过、漂移失败', () => {
  const specPath = join(scratch, 'openapi.json')
  const schemaPath = join(scratch, 'schema.d.ts')
  writeFileSync(specPath, JSON.stringify(SAMPLE_SPEC, null, 2), 'utf8')

  const writeRes = spawnSync(
    process.execPath,
    [SCRIPT_PATH, '--write', '--input', specPath, '--output', schemaPath],
    { cwd: FRONTEND_ROOT, encoding: 'utf8' }
  )
  assert.equal(writeRes.status, 0, writeRes.stderr)
  const generated = readFileSync(schemaPath, 'utf8')
  assert.ok(generated.includes('"/client/ping"'))
  assert.equal(generated.includes('\r\n'), false, '派生 schema.d.ts 必须保持 LF 换行')

  const checkOk = spawnSync(
    process.execPath,
    [SCRIPT_PATH, '--check', '--input', specPath, '--output', schemaPath],
    { cwd: FRONTEND_ROOT, encoding: 'utf8' }
  )
  assert.equal(checkOk.status, 0, checkOk.stderr)

  const drifted = structuredClone(SAMPLE_SPEC)
  drifted.components.schemas.PingResult.properties.extra = { type: 'string' }
  writeFileSync(specPath, JSON.stringify(drifted, null, 2), 'utf8')

  const checkDrift = spawnSync(
    process.execPath,
    [SCRIPT_PATH, '--check', '--input', specPath, '--output', schemaPath],
    { cwd: FRONTEND_ROOT, encoding: 'utf8' }
  )
  assert.notEqual(checkDrift.status, 0, 'OpenAPI 契约漂移时 --check 必须非零退出')
})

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
