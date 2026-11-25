#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const JAVA_EXCLUDED_RE = /^backend\/src\/main\/java\/com\/yuzhua\/(?:vo|dto|entity|props|config|domain\/enums)\//

function normalizePath(p) {
  return p.replace(/\\/g, '/').replace(/^\.\//, '')
}

export function selectJavaTargetClasses(changedFiles) {
  const classes = []
  for (const raw of changedFiles) {
    const p = normalizePath(raw)
    if (!p.startsWith('backend/src/main/java/com/yuzhua/') || !p.endsWith('.java')) continue
    if (p.endsWith('/package-info.java')) continue
    if (JAVA_EXCLUDED_RE.test(p)) continue
    const rel = p.slice('backend/src/main/java/'.length, -'.java'.length).replace(/\//g, '.')
    classes.push(`${rel}*`)
  }
  return [...new Set(classes)].sort()
}

export function selectTsTargetFiles(changedFiles) {
  const files = []
  for (const raw of changedFiles) {
    const p = normalizePath(raw)
    if (!/^frontend\/src\/(?:utils|stores|api)\/.*\.ts$/.test(p)) continue
    if (p.endsWith('.d.ts')) continue
    if (p === 'frontend/src/api/schema.d.ts' || p === 'frontend/src/api/types.ts') continue
    files.push(p.slice('frontend/'.length))
  }
  return [...new Set(files)].sort()
}

export function parsePitestXmlSummary(xmlText) {
  let total = 0
  let killed = 0
  const re = /<mutation\b[^>]*>/g
  let m
  while ((m = re.exec(xmlText)) !== null) {
    total += 1
    if (/\bdetected=(?:'true'|"true")/.test(m[0]) && /\bstatus=(?:'KILLED'|"KILLED")/.test(m[0])) {
      killed += 1
    }
  }
  const scorePct = total === 0 ? 100 : (killed / total) * 100
  return { total, killed, scorePct }
}

export function parseStrykerJsonSummary(jsonText) {
  const parsed = JSON.parse(jsonText)
  let total = 0
  let killed = 0
  for (const fileEntry of Object.values(parsed.files || {})) {
    for (const mutant of fileEntry.mutants || []) {
      if (mutant.status === 'Ignored' || mutant.status === 'CompileError') continue
      total += 1
      if (mutant.status === 'Killed' || mutant.status === 'Timeout') {
        killed += 1
      }
    }
  }
  const scorePct = total === 0 ? 100 : (killed / total) * 100
  return { total, killed, scorePct }
}

function parseArgs(argv) {
  const opts = { head: 'HEAD', mode: 'advisory', min: 70 }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--lang') opts.lang = argv[++i]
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

function runCommand(cmd, args, cwd) {
  const res = spawnSync(cmd, args, {
    cwd,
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

function runJavaMutation({ repoDir, changedFiles, mode, min }) {
  const targets = selectJavaTargetClasses(changedFiles)
  if (targets.length === 0) {
    console.log('[mutation] PASS (lang=java): 0 target classes changed (short-circuit)')
    return 0
  }

  const mvnCmd = process.env.MAVEN_CMD || (process.platform === 'win32' ? 'mvn.cmd' : 'mvn')
  const backendDir = path.join(repoDir, 'backend')
  const args = [
    '--batch-mode',
    '--no-transfer-progress',
    'test-compile',
    'org.pitest:pitest-maven:mutationCoverage',
    `-DtargetClasses=${targets.join(',')}`,
    `-DmutationThreshold=${min}`,
  ]

  console.log(`[mutation] Running PIT on ${targets.length} target class patterns (mode=${mode}, min=${min}%)`)
  const res = runCommand(mvnCmd, args, backendDir)
  const xmlPath = path.join(backendDir, 'target/pit-reports/mutations.xml')
  const summary = fs.existsSync(xmlPath) ? parsePitestXmlSummary(fs.readFileSync(xmlPath, 'utf8')) : null
  const scoreMsg = summary ? `${summary.killed}/${summary.total} (${summary.scorePct.toFixed(2)}%)` : 'unknown'

  if (res.status === 0) {
    console.log(`[mutation] PASS (lang=java): ${scoreMsg} >= ${min}%`)
    return 0
  }

  const belowThreshold = /Mutation score of \d+ is below threshold/i.test(res.output)
    || (summary !== null && summary.total > 0 && summary.scorePct < min)
  if (belowThreshold && mode === 'advisory') {
    console.warn(`[mutation] ADVISORY (lang=java): ${scoreMsg} < ${min}% (non-blocking)`)
    return 0
  }
  console.error(`[mutation] FAIL (lang=java): ${scoreMsg}`)
  return 1
}

function runTsMutation({ repoDir, changedFiles, mode, min }) {
  const targets = selectTsTargetFiles(changedFiles)
  if (targets.length === 0) {
    console.log('[mutation] PASS (lang=ts): 0 target files changed (short-circuit)')
    return 0
  }

  const frontendDir = path.join(repoDir, 'frontend')
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const args = ['--no-install', 'stryker', 'run', '--mutate', targets.join(',')]

  console.log(`[mutation] Running Stryker on ${targets.length} files (mode=${mode}, min=${min}%)`)
  const res = runCommand(npxCmd, args, frontendDir)
  const jsonPath = path.join(frontendDir, 'reports/mutation/mutation.json')
  const summary = fs.existsSync(jsonPath) ? parseStrykerJsonSummary(fs.readFileSync(jsonPath, 'utf8')) : null
  const scoreMsg = summary ? `${summary.killed}/${summary.total} (${summary.scorePct.toFixed(2)}%)` : 'unknown'

  if (res.status === 0 && (summary === null || summary.total === 0 || summary.scorePct >= min)) {
    console.log(`[mutation] PASS (lang=ts): ${scoreMsg} >= ${min}%`)
    return 0
  }

  const belowThreshold = /lower than break threshold|Threshold failed/i.test(res.output)
    || (summary !== null && summary.total > 0 && summary.scorePct < min)
  if (belowThreshold && mode === 'advisory') {
    console.warn(`[mutation] ADVISORY (lang=ts): ${scoreMsg} < ${min}% (non-blocking)`)
    return 0
  }
  console.error(`[mutation] FAIL (lang=ts): ${scoreMsg}`)
  return 1
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.lang !== 'java' && opts.lang !== 'ts') {
    console.error('[mutation] --lang must be "java" or "ts"')
    process.exit(2)
  }
  if (opts.mode !== 'advisory' && opts.mode !== 'enforce') {
    console.error('[mutation] --mode must be "advisory" or "enforce"')
    process.exit(2)
  }
  if (!Number.isFinite(opts.min) || opts.min < 0 || opts.min > 100) {
    console.error('[mutation] --min must be between 0 and 100')
    process.exit(2)
  }

  const repoDir = path.resolve(opts.repo || path.resolve(import.meta.dirname, '..'))
  const base = opts.base || resolveDefaultBase(repoDir)
  const changedFiles = getChangedFiles(repoDir, base, opts.head)

  const exitCode = opts.lang === 'java'
    ? runJavaMutation({ repoDir, changedFiles, mode: opts.mode, min: opts.min })
    : runTsMutation({ repoDir, changedFiles, mode: opts.mode, min: opts.min })
  process.exit(exitCode)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main()
}
