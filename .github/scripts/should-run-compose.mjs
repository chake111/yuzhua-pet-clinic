import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const runtimePaths = /^(?:backend\/(?:Dockerfile$|\.dockerignore$|pom\.xml$|lombok\.config$|config\/|src\/|uploads\/seed\/)|frontend\/|deploy\/|sql\/|contracts\/|compose(?:\.(?:infrastructure|ha|budget))?\.yaml$|mock-pay-gateway\/|docker-bake\.hcl$|\.dockerignore$|\.github\/(?:workflows\/docker\.yml$|actions\/setup-playwright\/|scripts\/(?:should-run-compose\.mjs|deploy-release\.sh|(?:deploy-release|upgrade-gate)\.test\.py)$)|tools\/(?:main_flow_browser\.mjs$|(?:demo|hospital)-check\.mjs$|schema-smoke\.py$|load\/(?:(?:local-fixture|consult-latency)\.mjs|relay\.conf\.template)$|lib\/))/

export function shouldRunCompose(event, readChangedPaths) {
  if (event !== 'pull_request') return true
  try {
    const paths = readChangedPaths()
    return paths.length === 0 || paths.some((file) => runtimePaths.test(file))
  } catch {
    return true
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const run = shouldRunCompose(process.env.GITHUB_EVENT_NAME, () =>
    execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', `origin/${process.env.GITHUB_BASE_REF}...HEAD`, '--'],
      { encoding: 'utf8' }).split('\0').filter(Boolean))
  appendFileSync(process.env.GITHUB_OUTPUT, `run_e2e=${run}\n`)
}
