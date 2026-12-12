import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { parse } from 'vue/compiler-sfc'
import * as dict from '../../src/utils/dict.ts'

const statuses = Object.entries(dict).filter(([key]) => key.endsWith('_STATUS'))
const labels = new Set(statuses.flatMap(([, table]) => dict.options(table).map(o => o.label)))

function copiedTables(source) {
  const copies = []
  function visit(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const keys = node.properties.filter(p => ts.isPropertyAssignment(p) && /^\d+$/.test(p.name.text))
      if (keys.filter(p => {
        const v = p.initializer
        const text = ts.isObjectLiteralExpression(v) ? v.properties.find(x => x.name?.text === 'text')?.initializer : v
        return text && ts.isStringLiteralLike(text) && labels.has(text.text)
      }).length >= 2) copies.push(node.getText(sourceFile))
    }
    ts.forEachChild(node, visit)
  }
  const sourceFile = ts.createSourceFile('page.ts', source, ts.ScriptTarget.Latest, true)
  visit(sourceFile)
  return copies
}

test('Status dictionaries supply matching options, labels and tones and pages cannot copy numeric status maps', () => {
  assert.ok(statuses.length >= 5)
  for (const [, table] of statuses) {
    for (const { value, label } of dict.options(table)) {
      assert.equal(dict.text(table, value), label)
      assert.equal(dict.tagType(table, value), table[value].tag)
    }
  }
  assert.equal(copiedTables("const copy = {0: '待接诊', 1: '就诊中'}").length, 1)
  assert.equal(copiedTables("const copy = {0: {text:'未支付'}, 1: {text:'已支付'}}").length, 1)
  assert.deepEqual(copiedTables("const title = '待接诊'"), [])
  const cwd = fileURLToPath(new URL('../../src/views/', import.meta.url))
  const files = globSync('**/*.vue', { cwd })
  assert.ok(files.length > 0)
  for (const file of files) {
    const { descriptor } = parse(readFileSync(new URL('../../src/views/' + file.replaceAll('\\', '/'), import.meta.url), 'utf8'))
    for (const script of [descriptor.script, descriptor.scriptSetup]) {
      if (script) assert.deepEqual(copiedTables(script.content), [], file)
    }
  }
})
