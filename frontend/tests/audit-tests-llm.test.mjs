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
    if (fs.existsSync(path.join(dir, 'tools', 'audit-tests-llm.mjs'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) throw new Error('Cannot locate tools/audit-tests-llm.mjs')
    dir = parent
  }
}

const REPO_ROOT = findRepoRoot(fileURLToPath(new URL('.', import.meta.url)))
const SCRIPT_PATH = path.join(REPO_ROOT, 'tools', 'audit-tests-llm.mjs')
const RUBRIC_PATH = path.join(REPO_ROOT, 'tools', 'audit-tests-rubric.md')
const CONFIG_PATH = path.join(REPO_ROOT, '.guardrails', 'llm-gate-config.json')

const {
  clusterAuditFindings,
  extractTargetSignatures,
  extractTestSlices,
  runTestAudit,
  validateAuditResponse,
} = await import(pathToFileURL(SCRIPT_PATH).href)

function createTempAuditWorkspace() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-test-audit-'))
  fs.mkdirSync(path.join(tmpDir, 'frontend', 'src', 'utils'), { recursive: true })
  fs.mkdirSync(path.join(tmpDir, 'frontend', 'tests'), { recursive: true })
  fs.mkdirSync(path.join(tmpDir, '.guardrails'), { recursive: true })
  fs.mkdirSync(path.join(tmpDir, 'tools'), { recursive: true })

  fs.copyFileSync(RUBRIC_PATH, path.join(tmpDir, 'tools', 'audit-tests-rubric.md'))
  fs.copyFileSync(CONFIG_PATH, path.join(tmpDir, '.guardrails', 'llm-gate-config.json'))

  const targetSrc = [
    '// 原因: 示例 { 干扰符号 }',
    'export function calcFee(amount, isVip) {',
    '  if (amount <= 0) return 0',
    '  return isVip ? amount * 0.8 : amount',
    '}',
    'export const MAX_FEE = 1000',
  ].join('\n')
  fs.writeFileSync(path.join(tmpDir, 'frontend', 'src', 'utils', 'fee.ts'), targetSrc, 'utf8')

  const testSrc = [
    "import assert from 'node:assert/strict'",
    "import { test } from 'node:test'",
    "import { calcFee } from '../src/utils/fee.ts'",
    "// test('commented decoy', () => { assert.equal(1, 2) })",
    "test('calcFee normal', () => {",
    '  const res = calcFee(100, false)',
    '  assert.equal(res, 100)',
    '})',
    "test('calcFee vip and zero', () => {",
    '  assert.equal(calcFee(100, true), 80)',
    '  assert.equal(calcFee(0, true), 0)',
    '})',
  ].join('\n')
  fs.writeFileSync(path.join(tmpDir, 'frontend', 'tests', 'fee.test.mjs'), testSrc, 'utf8')

  return tmpDir
}

function makeJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Map(),
    async json() {
      return body
    },
    async text() {
      return JSON.stringify(body)
    },
  }
}

function makeSampleFinding(overrides = {}) {
  return {
    file: 'frontend/tests/fee.test.mjs',
    startLine: 5,
    endLine: 8,
    testName: 'calcFee normal',
    dimension: 'MISSING_BOUNDARY_INVARIANT',
    disposition: 'MODIFY',
    severity: 'Medium',
    reason: '未覆盖负数金额与浮点精度边界',
    suggestion: '补充负数输入与边界值断言',
    ...overrides,
  }
}

function createConcurrentFetchStub(state) {
  return async (_url, init) => {
    state.inFlight++
    state.maxInFlight = Math.max(state.maxInFlight, state.inFlight)
    await new Promise((r) => setTimeout(r, 15))
    const body = JSON.parse(init.body)
    const auth = init.headers.Authorization || ''
    state.seenAuth.push(auth)
    if (auth === 'Bearer k2') state.seenExtraThinking = body.enable_thinking
    if (body.response_format?.type === 'json_schema') state.seenSchemaName = body.response_format.json_schema?.name

    const findingsByAuth = {
      'Bearer k1': [makeSampleFinding()],
      'Bearer k2': [makeSampleFinding({ startLine: 6, severity: 'High', reason: '缺少负值分支校验' })],
      'Bearer k3': [makeSampleFinding({ endLine: 7, dimension: 'WEAK_OR_EMPTY_ASSERTION', disposition: 'MERGE', severity: 'Low' })],
    }
    state.inFlight--
    return makeJsonResponse({
      choices: [{ message: { content: JSON.stringify({ findings: findingsByAuth[auth] || [] }) } }],
    })
  }
}

function createDegradedFetchStub(state) {
  return async (_url, init) => {
    const auth = init.headers.Authorization || ''
    const body = JSON.parse(init.body)
    if (auth === 'Bearer k1' && body.response_format?.type === 'json_schema') {
      return makeJsonResponse({ error: 'json_schema unsupported' }, 400)
    }
    if (auth === 'Bearer k1') {
      const payload = {
        findings: [
          makeSampleFinding({
            testName: 'calcFee @admin <script>',
            dimension: 'WEAK_OR_EMPTY_ASSERTION',
            disposition: 'REWRITE',
            severity: 'High',
            reason: '缺少 @team 关键校验 <img src=x onerror=alert(1)>',
            suggestion: '直接断言异常语义 & 状态',
          }),
        ],
      }
      return makeJsonResponse({ choices: [{ message: { content: '```json\n' + JSON.stringify(payload) + '\n```' } }] })
    }
    if (auth === 'Bearer k2') {
      state.r2Calls++
      return makeJsonResponse({ choices: [{ message: { content: 'not valid json at all' } }] })
    }
    return makeJsonResponse({ error: 'Bearer raw-tok sk-secret1234567890abcdef failed' }, 500)
  }
}

test('3-way concurrent calls forward schemaName/extra_body and aggregate consensus clusters', async () => {
  const tmpDir = createTempAuditWorkspace()
  try {
    const state = { inFlight: 0, maxInFlight: 0, seenAuth: [], seenExtraThinking: null, seenSchemaName: null }
    const outDir = path.join(tmpDir, 'out')
    const result = await runTestAudit({
      repoDir: tmpDir,
      files: ['frontend/tests/fee.test.mjs'],
      outDir,
      keysByEnv: { LLM_GATE_KEY_1: 'k1', LLM_GATE_KEY_2: 'k2', LLM_GATE_KEY_3: 'k3' },
      fetchImpl: createConcurrentFetchStub(state),
      baseDelayMs: 1,
    })

    assert.equal(result.allReviewersFailed, false)
    assert.equal(result.report.okReviewerCount, 3)
    assert.equal(state.seenAuth.length, 3)
    assert.ok(state.maxInFlight >= 2)
    assert.equal(state.seenExtraThinking, false)
    assert.equal(state.seenSchemaName, 'test_engineering_audit')
    assert.equal(result.report.clusters.length, 1)
    assert.equal(result.report.clusters[0].consensus, '3/3')
    assert.equal(result.report.clusters[0].recommendedDisposition, 'MODIFY')
    assert.equal(result.report.clusters[0].severity, 'High')
    assert.ok(fs.existsSync(path.join(outDir, 'audit-report.json')))
    assert.ok(fs.existsSync(path.join(outDir, 'audit-report.md')))
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('graceful degradation on malformed JSON / HTTP error + schema fallback + sanitization', async () => {
  const tmpDir = createTempAuditWorkspace()
  try {
    const state = { r2Calls: 0 }
    const outDir = path.join(tmpDir, 'out')
    const result = await runTestAudit({
      repoDir: tmpDir,
      files: ['frontend/tests/fee.test.mjs'],
      outDir,
      keysByEnv: { LLM_GATE_KEY_1: 'k1', LLM_GATE_KEY_2: 'k2', LLM_GATE_KEY_3: 'k3' },
      fetchImpl: createDegradedFetchStub(state),
      baseDelayMs: 1,
    })

    assert.equal(result.allReviewersFailed, false)
    assert.equal(result.report.okReviewerCount, 1)
    assert.equal(result.report.failedReviewers.length, 2)
    assert.equal(state.r2Calls, 2)
    assert.equal(result.report.clusters.length, 1)
    assert.equal(result.report.clusters[0].consensus, '1/3')

    const jsonText = fs.readFileSync(result.jsonPath, 'utf8')
    const mdText = fs.readFileSync(result.mdPath, 'utf8')
    assert.ok(jsonText.includes('@\u200badmin'))
    assert.ok(!jsonText.includes('<script>'))
    assert.ok(!jsonText.includes('raw-tok'))
    assert.ok(!jsonText.includes('sk-secret1234567890abcdef'))
    assert.ok(mdText.includes('@\u200bteam'))
    assert.ok(mdText.includes('Bearer [REDACTED]'))
    assert.ok(mdText.includes('sk-[REDACTED]'))
    assert.ok(!mdText.includes('<img'))
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('clustering by (file, line_overlap ±3) boundary and deterministic schema validation', () => {
  const f = (overrides) => makeSampleFinding({ file: 'a.test.mjs', ...overrides })
  const clustered = clusterAuditFindings(
    [
      {
        reviewerId: 'R1',
        ok: true,
        findings: [
          f({ startLine: 10, endLine: 12, testName: 't1', dimension: 'DUPLICATE_COVERAGE', disposition: 'MERGE' }),
          f({ startLine: 30, endLine: 32, testName: 't2', dimension: 'FLAKY_OR_SLOW_PATTERN', disposition: 'REWRITE', severity: 'High' }),
        ],
      },
      {
        reviewerId: 'R2',
        ok: true,
        findings: [
          f({ startLine: 15, endLine: 18, testName: 't1', dimension: 'DUPLICATE_COVERAGE', disposition: 'DELETE', severity: 'Low' }),
          f({ startLine: 36, endLine: 38, testName: 't2b', dimension: 'FLAKY_OR_SLOW_PATTERN', disposition: 'MODIFY', severity: 'Low' }),
        ],
      },
      {
        reviewerId: 'R3',
        ok: true,
        findings: [f({ startLine: 11, endLine: 13, testName: 't1', dimension: 'DUPLICATE_COVERAGE', disposition: 'MERGE', severity: 'Low' })],
      },
    ],
    3
  )

  assert.equal(clustered.length, 3)
  assert.equal(clustered[0].consensus, '3/3')
  assert.equal(clustered[0].startLine, 10)
  assert.equal(clustered[0].endLine, 18)
  assert.equal(clustered[0].recommendedDisposition, 'MERGE')
  assert.equal(clustered[1].startLine, 30)
  assert.equal(clustered[2].startLine, 36)
  assert.equal(validateAuditResponse({ findings: [], extra: 1 }).ok, false)
  assert.equal(validateAuditResponse({ findings: [f({ dimension: 'INVALID_DIM' })] }).ok, false)
})

test('dry-run slices with scanCodeLexical, attaches public signatures & metrics hotspots without network calls', async () => {
  const tmpDir = createTempAuditWorkspace()
  try {
    const metricsPath = path.join(tmpDir, 'metrics.json')
    fs.writeFileSync(
      metricsPath,
      JSON.stringify({
        slowTestsTop10: [{ name: 'calcFee normal', file: 'frontend/tests/fee.test.mjs', durationMs: 2500 }],
        modules: [{ path: 'frontend/src/utils/fee.ts', tier: 1, lineCoveragePct: 75, mutationScorePct: 60, survivedLines: [3, 4] }],
        zeroCoverageTier1: [],
      }),
      'utf8'
    )

    const rawTest = fs.readFileSync(path.join(tmpDir, 'frontend', 'tests', 'fee.test.mjs'), 'utf8')
    const slices = extractTestSlices('frontend/tests/fee.test.mjs', rawTest)
    assert.equal(slices.length, 2)
    assert.equal(slices[0].testName, 'calcFee normal')
    assert.equal(slices[1].testName, 'calcFee vip and zero')

    const sigs = extractTargetSignatures(tmpDir, 'frontend/tests/fee.test.mjs', rawTest)
    assert.equal(sigs.length, 1)
    assert.equal(sigs[0].targetFile, 'frontend/src/utils/fee.ts')
    assert.ok(sigs[0].signatures.some((s) => s.includes('export function calcFee')))

    const outDir = path.join(tmpDir, 'out-dry')
    const result = await runTestAudit({
      repoDir: tmpDir,
      files: ['frontend/tests/fee.test.mjs'],
      metricsPath: 'metrics.json',
      outDir,
      dryRun: true,
      fetchImpl: () => {
        throw new Error('fetchImpl must not be called in dry-run')
      },
    })

    assert.equal(result.report.dryRun, true)
    assert.equal(result.report.slicesCount, 2)
    assert.equal(result.report.metricsContext.slowTests.length, 1)
    assert.deepEqual(result.report.metricsContext.moduleHotspots[0].survivedLines, [3, 4])
    assert.deepEqual(fs.readdirSync(outDir).sort(), ['audit-report.json', 'audit-report.md'])
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('CLI --dry-run runs end-to-end and writes only to --out-dir', () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-audit-cli-'))
  try {
    const res = spawnSync(
      process.execPath,
      [
        SCRIPT_PATH,
        '--dry-run',
        '--files',
        'frontend/tests/allergy.test.mjs',
        '--out-dir',
        tmpOut,
      ],
      { cwd: REPO_ROOT, encoding: 'utf8' }
    )
    assert.equal(res.status, 0, res.stderr)
    assert.match(res.stdout, /\[audit-tests-llm\] dry-run:/)
    assert.deepEqual(fs.readdirSync(tmpOut).sort(), ['audit-report.json', 'audit-report.md'])
    const parsed = JSON.parse(fs.readFileSync(path.join(tmpOut, 'audit-report.json'), 'utf8'))
    assert.equal(parsed.dryRun, true)
    assert.equal(parsed.slicesCount, 4)
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true })
  }
})
