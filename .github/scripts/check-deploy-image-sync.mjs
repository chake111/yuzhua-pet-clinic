#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const DEFAULT_SERVICES = ['backend', 'web']
const IMAGE_ID_PATTERN = /^(?:sha256:)?([0-9a-f]{64})$/i

function normalizeImageId(value) {
  if (typeof value !== 'string') return null
  const match = IMAGE_ID_PATTERN.exec(value.trim())
  return match ? match[1].toLowerCase() : null
}

export function analyzeImageSync({ services } = {}) {
  const report = services && typeof services === 'object' && !Array.isArray(services) ? services : {}
  const errors = []
  // 原因: 服务名是固定的，报告里缺项或拼错必须判红，否则漏检的服务会被静默放过
  for (const name of [...new Set([...DEFAULT_SERVICES, ...Object.keys(report)])]) {
    const entry = report[name] && typeof report[name] === 'object' ? report[name] : {}
    const detail = ` expected=${entry.expected ?? ''} actual=${entry.actual ?? ''}`
    const expected = normalizeImageId(entry.expected)
    if (!expected) {
      errors.push(`IMAGE-SYNC-INVALID: ${name}${detail}`)
      continue
    }
    const actual = normalizeImageId(entry.actual)
    if (!actual) {
      errors.push(`IMAGE-SYNC-MISSING: ${name}${detail}`)
      continue
    }
    if (expected !== actual) errors.push(`IMAGE-SYNC-MISMATCH: ${name}${detail}`)
  }
  return { ok: errors.length === 0, errors }
}

function readReport(file) {
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (err) {
    throw new Error(`IMAGE-SYNC-INPUT: cannot read report ${file}: ${err.message}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`IMAGE-SYNC-INPUT: report ${file} must be a JSON object keyed by service`)
  }
  return analyzeImageSync({ services: parsed })
}

function selfTest() {
  const id = `sha256:${'0'.repeat(63)}1`
  const cases = [
    {
      services: { backend: { expected: id, actual: id }, web: { expected: id, actual: id } },
      ok: true,
      errors: [],
    },
    {
      services: { backend: { expected: id, actual: id }, web: { expected: id, actual: '' } },
      ok: false,
      errors: ['IMAGE-SYNC-MISSING:'],
    },
    {
      services: { backend: { expected: id, actual: `sha256:${'0'.repeat(63)}2` }, web: { expected: id, actual: id } },
      ok: false,
      errors: ['IMAGE-SYNC-MISMATCH:'],
    },
  ]
  for (const [index, item] of cases.entries()) {
    const result = analyzeImageSync(item)
    const codes = result.errors.map((error) => error.split(' ')[0]).join('|')
    if (result.ok !== item.ok || codes !== item.errors.join('|')) {
      throw new Error(`IMAGE-SYNC-SELF-TEST: case ${index} expected ok=${item.ok} errors=${item.errors.join('|')} got ok=${result.ok} errors=${codes}`)
    }
  }
  console.log('[check-deploy-image-sync] self-test passed')
}

function main(argv) {
  if (argv[0] === '--self-test') {
    try {
      selfTest()
    } catch (err) {
      console.error(`[check-deploy-image-sync] ${err.message}`)
      process.exit(1)
    }
    return
  }
  if (argv.length !== 1) {
    console.error('usage: check-deploy-image-sync.mjs <image-sync.json> | --self-test')
    process.exit(2)
  }
  let result
  try {
    result = readReport(argv[0])
  } catch (err) {
    console.error(`[check-deploy-image-sync] ${err.message}`)
    process.exit(1)
  }
  if (!result.ok) {
    for (const error of result.errors) console.error(`[check-deploy-image-sync] ${error}`)
    process.exit(1)
  }
  console.log('[check-deploy-image-sync] passed')
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2))
}
