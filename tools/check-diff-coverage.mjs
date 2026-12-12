#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

function normalizePath(p) {
  return p.replace(/\\/g, '/').replace(/^\.\//, '')
}

function unquoteGitPath(raw) {
  const trimmed = raw.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\([\\"])/g, '$1')
  }
  return trimmed
}

export function parseDiffAddedLines(diffText) {
  const result = new Map()
  let currentFile = null

  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      currentFile = null
      continue
    }
    if (line.startsWith('+++ ')) {
      const target = line.slice(4).trim()
      if (target === '/dev/null') {
        currentFile = null
        continue
      }
      const unquoted = normalizePath(unquoteGitPath(target))
      currentFile = unquoted.startsWith('b/') ? unquoted.slice(2) : unquoted
      continue
    }
    if (line.startsWith('@@ ') && currentFile) {
      const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line)
      if (!match) continue
      const start = Number(match[1])
      const count = match[2] === undefined ? 1 : Number(match[2])
      if (count <= 0) continue
      let set = result.get(currentFile)
      if (!set) {
        set = new Set()
        result.set(currentFile, set)
      }
      for (let i = 0; i < count; i++) {
        set.add(start + i)
      }
    }
  }

  return result
}

function parseXmlAttrs(tag) {
  const attrs = {}
  const re = /([a-zA-Z0-9_:-]+)="([^"]*)"/g
  let m
  while ((m = re.exec(tag)) !== null) {
    attrs[m[1]] = m[2]
  }
  return attrs
}

export function parseJacocoXml(xmlText) {
  const coverage = new Map()
  let currentPkg = ''
  let currentSource = null

  const tagRe = /<\/?(?:package|sourcefile|line)\b[^>]*>/g
  let match
  while ((match = tagRe.exec(xmlText)) !== null) {
    const tag = match[0]
    if (tag.startsWith('</package')) {
      currentPkg = ''
      currentSource = null
    } else if (tag.startsWith('<package')) {
      const attrs = parseXmlAttrs(tag)
      currentPkg = normalizePath(attrs.name || '')
      currentSource = null
    } else if (tag.startsWith('</sourcefile')) {
      currentSource = null
    } else if (tag.startsWith('<sourcefile')) {
      const attrs = parseXmlAttrs(tag)
      const fileName = attrs.name || ''
      const rel = currentPkg ? `${currentPkg}/${fileName}` : fileName
      currentSource = `backend/src/main/java/${normalizePath(rel)}`
      if (!coverage.has(currentSource)) coverage.set(currentSource, new Map())
    } else if (tag.startsWith('<line') && currentSource) {
      const attrs = parseXmlAttrs(tag)
      const nr = Number(attrs.nr)
      const mi = Number(attrs.mi || 0)
      const ci = Number(attrs.ci || 0)
      if (!Number.isInteger(nr) || nr <= 0 || mi + ci <= 0) continue
      let fileMap = coverage.get(currentSource)
      if (!fileMap) {
        fileMap = new Map()
        coverage.set(currentSource, fileMap)
      }
      fileMap.set(nr, Boolean(fileMap.get(nr)) || ci > 0)
    }
  }

  return coverage
}

function normalizeLcovFile(rawPath, prefix = 'frontend/') {
  const p = normalizePath(rawPath.trim())
  const idx = p.indexOf('/frontend/src/')
  if (idx >= 0) return p.slice(idx + 1)
  if (p.startsWith('frontend/src/')) return p
  if (p.startsWith('src/')) return `${prefix}${p}`
  return p
}

export function parseLcov(lcovText, { prefix = 'frontend/' } = {}) {
  const coverage = new Map()
  let currentFile = null

  for (const rawLine of lcovText.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    if (line.startsWith('SF:')) {
      currentFile = normalizeLcovFile(line.slice(3), prefix)
      if (!coverage.has(currentFile)) coverage.set(currentFile, new Map())
      continue
    }
    if (line === 'end_of_record') {
      currentFile = null
      continue
    }
    if (line.startsWith('DA:') && currentFile) {
      const parts = line.slice(3).split(',')
      const lineNo = Number(parts[0])
      const hits = Number(parts[1])
      if (!Number.isInteger(lineNo) || lineNo <= 0 || Number.isNaN(hits)) continue
      let fileMap = coverage.get(currentFile)
      if (!fileMap) {
        fileMap = new Map()
        coverage.set(currentFile, fileMap)
      }
      fileMap.set(lineNo, Boolean(fileMap.get(lineNo)) || hits > 0)
    }
  }

  return coverage
}

export function isTargetSourceFile(filePath, lang) {
  const p = normalizePath(filePath)
  if (lang === 'java') {
    if (!p.startsWith('backend/src/main/java/') || !p.endsWith('.java')) return false
    if (p.endsWith('/package-info.java')) return false
    if (/^backend\/src\/main\/java\/com\/yuzhua\/(?:vo|dto|entity|props)\//.test(p)) return false
    return true
  }
  if (lang === 'ts') {
    if (!/^frontend\/src\/(?:utils|stores|api|domain|realtime|composables)\/.*\.ts$/.test(p)) return false
    if (p.endsWith('.d.ts')) return false
    if (p === 'frontend/src/api/types.ts') return false
    return true
  }
  throw new Error(`Unsupported --lang: ${lang}`)
}

function untrackedLines(source, lang, changedLines) {
  if (source === undefined) return changedLines
  let executable = source
  if (lang === 'ts') {
    try {
      executable = stripTypeScriptTypes(source, { mode: 'strip' })
    } catch {
      return changedLines
    }
  }
  const lines = executable.split(/\r?\n/)
  return changedLines.filter((line) => {
    const value = lines[line - 1]?.trim()
    return value && !/^(?:\/\/|\/\*|\*\s|\*\/)/.test(value) && !/^(?:;|export\s*\{\s*\}\s*;?)$/.test(value)
  })
}

function javaBytecodeLines(repoDir, file) {
  const relativeClass = file.slice('backend/src/main/java/'.length, -'.java'.length)
  const basename = path.basename(relativeClass)
  const dir = path.join(repoDir, 'backend/target/classes', path.dirname(relativeClass))
  if (!fs.existsSync(path.join(dir, basename + '.class'))) return undefined
  const classes = fs.readdirSync(dir)
    .filter((name) => name === basename + '.class' || (name.startsWith(basename + '$') && name.endsWith('.class')))
    .map((name) => path.join(dir, name))
  const javap = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'javap') : 'javap'
  const output = execFileSync(javap, ['-p', '-c', '-l', ...classes], { encoding: 'utf8' })
  const lines = new Set([...output.matchAll(/^\s*line (\d+): \d+$/gm)].map((match) => Number(match[1])))
  if (lines.size || !/^\s*\d+:\s+\w+/m.test(output)) return lines
  return undefined
}

export function evaluateDiffCoverage({ diffMap, coverageMap, lang, min = 80, readSource, readBytecodeLines }) {
  const files = []
  let totalExecutable = 0
  let totalCovered = 0

  for (const filePath of [...diffMap.keys()].sort()) {
    if (!isTargetSourceFile(filePath, lang)) continue
    const changedLines = [...diffMap.get(filePath)].sort((a, b) => a - b)
    const fileCov = coverageMap.get(filePath)
    const bytecodeLines = !fileCov && lang === 'java' ? readBytecodeLines?.(filePath) : undefined
    let executableLines
    if (fileCov || bytecodeLines) {
      const knownLines = fileCov ?? bytecodeLines
      executableLines = changedLines.filter((line) => knownLines.has(line))
    } else {
      executableLines = untrackedLines(readSource?.(filePath), lang, changedLines)
    }

    if (executableLines.length === 0) continue
    const uncoveredLines = executableLines.filter((line) => !fileCov?.get(line))
    const covered = executableLines.length - uncoveredLines.length
    totalExecutable += executableLines.length
    totalCovered += covered
    files.push({
      file: filePath,
      executable: executableLines.length,
      covered,
      coveragePct: (covered / executableLines.length) * 100,
      uncoveredLines,
      untracked: !fileCov,
    })
  }

  const coveragePct = totalExecutable === 0 ? 100 : (totalCovered / totalExecutable) * 100
  const passed = coveragePct >= min && files.every((file) => !file.untracked)

  return { lang, min, totalExecutable, totalCovered, coveragePct, passed, files }
}

function parseArgs(argv) {
  const opts = { min: 80, head: 'HEAD' }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--lang') opts.lang = argv[++i]
    else if (arg === '--jacoco') opts.jacoco = argv[++i]
    else if (arg === '--lcov') opts.lcov = argv[++i]
    else if (arg === '--base') opts.base = argv[++i]
    else if (arg === '--head') { opts.head = argv[++i]; opts.explicitHead = true }
    else if (arg === '--worktree') opts.worktree = true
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

function git(repoDir, ...args) {
  return execFileSync('git', ['-C', repoDir, '-c', 'core.quotePath=false', ...args],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 })
}

export function worktreeDiff(repoDir, base, lang) {
  const ancestor = git(repoDir, 'merge-base', base, 'HEAD').trim()
  const root = lang === 'ts' ? 'frontend/src' : 'backend/src/main/java'
  const diff = parseDiffAddedLines(git(repoDir, 'diff', '--no-ext-diff', '-U0', ancestor, '--', root))
  for (const file of git(repoDir, 'ls-files', '--others', '--exclude-standard', '-z', '--', root).split('\0')) {
    if (!file || !isTargetSourceFile(file, lang)) continue
    const source = fs.readFileSync(path.join(repoDir, file), 'utf8')
    diff.set(file, new Set(source.split(/\r?\n/).map((_, i) => i + 1)))
  }
  return diff
}

function sourceHash(repoDir, lang) {
  const paths = lang === 'ts' ? ['frontend/src', 'frontend/tests', 'frontend/tools', 'frontend/package.json']
    : ['backend/src', 'backend/pom.xml', 'sql']
  const files = git(repoDir, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...paths)
  const hash = createHash('sha256')
  for (const file of files.split('\0').filter(Boolean).sort()) {
    const absolute = path.join(repoDir, file)
    if (fs.existsSync(absolute)) hash.update(file).update('\0').update(fs.readFileSync(absolute)).update('\0')
  }
  return hash.digest('hex')
}

// 每次从当前源码生成报告。单独的 JaCoCo 数据文件避免合并上一次测试的命中记录。
export function refreshCoverage(repoDir, lang, reportFile, execute = execFileSync) {
  const before = sourceHash(repoDir, lang)
  const windows = process.platform === 'win32'
  const ts = lang === 'ts'
  const cwd = path.join(repoDir, ts ? 'frontend' : 'backend')
  const data = 'target/worktree-' + randomUUID() + '.exec'
  const args = ts ? ['run', 'test:lcov-report'] :
    ['--batch-mode', '--no-transfer-progress', '-Djacoco.destFile=' + data, '-Djacoco.dataFile=' + data, 'verify']
  const old = fs.statSync(reportFile, { throwIfNoEntry: false })
  execute((ts ? 'npm' : 'mvn') + (windows ? '.cmd' : ''), args, { cwd, stdio: 'inherit', shell: windows })
  const fresh = fs.statSync(reportFile)
  if (!fresh.size || old?.mtimeMs === fresh.mtimeMs) throw Error('Coverage report was not regenerated')
  if (before !== sourceHash(repoDir, lang)) throw Error('Source changed during coverage collection')
}

function runGitDiff(repoDir, base, head) {
  const args = (range) => ['-C', repoDir, '-c', 'core.hooksPath=/dev/null', 'diff', '-U0', range]
  try {
    return execFileSync('git', args(`${base}...${head}`), { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 })
  } catch {
    return execFileSync('git', args(`${base}..${head}`), { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 })
  }
}

export function formatReport(report) {
  if (report.totalExecutable === 0) {
    return `[diff-coverage] PASS (lang=${report.lang}): 0 executable diff lines (short-circuit)`
  }
  const op = report.coveragePct >= report.min ? '>=' : '<'
  const lines = [
    `[diff-coverage] ${report.passed ? 'PASS' : 'FAIL'} (lang=${report.lang}): ${report.totalCovered}/${report.totalExecutable} (${report.coveragePct.toFixed(2)}% ${op} ${report.min}%)`,
  ]
  for (const f of report.files) {
    const uncovered = f.uncoveredLines.length > 0 ? ` | uncovered: ${f.uncoveredLines.join(',')}` : ''
    const marker = f.untracked ? 'UNTRACKED_IN_COVERAGE: ' : ''
    lines.push(`  - ${marker}${f.file}: ${f.covered}/${f.executable} (${f.coveragePct.toFixed(2)}%)${uncovered}`)
  }
  return lines.join('\n')
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.lang !== 'java' && opts.lang !== 'ts') {
    console.error('[diff-coverage] --lang must be "java" or "ts"')
    process.exit(2)
  }
  if (!Number.isFinite(opts.min) || opts.min < 0 || opts.min > 100) {
    console.error('[diff-coverage] --min must be between 0 and 100')
    process.exit(2)
  }

  const repoDir = path.resolve(opts.repo || path.resolve(import.meta.dirname, '..'))
  const base = opts.base || resolveDefaultBase(repoDir)
  if (opts.worktree) {
    if (opts.explicitHead || opts.lcov || opts.jacoco) throw Error('--worktree generates its own report and compares the live source')
    if (opts.lang === 'ts') opts.lcov = 'frontend/coverage/lcov.info'
  }
  const reportFile = opts.lang === 'java'
    ? path.resolve(repoDir, opts.jacoco || 'backend/target/site/jacoco/jacoco.xml')
    : path.resolve(repoDir, opts.lcov || '')

  if (!opts.lang || (opts.lang === 'ts' && !opts.lcov)) {
    console.error('[diff-coverage] --lcov <file> is required when --lang ts')
    process.exit(2)
  }
  if (opts.worktree) refreshCoverage(repoDir, opts.lang, reportFile)
  if (!fs.existsSync(reportFile)) {
    console.error(`[diff-coverage] Coverage report not found: ${reportFile}`)
    process.exit(2)
  }

  const diffMap = opts.worktree ? worktreeDiff(repoDir, base, opts.lang)
    : parseDiffAddedLines(runGitDiff(repoDir, base, opts.head))
  const rawCoverage = fs.readFileSync(reportFile, 'utf8')
  const coverageMap = opts.lang === 'java' ? parseJacocoXml(rawCoverage) : parseLcov(rawCoverage)
  const report = evaluateDiffCoverage({
    diffMap,
    coverageMap,
    lang: opts.lang,
    min: opts.min,
    readSource: (file) => fs.readFileSync(path.join(repoDir, file), 'utf8'),
    readBytecodeLines: (file) => javaBytecodeLines(repoDir, file)
  })

  console.log(formatReport(report))
  if (!report.passed) {
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main()
}
