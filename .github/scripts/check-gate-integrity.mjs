#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadMaintainers, verifyLabelActor } from './verify-label-actor.mjs'

const SKIP_PATTERNS = [
  { re: /-Dcheckstyle\.skip\b/i, label: '-Dcheckstyle.skip' },
  { re: /-Dmaven\.test\.skip\b/i, label: '-Dmaven.test.skip' },
  { re: /-DskipTests\b/i, label: '-DskipTests' },
  { re: /--no-verify\b/, label: '--no-verify' },
  { re: /\bSKIP_LLM_COMMENT_GATE\b/, label: 'SKIP_LLM_COMMENT_GATE' },
]

const META_EXCLUSION_RE = /-DexcludedGroups\s*=\s*["']?meta\b/i

const GUARDRAIL_TEST_PREFIXES = [
  'backend/src/test/java/com/yuzhua/arch/',
  'backend/src/test/java/com/yuzhua/contract/',
  'frontend/tests/meta/',
  'frontend/tests/mutation-policy.test.mjs',
  'frontend/tests/collect-test-metrics.test.mjs',
  'frontend/tests/comment-guard.test.mjs',
  'frontend/tests/eslint-rules.test.mjs',
  '.github/scripts/',
]

function isGuardrailTestFile(filePath) {
  if (filePath.startsWith('.github/scripts/') && !filePath.endsWith('.test.mjs')) {
    return false
  }
  return GUARDRAIL_TEST_PREFIXES.some((p) => filePath.startsWith(p))
}

function isMetaExclusionScopedFile(filePath) {
  return (
    filePath.startsWith('.github/workflows/') ||
    filePath === 'backend/pom.xml' ||
    filePath === 'frontend/package.json' ||
    filePath.startsWith('tools/')
  )
}

function isFixtureOrSelfTest(filePath) {
  return (
    filePath.startsWith('.guardrails/redteam-fixtures/') ||
    filePath.startsWith('.guardrails/golden-comments/') ||
    filePath === '.github/scripts/check-gate-integrity.mjs' ||
    filePath === '.github/scripts/comment-gate.test.mjs' ||
    filePath === '.github/scripts/gate-integrity.test.mjs' ||
    filePath === 'frontend/tests/comment-guard.test.mjs' ||
    filePath === 'frontend/tests/eslint-rules.test.mjs' ||
    filePath === 'frontend/tests/meta/comment-guard.test.mjs' ||
    filePath === 'frontend/tests/meta/eslint-rules.test.mjs' ||
    filePath === 'backend/src/test/java/com/yuzhua/arch/CommentGuardrailsTest.java'
  )
}

function isNegativeTestLine(line) {
  return /(?:@Test|\btest\s*\(|\bit\s*\(|assertThrows|assertFalse|rejects|forbid|invalid|violation|should\s*(?:fail|reject|block))/i.test(
    line
  )
}

function bumpBalance(balanceMap, file, kind) {
  let entry = balanceMap.get(file)
  if (!entry) {
    entry = { added: 0, deleted: 0 }
    balanceMap.set(file, entry)
  }
  entry[kind] += 1
}

function inspectAddedLine(state, content) {
  const { currentFile, currentLine, errors, testCaseBalance } = state
  if (currentFile && !isFixtureOrSelfTest(currentFile)) {
    for (const pat of SKIP_PATTERNS) {
      if (pat.re.test(content)) {
        errors.push(`${currentFile}:${currentLine} — 禁止引入门禁跳过参数 ${pat.label}`)
      }
    }
    if (isMetaExclusionScopedFile(currentFile) && META_EXCLUSION_RE.test(content)) {
      errors.push(`${currentFile}:${currentLine} — 禁止在构建或 CI 配置中引入 -DexcludedGroups=meta`)
    }
  }
  if (currentFile && isGuardrailTestFile(currentFile) && /(?:@Test|\btest\s*\(|\bit\s*\()/.test(content)) {
    bumpBalance(testCaseBalance, currentFile, 'added')
  }
  state.currentLine += 1
}

function inspectDeletedLine(state, content) {
  const targetFile = state.currentFile || state.oldFile
  if (!targetFile || !isGuardrailTestFile(targetFile)) return
  if (/(?:@Test|\btest\s*\(|\bit\s*\()/.test(content)) {
    bumpBalance(state.testCaseBalance, targetFile, 'deleted')
  } else if (isNegativeTestLine(content)) {
    state.deletedNegativeLines.push({ file: targetFile, text: content.trim() })
  }
}

function handleDiffMetaLine(state, line) {
  if (line.startsWith('diff --git ')) {
    state.currentFile = ''
    state.oldFile = ''
    return true
  }
  if (line.startsWith('deleted file mode ') || line.startsWith('+++ /dev/null')) {
    if (state.oldFile && isGuardrailTestFile(state.oldFile)) {
      state.errors.push(`禁止删除门禁/负例测试文件: ${state.oldFile}`)
    }
    if (line.startsWith('+++ /dev/null')) state.currentFile = ''
    return true
  }
  if (line.startsWith('--- a/')) {
    state.oldFile = line.slice(6)
    return true
  }
  if (line.startsWith('--- /dev/null')) {
    state.oldFile = ''
    return true
  }
  if (line.startsWith('+++ b/')) {
    state.currentFile = line.slice(6)
    return true
  }
  return false
}

function scanDiffLines(diffText) {
  const state = {
    currentFile: '',
    oldFile: '',
    currentLine: 0,
    errors: [],
    testCaseBalance: new Map(),
    deletedNegativeLines: [],
  }
  for (const line of diffText.split(/\r?\n/)) {
    if (handleDiffMetaLine(state, line)) continue
    if (line.startsWith('@@ ')) {
      const m = /\+(\d+)/.exec(line)
      state.currentLine = m ? Number(m[1]) : 0
    } else if (line.startsWith('+') && !line.startsWith('+++')) {
      inspectAddedLine(state, line.slice(1))
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      inspectDeletedLine(state, line.slice(1))
    }
  }
  return state
}

function collectTestDeletionErrors(state) {
  const errors = [...state.errors]
  for (const [file, counts] of state.testCaseBalance.entries()) {
    if (counts.deleted > counts.added) {
      errors.push(
        `${file} — 禁止净删减门禁/负例测试用例（删除 ${counts.deleted} 个，新增 ${counts.added} 个）`
      )
    }
  }
  if (state.deletedNegativeLines.length > 0 && errors.length === 0) {
    for (const del of state.deletedNegativeLines) {
      const bal = state.testCaseBalance.get(del.file)
      if (!bal || bal.added === 0) {
        errors.push(`${del.file} — 疑似删减负例断言: ${del.text.slice(0, 80)}`)
      }
    }
  }
  return errors
}

function requiresSuppressionApproval(baseBudget, headBudget) {
  if (!headBudget || typeof headBudget !== 'object') return false
  const base = baseBudget && typeof baseBudget === 'object' ? baseBudget : {}
  for (const [k, headVal] of Object.entries(headBudget)) {
    if (typeof headVal !== 'number') continue
    const baseVal = typeof base[k] === 'number' ? base[k] : 0
    if (headVal > baseVal) return true
  }
  return false
}

function isMetricWeakened(baseVal, headVal, direction) {
  if (typeof baseVal !== 'number') return false
  if (typeof headVal !== 'number') return true
  return direction < 0 ? headVal < baseVal : headVal > baseVal
}

function isBaselineEntryWeakened(baseEntry, headEntry) {
  if (!headEntry || typeof headEntry !== 'object') return true
  if (isMetricWeakened(baseEntry.baseline, headEntry.baseline, -1)) return true
  if (isMetricWeakened(baseEntry.floor, headEntry.floor, -1)) return true
  if (isMetricWeakened(baseEntry.baselineSurvived, headEntry.baselineSurvived, 1)) return true
  return baseEntry.tier === 1 && headEntry.tier !== 1
}

function requiresBaselineApproval(baseBaseline, headBaseline) {
  if (!baseBaseline || typeof baseBaseline !== 'object') return false
  if (!headBaseline || typeof headBaseline !== 'object') return true
  const baseMods = baseBaseline.modules && typeof baseBaseline.modules === 'object' ? baseBaseline.modules : {}
  const headMods = headBaseline.modules && typeof headBaseline.modules === 'object' ? headBaseline.modules : {}
  for (const [modKey, baseEntry] of Object.entries(baseMods)) {
    if (!Object.hasOwn(headMods, modKey) || isBaselineEntryWeakened(baseEntry, headMods[modKey])) {
      return true
    }
  }
  return false
}

function requiresPolicyApproval(basePolicy, headPolicy) {
  if (!basePolicy || typeof basePolicy !== 'object') return false
  if (!headPolicy || typeof headPolicy !== 'object') return true
  if (typeof basePolicy.tier1Floor === 'number' && (typeof headPolicy.tier1Floor !== 'number' || headPolicy.tier1Floor < basePolicy.tier1Floor)) {
    return true
  }
  for (const lang of ['java', 'ts']) {
    const baseTier1 = Array.isArray(basePolicy[lang]?.tier1) ? basePolicy[lang].tier1 : []
    const headTier1 = new Set(Array.isArray(headPolicy[lang]?.tier1) ? headPolicy[lang].tier1 : [])
    if (baseTier1.some((mod) => !headTier1.has(mod))) return true
  }
  return false
}

/**
 * Pure diff analyzer for gate integrity checks (skip flags, scoped meta exclusions,
 * negative test deletions, suppression-budget.json, and mutation policy/baseline tampering).
 */
export function analyzeIntegrityDiff({
  diffText,
  baseBudget,
  headBudget,
  baseMutationPolicy,
  headMutationPolicy,
  baseMutationBaseline,
  headMutationBaseline,
}) {
  const state = scanDiffLines(diffText)
  const errors = collectTestDeletionErrors(state)
  const budgetReasons = []
  if (requiresSuppressionApproval(baseBudget, headBudget)) {
    budgetReasons.push('.guardrails/suppression-budget.json 配额上调')
  }
  if (requiresPolicyApproval(baseMutationPolicy, headMutationPolicy)) {
    budgetReasons.push('.guardrails/mutation-policy.json Tier-1 降层或 tier1Floor 下调')
  }
  if (requiresBaselineApproval(baseMutationBaseline, headMutationBaseline)) {
    budgetReasons.push('.guardrails/mutation-baseline.json 基线下调、删除模块键或存活上限放宽')
  }
  return {
    ok: errors.length === 0,
    errors,
    requiresBudgetApproval: budgetReasons.length > 0,
    budgetApprovalReasons: budgetReasons,
  }
}

function readGitJson(resolvedRepo, ref, relPath, fallback = null) {
  try {
    const raw = execFileSync(
      'git',
      ['-C', resolvedRepo, '-c', 'core.hooksPath=/dev/null', 'show', `${ref}:${relPath}`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    )
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

function readDiskJson(resolvedRepo, relPath) {
  const fullPath = path.join(resolvedRepo, relPath)
  if (!fs.existsSync(fullPath)) return null
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'))
}

async function verifyBudgetApproval(opts, analysis, errors) {
  if (!analysis.requiresBudgetApproval) return
  const reasonText = analysis.budgetApprovalReasons.join('、')
  if (!opts.token || !opts.repoSlug || !opts.prNumber) {
    errors.push(`检测到 ${reasonText}，但缺少 GitHub API 上下文以校验 guardrail:budget-approved 标签`)
    return
  }
  const maintainersSet = loadMaintainers(opts.maintainersPath)
  const labelRes = await verifyLabelActor({
    apiBase: opts.apiBase,
    repo: opts.repoSlug,
    issueNumber: opts.prNumber,
    labelName: 'guardrail:budget-approved',
    prAuthor: opts.prAuthor,
    maintainersSet,
    token: opts.token,
    fetchImpl: opts.fetchImpl,
  })
  if (!labelRes.ok) {
    errors.push(`禁止未经人类批准修改受保护门禁配额或变异基线（${reasonText}）: ${labelRes.reason}`)
  }
}

export async function runCheckGateIntegrity({
  repoDir = '.',
  baseSha,
  headSha = 'HEAD',
  maintainersPath,
  repoSlug,
  prNumber,
  prAuthor,
  token,
  apiBase = 'https://api.github.com',
  fetchImpl = fetch,
}) {
  const resolvedRepo = path.resolve(repoDir)
  const diffText = execFileSync(
    'git',
    ['-C', resolvedRepo, '-c', 'core.hooksPath=/dev/null', 'diff', '-U0', `${baseSha}..${headSha}`],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  )

  const analysis = analyzeIntegrityDiff({
    diffText,
    baseBudget: readGitJson(resolvedRepo, baseSha, '.guardrails/suppression-budget.json', {
      backend_main: 0,
      frontend_src: 0,
      backend_test: 15,
    }),
    headBudget: readDiskJson(resolvedRepo, '.guardrails/suppression-budget.json'),
    baseMutationPolicy: readGitJson(resolvedRepo, baseSha, '.guardrails/mutation-policy.json', null),
    headMutationPolicy: readDiskJson(resolvedRepo, '.guardrails/mutation-policy.json'),
    baseMutationBaseline: readGitJson(resolvedRepo, baseSha, '.guardrails/mutation-baseline.json', null),
    headMutationBaseline: readDiskJson(resolvedRepo, '.guardrails/mutation-baseline.json'),
  })
  const errors = [...analysis.errors]
  await verifyBudgetApproval(
    { maintainersPath, repoSlug, prNumber, prAuthor, token, apiBase, fetchImpl },
    analysis,
    errors
  )

  return {
    ok: errors.length === 0,
    errors,
    requiresBudgetApproval: analysis.requiresBudgetApproval,
  }
}

function parseCliOptions(args) {
  const flagMap = { '--repo': 'repoDir', '--base': 'baseSha', '--head': 'headSha', '--maintainers': 'maintainersPath' }
  const opts = {
    repoDir: '.',
    baseSha: process.env.BASE_SHA || '',
    headSha: process.env.HEAD_SHA || 'HEAD',
    maintainersPath: path.resolve(
      path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
      '../../.guardrails/human-maintainers.json'
    ),
  }
  for (let i = 0; i < args.length; i++) {
    const key = flagMap[args[i]]
    if (key && args[i + 1]) opts[key] = args[++i]
  }
  return opts
}

async function main() {
  const opts = parseCliOptions(process.argv.slice(2))
  if (!opts.baseSha) {
    console.error('[check-gate-integrity] 缺少 BASE_SHA / --base')
    process.exit(1)
  }

  const res = await runCheckGateIntegrity({
    ...opts,
    repoSlug: process.env.GITHUB_REPOSITORY,
    prNumber: process.env.PR_NUMBER ? Number(process.env.PR_NUMBER) : null,
    prAuthor: process.env.PR_AUTHOR,
    token: process.env.GITHUB_TOKEN,
  })

  if (!res.ok) {
    for (const err of res.errors) {
      console.error(`[check-gate-integrity] ${err}`)
    }
    process.exit(1)
  }
  console.log('[check-gate-integrity] passed')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
