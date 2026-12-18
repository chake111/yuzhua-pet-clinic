import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { invalidCommit, migrationViolations, removedBrandRecords } from './change-policy.mjs'

const datedRun = /^docs\/test-evidence\/(\d{8}(?:-[^/]+)?)\//

const approvedDeletions = new Map([
  ['docs/test-evidence/20261211-agent-context/evaluate.py',
    ['b97cb23d14f972c94528b0ed90c10cc7e2550ff6', 'f66d322d69657c63353a70c6d0025b0f6b5ce100']],
  ['docs/test-evidence/20261211-agent-context/statements.py',
    ['7ac52d665be317c0482e4ffc614310882096c904', '96fb0577d1540fd53b47458596d11db87c05bf13']]
])

export function approvedCommentRemoval(file, before, after) {
  const pair = approvedDeletions.get(file)
  return Boolean(pair && pair[0] === before && pair[1] === after)
}

export function historyViolations(existing, changed) {
  const archived = new Set(existing.map(file => datedRun.exec(file)?.[1]).filter(Boolean))
  return changed.filter(file => archived.has(datedRun.exec(file)?.[1]))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
  const baseRef = process.env.DIFF_BASE || ['refs/remotes/origin/main', 'HEAD^', 'HEAD'].find(ref =>
    spawnSync('git', ['rev-parse', '--verify', '--quiet', ref], { stdio: 'ignore' }).status === 0)
  const base = git('merge-base', baseRef, 'HEAD').trim()
  const scope = 'docs/test-evidence'
  const brandHistory = 'docs/品牌沿革.md'
  if (git('diff', '--name-only', '-z', base, '--', brandHistory) && git('ls-tree', '--name-only', base, '--', brandHistory)) {
    const current = existsSync(brandHistory) ? readFileSync(brandHistory, 'utf8') : ''
    for (const record of removedBrandRecords(git('show', base + ':' + brandHistory), current)) {
      console.error('历史品牌名称缺失：' + record)
      process.exitCode = 1
    }
  }
  const existing = git('ls-tree', '-rz', '--name-only', base, '--', scope).split('\0')
  const changed = git('diff', '--no-renames', '-z', '--name-only', base, '--', scope)
  const added = git('ls-files', '--others', '--exclude-standard', '-z', '--', scope)
  for (const file of historyViolations(existing, (changed + added).split('\0'))) {
    if (approvedDeletions.has(file) && !git('diff', '--name-only', 'HEAD', '--', file)) {
      const [fromMode, toMode, before, after, status] = git('diff', '--raw', '--no-abbrev', base, 'HEAD', '--', file)
        .split(/\s+/)
      if (fromMode === ':100644' && toMode === '100644' && status === 'M' && approvedCommentRemoval(file, before, after)) continue
    }
    console.error(`历史验收目录已归档，请将新结果写入新目录：${file}`)
    process.exitCode = 1
  }
  const sqlAdded = git('diff', '--no-renames', '--diff-filter=A', '-z', '--name-only', base, '--', 'sql')
  const sqlUntracked = git('ls-files', '--others', '--exclude-standard', '-z', '--', 'sql')
  const schema = git('diff', '--diff-filter=AM', '-z', '--name-only', base, '--', 'sql/01_schema.sql')
  for (const error of migrationViolations((sqlAdded + sqlUntracked).split('\0'), schema.split('\0'))) {
    console.error(error)
    process.exitCode = 1
  }
  const messages = git('log', '--no-merges', '-z', '--format=%B', base + '..HEAD').split('\0').filter(Boolean)
  for (const message of messages.filter(invalidCommit)) {
    console.error('提交需要中文 Conventional Commit 主题，并运行必需检查：' + message.split('\n', 1)[0])
    process.exitCode = 1
  }
}
