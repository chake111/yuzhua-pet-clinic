#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const targetPaths = {
  java: /^backend\/src\/main\/java\/(?:[\w-]+\/)*[\w-]+\.java$/,
  ts: /^frontend\/src\/(?:[\w-]+\/)*[\w-]+\.ts$/,
}

export function validatePolicy(policy, lang, repoDir) {
  const targets = policy[lang]?.tier1
  if (policy.schemaVersion !== 1 || !Number.isInteger(policy.tier1Floor)
      || policy.tier1Floor < 1 || policy.tier1Floor > 100 || !Array.isArray(targets) || !targets.length
      || new Set(targets).size !== targets.length
      || targets.some((file) => typeof file !== 'string' || !targetPaths[lang].test(file)
        || !fs.statSync(path.join(repoDir, file), { throwIfNoEntry: false })?.isFile())) {
    throw new Error(`Invalid mutation policy for ${lang}`)
  }
  return targets
}

export function failedTargets(targets, stats, floor) {
  return targets.filter((file) => {
    const report = stats[file]
    return !report?.total || report.killed * 100 < report.total * floor
  })
}

function mutatedClassToRepoPath(mutatedClass) {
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
  const modules = Object.create(null)
  const re = /<mutation\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/mutation>)/g
  for (const [, attrs, body = ''] of xmlText.matchAll(re)) {
    const mutatedClass = extractXmlTagText(body, 'mutatedClass')
    if (!mutatedClass) continue
    const file = mutatedClassToRepoPath(mutatedClass)
    const entry = modules[file] ??= { total: 0, killed: 0 }
    const status = extractXmlStatus(attrs)
    entry.total += 1
    if (status === 'KILLED' || status === 'TIMED_OUT') entry.killed += 1
  }
  return modules
}

function normalizeStrykerPath(rawKey) {
  const p = rawKey.replaceAll('\\\\', '/')
  const idx = p.indexOf('/frontend/src/')
  if (idx >= 0) return p.slice(idx + 1)
  if (p.startsWith('frontend/')) return p
  if (p.startsWith('src/')) return `frontend/${p}`
  return p
}


export function parseStrykerJsonModules(jsonText) {
  const modules = Object.create(null)
  for (const [file, item] of Object.entries(JSON.parse(jsonText).files ?? {})) {
    const mutants = item.mutants.filter(({ status }) => status !== 'Ignored' && status !== 'CompileError')
    const killed = mutants.filter(({ status }) => status === 'Killed' || status === 'Timeout').length
    modules[normalizeStrykerPath(file)] = { total: mutants.length, killed }
  }
  return modules
}

function checkFileRunnerTelemetry(reportText, telemetryPath) {
  const events = fs.readFileSync(telemetryPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  const failed = events.find((event) => event.error)
  if (failed) throw new Error(`Stryker test process failed at ${failed.mutant ?? 'dry run'}: ${failed.error}`)
  const dryRun = events.find((event) => event.dryRun)
  const runs = events.filter((event) => Object.hasOwn(event, 'mutant'))
  const executed = new Set(runs.map(({ mutant }) => mutant))
  const mutants = Object.values(JSON.parse(reportText).files).flatMap(({ mutants }) => mutants)
  if (!dryRun || mutants.some(({ id, status }) => !['Ignored', 'CompileError'].includes(status) && !executed.has(id))) {
    throw new Error('Incomplete Stryker file runner telemetry')
  }
  const totalFiles = runs.reduce((total, event) => total + event.files.length, 0)
  const fallbacks = runs.filter((event) => event.fallback).length
  console.log(`[stryker-files] ${dryRun.mapped} mapped mutants, ${runs.length} runs, ${fallbacks} full-suite fallbacks, ${totalFiles} test-file executions`)
}

function runMutationTool(lang, targets, root, runner) {
  const windows = process.platform === 'win32'
  const command = lang === 'java'
    ? {
        cwd: 'backend',
        executable: windows ? 'mvn.cmd' : 'mvn',
        args: ['--batch-mode', '--no-transfer-progress', 'test-compile', 'org.pitest:pitest-maven:mutationCoverage',
          `-DtargetClasses=${targets.map((file) => file.slice('backend/src/main/java/'.length, -5).replaceAll('/', '.')).join(',')}`],
        report: 'target/pit-reports/mutations.xml',
        parse: parsePitestXmlModules,
      }
    : {
        cwd: 'frontend',
        executable: windows ? 'npx.cmd' : 'npx',
        args: ['--no-install', 'stryker', 'run', '--force', '--mutate', targets.map((file) => file.slice('frontend/'.length)).join(',')],
        report: 'reports/mutation/mutation.json',
        parse: parseStrykerJsonModules,
      }
  const cwd = path.join(root, command.cwd)
  const report = path.join(cwd, command.report)
  const telemetryPath = path.join(cwd, 'reports/mutation/selection.jsonl')
  const env = { ...process.env, MUTATION_MODE: '1' }
  delete env.STRYKER_FILE_TELEMETRY
  if (runner === 'files') {
    fs.mkdirSync(path.dirname(telemetryPath), { recursive: true })
    fs.rmSync(telemetryPath, { force: true })
    env.STRYKER_FILE_TELEMETRY = telemetryPath
  }
  fs.rmSync(report, { force: true })
  const result = spawnSync(command.executable, command.args, {
    cwd,
    env,
    shell: windows,
    stdio: 'inherit',
  })
  if (result.status !== 0) throw result.error ?? new Error(`Mutation tool exited with status ${result.status}`)
  const reportText = fs.readFileSync(report, 'utf8')
  if (runner === 'files') checkFileRunnerTelemetry(reportText, telemetryPath)
  return command.parse(reportText)
}

function main() {
  const { values: opts } = parseArgs({ options: {
    lang: { type: 'string' },
    mode: { type: 'string', default: 'enforce' },
    runner: { type: 'string', default: 'command' },
  } })
  if (!Object.hasOwn(targetPaths, opts.lang) || !['enforce', 'advisory'].includes(opts.mode)
      || !['command', 'files'].includes(opts.runner) || (opts.runner === 'files' && opts.lang !== 'ts')) {
    throw new Error('Usage: run-incremental-mutation.mjs --lang java|ts [--mode enforce|advisory] [--runner command|files (ts)]')
  }
  const root = path.resolve(import.meta.dirname, '..')
  const policy = JSON.parse(fs.readFileSync(path.join(root, '.guardrails/mutation-policy.json'), 'utf8'))
  const targets = validatePolicy(policy, opts.lang, root)
  const stats = runMutationTool(opts.lang, targets, root, opts.runner)
  for (const file of targets) {
    const { killed = 0, total = 0 } = stats[file] ?? {}
    console.log(`[mutation] ${file}: ${killed}/${total}${total ? ` (${(killed * 100 / total).toFixed(2)}%)` : ''}`)
  }
  const failures = failedTargets(targets, stats, policy.tier1Floor)
  if (!failures.length) {
    console.log(`[mutation] PASS (${opts.lang}, floor ${policy.tier1Floor}%)`)
    return
  }
  const advisory = opts.mode === 'advisory'
  console.error(`[mutation] ${advisory ? 'ADVISORY' : 'FAIL'}: ${failures.join(', ')}`)
  process.exitCode = advisory ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main()
  } catch (error) {
    console.error(`[mutation] ${error.message}`)
    process.exitCode = 1
  }
}
