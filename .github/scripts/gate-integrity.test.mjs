import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { analyzeIntegrityDiff, runCheckGateIntegrity } from './check-gate-integrity.mjs'

const REPO_ROOT = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '../..'
)

function makeBaseline(modules) {
  return {
    schemaVersion: 1,
    updatedAt: '2026-11-30',
    evidenceCommit: '8d20cfa',
    modules,
  }
}

function makePolicy({ tier1Floor = 70, javaTier1 = ['com.yuzhua.security/**'], tsTier1 = ['frontend/src/utils/tableDensity.ts'] } = {}) {
  return {
    schemaVersion: 1,
    tier1Floor,
    java: { tier1: javaTier1, tier2: ['com.yuzhua.service/**'], tier3: ['com.yuzhua.vo/**'] },
    ts: { tier1: tsTier1, tier2: ['frontend/src/stores/*.ts'], tier3: ['frontend/src/api/types.ts'] },
  }
}

function createTempRepoWithGuardrails({ policy, baseline }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-gate-integrity-'))
  const git = (...args) => execFileSync('git', ['-C', tmpDir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  git('init')
  git('config', 'user.email', 'bot@example.com')
  git('config', 'user.name', 'Bot')
  fs.mkdirSync(path.join(tmpDir, '.guardrails'), { recursive: true })
  fs.writeFileSync(path.join(tmpDir, '.guardrails/suppression-budget.json'), JSON.stringify({ backend_main: 0, frontend_src: 0, backend_test: 15 }))
  fs.writeFileSync(path.join(tmpDir, '.guardrails/mutation-policy.json'), JSON.stringify(policy))
  fs.writeFileSync(path.join(tmpDir, '.guardrails/mutation-baseline.json'), JSON.stringify(baseline))
  git('add', '.')
  git('commit', '-m', 'base')
  const baseSha = git('rev-parse', 'HEAD').trim()
  return { tmpDir, git, baseSha }
}

function startLabelServer(events) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url.includes('/events')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(events))
        return
      }
      res.writeHead(404).end()
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(r)),
      })
    })
  })
}

test('mutation-baseline.json: blocks lowered baseline/floor, increased baselineSurvived, or removed key; allows raising baseline', () => {
  const base = makeBaseline({
    'frontend/src/utils/tableDensity.ts': { tier: 1, floor: 70, baseline: 97.75, baselineSurvived: 2 },
    'frontend/src/api/http.ts': { tier: 1, floor: 70, baseline: 80.0, baselineSurvived: 40 },
  })

  const loweredBaseline = analyzeIntegrityDiff({
    diffText: '',
    baseMutationBaseline: base,
    headMutationBaseline: makeBaseline({
      'frontend/src/utils/tableDensity.ts': { tier: 1, floor: 70, baseline: 95.0, baselineSurvived: 2 },
      'frontend/src/api/http.ts': { tier: 1, floor: 70, baseline: 80.0, baselineSurvived: 40 },
    }),
  })
  assert.equal(loweredBaseline.requiresBudgetApproval, true)

  const loweredFloor = analyzeIntegrityDiff({
    diffText: '',
    baseMutationBaseline: base,
    headMutationBaseline: makeBaseline({
      'frontend/src/utils/tableDensity.ts': { tier: 1, floor: 65, baseline: 97.75, baselineSurvived: 2 },
      'frontend/src/api/http.ts': { tier: 1, floor: 70, baseline: 80.0, baselineSurvived: 40 },
    }),
  })
  assert.equal(loweredFloor.requiresBudgetApproval, true)

  const raisedSurvived = analyzeIntegrityDiff({
    diffText: '',
    baseMutationBaseline: base,
    headMutationBaseline: makeBaseline({
      'frontend/src/utils/tableDensity.ts': { tier: 1, floor: 70, baseline: 97.75, baselineSurvived: 3 },
      'frontend/src/api/http.ts': { tier: 1, floor: 70, baseline: 80.0, baselineSurvived: 40 },
    }),
  })
  assert.equal(raisedSurvived.requiresBudgetApproval, true)

  const removedModule = analyzeIntegrityDiff({
    diffText: '',
    baseMutationBaseline: base,
    headMutationBaseline: makeBaseline({
      'frontend/src/utils/tableDensity.ts': { tier: 1, floor: 70, baseline: 97.75, baselineSurvived: 2 },
    }),
  })
  assert.equal(removedModule.requiresBudgetApproval, true)

  const tightened = analyzeIntegrityDiff({
    diffText: '',
    baseMutationBaseline: base,
    headMutationBaseline: makeBaseline({
      'frontend/src/utils/tableDensity.ts': { tier: 1, floor: 75, baseline: 98.5, baselineSurvived: 1 },
      'frontend/src/api/http.ts': { tier: 1, floor: 70, baseline: 85.0, baselineSurvived: 30 },
      'frontend/src/utils/allergy.ts': { tier: 1, floor: 70, baseline: 97.87, baselineSurvived: 1 },
    }),
  })
  assert.equal(tightened.requiresBudgetApproval, false)
  assert.equal(tightened.ok, true)
})

test('mutation-policy.json: blocks demoting Tier-1 module or lowering tier1Floor; allows promoting to Tier-1', () => {
  const base = makePolicy()

  const demotedTs = analyzeIntegrityDiff({
    diffText: '',
    baseMutationPolicy: base,
    headMutationPolicy: makePolicy({ tsTier1: [] }),
  })
  assert.equal(demotedTs.requiresBudgetApproval, true)

  const demotedJava = analyzeIntegrityDiff({
    diffText: '',
    baseMutationPolicy: base,
    headMutationPolicy: makePolicy({ javaTier1: [] }),
  })
  assert.equal(demotedJava.requiresBudgetApproval, true)

  const loweredFloor = analyzeIntegrityDiff({
    diffText: '',
    baseMutationPolicy: base,
    headMutationPolicy: makePolicy({ tier1Floor: 60 }),
  })
  assert.equal(loweredFloor.requiresBudgetApproval, true)

  const promoted = analyzeIntegrityDiff({
    diffText: '',
    baseMutationPolicy: base,
    headMutationPolicy: makePolicy({
      tier1Floor: 75,
      tsTier1: ['frontend/src/utils/tableDensity.ts', 'frontend/src/utils/allergy.ts'],
    }),
  })
  assert.equal(promoted.requiresBudgetApproval, false)
})

test('-DexcludedGroups=meta is blocked in workflows/pom/package.json/tools but allowed in docs and markdown', () => {
  const blockedTargets = [
    '.github/workflows/ci.yml',
    'backend/pom.xml',
    'frontend/package.json',
    'tools/run-incremental-mutation.mjs',
  ]
  for (const file of blockedTargets) {
    const diffText = [
      `diff --git a/${file} b/${file}`,
      `--- a/${file}`,
      `+++ b/${file}`,
      '@@ -1,1 +1,1 @@',
      '-mvn test',
      '+mvn test -DexcludedGroups=meta',
    ].join('\n')
    const res = analyzeIntegrityDiff({ diffText })
    assert.equal(res.ok, false, `expected ${file} to reject -DexcludedGroups=meta`)
    assert.ok(res.errors.some((e) => e.includes('-DexcludedGroups=meta')))
  }

  const allowedDocs = [
    'AGENTS.md',
    'docs/工程规范与门禁说明.md',
    'README.md',
  ]
  for (const file of allowedDocs) {
    const diffText = [
      `diff --git a/${file} b/${file}`,
      `--- a/${file}`,
      `+++ b/${file}`,
      '@@ -1,1 +1,1 @@',
      '-mvn test',
      '+L0: `mvn test -DexcludedGroups=meta`',
    ].join('\n')
    const res = analyzeIntegrityDiff({ diffText })
    assert.equal(res.ok, true, `expected ${file} to allow documenting -DexcludedGroups=meta`)
  }
})

test('GUARDRAIL_TEST_PREFIXES protects contract, frontend meta tests, mutation-policy, and collect-test-metrics tests', () => {
  const protectedFiles = [
    'backend/src/test/java/com/yuzhua/contract/OpenApiContractTest.java',
    'frontend/tests/meta/eslint-rules.test.mjs',
    'frontend/tests/meta/comment-guard.test.mjs',
    'frontend/tests/mutation-policy.test.mjs',
    'frontend/tests/collect-test-metrics.test.mjs',
  ]
  for (const file of protectedFiles) {
    const delDiff = [
      `diff --git a/${file} b/${file}`,
      `--- a/${file}`,
      `+++ b/${file}`,
      '@@ -10,3 +10,0 @@',
      '-test("enforces guardrail", () => {',
      '-  assert.throws(() => validate())',
      '-})',
    ].join('\n')
    const res = analyzeIntegrityDiff({ diffText: delDiff })
    assert.equal(res.ok, false, `expected ${file} test deletion to fail`)
  }
})

test('runCheckGateIntegrity enforces guardrail:budget-approved human actor when mutation baseline is lowered', async () => {
  const policy = makePolicy()
  const baseline = makeBaseline({
    'frontend/src/utils/tableDensity.ts': { tier: 1, floor: 70, baseline: 97.75, baselineSurvived: 2 },
  })
  const { tmpDir, git, baseSha } = createTempRepoWithGuardrails({ policy, baseline })
  const maintainersPath = path.join(REPO_ROOT, '.guardrails/human-maintainers.json')

  const server = await startLabelServer([
    {
      event: 'labeled',
      label: { name: 'guardrail:budget-approved' },
      actor: { login: 'chake111', type: 'User' },
      created_at: '2026-11-30T10:00:00Z',
    },
  ])

  try {
    fs.writeFileSync(
      path.join(tmpDir, '.guardrails/mutation-baseline.json'),
      JSON.stringify(
        makeBaseline({
          'frontend/src/utils/tableDensity.ts': { tier: 1, floor: 70, baseline: 90.0, baselineSurvived: 2 },
        })
      )
    )
    git('add', '.')
    git('commit', '-m', 'lower baseline')
    const headSha = git('rev-parse', 'HEAD').trim()

    const noTokenRes = await runCheckGateIntegrity({ repoDir: tmpDir, baseSha, headSha, maintainersPath })
    assert.equal(noTokenRes.ok, false)
    assert.equal(noTokenRes.requiresBudgetApproval, true)

    const selfApproved = await runCheckGateIntegrity({
      repoDir: tmpDir,
      baseSha,
      headSha,
      maintainersPath,
      repoSlug: 'chake111/yuzhua-pet-clinic',
      prNumber: 99,
      prAuthor: 'chake111',
      token: 'tok',
      apiBase: server.url,
    })
    assert.equal(selfApproved.ok, false)

    const humanApproved = await runCheckGateIntegrity({
      repoDir: tmpDir,
      baseSha,
      headSha,
      maintainersPath,
      repoSlug: 'chake111/yuzhua-pet-clinic',
      prNumber: 99,
      prAuthor: 'yuzhua-ai-bot',
      token: 'tok',
      apiBase: server.url,
    })
    assert.equal(humanApproved.ok, true)
  } finally {
    await server.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
