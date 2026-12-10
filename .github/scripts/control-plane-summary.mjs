import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function ownedFiles(codeowners, files) {
  const rules = codeowners.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
  const patterns = rules.map((line) => {
    const [pattern] = line.split(/\s+/)
    if (!pattern.startsWith('/') || !/^\/[\w.*\-/]+$/.test(pattern)) {
      throw new Error(`Unsupported CODEOWNERS pattern: ${pattern}`)
    }
    const escape = (value) => value.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    const glob = pattern.slice(1).replace(/\/\*\*$/, '/')
    const body = glob.split('*').map(escape).join('[^/]*')
    return new RegExp(`^${body}${glob.endsWith('/') ? '' : '$'}`)
  })
  return files.filter((file) => patterns.some((pattern) => pattern.test(file)))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', `${process.env.DIFF_BASE}...HEAD`, '--'],
    { encoding: 'utf8' }).split('\0').filter(Boolean)
  const paths = ownedFiles(readFileSync('.github/CODEOWNERS', 'utf8'), files)
  const status = { success: '通过', failure: '失败', cancelled: '取消' }[process.env.FRONTEND_STATUS]
  const lines = paths.length
    ? paths.map((file) => `- \`${file.replace(/[\u0000-\u001f\u007f\x60]/g, (char) => JSON.stringify(char).slice(1, -1).replace('\x60', '\\u0060'))}\``)
    : ['没有命中路径。']
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
    '## PR 控制面',
    '',
    `前端检查${status ?? '待确认'}。按本次检出的 CODEOWNERS 匹配到 ${paths.length} 个变更路径。`,
    '',
    ...lines,
    '',
  ].join('\n') + '\n')
}
