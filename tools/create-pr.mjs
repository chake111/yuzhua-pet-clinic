import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

function runGh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: args[0] === 'api' ? ['ignore', 'pipe', 'inherit'] : 'inherit' })
}

export function createPullRequest(args, gh = runGh) {
  if (gh('api', 'user', '--jq', '.login').trim() !== 'yuzhua-ai-bot') {
    throw new Error('请使用 yuzhua-ai-bot 的 GitHub 凭据创建 PR，以便 CODEOWNERS 审核。')
  }
  const options = args.includes('--draft') ? args : ['--draft', ...args]
  gh('pr', 'create', ...options)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createPullRequest(process.argv.slice(2))
}
