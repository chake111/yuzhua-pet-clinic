import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

function findRepoRoot(startDir) {
  let dir = startDir
  while (true) {
    if (fs.existsSync(path.join(dir, 'tools', 'check-diff-coverage.mjs'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) throw new Error('Cannot locate tools/check-diff-coverage.mjs')
    dir = parent
  }
}

const REPO_ROOT = findRepoRoot(fileURLToPath(new URL('.', import.meta.url)))
const SCRIPT_PATH = path.join(REPO_ROOT, 'tools', 'check-diff-coverage.mjs')
const {
  worktreeDiff,
  refreshCoverage,
  evaluateDiffCoverage,
  formatReport,
  isTargetSourceFile,
  parseDiffAddedLines,
  parseJacocoXml,
  parseLcov
} = await import(pathToFileURL(SCRIPT_PATH).href)

test('前端新增分层和既有状态层都纳入增量覆盖率', () => {
  for (const layer of ['domain', 'realtime', 'composables', 'stores']) {
    assert.equal(isTargetSourceFile('frontend/src/' + layer + '/logic.ts', 'ts'), true, layer)
  }
})

const SAMPLE_JACOCO = `<?xml version="1.0" encoding="UTF-8"?>
<report name="yuzhua-backend">
  <package name="com/yuzhua/service">
    <sourcefile name="AppointmentService.java">
      <line nr="40" mi="0" ci="3" mb="0" cb="0"/>
      <line nr="41" mi="0" ci="5" mb="0" cb="0"/>
      <line nr="42" mi="0" ci="2" mb="0" cb="0"/>
      <line nr="43" mi="0" ci="4" mb="0" cb="0"/>
      <line nr="44" mi="4" ci="0" mb="0" cb="0"/>
    </sourcefile>
  </package>
  <package name="com/yuzhua/vo">
    <sourcefile name="DoctorVo.java">
      <line nr="10" mi="1" ci="0" mb="0" cb="0"/>
    </sourcefile>
  </package>
  <package name="com/yuzhua/entity">
    <sourcefile name="Pet.java">
      <line nr="12" mi="1" ci="0" mb="0" cb="0"/>
    </sourcefile>
  </package>
  <package name="com/yuzhua/props">
    <sourcefile name="AppProperties.java">
      <line nr="15" mi="1" ci="0" mb="0" cb="0"/>
    </sourcefile>
  </package>
  <package name="com/yuzhua/dto">
    <sourcefile name="NoticeForm.java">
      <line nr="10" mi="1" ci="0" mb="0" cb="0"/>
    </sourcefile>
  </package>
  <package name="com/yuzhua/config">
    <sourcefile name="OpenApiConfig.java">
      <line nr="20" mi="1" ci="0" mb="0" cb="0"/>
    </sourcefile>
  </package>
</report>`

const SAMPLE_LCOV = [
  'TN:',
  'SF:src\\domain\\paymentDeadline.ts',
  'DA:10,2',
  'DA:11,2',
  'DA:12,1',
  'DA:13,1',
  'DA:14,0',
  'end_of_record',
  'TN:',
  'SF:src/api/types.ts',
  'DA:5,0',
  'end_of_record',
  'TN:',
  'SF:src/api/schema.d.ts',
  'DA:8,0',
  'end_of_record'
].join('\n')

test('JaCoCo XML：新增可执行行 >= 80% 时 PASS，< 80% 时 FAIL 并列明未覆盖行号', () => {
  const diffPass = [
    'diff --git a/backend/src/main/java/com/yuzhua/service/AppointmentService.java b/backend/src/main/java/com/yuzhua/service/AppointmentService.java',
    '--- a/backend/src/main/java/com/yuzhua/service/AppointmentService.java',
    '+++ b/backend/src/main/java/com/yuzhua/service/AppointmentService.java',
    '@@ -39,0 +40,5 @@ public class AppointmentService {',
    '+line40',
    '+line41',
    '+line42',
    '+line43',
    '+line44'
  ].join('\n')

  const coverageMap = parseJacocoXml(SAMPLE_JACOCO)
  const passReport = evaluateDiffCoverage({
    diffMap: parseDiffAddedLines(diffPass),
    coverageMap,
    lang: 'java',
    min: 80
  })
  assert.equal(passReport.passed, true)
  assert.equal(passReport.totalCovered, 4)
  assert.equal(passReport.totalExecutable, 5)
  assert.equal(passReport.coveragePct, 80)

  const diffFail = [
    'diff --git a/backend/src/main/java/com/yuzhua/service/AppointmentService.java b/backend/src/main/java/com/yuzhua/service/AppointmentService.java',
    '--- a/backend/src/main/java/com/yuzhua/service/AppointmentService.java',
    '+++ b/backend/src/main/java/com/yuzhua/service/AppointmentService.java',
    '@@ -40,0 +41 @@',
    '+line41',
    '@@ -43,0 +44 @@',
    '+line44'
  ].join('\n')

  const failReport = evaluateDiffCoverage({
    diffMap: parseDiffAddedLines(diffFail),
    coverageMap,
    lang: 'java',
    min: 80
  })
  assert.equal(failReport.passed, false)
  assert.equal(failReport.totalCovered, 1)
  assert.equal(failReport.totalExecutable, 2)
  assert.deepEqual(failReport.files[0]?.uncoveredLines, [44])
  assert.match(formatReport(failReport), /uncovered: 44/)
})

test('Node LCOV：兼容 Windows 路径、排除 schema.d.ts 与 types.ts 并判定 >= 80% 与 < 80%', () => {
  const coverageMap = parseLcov(SAMPLE_LCOV)
  const diffPass = [
    'diff --git a/frontend/src/domain/paymentDeadline.ts b/frontend/src/domain/paymentDeadline.ts',
    '+++ b/frontend/src/domain/paymentDeadline.ts',
    '@@ -9,0 +10,5 @@',
    'diff --git a/frontend/src/api/types.ts b/frontend/src/api/types.ts',
    '+++ b/frontend/src/api/types.ts',
    '@@ -4,0 +5 @@',
    'diff --git a/frontend/src/api/schema.d.ts b/frontend/src/api/schema.d.ts',
    '+++ b/frontend/src/api/schema.d.ts',
    '@@ -7,0 +8 @@'
  ].join('\n')

  const passReport = evaluateDiffCoverage({
    diffMap: parseDiffAddedLines(diffPass),
    coverageMap,
    lang: 'ts',
    min: 80
  })
  assert.equal(passReport.passed, true)
  assert.equal(passReport.totalCovered, 4)
  assert.equal(passReport.totalExecutable, 5)
  assert.equal(passReport.files.length, 1)

  const diffFail = [
    'diff --git a/frontend/src/domain/paymentDeadline.ts b/frontend/src/domain/paymentDeadline.ts',
    '+++ b/frontend/src/domain/paymentDeadline.ts',
    '@@ -12,0 +13,2 @@'
  ].join('\n')

  const failReport = evaluateDiffCoverage({
    diffMap: parseDiffAddedLines(diffFail),
    coverageMap,
    lang: 'ts',
    min: 80
  })
  assert.equal(failReport.passed, false)
  assert.equal(failReport.coveragePct, 50)
  assert.deepEqual(failReport.files[0]?.uncoveredLines, [14])
})

test('零可执行增量行（纯 record VO、dto/entity/props、package-info、Vue/文档或删除行）短路 PASS', () => {
  const diffNonExec = [
    'diff --git a/backend/src/main/java/com/yuzhua/vo/DoctorVo.java b/backend/src/main/java/com/yuzhua/vo/DoctorVo.java',
    '+++ b/backend/src/main/java/com/yuzhua/vo/DoctorVo.java',
    '@@ -9,0 +10 @@',
    'diff --git a/backend/src/main/java/com/yuzhua/dto/NoticeForm.java b/backend/src/main/java/com/yuzhua/dto/NoticeForm.java',
    '+++ b/backend/src/main/java/com/yuzhua/dto/NoticeForm.java',
    '@@ -9,0 +10 @@',
    'diff --git a/backend/src/main/java/com/yuzhua/entity/Pet.java b/backend/src/main/java/com/yuzhua/entity/Pet.java',
    '+++ b/backend/src/main/java/com/yuzhua/entity/Pet.java',
    '@@ -11,0 +12 @@',
    'diff --git a/backend/src/main/java/com/yuzhua/props/AppProperties.java b/backend/src/main/java/com/yuzhua/props/AppProperties.java',
    '+++ b/backend/src/main/java/com/yuzhua/props/AppProperties.java',
    '@@ -14,0 +15 @@',
    'diff --git a/backend/src/main/java/com/yuzhua/service/package-info.java b/backend/src/main/java/com/yuzhua/service/package-info.java',
    '+++ b/backend/src/main/java/com/yuzhua/service/package-info.java',
    '@@ -1,0 +1 @@',
    'diff --git a/backend/src/main/java/com/yuzhua/service/AppointmentService.java b/backend/src/main/java/com/yuzhua/service/AppointmentService.java',
    '+++ b/backend/src/main/java/com/yuzhua/service/AppointmentService.java',
    '@@ -10,2 +10,0 @@'
  ].join('\n')

  const report = evaluateDiffCoverage({
    diffMap: parseDiffAddedLines(diffNonExec),
    coverageMap: parseJacocoXml(SAMPLE_JACOCO),
    lang: 'java',
    min: 80
  })
  assert.equal(report.passed, true)
  assert.equal(report.totalExecutable, 0)
  assert.match(formatReport(report), /0 executable diff lines/)
})

test('缺失覆盖率记录的业务文件失败，已报告的 config 文件纳入覆盖率', () => {
  const config = 'backend/src/main/java/com/yuzhua/config/OpenApiConfig.java'
  const missing = 'backend/src/main/java/com/yuzhua/service/NewService.java'
  const report = evaluateDiffCoverage({
    diffMap: new Map([[config, new Set([20])], [missing, new Set([1, 2])]]),
    coverageMap: parseJacocoXml(SAMPLE_JACOCO),
    lang: 'java'
  })
  assert.equal(report.passed, false)
  assert.equal(report.totalExecutable, 3)
  assert.match(formatReport(report), /UNTRACKED_IN_COVERAGE.*NewService\.java/)
})

test('TS 缺失覆盖率时，纯类型通过，可执行行触发拦截', () => {
  const typesFile = 'frontend/src/utils/newTypes.ts'
  const logicFile = 'frontend/src/utils/newLogic.ts'
  const diffMap = new Map([[typesFile, new Set([1])], [logicFile, new Set([2])]])
  const sources = new Map([
    [typesFile, 'export type State = { code: number }\n'],
    [logicFile, 'export type State = { code: number }\nexport const code = 2\n']
  ])
  const report = evaluateDiffCoverage({
    diffMap, coverageMap: new Map(), lang: 'ts', readSource: (file) => sources.get(file)
  })
  assert.equal(report.passed, false)
  assert.deepEqual(report.files.map((entry) => entry.file), [logicFile])
  assert.deepEqual(report.files[0]?.uncoveredLines, [2])
})

test('工作区按共同祖先比较，纳入暂存、未暂存和新文件，拒绝旧报告及采样中改动', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worktree-cov-'))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
  const root = 'frontend/src/utils/'
  const write = (file, n) => fs.writeFileSync(path.join(dir, root, file), 'export const x = ' + n)
  try {
    git('init', '-b', 'main')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
    fs.mkdirSync(path.join(dir, root), { recursive: true })
    write('old.ts', 1)
    write('upstream.ts', 1)
    git('add', '.')
    git('commit', '-m', 'init')
    git('branch', 'topic')
    write('upstream.ts', 2)
    git('commit', '-am', 'upstream')
    git('switch', 'topic')
    write('staged.ts', 3)
    git('add', '.')
    write('old.ts', 4)
    write('new.ts', 5)
    write('types.d.ts', 6)
    const files = worktreeDiff(dir, 'main', 'ts')
    assert.deepEqual([...files.keys()].sort(), ['new.ts', 'old.ts', 'staged.ts'].map(f => root + f))
    const report = path.join(dir, 'old.info')
    fs.writeFileSync(report, 'SF:src/utils/old.ts\nDA:1,1\n')
    assert.throws(() => refreshCoverage(dir, 'ts', report, () => {}), /not regenerated/)
    fs.utimesSync(report, 1, 1)
    assert.throws(() => refreshCoverage(dir, 'ts', report, () => {
      write('old.ts', 7)
      fs.appendFileSync(report, 'end_of_record\n')
    }), /Source changed/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI 端到端：在临时 Git 仓库分别验证 --lang ts PASS(exit 0) 与 FAIL(exit 1)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-cov-'))
  try {
    const git = (...args) => execFileSync('git', ['-C', tmpDir, ...args], { encoding: 'utf8' })
    git('init')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')

    const utilDir = path.join(tmpDir, 'frontend', 'src', 'utils')
    fs.mkdirSync(utilDir, { recursive: true })
    const targetFile = path.join(utilDir, 'calc.ts')
    fs.writeFileSync(targetFile, 'export const a = 1\n')
    git('add', '.')
    git('commit', '-m', 'init')

    fs.writeFileSync(
      targetFile,
      [
        'export const a = 1',
        'export function sum(x: number, y: number): number {',
        '  if (x < 0) return y',
        '  return x + y',
        '}'
      ].join('\n') + '\n'
    )
    git('add', '.')
    git('commit', '-m', 'add sum')

    const lcovPass = path.join(tmpDir, 'pass.lcov')
    fs.writeFileSync(lcovPass, ['SF:src/utils/calc.ts', 'DA:2,1', 'DA:3,1', 'DA:4,1', 'DA:5,1', 'end_of_record'].join('\n'))
    const okRes = spawnSync(process.execPath, [
      SCRIPT_PATH,
      '--lang', 'ts',
      '--lcov', lcovPass,
      '--repo', tmpDir,
      '--base', 'HEAD~1',
      '--head', 'HEAD',
      '--min', '80'
    ], { encoding: 'utf8' })
    assert.equal(okRes.status, 0)
    assert.match(okRes.stdout, /PASS/)

    const lcovFail = path.join(tmpDir, 'fail.lcov')
    fs.writeFileSync(lcovFail, ['SF:src/utils/calc.ts', 'DA:2,1', 'DA:3,0', 'DA:4,0', 'DA:5,0', 'end_of_record'].join('\n'))
    const failRes = spawnSync(process.execPath, [
      SCRIPT_PATH,
      '--lang', 'ts',
      '--lcov', lcovFail,
      '--repo', tmpDir,
      '--base', 'HEAD~1',
      '--head', 'HEAD',
      '--min', '80'
    ], { encoding: 'utf8' })
    assert.equal(failRes.status, 1)
    assert.match(failRes.stdout, /FAIL/)
    assert.match(failRes.stdout, /uncovered: 3,4,5/)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
