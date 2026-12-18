#!/usr/bin/env node
import { auditSources, collectSources } from './index.mjs'

const sources = collectSources()
const violations = auditSources(sources)

if (process.argv.includes('--verbose')) console.log(`扫描 ${sources.length} 个文件`)
if (!violations.length) {
  console.log('样式护栏通过')
  process.exit(0)
}
for (const v of violations) {
  console.error(`${v.file}:${v.line}  [${v.rule}]  ${v.message}`)
}
console.error(`\n共 ${violations.length} 处违规`)
process.exit(1)
