import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { parseArgs } from 'node:util'
import { execFileSync } from 'node:child_process'

const { values } = parseArgs({ options: {
  repo: { type: 'string', default: '.' }, out: { type: 'string', default: 'output/workflow-governance/mutation' },
  expected: { type: 'string', default: '789' }, sha: { type: 'string' }
} })
const cwd = resolve(values.repo)
const out = resolve(values.out)
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const sha = git('rev-parse', 'HEAD')
const check = () => {
  if (git('rev-parse', 'HEAD') !== sha || git('status', '--porcelain', '--', 'frontend', 'tools', '.guardrails')) {
    throw Error('Benchmark requires an unchanged source tree')
  }
}
if (values.sha && sha !== values.sha) throw Error('Wrong benchmark commit')
check()
mkdirSync(resolve(out, '..'), { recursive: true })
mkdirSync(out)
const records = []
const save = () => writeFileSync(join(out, 'summary.json'), JSON.stringify({ sha, node: process.version, workers: 4, records }, null, 2) + '\n')
for (let round = 1; round <= 3; round++) {
  const reports = []
  for (const runner of ['command', 'files']) {
    check()
    const dir = join(out, runner, String(round))
    mkdirSync(dir, { recursive: true })
    const start = Date.now()
    const result = spawnSync(process.execPath, ['tools/run-incremental-mutation.mjs', '--lang', 'ts', '--mode', 'enforce', '--runner', runner],
      { cwd, env: { ...process.env, STRYKER_CONCURRENCY: '4' }, stdio: 'inherit' })
    const item = { round, runner, ms: Date.now() - start, exit: result.status }
    records.push(item)
    save()
    if (result.status !== 0) throw result.error ?? Error('Mutation gate failed')
    check()
    const copy = file => copyFileSync(join(cwd, 'frontend/reports/mutation', file), join(dir, file))
    copy('mutation.json')
    const path = join(dir, 'mutation.json')
    reports.push(path)
    const raw = readFileSync(path)
    item.sha256 = createHash('sha256').update(raw).digest('hex')
    const mutants = Object.values(JSON.parse(raw).files).flatMap(f => f.mutants)
    item.counts = {}
    for (const m of mutants) item.counts[m.status] = (item.counts[m.status] ?? 0) + 1
    if (runner === 'files') {
      copy('selection.jsonl')
      const events = readFileSync(join(dir, 'selection.jsonl'), 'utf8').trim().split('\n').map(s => JSON.parse(s))
      item.fallbacks = events.filter(e => e.fallback).length
      item.mapped = events.find(e => e.dryRun)?.mapped
    }
    save()
    if (mutants.length !== Number(values.expected) || item.counts.RuntimeError || item.counts.CompileError) throw Error('Invalid mutation results')
  }
  execFileSync(process.execPath, ['tools/compare-stryker-reports.mjs', ...reports], { cwd, stdio: 'inherit' })
  records.at(-1).matched = true
  save()
}
const median = runner => records.filter(r => r.runner === runner).map(r => r.ms).sort((a,b) => a-b)[1]
console.log(JSON.stringify({ command: median('command'), files: median('files'), faster: median('files') < median('command') }))
