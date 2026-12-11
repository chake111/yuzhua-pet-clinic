import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const datedRun = /^docs\/test-evidence\/(\d{8}(?:-[^/]+)?)\//

export function historyViolations(existing, changed) {
  const archived = new Set(existing.map(file => datedRun.exec(file)?.[1]).filter(Boolean))
  return changed.filter(file => archived.has(datedRun.exec(file)?.[1]))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
  const base = git('merge-base', process.env.DIFF_BASE || 'origin/main', 'HEAD').trim()
  const scope = 'docs/test-evidence'
  const existing = git('ls-tree', '-rz', '--name-only', base, '--', scope).split('\0')
  const changed = git('diff', '--no-renames', '-z', '--name-only', base, '--', scope)
  const added = git('ls-files', '--others', '--exclude-standard', '-z', '--', scope)
  for (const file of historyViolations(existing, (changed + added).split('\0'))) {
    console.error(`历史验收目录已归档，请将新结果写入新目录：${file}`)
    process.exitCode = 1
  }
}
