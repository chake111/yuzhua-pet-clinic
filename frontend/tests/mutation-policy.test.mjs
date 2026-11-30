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
    if (fs.existsSync(path.join(dir, 'tools', 'run-incremental-mutation.mjs'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) throw new Error('Cannot locate tools/run-incremental-mutation.mjs')
    dir = parent
  }
}

const REPO_ROOT = findRepoRoot(fileURLToPath(new URL('.', import.meta.url)))
const SCRIPT_PATH = path.join(REPO_ROOT, 'tools', 'run-incremental-mutation.mjs')
const POLICY_PATH = path.join(REPO_ROOT, '.guardrails', 'mutation-policy.json')
const BASELINE_PATH = path.join(REPO_ROOT, '.guardrails', 'mutation-baseline.json')

const {
  classifyModuleTier,
  evaluateModuleRatchet,
  evaluateMutationRatchet,
  loadJsonFile,
  mutatedClassToRepoPath,
  parsePitestXmlModules,
  parsePitestXmlSummary,
  parseStrykerJsonModules,
  selectJavaTargetClasses,
  selectTargetModules,
  selectTsTargetFiles,
  truncateScore,
} = await import(pathToFileURL(SCRIPT_PATH).href)

test('策略文件分层与精确路径优先于目录排除', () => {
  const policy = loadJsonFile(POLICY_PATH)
  assert.equal(policy.schemaVersion, 1)
  assert.equal(policy.tier1Floor, 70)
  assert.equal(policy.ts.tier1.length, 11)

  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/config/SlowSqlInterceptor.java', 'java', policy), 1)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/service/FileStorageService.java', 'java', policy), 1)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/service/StatsService.java', 'java', policy), 1)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/service/AdminUserService.java', 'java', policy), 1)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/security/JwtUtils.java', 'java', policy), 1)

  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/service/AppointmentService.java', 'java', policy), 2)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/controller/client/AppointmentController.java', 'java', policy), 2)

  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/vo/DoctorVo.java', 'java', policy), 3)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/dto/NoticeForm.java', 'java', policy), 3)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/entity/Pet.java', 'java', policy), 3)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/props/AppProperties.java', 'java', policy), 3)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/domain/enums/PayStatus.java', 'java', policy), 3)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/security/package-info.java', 'java', policy), 3)

  const syntheticPolicy = {
    java: {
      tier1: ['backend/src/main/java/com/yuzhua/config/SlowSqlInterceptor.java'],
      tier2: [],
      tier3: ['backend/src/main/java/com/yuzhua/config/**'],
    },
  }
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/config/SlowSqlInterceptor.java', 'java', syntheticPolicy), 1)
  assert.equal(classifyModuleTier('backend/src/main/java/com/yuzhua/config/OpenApiConfig.java', 'java', syntheticPolicy), 3)

  assert.equal(classifyModuleTier('frontend/src/api/http.ts', 'ts', policy), 1)
  assert.equal(classifyModuleTier('frontend/src/utils/tableDensity.ts', 'ts', policy), 1)
  assert.equal(classifyModuleTier('frontend/src/utils/format.ts', 'ts', policy), 2)
  assert.equal(classifyModuleTier('frontend/src/stores/session.ts', 'ts', policy), 2)
  assert.equal(classifyModuleTier('frontend/src/api/admin.ts', 'ts', policy), 3)
  assert.equal(classifyModuleTier('frontend/src/api/schema.d.ts', 'ts', policy), 3)
  assert.equal(classifyModuleTier('frontend/src/utils/extra.d.ts', 'ts', policy), 3)
})

test('分数向下截断两位小数，避免四舍五入引发零改动自失败', () => {
  assert.equal(truncateScore(38, 48), 79.16)
  assert.equal(truncateScore(5, 7), 71.42)
  assert.equal(truncateScore(2, 3), 66.66)
  assert.equal(truncateScore(0, 0), 100)
})

test('双条件棘轮边界：分母收缩放行、新增存活失败、低于底线失败、无基线按 floor 校验', () => {
  const baselineEntry = { tier: 1, floor: 70, baseline: 85.71, baselineSurvived: 3 }

  const shrunkOk = evaluateModuleRatchet({
    modulePath: 'frontend/src/utils/noticeDraftRules.ts',
    tier: 1,
    stats: { total: 18, killed: 15, survived: 3, survivedLines: [12, 18, 20] },
    baselineEntry,
    defaultFloor: 70,
  })
  assert.equal(shrunkOk.passed, true)
  assert.equal(shrunkOk.scorePct, 83.33)
  assert.equal(shrunkOk.reason, 'pass-survived-non-increasing')

  const regressedFail = evaluateModuleRatchet({
    modulePath: 'frontend/src/utils/noticeDraftRules.ts',
    tier: 1,
    stats: { total: 22, killed: 18, survived: 4, survivedLines: [12, 18, 20, 25] },
    baselineEntry,
    defaultFloor: 70,
  })
  assert.equal(regressedFail.passed, false)
  assert.equal(regressedFail.scorePct, 81.81)
  assert.equal(regressedFail.reason, 'fail-ratchet-regression')

  const expandedPass = evaluateModuleRatchet({
    modulePath: 'frontend/src/utils/noticeDraftRules.ts',
    tier: 1,
    stats: { total: 29, killed: 25, survived: 4, survivedLines: [12, 18, 20, 30] },
    baselineEntry,
    defaultFloor: 70,
  })
  assert.equal(expandedPass.passed, true)
  assert.equal(expandedPass.scorePct, 86.2)
  assert.equal(expandedPass.reason, 'pass-baseline')

  const belowFloorFail = evaluateModuleRatchet({
    modulePath: 'frontend/src/utils/noticeDraftRules.ts',
    tier: 1,
    stats: { total: 9, killed: 6, survived: 3, survivedLines: [1, 2, 3] },
    baselineEntry,
    defaultFloor: 70,
  })
  assert.equal(belowFloorFail.passed, false)
  assert.equal(belowFloorFail.scorePct, 66.66)
  assert.equal(belowFloorFail.reason, 'fail-below-floor')

  const noBaselinePass = evaluateModuleRatchet({
    modulePath: 'frontend/src/utils/newCore.ts',
    tier: 1,
    stats: { total: 10, killed: 7, survived: 3, survivedLines: [4, 5, 6] },
    baselineEntry: null,
    defaultFloor: 70,
  })
  assert.equal(noBaselinePass.passed, true)
  assert.equal(noBaselinePass.reason, 'pass-floor-no-baseline')

  const noBaselineFail = evaluateModuleRatchet({
    modulePath: 'frontend/src/utils/newCore.ts',
    tier: 1,
    stats: { total: 100, killed: 69, survived: 31, survivedLines: [1] },
    baselineEntry: null,
    defaultFloor: 70,
  })
  assert.equal(noBaselineFail.passed, false)
  assert.equal(noBaselineFail.reason, 'fail-below-floor')
})

test('PIT XML 解析：剥离 $ 内部类后缀聚合到主类并计入 TIMED_OUT 击杀', () => {
  assert.equal(
    mutatedClassToRepoPath('com.yuzhua.security.JwtUtils$Inner$1'),
    'backend/src/main/java/com/yuzhua/security/JwtUtils.java'
  )
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<mutations>
  <mutation detected='true' status='KILLED'><mutatedClass>com.yuzhua.security.JwtUtils</mutatedClass><lineNumber>18</lineNumber></mutation>
  <mutation detected='true' status='TIMED_OUT'><mutatedClass>com.yuzhua.security.JwtUtils$Parser</mutatedClass><lineNumber>42</lineNumber></mutation>
  <mutation detected='false' status='SURVIVED'><mutatedClass>com.yuzhua.security.JwtUtils$1</mutatedClass><lineNumber>55</lineNumber></mutation>
  <mutation detected='false' status='NO_COVERAGE'><mutatedClass>com.yuzhua.security.JwtUtils</mutatedClass><lineNumber>70</lineNumber></mutation>
  <mutation detected='false' status='SURVIVED'><mutatedClass>com.yuzhua.service.AppointmentService</mutatedClass><lineNumber>99</lineNumber></mutation>
</mutations>`

  const modules = parsePitestXmlModules(xml)
  const jwt = modules['backend/src/main/java/com/yuzhua/security/JwtUtils.java']
  assert.deepEqual(jwt, {
    total: 4,
    killed: 2,
    survived: 2,
    scorePct: 50,
    survivedLines: [55, 70],
  })

  const summary = parsePitestXmlSummary(xml)
  assert.deepEqual(summary, { total: 5, killed: 2, survived: 3, scorePct: 40 })
})

test('Stryker JSON 解析与 nightly 模式：仅对 Tier-1 判红，Tier-2 仅输出观测分与存活行', () => {
  const policy = loadJsonFile(POLICY_PATH)
  const baseline = loadJsonFile(BASELINE_PATH)
  assert.equal(baseline.schemaVersion, 1)

  const strykerJson = JSON.stringify({
    files: {
      'src/utils/idempotencyKey.ts': {
        mutants: [
          { status: 'Killed', location: { start: { line: 3 } } },
          { status: 'Timeout', location: { start: { line: 4 } } },
          { status: 'Killed', location: { start: { line: 5 } } },
          { status: 'Killed', location: { start: { line: 6 } } },
          { status: 'Killed', location: { start: { line: 7 } } },
          { status: 'Survived', location: { start: { line: 10 } } },
          { status: 'Survived', location: { start: { line: 12 } } },
          { status: 'Ignored', location: { start: { line: 15 } } },
          { status: 'CompileError', location: { start: { line: 16 } } },
        ],
      },
      'src/utils/format.ts': {
        mutants: [
          { status: 'Killed', location: { start: { line: 5 } } },
          { status: 'Survived', location: { start: { line: 18 } } },
          { status: 'NoCoverage', location: { start: { line: 22 } } },
        ],
      },
    },
  })

  const moduleStats = parseStrykerJsonModules(strykerJson)
  const evaluation = evaluateMutationRatchet({
    targetPaths: ['frontend/src/utils/idempotencyKey.ts', 'frontend/src/utils/format.ts'],
    moduleStats,
    lang: 'ts',
    policy,
    baseline,
    scope: 'nightly',
    defaultFloor: 70,
  })
  assert.equal(evaluation.passed, true)
  assert.deepEqual(evaluation.tier1Failed, [])

  const t1 = evaluation.modules.find((m) => m.path === 'frontend/src/utils/idempotencyKey.ts')
  const t2 = evaluation.modules.find((m) => m.path === 'frontend/src/utils/format.ts')
  assert.equal(t1?.scorePct, 71.42)
  assert.deepEqual(t1?.survivedLines, [10, 12])
  assert.equal(t2?.tier, 2)
  assert.equal(t2?.passed, true)
  assert.equal(t2?.scorePct, 33.33)
  assert.deepEqual(t2?.survivedLines, [18, 22])
})

test('PR 与 nightly 目标选择，以及无 Tier-1 变更时零变更短路并输出 JSON 报告', () => {
  const policy = loadJsonFile(POLICY_PATH)
  const mixedFiles = [
    'backend/src/main/java/com/yuzhua/service/AppointmentService.java',
    'backend/src/main/java/com/yuzhua/service/FileStorageService.java',
    'backend/src/main/java/com/yuzhua/vo/DoctorVo.java',
    'backend/src/main/java/com/yuzhua/security/package-info.java',
    'frontend/src/utils/format.ts',
    'frontend/src/utils/allergy.ts',
    'frontend/src/api/admin.ts',
  ]

  assert.deepEqual(selectJavaTargetClasses(mixedFiles, policy, 'pr'), [
    'com.yuzhua.service.FileStorageService*',
  ])
  assert.deepEqual(selectJavaTargetClasses(mixedFiles, policy, 'nightly'), [
    'com.yuzhua.service.AppointmentService*',
    'com.yuzhua.service.FileStorageService*',
  ])
  assert.deepEqual(selectTsTargetFiles(mixedFiles, policy, 'pr'), ['src/utils/allergy.ts'])
  assert.deepEqual(selectTargetModules({ files: mixedFiles, lang: 'ts', scope: 'nightly', policy }), [
    'frontend/src/utils/allergy.ts',
    'frontend/src/utils/format.ts',
  ])

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mutation-skip-'))
  try {
    fs.mkdirSync(path.join(tmpDir, '.guardrails'), { recursive: true })
    fs.copyFileSync(POLICY_PATH, path.join(tmpDir, '.guardrails', 'mutation-policy.json'))
    fs.copyFileSync(BASELINE_PATH, path.join(tmpDir, '.guardrails', 'mutation-baseline.json'))

    const git = (...args) => spawnSync('git', ['-C', tmpDir, ...args], { encoding: 'utf8' })
    git('init')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
    fs.mkdirSync(path.join(tmpDir, 'frontend', 'src', 'utils'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'frontend', 'src', 'utils', 'format.ts'), 'export const x = 1\n')
    git('add', '.')
    git('commit', '-m', 'init')
    fs.writeFileSync(path.join(tmpDir, 'frontend', 'src', 'utils', 'format.ts'), 'export const x = 2\n')
    git('add', '.')
    git('commit', '-m', 'change tier2 only')

    const reportPath = path.join(tmpDir, 'out', 'mutation-report.json')
    const res = spawnSync(
      process.execPath,
      [
        SCRIPT_PATH,
        '--lang', 'ts',
        '--scope', 'pr',
        '--repo', tmpDir,
        '--base', 'HEAD~1',
        '--head', 'HEAD',
        '--mode', 'enforce',
        '--report-out', reportPath,
      ],
      { encoding: 'utf8' }
    )
    assert.equal(res.status, 0, res.stderr || res.stdout)
    assert.match(res.stdout, /0 target modules \(short-circuit\)/)
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'))
    assert.equal(report.skipped, true)
    assert.equal(report.passed, true)
    assert.deepEqual(report.modules, [])
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
