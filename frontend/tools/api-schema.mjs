#!/usr/bin/env node
/**
 * OpenAPI -> TypeScript schema.d.ts 生成与漂移校验脚本。
 *
 * 用法：
 *   node tools/api-schema.mjs --write [--input <openapi.json>] [--output <schema.d.ts>]
 *   node tools/api-schema.mjs --check [--input <openapi.json>] [--output <schema.d.ts>]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FRONTEND_ROOT = resolve(__dirname, '..')
const REPO_ROOT = resolve(FRONTEND_ROOT, '..')
const DEFAULT_OPENAPI_PATH = resolve(REPO_ROOT, 'contracts', 'openapi.json')
const DEFAULT_SCHEMA_OUT = resolve(FRONTEND_ROOT, 'src', 'api', 'schema.d.ts')
const CLI_BIN = resolve(FRONTEND_ROOT, 'node_modules', 'openapi-typescript', 'bin', 'cli.js')

function fail(message) {
  console.error(`[api-schema] ${message}`)
  process.exit(1)
}

function normalizeLf(text) {
  return text.replace(/\r\n/g, '\n')
}

function readFlag(argv, name, fallback) {
  const index = argv.indexOf(name)
  if (index >= 0 && argv[index + 1]) {
    return resolve(process.cwd(), argv[index + 1])
  }
  return fallback
}

export function runApiSchema(argv = process.argv.slice(2)) {
  const isCheck = argv.includes('--check')
  const isWrite = argv.includes('--write') || !isCheck
  const openApiPath = readFlag(argv, '--input', DEFAULT_OPENAPI_PATH)
  const schemaOut = readFlag(argv, '--output', DEFAULT_SCHEMA_OUT)

  if (!existsSync(openApiPath)) {
    fail(`未找到 ${openApiPath}（请先在 backend 运行 OpenApiContractTest -Dopenapi.update=true 或执行 tools/sync-api-contract.mjs）`)
  }
  if (!existsSync(CLI_BIN)) {
    fail(`未找到 openapi-typescript CLI：${CLI_BIN}`)
  }

  const args = [CLI_BIN, openApiPath, '-o', schemaOut]
  if (isCheck && !argv.includes('--write')) {
    if (!existsSync(schemaOut)) {
      fail(`缺少 ${schemaOut}，请运行 npm run api:gen`)
    }
    args.push('--check')
  }

  const res = spawnSync(process.execPath, args, { cwd: FRONTEND_ROOT, stdio: 'inherit' })
  if (res.status !== 0) {
    process.exit(res.status ?? 1)
  }

  if (isWrite && existsSync(schemaOut)) {
    const content = readFileSync(schemaOut, 'utf8')
    const lf = normalizeLf(content)
    if (lf !== content) writeFileSync(schemaOut, lf, 'utf8')
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) runApiSchema()
