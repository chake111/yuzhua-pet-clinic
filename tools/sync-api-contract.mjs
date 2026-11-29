#!/usr/bin/env node
/**
 * 跨栈契约一键同步脚本：导出后端 contracts/openapi.json 并派生前端 src/api/schema.d.ts。
 */
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '..')
const isWin = process.platform === 'win32'
const mvnBin = isWin ? 'mvn.cmd' : 'mvn'
const npmBin = isWin ? 'npm.cmd' : 'npm'

function runStep(cmd, args, cwd) {
  const res = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: isWin })
  if (res.status !== 0) {
    process.exit(res.status ?? 1)
  }
}

runStep(mvnBin, ['--batch-mode', '--no-transfer-progress', 'test', '-Dtest=OpenApiContractTest', '-Dopenapi.update=true'], resolve(REPO_ROOT, 'backend'))
runStep(npmBin, ['run', 'api:gen'], resolve(REPO_ROOT, 'frontend'))
