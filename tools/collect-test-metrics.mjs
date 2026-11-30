#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseJacocoXml, parseLcov } from './check-diff-coverage.mjs'
import {
  classifyModuleTier,
  listRepoSourceFiles,
  loadJsonFile,
  normalizePath,
  parsePitestXmlModules,
  parseStrykerJsonModules,
  truncateScore,
} from './run-incremental-mutation.mjs'

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function parseXmlAttrs(tag) {
  const attrs = {}
  const re = /([a-zA-Z0-9_:-]+)=(?:"([^"]*)"|'([^']*)')/g
  let m
  while ((m = re.exec(tag)) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2] ?? m[3] ?? '')
  }
  return attrs
}

function extractTopLevelSuiteMetrics(xmlText) {
  let depth = 0
  let durationMs = 0
  let attrTotals = { tests: 0, failures: 0, errors: 0, skipped: 0 }
  const re = /<\/?testsuite\b[^>]*>/g
  let m
  while ((m = re.exec(xmlText)) !== null) {
    const tag = m[0]
    if (tag.startsWith('</')) {
      depth = Math.max(0, depth - 1)
      continue
    }
    const selfClosing = tag.endsWith('/>')
    if (depth === 0) {
      const attrs = parseXmlAttrs(tag)
      durationMs += Math.round((Number(attrs.time) || 0) * 1000)
      attrTotals.tests += Number(attrs.tests) || 0
      attrTotals.failures += Number(attrs.failures) || 0
      attrTotals.errors += Number(attrs.errors) || 0
      attrTotals.skipped += Number(attrs.skipped) || 0
    }
    if (!selfClosing) depth += 1
  }
  return { durationMs, attrTotals }
}

export function parseJunitXml(xmlText, { lang, kind, slowThresholdMs = 2000 } = {}) {
  const testCases = []
  let tests = 0
  let failures = 0
  let errors = 0
  let skipped = 0
  let caseDurationSum = 0

  const tcRe = /<testcase\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g
  let m
  while ((m = tcRe.exec(xmlText)) !== null) {
    const attrs = parseXmlAttrs(m[1])
    const body = m[2] || ''
    const durationMs = Math.round((Number(attrs.time) || 0) * 1000)
    tests += 1
    caseDurationSum += durationMs

    if (/<failure\b/.test(body)) failures += 1
    else if (/<error\b/.test(body)) errors += 1
    else if (/<skipped\b/.test(body)) skipped += 1

    testCases.push({
      lang,
      kind,
      classname: attrs.classname || '',
      name: attrs.name || '(unnamed)',
      durationMs,
      thresholdMs: slowThresholdMs,
      slow: durationMs > slowThresholdMs,
    })
  }

  const suiteMeta = extractTopLevelSuiteMetrics(xmlText)
  if (tests === 0 && suiteMeta.attrTotals.tests > 0) {
    tests = suiteMeta.attrTotals.tests
    failures = suiteMeta.attrTotals.failures
    errors = suiteMeta.attrTotals.errors
    skipped = suiteMeta.attrTotals.skipped
  }
  const durationMs = suiteMeta.durationMs > 0 ? suiteMeta.durationMs : caseDurationSum
  const passed = Math.max(0, tests - failures - errors - skipped)

  return { tests, passed, failures, errors, skipped, durationMs, testCases }
}

function readJunitFiles(files, opts) {
  let tests = 0
  let passed = 0
  let failures = 0
  let errors = 0
  let skipped = 0
  let durationMs = 0
  const testCases = []

  for (const file of files) {
    const parsed = parseJunitXml(fs.readFileSync(file, 'utf8'), opts)
    tests += parsed.tests
    passed += parsed.passed
    failures += parsed.failures
    errors += parsed.errors
    skipped += parsed.skipped
    durationMs += parsed.durationMs
    testCases.push(...parsed.testCases)
  }

  return {
    id: opts.id,
    lang: opts.lang,
    kind: opts.kind,
    files: files.length,
    tests,
    passed,
    failures,
    errors,
    skipped,
    durationMs,
    testCases,
  }
}

function listXmlFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return []
  return fs.readdirSync(dirPath, { withFileTypes: true })
    .filter((d) => d.isFile() && /^TEST-.*\.xml$/i.test(d.name))
    .map((d) => path.join(dirPath, d.name))
    .sort()
}

function collectSuitesAndCases({ lang, paths, slowUnitMs, slowItMs }) {
  const sources = []
  if (lang === 'java' || lang === 'all') {
    sources.push({ id: 'java-unit', lang: 'java', kind: 'unit', files: listXmlFiles(paths.surefireDir), slowThresholdMs: slowUnitMs })
    sources.push({ id: 'java-it', lang: 'java', kind: 'it', files: listXmlFiles(paths.failsafeDir), slowThresholdMs: slowItMs })
  }
  if (lang === 'ts' || lang === 'all') {
    const feFiles = fs.existsSync(paths.feJunit) ? [paths.feJunit] : []
    sources.push({ id: 'ts-unit', lang: 'ts', kind: 'unit', files: feFiles, slowThresholdMs: slowUnitMs })
  }

  const suites = []
  const allCases = []
  for (const src of sources) {
    if (src.files.length === 0) continue
    const res = readJunitFiles(src.files, src)
    const { testCases, ...suiteSummary } = res
    suites.push(suiteSummary)
    allCases.push(...testCases)
  }

  const slowTestsTop10 = allCases
    .sort((a, b) => b.durationMs - a.durationMs || a.classname.localeCompare(b.classname) || a.name.localeCompare(b.name))
    .slice(0, 10)

  return { suites, slowTestsTop10 }
}

function computeLineCovPct(lineMap) {
  if (!lineMap || lineMap.size === 0) return null
  let covered = 0
  for (const hit of lineMap.values()) {
    if (hit) covered += 1
  }
  return truncateScore(covered, lineMap.size)
}

function loadLangInputs({ repoDir, lang, paths }) {
  const hasCov = fs.existsSync(lang === 'java' ? paths.jacoco : paths.lcov)
  const coverageMap = hasCov
    ? (lang === 'java'
      ? parseJacocoXml(fs.readFileSync(paths.jacoco, 'utf8'))
      : parseLcov(fs.readFileSync(paths.lcov, 'utf8')))
    : new Map()

  const mutFile = lang === 'java' ? paths.pitXml : paths.strykerJson
  const mutationModules = fs.existsSync(mutFile)
    ? (lang === 'java'
      ? parsePitestXmlModules(fs.readFileSync(mutFile, 'utf8'))
      : parseStrykerJsonModules(fs.readFileSync(mutFile, 'utf8')))
    : {}

  const candidateSet = new Set(listRepoSourceFiles(repoDir, lang))
  for (const p of coverageMap.keys()) candidateSet.add(normalizePath(p))
  for (const p of Object.keys(mutationModules)) candidateSet.add(normalizePath(p))

  return { hasCov, coverageMap, mutationModules, candidateSet }
}

function buildModuleRow({ modulePath, lang, tier, lineCovMap, mutationMod, baselineEntry, hasCov }) {
  let lineCoveragePct = computeLineCovPct(lineCovMap)
  if (hasCov && lineCoveragePct === null && lang === 'ts' && tier === 1) {
    lineCoveragePct = 0
  }
  const mutationScorePct = mutationMod ? mutationMod.scorePct : null
  const baselinePct = baselineEntry?.baseline ?? null
  const deltaPct = mutationScorePct !== null && baselinePct !== null
    ? Number((mutationScorePct - baselinePct).toFixed(2))
    : null
  return {
    path: modulePath,
    lang,
    tier,
    lineCoveragePct,
    mutationScorePct,
    baselinePct,
    deltaPct,
    survivedLines: mutationMod ? mutationMod.survivedLines : [],
  }
}

function collectModulesForLang({ repoDir, lang, policy, baseline, paths }) {
  const { hasCov, coverageMap, mutationModules, candidateSet } = loadLangInputs({ repoDir, lang, paths })
  const prefix = lang === 'java' ? 'backend/' : 'frontend/'
  const baselineModules = baseline?.modules || {}
  for (const p of Object.keys(baselineModules)) {
    if (p.startsWith(prefix)) candidateSet.add(normalizePath(p))
  }

  const modules = []
  const zeroCoverageTier1 = []
  for (const p of [...candidateSet].sort()) {
    const tier = classifyModuleTier(p, lang, policy)
    if (tier !== 1 && tier !== 2) continue
    const row = buildModuleRow({
      modulePath: p,
      lang,
      tier,
      lineCovMap: coverageMap.get(p),
      mutationMod: mutationModules[p] || null,
      baselineEntry: baselineModules[p] || null,
      hasCov,
    })
    if (tier === 1 && hasCov && row.lineCoveragePct === 0) zeroCoverageTier1.push(p)
    modules.push(row)
  }
  return { modules, zeroCoverageTier1 }
}

function formatNum(val, suffix = '%') {
  return val === null || val === undefined ? '—' : `${val.toFixed(2)}${suffix}`
}

function formatDelta(val) {
  if (val === null || val === undefined) return '—'
  const sign = val > 0 ? '+' : ''
  return `${sign}${val.toFixed(2)}%`
}

export function formatMetricsMarkdown(metrics) {
  const lines = [
    `# Test Observability Report (${metrics.lang})`,
    '',
    `- Generated At: \`${metrics.generatedAt}\``,
    `- Slow Thresholds: unit \`${metrics.thresholds.slowUnitMs}ms\`, it \`${metrics.thresholds.slowItMs}ms\``,
    '',
    '## Test Suites',
    '',
  ]

  if (metrics.suites.length === 0) {
    lines.push('No JUnit suite reports found.', '')
  } else {
    lines.push('| Suite | Lang | Kind | Tests | Passed | Failed | Skipped | Duration (ms) |')
    lines.push('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |')
    for (const s of metrics.suites) {
      lines.push(`| ${s.id} | ${s.lang} | ${s.kind} | ${s.tests} | ${s.passed} | ${s.failures + s.errors} | ${s.skipped} | ${s.durationMs} |`)
    }
    lines.push('')
  }

  lines.push('## Slow Tests Top 10', '')
  if (metrics.slowTestsTop10.length === 0) {
    lines.push('No test cases found.', '')
  } else {
    lines.push('| # | Lang | Kind | Test | Duration (ms) | Threshold (ms) | Status |')
    lines.push('| ---: | --- | --- | --- | ---: | ---: | --- |')
    metrics.slowTestsTop10.forEach((t, idx) => {
      const label = t.classname ? `${t.classname}#${t.name}` : t.name
      lines.push(`| ${idx + 1} | ${t.lang} | ${t.kind} | ${label} | ${t.durationMs} | ${t.thresholdMs} | ${t.slow ? 'SLOW' : 'OK'} |`)
    })
    lines.push('')
  }

  lines.push('## Tier-1 Zero Coverage', '')
  if (metrics.zeroCoverageTier1.length === 0) {
    lines.push('None.', '')
  } else {
    for (const p of metrics.zeroCoverageTier1) lines.push(`- \`${p}\``)
    lines.push('')
  }

  lines.push('## Tier-1 & Tier-2 Module Metrics', '')
  if (metrics.modules.length === 0) {
    lines.push('No module metrics found.', '')
  } else {
    lines.push('| Module | Tier | Line Cov | Mutation | Baseline | Delta | Survived Lines |')
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | --- |')
    for (const m of metrics.modules) {
      const survived = m.survivedLines.length > 0 ? m.survivedLines.join(', ') : '—'
      lines.push(`| ${m.path} | T${m.tier} | ${formatNum(m.lineCoveragePct)} | ${formatNum(m.mutationScorePct)} | ${formatNum(m.baselinePct)} | ${formatDelta(m.deltaPct)} | ${survived} |`)
    }
    lines.push('')
  }

  return `${lines.join('\n')}`
}

export function resolveMetricPaths(repoDir, opts = {}) {
  return {
    surefireDir: path.resolve(repoDir, opts.surefireDir || 'backend/target/surefire-reports'),
    failsafeDir: path.resolve(repoDir, opts.failsafeDir || 'backend/target/failsafe-reports'),
    feJunit: path.resolve(repoDir, opts.feJunit || 'output/test-metrics/frontend-junit.xml'),
    jacoco: path.resolve(repoDir, opts.jacoco || 'backend/target/site/jacoco/jacoco.xml'),
    lcov: path.resolve(repoDir, opts.lcov || 'frontend/coverage/lcov.info'),
    pitXml: path.resolve(repoDir, opts.pitXml || 'backend/target/pit-reports/mutations.xml'),
    strykerJson: path.resolve(repoDir, opts.strykerJson || 'frontend/reports/mutation/mutation.json'),
  }
}

export function collectTestMetrics({
  repoDir,
  lang = 'all',
  slowUnitMs = 2000,
  slowItMs = 15000,
  policyPath = '.guardrails/mutation-policy.json',
  baselinePath = '.guardrails/mutation-baseline.json',
  overrides = {},
}) {
  const policy = loadJsonFile(path.resolve(repoDir, policyPath))
  const baseline = loadJsonFile(path.resolve(repoDir, baselinePath), { schemaVersion: 1, modules: {} })
  const paths = resolveMetricPaths(repoDir, overrides)

  const { suites, slowTestsTop10 } = collectSuitesAndCases({ lang, paths, slowUnitMs, slowItMs })
  const langs = lang === 'all' ? ['java', 'ts'] : [lang]
  const modules = []
  const zeroCoverageTier1 = []

  for (const currentLang of langs) {
    const res = collectModulesForLang({ repoDir, lang: currentLang, policy, baseline, paths })
    modules.push(...res.modules)
    zeroCoverageTier1.push(...res.zeroCoverageTier1)
  }

  return {
    generatedAt: new Date().toISOString(),
    lang,
    thresholds: { slowUnitMs, slowItMs },
    suites,
    slowTestsTop10,
    modules,
    zeroCoverageTier1: zeroCoverageTier1.sort(),
  }
}

function parseArgs(argv) {
  const opts = {
    lang: 'all',
    outDir: 'output/test-metrics',
    slowUnitMs: 2000,
    slowItMs: 15000,
    policy: '.guardrails/mutation-policy.json',
    baseline: '.guardrails/mutation-baseline.json',
  }
  const map = {
    '--lang': (v) => { opts.lang = v },
    '--out-dir': (v) => { opts.outDir = v },
    '--summary-out': (v) => { opts.summaryOut = v },
    '--slow-unit-ms': (v) => { opts.slowUnitMs = Number(v) },
    '--slow-it-ms': (v) => { opts.slowItMs = Number(v) },
    '--policy': (v) => { opts.policy = v },
    '--baseline': (v) => { opts.baseline = v },
    '--repo': (v) => { opts.repo = v },
    '--jacoco': (v) => { opts.jacoco = v },
    '--lcov': (v) => { opts.lcov = v },
    '--pit-xml': (v) => { opts.pitXml = v },
    '--stryker-json': (v) => { opts.strykerJson = v },
    '--surefire-dir': (v) => { opts.surefireDir = v },
    '--failsafe-dir': (v) => { opts.failsafeDir = v },
    '--fe-junit': (v) => { opts.feJunit = v },
  }
  for (let i = 0; i < argv.length; i++) {
    const handler = map[argv[i]]
    if (!handler) throw new Error(`Unknown argument: ${argv[i]}`)
    handler(argv[++i])
  }
  return opts
}

function writeTextFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content, 'utf8')
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (!['java', 'ts', 'all'].includes(opts.lang)) {
    console.error('[metrics] --lang must be "java", "ts", or "all"')
    process.exit(2)
  }

  const repoDir = path.resolve(opts.repo || path.resolve(import.meta.dirname, '..'))
  const metrics = collectTestMetrics({
    repoDir,
    lang: opts.lang,
    slowUnitMs: opts.slowUnitMs,
    slowItMs: opts.slowItMs,
    policyPath: opts.policy,
    baselinePath: opts.baseline,
    overrides: opts,
  })

  const outDir = path.resolve(repoDir, opts.outDir)
  const markdown = formatMetricsMarkdown(metrics)
  writeTextFile(path.join(outDir, 'metrics.json'), `${JSON.stringify(metrics, null, 2)}\n`)
  writeTextFile(path.join(outDir, 'metrics.md'), markdown)
  if (opts.summaryOut) {
    writeTextFile(path.resolve(repoDir, opts.summaryOut), markdown)
  }
  console.log(`[metrics] Wrote ${path.join(outDir, 'metrics.json')} and metrics.md (${metrics.suites.length} suites, ${metrics.modules.length} modules)`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main()
}
