#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export function normalizePath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '')
}

export function truncateScore(killed, total) {
  if (total === 0) return 100
  return Math.floor((killed * 10000) / total) / 100
}

export function loadJsonFile(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) {
    if (fallback !== null) return fallback
    throw new Error(`JSON file not found: ${filePath}`)
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function globToRegExp(pattern) {
  let out = '^'
  for (let i = 0; i < pattern.length; i++) {
    if (pattern.startsWith('**/', i)) {
      out += '(?:.*/)?'
      i += 2
    } else if (pattern.startsWith('**', i)) {
      out += '.*'
      i += 1
    } else if (pattern[i] === '*') {
      out += '[^/]*'
    } else {
      out += pattern[i].replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    }
  }
  return new RegExp(`${out}$`)
}

function matchesPattern(filePath, pattern) {
  if (!pattern.includes('*')) return filePath === pattern
  return globToRegExp(pattern).test(filePath)
}

function isFileLevelGlob(pattern) {
  return pattern.includes('*') && pattern.startsWith('**/') && !pattern.endsWith('/**')
}

export function classifyModuleTier(rawPath, lang, policy) {
  const filePath = normalizePath(rawPath)
  const lp = policy?.[lang]
  if (!lp) return null

  const exactMatch = (list) => (list || []).some((p) => !p.includes('*') && p === filePath)
  if (exactMatch(lp.tier1)) return 1
  if (exactMatch(lp.tier3)) return 3
  if (exactMatch(lp.tier2)) return 2

  if ((lp.tier3 || []).some((p) => isFileLevelGlob(p) && matchesPattern(filePath, p))) return 3
  if ((lp.tier3 || []).some((p) => p.includes('*') && !isFileLevelGlob(p) && matchesPattern(filePath, p))) return 3
  if ((lp.tier1 || []).some((p) => p.includes('*') && matchesPattern(filePath, p))) return 1
  if ((lp.tier2 || []).some((p) => p.includes('*') && matchesPattern(filePath, p))) return 2
  return null
}

export function selectTargetModules({ files, lang, scope = 'pr', policy }) {
  const allowedTiers = scope === 'nightly' ? new Set([1, 2]) : new Set([1])
  const selected = []
  for (const raw of files) {
    const p = normalizePath(raw)
    const tier = classifyModuleTier(p, lang, policy)
    if (tier !== null && allowedTiers.has(tier)) {
      selected.push(p)
    }
  }
  return [...new Set(selected)].sort()
}

export function toJavaTargetPattern(repoRelPath) {
  const prefix = 'backend/src/main/java/'
  const inner = repoRelPath.startsWith(prefix) ? repoRelPath.slice(prefix.length) : repoRelPath
  return `${inner.slice(0, -'.java'.length).replace(/\//g, '.')}*`
}

export function toTsMutatePath(repoRelPath) {
  return repoRelPath.startsWith('frontend/') ? repoRelPath.slice('frontend/'.length) : repoRelPath
}

export function selectJavaTargetClasses(files, policy, scope = 'pr') {
  return selectTargetModules({ files, lang: 'java', scope, policy }).map(toJavaTargetPattern)
}

export function selectTsTargetFiles(files, policy, scope = 'pr') {
  return selectTargetModules({ files, lang: 'ts', scope, policy }).map(toTsMutatePath)
}

export function listRepoSourceFiles(repoDir, lang) {
  const baseDir = lang === 'java'
    ? path.join(repoDir, 'backend', 'src', 'main', 'java')
    : path.join(repoDir, 'frontend', 'src')
  const ext = lang === 'java' ? '.java' : '.ts'
  if (!fs.existsSync(baseDir)) return []

  const results = []
  const stack = [baseDir]
  while (stack.length > 0) {
    const current = stack.pop()
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(full)
      } else if (entry.name.endsWith(ext)) {
        results.push(normalizePath(path.relative(repoDir, full)))
      }
    }
  }
  return results.sort()
}

export function mutatedClassToRepoPath(mutatedClass) {
  const topClass = String(mutatedClass || '').trim().replace(/\$.*$/, '')
  return `backend/src/main/java/${topClass.replace(/\./g, '/')}.java`
}

function extractXmlTagText(body, tagName) {
  const re = new RegExp(`<${tagName}>([^<]*)</${tagName}>`)
  const m = re.exec(body)
  return m ? m[1].trim() : ''
}

function extractXmlStatus(attrs) {
  const m = /\bstatus=(?:'([^']*)'|"([^"]*)")/.exec(attrs)
  return m ? (m[1] ?? m[2] ?? '') : ''
}

export function parsePitestXmlModules(xmlText) {
  const map = new Map()
  const re = /<mutation\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/mutation>)/g
  let m
  while ((m = re.exec(xmlText)) !== null) {
    const status = extractXmlStatus(m[1])
    const body = m[2] || ''
    const mutatedClass = extractXmlTagText(body, 'mutatedClass')
    if (!mutatedClass) continue
    const repoPath = mutatedClassToRepoPath(mutatedClass)
    let entry = map.get(repoPath)
    if (!entry) {
      entry = { total: 0, killed: 0, survived: 0, survivedLines: new Set() }
      map.set(repoPath, entry)
    }
    entry.total += 1
    if (status === 'KILLED' || status === 'TIMED_OUT') {
      entry.killed += 1
    } else {
      entry.survived += 1
      const lineNo = Number(extractXmlTagText(body, 'lineNumber'))
      if (Number.isInteger(lineNo) && lineNo > 0) entry.survivedLines.add(lineNo)
    }
  }

  const modules = {}
  for (const [repoPath, entry] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    modules[repoPath] = {
      total: entry.total,
      killed: entry.killed,
      survived: entry.survived,
      scorePct: truncateScore(entry.killed, entry.total),
      survivedLines: [...entry.survivedLines].sort((a, b) => a - b),
    }
  }
  return modules
}

export function parsePitestXmlSummary(xmlText) {
  let total = 0
  let killed = 0
  const re = /<mutation\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/mutation>)/g
  let m
  while ((m = re.exec(xmlText)) !== null) {
    total += 1
    const status = extractXmlStatus(m[1])
    if (status === 'KILLED' || status === 'TIMED_OUT') {
      killed += 1
    }
  }
  return { total, killed, survived: total - killed, scorePct: truncateScore(killed, total) }
}

function normalizeStrykerPath(rawKey) {
  const p = normalizePath(rawKey)
  const idx = p.indexOf('/frontend/src/')
  if (idx >= 0) return p.slice(idx + 1)
  if (p.startsWith('frontend/')) return p
  if (p.startsWith('src/')) return `frontend/${p}`
  return p
}

function scoreStrykerFile(fileEntry) {
  const survivedLines = new Set()
  let total = 0
  let killed = 0
  for (const mutant of fileEntry.mutants || []) {
    if (mutant.status === 'Ignored' || mutant.status === 'CompileError') continue
    total += 1
    if (mutant.status === 'Killed' || mutant.status === 'Timeout') {
      killed += 1
      continue
    }
    const lineNo = mutant.location?.start?.line
    if (Number.isInteger(lineNo) && lineNo > 0) survivedLines.add(lineNo)
  }
  return {
    total,
    killed,
    survived: total - killed,
    scorePct: truncateScore(killed, total),
    survivedLines: [...survivedLines].sort((a, b) => a - b),
  }
}

export function parseStrykerJsonModules(jsonText) {
  const parsed = JSON.parse(jsonText)
  const modules = {}
  for (const [rawKey, fileEntry] of Object.entries(parsed.files || {})) {
    modules[normalizeStrykerPath(rawKey)] = scoreStrykerFile(fileEntry)
  }
  return modules
}

export function parseStrykerJsonSummary(jsonText) {
  const modules = parseStrykerJsonModules(jsonText)
  let total = 0
  let killed = 0
  for (const mod of Object.values(modules)) {
    total += mod.total
    killed += mod.killed
  }
  return { total, killed, survived: total - killed, scorePct: truncateScore(killed, total) }
}

function roundDelta(scorePct, baseline) {
  return Number((scorePct - baseline).toFixed(2))
}

function buildRatchetReason(meetsFloor, meetsRatchet, scorePct, baseline) {
  if (!meetsFloor) return 'fail-below-floor'
  if (!meetsRatchet) return 'fail-ratchet-regression'
  return scorePct >= baseline ? 'pass-baseline' : 'pass-survived-non-increasing'
}

function normalizeModuleStats(stats) {
  const total = stats?.total ?? 0
  const killed = stats?.killed ?? 0
  return {
    total,
    killed,
    survived: stats?.survived ?? total - killed,
    scorePct: truncateScore(killed, total),
    survivedLines: stats?.survivedLines ?? [],
  }
}

export function evaluateModuleRatchet({ modulePath, tier, stats, baselineEntry, defaultFloor = 70 }) {
  const base = { path: modulePath, tier, ...normalizeModuleStats(stats) }
  if (tier !== 1) {
    return {
      ...base,
      floor: null,
      baseline: null,
      baselineSurvived: null,
      deltaPct: null,
      passed: true,
      reason: 'tier2-observability',
    }
  }

  const floor = baselineEntry?.floor ?? defaultFloor
  if (!baselineEntry) {
    const passed = base.scorePct >= floor
    return {
      ...base,
      floor,
      baseline: null,
      baselineSurvived: null,
      deltaPct: null,
      passed,
      reason: passed ? 'pass-floor-no-baseline' : 'fail-below-floor',
    }
  }

  const { baseline, baselineSurvived } = baselineEntry
  const meetsFloor = base.scorePct >= floor
  const meetsRatchet = base.scorePct >= baseline || base.survived <= baselineSurvived
  return {
    ...base,
    floor,
    baseline,
    baselineSurvived,
    deltaPct: roundDelta(base.scorePct, baseline),
    passed: meetsFloor && meetsRatchet,
    reason: buildRatchetReason(meetsFloor, meetsRatchet, base.scorePct, baseline),
  }
}

export function evaluateMutationRatchet({
  targetPaths,
  moduleStats,
  lang,
  policy,
  baseline,
  scope = 'pr',
  defaultFloor = 70,
}) {
  const allowedTiers = scope === 'nightly' ? new Set([1, 2]) : new Set([1])
  const allPaths = new Set(targetPaths)
  for (const p of Object.keys(moduleStats || {})) {
    const tier = classifyModuleTier(p, lang, policy)
    if (tier !== null && allowedTiers.has(tier)) allPaths.add(p)
  }

  const baselineModules = baseline?.modules || {}
  const modules = []
  let total = 0
  let killed = 0
  for (const p of [...allPaths].sort()) {
    const tier = classifyModuleTier(p, lang, policy) ?? 1
    const result = evaluateModuleRatchet({
      modulePath: p,
      tier,
      stats: moduleStats?.[p],
      baselineEntry: baselineModules[p] || null,
      defaultFloor,
    })
    total += result.total
    killed += result.killed
    modules.push(result)
  }

  const tier1Failed = modules.filter((m) => m.tier === 1 && !m.passed).map((m) => m.path)
  return {
    lang,
    scope,
    passed: tier1Failed.length === 0,
    tier1Failed,
    summary: { total, killed, survived: total - killed, scorePct: truncateScore(killed, total) },
    modules,
  }
}

function parseArgs(argv) {
  const opts = {
    head: 'HEAD',
    mode: 'advisory',
    scope: 'pr',
    policy: '.guardrails/mutation-policy.json',
    baseline: '.guardrails/mutation-baseline.json',
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--lang') opts.lang = argv[++i]
    else if (arg === '--scope') opts.scope = argv[++i]
    else if (arg === '--policy') opts.policy = argv[++i]
    else if (arg === '--baseline') opts.baseline = argv[++i]
    else if (arg === '--report-out') opts.reportOut = argv[++i]
    else if (arg === '--base') opts.base = argv[++i]
    else if (arg === '--head') opts.head = argv[++i]
    else if (arg === '--mode') opts.mode = argv[++i]
    else if (arg === '--min') opts.min = Number(argv[++i])
    else if (arg === '--repo') opts.repo = argv[++i]
    else throw new Error(`Unknown argument: ${arg}`)
  }
  return opts
}

function resolveDefaultBase(repoDir) {
  try {
    execFileSync('git', ['-C', repoDir, 'rev-parse', '--verify', '--quiet', 'origin/main'], { stdio: 'ignore' })
    return 'origin/main'
  } catch {
    return 'HEAD~1'
  }
}

function getChangedFiles(repoDir, base, head) {
  const run = (range) => execFileSync(
    'git',
    ['-C', repoDir, '-c', 'core.hooksPath=/dev/null', 'diff', '--name-only', '--diff-filter=ACMR', range],
    { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
  )
  let out
  try {
    out = run(`${base}...${head}`)
  } catch {
    out = run(`${base}..${head}`)
  }
  return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
}

function runCommand(cmd, args, cwd, env = process.env) {
  const res = spawnSync(cmd, args, {
    cwd,
    env,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    maxBuffer: 50 * 1024 * 1024,
  })
  if (res.stdout) process.stdout.write(res.stdout)
  if (res.stderr) process.stderr.write(res.stderr)
  return {
    status: res.status ?? 1,
    output: `${res.stdout || ''}\n${res.stderr || ''}`,
  }
}

function writeReportFile(reportOut, repoDir, payload) {
  if (!reportOut) return
  const resolved = path.resolve(repoDir, reportOut)
  fs.mkdirSync(path.dirname(resolved), { recursive: true })
  fs.writeFileSync(resolved, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

function finalizeEvaluation({ evaluation, targetPaths, opts, repoDir }) {
  writeReportFile(opts.reportOut, repoDir, {
    generatedAt: new Date().toISOString(),
    lang: opts.lang,
    scope: opts.scope,
    mode: opts.mode,
    skipped: false,
    targets: targetPaths,
    ...evaluation,
  })

  const { summary, tier1Failed, passed } = evaluation
  const scoreMsg = `${summary.killed}/${summary.total} (${summary.scorePct.toFixed(2)}%)`
  if (passed) {
    console.log(`[mutation] PASS (lang=${opts.lang}, scope=${opts.scope}): ${scoreMsg}`)
    return 0
  }
  const failMsg = `Tier-1 failed: ${tier1Failed.join(', ')}`
  if (opts.mode === 'advisory') {
    console.warn(`[mutation] ADVISORY (lang=${opts.lang}, scope=${opts.scope}): ${scoreMsg} | ${failMsg}`)
    return 0
  }
  console.error(`[mutation] FAIL (lang=${opts.lang}, scope=${opts.scope}): ${scoreMsg} | ${failMsg}`)
  return 1
}

function executeMutationTool({ lang, targetPaths, repoDir }) {
  if (lang === 'java') {
    const mvnCmd = process.env.MAVEN_CMD || (process.platform === 'win32' ? 'mvn.cmd' : 'mvn')
    const backendDir = path.join(repoDir, 'backend')
    const patterns = targetPaths.map(toJavaTargetPattern)
    const args = [
      '--batch-mode',
      '--no-transfer-progress',
      'test-compile',
      'org.pitest:pitest-maven:mutationCoverage',
      `-DtargetClasses=${patterns.join(',')}`,
    ]
    const res = runCommand(mvnCmd, args, backendDir, { ...process.env, MUTATION_MODE: '1' })
    const xmlPath = path.join(backendDir, 'target/pit-reports/mutations.xml')
    const moduleStats = fs.existsSync(xmlPath) ? parsePitestXmlModules(fs.readFileSync(xmlPath, 'utf8')) : {}
    return { status: res.status, moduleStats }
  }

  const frontendDir = path.join(repoDir, 'frontend')
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const strykerTargets = targetPaths.map(toTsMutatePath)
  const args = ['--no-install', 'stryker', 'run', '--mutate', strykerTargets.join(',')]
  const res = runCommand(npxCmd, args, frontendDir)
  const jsonPath = path.join(frontendDir, 'reports/mutation/mutation.json')
  const moduleStats = fs.existsSync(jsonPath) ? parseStrykerJsonModules(fs.readFileSync(jsonPath, 'utf8')) : {}
  return { status: res.status, moduleStats }
}

function runMutationFlow({ opts, repoDir, policy, baseline, defaultFloor }) {
  const candidateFiles = opts.scope === 'nightly'
    ? listRepoSourceFiles(repoDir, opts.lang)
    : getChangedFiles(repoDir, opts.base || resolveDefaultBase(repoDir), opts.head)
  const targetPaths = selectTargetModules({
    files: candidateFiles,
    lang: opts.lang,
    scope: opts.scope,
    policy,
  })

  if (targetPaths.length === 0) {
    writeReportFile(opts.reportOut, repoDir, {
      generatedAt: new Date().toISOString(),
      lang: opts.lang,
      scope: opts.scope,
      mode: opts.mode,
      skipped: true,
      passed: true,
      targets: [],
      tier1Failed: [],
      summary: { total: 0, killed: 0, survived: 0, scorePct: 100 },
      modules: [],
    })
    console.log(`[mutation] PASS (lang=${opts.lang}, scope=${opts.scope}): 0 target modules (short-circuit)`)
    return 0
  }

  console.log(`[mutation] Running ${opts.lang} mutation on ${targetPaths.length} modules (scope=${opts.scope}, mode=${opts.mode})`)
  const { status, moduleStats } = executeMutationTool({ lang: opts.lang, targetPaths, repoDir })
  if (status !== 0) {
    console.error(`[mutation] FAIL (lang=${opts.lang}, scope=${opts.scope}): tool exited with status ${status}`)
    return 1
  }

  const evaluation = evaluateMutationRatchet({
    targetPaths,
    moduleStats,
    lang: opts.lang,
    policy,
    baseline,
    scope: opts.scope,
    defaultFloor,
  })
  return finalizeEvaluation({ evaluation, targetPaths, opts, repoDir })
}

function validateOpts(opts) {
  if (opts.lang !== 'java' && opts.lang !== 'ts') return '--lang must be "java" or "ts"'
  if (opts.scope !== 'pr' && opts.scope !== 'nightly') return '--scope must be "pr" or "nightly"'
  if (opts.mode !== 'advisory' && opts.mode !== 'enforce') return '--mode must be "advisory" or "enforce"'
  if (opts.min !== undefined && (!Number.isFinite(opts.min) || opts.min < 0 || opts.min > 100)) {
    return '--min must be between 0 and 100'
  }
  return null
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  const err = validateOpts(opts)
  if (err) {
    console.error(`[mutation] ${err}`)
    process.exit(2)
  }

  const repoDir = path.resolve(opts.repo || path.resolve(import.meta.dirname, '..'))
  const policy = loadJsonFile(path.resolve(repoDir, opts.policy))
  const baseline = loadJsonFile(path.resolve(repoDir, opts.baseline), { schemaVersion: 1, modules: {} })
  const defaultFloor = opts.min ?? policy.tier1Floor ?? 70

  process.exit(runMutationFlow({ opts, repoDir, policy, baseline, defaultFloor }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main()
}
