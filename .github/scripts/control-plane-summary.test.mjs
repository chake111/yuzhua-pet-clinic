import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ownedFiles } from './control-plane-summary.mjs'

test('目录规则覆盖 WebSocket 与隐藏的工作流目录，单个文件规则保持边界', () => {
  const rules = readFileSync(new URL('../CODEOWNERS', import.meta.url), 'utf8')
  const protectedFiles = [
    'backend/src/main/java/com/yuzhua/websocket/ConsultWebSocketHandler.java',
    '.github/actions-policy-allowlist.json',
    'frontend/tsconfig.app.json',
    '.trivy.yaml',
  ]
  assert.deepEqual(ownedFiles(rules, [
    ...protectedFiles,
    'docs/example.md',
    'frontend/src/utils/format.ts',
    'frontend/nested/tsconfig.app.json',
    'backend/src/main/java/com/yuzhua/websocket-helper/Example.java',
  ]), protectedFiles)
})
