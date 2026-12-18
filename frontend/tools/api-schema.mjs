#!/usr/bin/env node
import openapiTS, { astToString } from 'openapi-typescript'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FRONTEND_ROOT = resolve(__dirname, '..')
const REPO_ROOT = resolve(FRONTEND_ROOT, '..')
const DEFAULT_OPENAPI_PATH = resolve(REPO_ROOT, 'contracts', 'openapi.json')
const DEFAULT_SCHEMA_OUT = resolve(FRONTEND_ROOT, 'src', 'api', 'schema.d.ts')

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

export async function runApiSchema(argv = process.argv.slice(2)) {
  const isCheck = argv.includes('--check')
  const isWrite = argv.includes('--write') || !isCheck
  const openApiPath = readFlag(argv, '--input', DEFAULT_OPENAPI_PATH)
  const schemaOut = readFlag(argv, '--output', DEFAULT_SCHEMA_OUT)

  if (!existsSync(openApiPath)) {
    fail(`未找到 ${openApiPath}（请先在 backend 运行 OpenApiContractTest -Dopenapi.update=true 或执行 tools/sync-api-contract.mjs）`)
  }
  const ast = await openapiTS(pathToFileURL(openApiPath))
  const content = astToString(ast, { formatOptions: { removeComments: true } })
  if (isWrite) {
    writeFileSync(schemaOut, content, 'utf8')
  } else if (!existsSync(schemaOut) || normalizeLf(readFileSync(schemaOut, 'utf8')) !== content) {
    fail('类型定义缺失或与 OpenAPI 不一致，请运行 npm run api:gen')
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) await runApiSchema()
