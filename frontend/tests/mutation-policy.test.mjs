import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

function findRepoRoot(startDir) {
  let dir = startDir
  while (true) {
    if (fs.existsSync(path.join(dir, 'tools', 'run-incremental-mutation.mjs'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) throw new Error('Cannot locate tools/run-incremental-mutation.mjs')
    dir = parent
  }
}

const root = findRepoRoot(import.meta.dirname)
const script = pathToFileURL(path.join(root, 'tools', 'run-incremental-mutation.mjs'))
const { validatePolicy, failedTargets, parsePitestXmlModules, parseStrykerJsonModules } = await import(script.href)

test('配置声明两端的非空、唯一源文件清单', () => {
  const policy = JSON.parse(fs.readFileSync(path.join(root, '.guardrails/mutation-policy.json'), 'utf8'))
  assert.equal(policy.schemaVersion, 1)
  assert.equal(policy.tier1Floor, 70)
  for (const lang of ['java', 'ts']) {
    const targets = validatePolicy(policy, lang, root)
    assert.deepEqual(targets, policy[lang].tier1)
    assert.throws(() => validatePolicy({ ...policy, [lang]: { tier1: [] } }, lang, root))
    assert.throws(() => validatePolicy({ ...policy, [lang]: { tier1: [targets[0], targets[0]] } }, lang, root))
  }
})

test('每个目标独立达标，缺报告或零有效变异均失败', () => {
  const targets = ['at-floor', 'below-floor', 'missing', 'zero']
  const reports = {
    'at-floor': { total: 10, killed: 7 },
    'below-floor': { total: 100, killed: 69 },
    zero: { total: 0, killed: 0 },
  }
  assert.deepEqual(failedTargets(targets, reports, 70), ['below-floor', 'missing', 'zero'])
})

test('PIT 把内部类并入外部类，Stryker 跳过无效变异', () => {
  const java = parsePitestXmlModules(`<mutations>
    <mutation status="KILLED"><mutatedClass>com.yuzhua.security.AuthInterceptor</mutatedClass></mutation>
    <mutation status="TIMED_OUT"><mutatedClass>com.yuzhua.security.AuthInterceptor$Inner</mutatedClass></mutation>
    <mutation status="NO_COVERAGE"><mutatedClass>com.yuzhua.security.AuthInterceptor</mutatedClass></mutation>
  </mutations>`)
  assert.deepEqual(java['backend/src/main/java/com/yuzhua/security/AuthInterceptor.java'], { total: 3, killed: 2 })

  const ts = parseStrykerJsonModules(JSON.stringify({
    files: { 'src/domain/paymentDeadline.ts': { mutants:
      ['Killed', 'Timeout', 'Ignored', 'CompileError', 'NoCoverage'].map((status) => ({ status }))
    } },
  }))
  assert.deepEqual(ts['frontend/src/domain/paymentDeadline.ts'], { total: 3, killed: 2 })
})
