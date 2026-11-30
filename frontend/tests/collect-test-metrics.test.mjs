import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

function findRepoRoot(startDir) {
  let dir = startDir
  while (true) {
    if (fs.existsSync(path.join(dir, 'tools', 'collect-test-metrics.mjs'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) throw new Error('Cannot locate tools/collect-test-metrics.mjs')
    dir = parent
  }
}

const REPO_ROOT = findRepoRoot(fileURLToPath(new URL('.', import.meta.url)))
const SCRIPT_PATH = path.join(REPO_ROOT, 'tools', 'collect-test-metrics.mjs')
const POLICY_PATH = path.join(REPO_ROOT, '.guardrails', 'mutation-policy.json')
const BASELINE_PATH = path.join(REPO_ROOT, '.guardrails', 'mutation-baseline.json')

const {
  collectTestMetrics,
  formatMetricsMarkdown,
  parseJunitXml,
} = await import(pathToFileURL(SCRIPT_PATH).href)

test('JUnit XML 解析兼容 Surefire 与 Node 嵌套 testsuite、失败/跳过与实体反转义', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<testsuites>
  <testsuite name="tests/demo.test.mjs" time="1.500" tests="4" failures="1" errors="0" skipped="1">
    <testsuite name="nested" time="0.500" tests="1" failures="0" errors="0" skipped="0">
      <testcase name="a &amp; b" classname="demo" time="0.250" />
    </testsuite>
    <testcase name="slow-pass" classname="demo" time="2.200" />
    <testcase name="failed-case" classname="demo" time="0.100"><failure message="boom"/></testcase>
    <testcase name="skipped-case" classname="demo" time="0.000"><skipped/></testcase>
  </testsuite>
</testsuites>`

  const parsed = parseJunitXml(xml, { lang: 'ts', kind: 'unit', slowThresholdMs: 2000 })
  assert.equal(parsed.tests, 4)
  assert.equal(parsed.passed, 2)
  assert.equal(parsed.failures, 1)
  assert.equal(parsed.skipped, 1)
  assert.equal(parsed.durationMs, 1500)
  assert.equal(parsed.testCases[0]?.name, 'a & b')
  assert.equal(parsed.testCases[1]?.slow, true)
  assert.equal(parsed.testCases[0]?.slow, false)
})

test('单端模式容错缺失文件、Top-10 慢测试排序、基线 Delta、存活行与 Tier-1 零覆盖检测', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'collect-metrics-'))
  try {
    fs.mkdirSync(path.join(tmpDir, '.guardrails'), { recursive: true })
    fs.copyFileSync(POLICY_PATH, path.join(tmpDir, '.guardrails', 'mutation-policy.json'))
    fs.copyFileSync(BASELINE_PATH, path.join(tmpDir, '.guardrails', 'mutation-baseline.json'))

    const surefireDir = path.join(tmpDir, 'backend', 'target', 'surefire-reports')
    const failsafeDir = path.join(tmpDir, 'backend', 'target', 'failsafe-reports')
    fs.mkdirSync(surefireDir, { recursive: true })
    fs.mkdirSync(failsafeDir, { recursive: true })

    const unitCases = Array.from({ length: 8 }, (_, idx) => (
      `<testcase name="u${idx}" classname="com.yuzhua.UnitTest" time="${(0.4 + idx * 0.3).toFixed(3)}"/>`
    )).join('')
    fs.writeFileSync(
      path.join(surefireDir, 'TEST-UnitTest.xml'),
      `<testsuite name="UnitTest" time="8.0" tests="8" failures="0" errors="0" skipped="0">${unitCases}</testsuite>`
    )

    const itCases = Array.from({ length: 4 }, (_, idx) => (
      `<testcase name="it${idx}" classname="com.yuzhua.FlowIT" time="${(5 + idx * 4).toFixed(3)}"/>`
    )).join('')
    fs.writeFileSync(
      path.join(failsafeDir, 'TEST-FlowIT.xml'),
      `<testsuite name="FlowIT" time="44.0" tests="4" failures="0" errors="0" skipped="0">${itCases}</testsuite>`
    )

    const jacocoPath = path.join(tmpDir, 'backend', 'target', 'site', 'jacoco', 'jacoco.xml')
    fs.mkdirSync(path.dirname(jacocoPath), { recursive: true })
    fs.writeFileSync(jacocoPath, `<?xml version="1.0" encoding="UTF-8"?>
<report name="yuzhua-backend">
  <package name="com/yuzhua/security">
    <sourcefile name="JwtUtils.java">
      <line nr="10" mi="0" ci="3" mb="0" cb="0"/>
      <line nr="11" mi="2" ci="0" mb="0" cb="0"/>
    </sourcefile>
    <sourcefile name="AuthInterceptor.java">
      <line nr="20" mi="5" ci="0" mb="0" cb="0"/>
    </sourcefile>
  </package>
  <package name="com/yuzhua/service">
    <sourcefile name="AppointmentService.java">
      <line nr="30" mi="4" ci="0" mb="0" cb="0"/>
    </sourcefile>
  </package>
</report>`)

    const pitPath = path.join(tmpDir, 'backend', 'target', 'pit-reports', 'mutations.xml')
    fs.mkdirSync(path.dirname(pitPath), { recursive: true })
    fs.writeFileSync(pitPath, `<?xml version="1.0" encoding="UTF-8"?>
<mutations>
  <mutation detected='true' status='KILLED'><mutatedClass>com.yuzhua.security.JwtUtils</mutatedClass><lineNumber>10</lineNumber></mutation>
  <mutation detected='true' status='TIMED_OUT'><mutatedClass>com.yuzhua.security.JwtUtils$1</mutatedClass><lineNumber>12</lineNumber></mutation>
  <mutation detected='false' status='SURVIVED'><mutatedClass>com.yuzhua.security.JwtUtils</mutatedClass><lineNumber>44</lineNumber></mutation>
</mutations>`)

    const javaMetrics = collectTestMetrics({
      repoDir: tmpDir,
      lang: 'java',
      slowUnitMs: 2000,
      slowItMs: 15000,
    })

    assert.equal(javaMetrics.suites.length, 2)
    assert.equal(javaMetrics.slowTestsTop10.length, 10)
    assert.equal(javaMetrics.slowTestsTop10[0]?.name, 'it3')
    assert.equal(javaMetrics.slowTestsTop10[0]?.durationMs, 17000)
    assert.equal(javaMetrics.slowTestsTop10[0]?.slow, true)
    assert.equal(javaMetrics.slowTestsTop10[1]?.name, 'it2')
    assert.equal(javaMetrics.slowTestsTop10[1]?.durationMs, 13000)
    assert.equal(javaMetrics.slowTestsTop10[1]?.slow, false)

    const baselineData = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'))
    const jwtBase = baselineData.modules['backend/src/main/java/com/yuzhua/security/JwtUtils.java'].baseline
    const jwt = javaMetrics.modules.find((m) => m.path === 'backend/src/main/java/com/yuzhua/security/JwtUtils.java')
    assert.equal(jwt?.lineCoveragePct, 50)
    assert.equal(jwt?.mutationScorePct, 66.66)
    assert.equal(jwt?.baselinePct, jwtBase)
    assert.equal(jwt?.deltaPct, Number((66.66 - jwtBase).toFixed(2)))
    assert.deepEqual(jwt?.survivedLines, [44])

    assert.deepEqual(javaMetrics.zeroCoverageTier1, [
      'backend/src/main/java/com/yuzhua/security/AuthInterceptor.java',
    ])

    const tsOnlyEmpty = collectTestMetrics({ repoDir: tmpDir, lang: 'ts' })
    assert.equal(tsOnlyEmpty.suites.length, 0)
    assert.deepEqual(tsOnlyEmpty.zeroCoverageTier1, [])

    const lcovPath = path.join(tmpDir, 'frontend', 'coverage', 'lcov.info')
    fs.mkdirSync(path.dirname(lcovPath), { recursive: true })
    fs.writeFileSync(lcovPath, ['SF:src/utils/allergy.ts', 'DA:1,2', 'DA:2,2', 'end_of_record'].join('\n'))

    const strykerPath = path.join(tmpDir, 'frontend', 'reports', 'mutation', 'mutation.json')
    fs.mkdirSync(path.dirname(strykerPath), { recursive: true })
    fs.writeFileSync(strykerPath, JSON.stringify({
      files: {
        'src/utils/allergy.ts': {
          mutants: [
            { status: 'Killed', location: { start: { line: 4 } } },
            { status: 'Survived', location: { start: { line: 7 } } },
          ],
        },
      },
    }))

    const tsMetrics = collectTestMetrics({ repoDir: tmpDir, lang: 'ts' })
    const allergyBase = baselineData.modules['frontend/src/utils/allergy.ts'].baseline
    const allergy = tsMetrics.modules.find((m) => m.path === 'frontend/src/utils/allergy.ts')
    assert.equal(allergy?.lineCoveragePct, 100)
    assert.equal(allergy?.mutationScorePct, 50)
    assert.equal(allergy?.baselinePct, allergyBase)
    assert.equal(allergy?.deltaPct, Number((50 - allergyBase).toFixed(2)))
    assert.deepEqual(allergy?.survivedLines, [7])
    assert.ok(tsMetrics.zeroCoverageTier1.includes('frontend/src/api/http.ts'))

    const md = formatMetricsMarkdown(javaMetrics)
    assert.match(md, /Slow Tests Top 10/)
    assert.match(md, /AuthInterceptor\.java/)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('CLI 端到端输出 metrics.json、metrics.md 与 --summary-out', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'collect-cli-'))
  try {
    fs.mkdirSync(path.join(tmpDir, '.guardrails'), { recursive: true })
    fs.copyFileSync(POLICY_PATH, path.join(tmpDir, '.guardrails', 'mutation-policy.json'))
    fs.copyFileSync(BASELINE_PATH, path.join(tmpDir, '.guardrails', 'mutation-baseline.json'))

    const feJunit = path.join(tmpDir, 'output', 'test-metrics', 'frontend-junit.xml')
    fs.mkdirSync(path.dirname(feJunit), { recursive: true })
    fs.writeFileSync(feJunit, '<testsuites><testsuite name="all" time="0.25" tests="1"><testcase name="ok" classname="t" time="0.25"/></testsuite></testsuites>')

    const summaryOut = path.join(tmpDir, 'step-summary.md')
    const res = spawnSync(
      process.execPath,
      [SCRIPT_PATH, '--lang', 'ts', '--repo', tmpDir, '--out-dir', 'output/test-metrics', '--summary-out', summaryOut],
      { encoding: 'utf8' }
    )
    assert.equal(res.status, 0, res.stderr || res.stdout)
    const jsonOut = JSON.parse(fs.readFileSync(path.join(tmpDir, 'output', 'test-metrics', 'metrics.json'), 'utf8'))
    assert.equal(jsonOut.lang, 'ts')
    assert.equal(jsonOut.suites[0]?.tests, 1)
    const mdOut = fs.readFileSync(path.join(tmpDir, 'output', 'test-metrics', 'metrics.md'), 'utf8')
    const sumOut = fs.readFileSync(summaryOut, 'utf8')
    assert.equal(mdOut, sumOut)
    assert.match(mdOut, /# Test Observability Report \(ts\)/)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
