import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import { BRAND } from '../../src/brand.ts'

const FRONTEND_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const eslint = new ESLint({ cwd: FRONTEND_ROOT })

test('脚本注释区分字符串、独立原因、行尾注释和超长文档', async () => {
  const code = [
    'const url = "https://example.test/*literal*/"',
    '// 原因: 测试需要保留当前地址',
    'void url // trailing',
    '/* ordinary */',
    '/**', ...Array(15).fill(' * line'), ' */',
    'export {}'
  ].join('\n')
  const [result] = await eslint.lintText(code, { filePath: resolve(FRONTEND_ROOT, 'src/utils/clinicTime.ts') })
  assert.equal(result.messages.filter(m => m.ruleId === 'source/comment-form').length, 3)
})

test('Block suppression directives are rejected even when ESLint would ignore the rest of the file', async () => {
  const filePath = resolve(FRONTEND_ROOT, 'src/utils/clinicTime.ts')
  for (const directive of ['node:coverage disable', 'v8 ignore next', 'eslint-disable', 'istanbul ignore file']) {
    const [result] = await eslint.lintText('/* ' + directive + ' */\nexport {}', { filePath })
    assert.ok(result.messages.some(m => m.severity === 2 && m.line === 1), directive)
  }
})

test('vite-ignore 仅用于前一行有原因的动态导入', async () => {
  const code = [
    'const url = "/assets/runtime.js"',
    '// 原因: 文件名由运行时清单提供',
    'void import(/* @vite-ignore */ url)',
    'void import(/* @vite-ignore */ url)',
    '// 原因: 普通调用不能使用导入指令',
    'void String(/* @vite-ignore */ url)'
  ].join('\n')
  const [result] = await eslint.lintText(code, { filePath: resolve(FRONTEND_ROOT, 'src/utils/clinicTime.ts') })
  assert.deepEqual(result.messages.filter(m => m.ruleId === 'source/comment-form').map(m => m.line), [4, 6])
})

test('品牌文字覆盖脚本、模板文本、静态属性与插值', async () => {
  const sfc = `<template><p title="${BRAND.name}">${BRAND.tagline} {{ '${BRAND.name}' }}</p></template>
<script setup>const title = \`欢迎${BRAND.name}\`; void title</script>`
  const [result] = await eslint.lintText(sfc, { filePath: resolve(FRONTEND_ROOT, 'src/views/client/Home.vue') })
  assert.equal(result.messages.filter(m => m.ruleId === 'brand/from-source').length, 4)
})

async function restrictedMessages(code, relPath) {
  const [res] = await eslint.lintText(code, { filePath: resolve(FRONTEND_ROOT, relPath) })
  return res.messages
    .filter((m) => m.ruleId === 'no-restricted-imports')
    .map((m) => m.message)
}

function sfcScript(lines) {
  return `<script setup>\n${lines.join('\n')}\n</script>\n`
}

test('领域模块允许契约类型，禁止业务 API 和界面运行时依赖', async () => {
  const file = 'src/domain/paymentDeadline.ts'
  assert.deepEqual(await restrictedMessages("import type { AppointmentVo } from '../api/types.ts'", file), [])
  const messages = await restrictedMessages([
    "import { ref } from 'vue'",
    "import { ElMessage } from 'element-plus'",
    "import { appointmentDetail } from '@/api/user'",
    "import { useClientStore } from '../stores/client'",
    "import Home from '../views/client/Home.vue'",
    "import StatusChip from '@/components/StatusChip.vue'"
  ].join('\n'), file)
  assert.equal(messages.length, 6)
})

test('实时层允许协议类型，禁止端专属 API 和界面依赖', async () => {
  const file = 'src/realtime/consultSocket.ts'
  assert.deepEqual(await restrictedMessages("import type { ConsultWsServerFrame } from '../api/types.ts'", file), [])
  const messages = await restrictedMessages([
    "import { ref } from 'vue'",
    "import { ElMessage } from 'element-plus'",
    "import { consultMessages } from '@/api/user'",
    "import { consultPage } from '../api/admin.ts'",
    "import ConsultRoom from '../views/client/ConsultRoom.vue'",
    "import ConsultPanel from '@/components/ConsultPanel.vue'"
  ].join('\n'), file)
  assert.equal(messages.length, 6)
})

test('宠主端视图禁止直连底层 http 和管理后台模块', async () => {
  const msgs = await restrictedMessages(
    sfcScript([
      "import http from '../../api/http.js'",
      "import { dashboard } from '../../api/admin.js'",
      "import { useAdminStore } from '@/stores/admin'",
      'void [http, dashboard, useAdminStore]'
    ]),
    'src/views/client/Home.vue'
  )
  assert.equal(msgs.length, 3)
  assert.ok(msgs.some((m) => m.includes('底层请求模块')))
  assert.ok(msgs.some((m) => m.includes('管理后台模块')))
})

test('登录组件禁止端专属接口和视图依赖', async () => {
  const msgs = await restrictedMessages(
    sfcScript([
      "import { login } from '../api/user.js'",
      "import Home from '@/views/client/Home.vue'",
      'void [login, Home]'
    ]),
    'src/components/LoginForm.vue'
  )
  assert.equal(msgs.length, 2)
  assert.ok(msgs.every((m) => m.includes('通用组件禁止')))
})

test('messageBox.ts 允许具名导入 ElMessageBox，但仍拦截全量导入与上层依赖', async () => {
  const okMsgs = await restrictedMessages(
    "import { ElMessageBox } from 'element-plus'\nexport const box = ElMessageBox\n",
    'src/utils/messageBox.ts'
  )
  assert.deepEqual(okMsgs, [])

  const badMsgs = await restrictedMessages(
    [
      "import ElementPlus from 'element-plus'",
      "import Home from '../views/client/Home.vue'",
      'export { ElementPlus, Home }'
    ].join('\n'),
    'src/utils/messageBox.ts'
  )
  assert.equal(badMsgs.length, 2)
  assert.ok(badMsgs.some((m) => m.includes('全量或命名空间')))
  assert.ok(badMsgs.some((m) => m.includes('工具层禁止')))
})

test('ConsultPanel.vue（通用组件）允许 @/api/common，拦截 @/api/user、@/api/admin 与相对路径回绕', async () => {
  const okMsgs = await restrictedMessages(
    sfcScript([
      "import { uploadFile } from '@/api/common'",
      'void uploadFile'
    ]),
    'src/components/ConsultPanel.vue'
  )
  assert.deepEqual(okMsgs, [])

  const badMsgs = await restrictedMessages(
    sfcScript([
      "import { consultMessages } from '@/api/user'",
      "import { consultPage } from '../api/admin.js'",
      "import AdminLayout from '../layouts/AdminLayout.vue'",
      'void [consultMessages, consultPage, AdminLayout]'
    ]),
    'src/components/ConsultPanel.vue'
  )
  assert.equal(badMsgs.length, 3)
  assert.ok(badMsgs.every((m) => m.includes('通用组件禁止')))
})

test('路由进度与加载状态工具禁止视图依赖', async () => {
  for (const relPath of ['src/utils/routeProgress.ts', 'src/utils/loadingPhase.ts']) {
    const okMsgs = await restrictedMessages(
      "import { ref } from 'vue'\nexport const ok = ref(false)\n",
      relPath
    )
    assert.deepEqual(okMsgs, [])

    const badMsgs = await restrictedMessages(
      [
        "import Home from '@/views/client/Home.vue'",
        'export { Home }'
      ].join('\n'),
      relPath
    )
    assert.equal(badMsgs.length, 1, `${relPath} 应命中两条禁导规则`)
    assert.ok(badMsgs.some((m) => m.includes('工具层禁止')))
  }
})
