import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { ownedFiles } from '../.github/scripts/control-plane-summary.mjs'
import { analyzeImageSync } from '../.github/scripts/check-deploy-image-sync.mjs'

const repo = 'chake111/yuzhua-pet-clinic'
const shaPattern = /^[0-9a-f]{40}$/
const digest = /^sha256:[a-f0-9]{64}$/
const expectedChecks = ['backend', 'frontend', 'compose-build-and-smoke', 'Trivy FS Scan']
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()
const gh = async (...args) => (await promisify(execFile)('gh', args, { timeout: 30000, maxBuffer: 16 * 1024 * 1024 })).stdout
const json = async (...args) => JSON.parse(await gh(...args))
const print = data => console.log(JSON.stringify(data, null, 2))

export function handoff(base) {
  const head = git('rev-parse', 'HEAD')
  const baseSha = git('rev-parse', '--verify', base + '^{commit}')
  const range = baseSha + '...' + head
  const files = git('diff', '--no-renames', '-z', '--name-only', range, '--').split('\0').filter(Boolean)
  return {
    branch: git('branch', '--show-current'), head, baseSha, stats: git('diff', '--shortstat', range, '--').trim(),
    files: files.length, owned: ownedFiles(git('show', baseSha + ':.github/CODEOWNERS'), files),
    migrations: files.filter(f => f.startsWith('sql/migrations/')), trackedDirty: Boolean(git('status', '--porcelain', '-uno')),
    untracked: git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean),
    local: ['npm run check:l2', 'npm run check:browser', 'npm run check:isolated'],
    approval: '先确认推送及 yuzhua-ai-bot 草稿 PR。@chake111 审核与合并、生产发布分别确认。'
  }
}

export function prState(pr, checks, accepted, base) {
  if (pr.state !== 'OPEN' || pr.headRefOid !== accepted || pr.baseRefName !== 'main' || pr.baseRefOid !== base) return 'CHANGED'
  if (checks.some(c => ['fail', 'cancel', 'skipping'].includes(c.bucket))) return 'FAILED'
  if (expectedChecks.some(name => !checks.some(c => c.name === name)) || checks.some(c => c.bucket !== 'pass')) return 'PENDING'
  if (pr.isDraft) return 'READY_FOR_REVIEW'
  return pr.reviewDecision === 'APPROVED' && pr.mergeStateStatus === 'CLEAN' ? 'READY_TO_MERGE' : 'CHECKS_PASSED'
}

export async function readPR(read, pause = delay) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read()
    } catch (error) {
      const transient = /\b(?:EOF|ETIMEDOUT|ECONNRESET|EAI_AGAIN|connection reset|i\/o timeout|HTTP 50[234])\b/i
      // execFile 超时时会终止 gh，此时 stderr 可能为空。
      const timedOut = error.killed && error.signal === 'SIGTERM' && error.code === null
      if (attempt >= 2 || !(timedOut || transient.test(error.stderr ?? ''))) throw error
      console.warn('GitHub 查询中断，正在重试 ' + (attempt + 1) + '/2')
      await pause(1000 * (attempt + 1))
    }
  }
}

async function watch(opts) {
  if (!/^[1-9]\d*$/.test(opts.pr)) throw Error('Invalid PR number')
  const accepted = opts.sha || git('rev-parse', 'HEAD')
  const base = git('rev-parse', '--verify', opts.base + '^{commit}')
  const interval = Number(opts.interval)
  if (!shaPattern.test(accepted) || !Number.isInteger(interval) || interval < 1 || interval > 600) throw Error('Invalid SHA or interval')
  const view = () => readPR(() => json('pr', 'view', opts.pr, '-R', repo, '--json',
    'state,headRefOid,baseRefName,baseRefOid,isDraft,mergeStateStatus,reviewDecision'))
  const deadline = Date.now() + 60 * 60 * 1000
  let next = Date.now()
  while (next < deadline) {
    await delay(Math.max(0, next - Date.now()))
    next = Date.now() + interval * 1000
    const before = await view()
    if (prState(before, [], accepted, base) === 'CHANGED') throw Error('PR head or base changed')
    let raw
    try {
      raw = await readPR(() => gh('pr', 'checks', opts.pr, '-R', repo, '--required', '--json', 'name,bucket,workflow'))
    } catch (e) {
      if (/no (required )?checks reported/i.test(e.stderr ?? '')) continue
      if (![1, 8].includes(e.code) || !e.stdout?.trim()) throw e
      raw = e.stdout
    }
    const checks = JSON.parse(raw)
    if (prState(before, checks, accepted, base) === 'PENDING') continue
    const current = await view()
    const status = prState(current, checks, accepted, base)
    if (status === 'PENDING') continue
    print({ status, ...current, checks })
    if (['FAILED', 'CHANGED'].includes(status)) process.exitCode = 1
    return
  }
  throw Error('PR watch timed out')
}

export function validManifest(data, run, sha) {
  return shaPattern.test(sha) && run.head_sha === sha && run.head_branch === 'main' &&
    run.head_repository?.full_name === repo && run.event === 'push' && run.conclusion === 'success' &&
    data.commit === sha && data.run_id === String(run.id) && data.run_attempt === String(run.run_attempt) &&
    digest.test(data.backend) && digest.test(data.web)
}

async function release(sha) {
  const root = 'repos/' + repo + '/actions'
  const pages = await json('api', '--paginate', '--slurp', root + '/workflows/deploy.yml/runs?branch=main&event=push&status=success&per_page=100&head_sha=' + sha)
  const runs = pages.flatMap(p => p.workflow_runs).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
  for (const run of runs) {
    const name = 'release-' + run.id + '-' + run.run_attempt
    const { artifacts } = await json('api', root + '/runs/' + run.id + '/artifacts?name=' + name)
    if (artifacts.filter(a => a.name === name && !a.expired).length !== 1) continue
    const dir = mkdtempSync(join(tmpdir(), 'yz-manifest-'))
    try {
      await gh('run', 'download', String(run.id), '-R', repo, '--name', name, '--dir', dir)
      const data = JSON.parse(readFileSync(join(dir, 'release.json'), 'utf8'))
      if (!validManifest(data, run, sha)) throw Error('Release identity mismatch')
      return data
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  throw Error('No verified manifest')
}

export function parseRunning(raw) {
  const [commit, backend, backendId, backendActual, web, webId, webActual, ...extra] = raw.trim().split(/\r?\n/)
  const sync = analyzeImageSync({ services: { backend: { expected: backendId, actual: backendActual }, web: { expected: webId, actual: webActual } } })
  if (extra.length || !sync.ok || !shaPattern.test(commit) || !digest.test(backend) || !digest.test(web)) throw Error('Running image mismatch')
  return { commit, backend, web }
}

async function running(host, path) {
  if (!/^[a-zA-Z0-9_][\w.@-]*$/.test(host ?? '') || !/^\/[a-zA-Z0-9_/-]+$/.test(path ?? '')) throw Error('Missing deployment source')
  const script = readFileSync(new URL('./lib/read-release.sh', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  const output = await new Promise((resolve, reject) => {
    const child = execFile('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', host, 'bash', '-s', '--', path],
      { timeout: 15000 }, (error, stdout) => error ? reject(error) : resolve(stdout))
    child.stdin.on('error', reject)
    child.stdin.end(script)
  })
  return parseRunning(output)
}

async function health() {
  await Promise.all(['/api/actuator/health/readiness', '/healthz', '/api/client/catalog/home'].map(async path => {
    const res = await fetch('https://yuzhua-petclinic.top' + path, { redirect: 'error', signal: AbortSignal.timeout(10000) })
    if (res.status !== 200 || (path.includes('readiness') && (await res.json()).status !== 'UP') ||
        (path.includes('catalog') && (await res.json()).code !== 200)) throw Error('Unhealthy service')
  }))
  return 'UP'
}

export function sqlChanges(current, target, run = git) {
  const ancestor = run('merge-base', current, target)
  const files = run('diff', '--name-status', '--no-renames', current, target, '--', 'sql/migrations', 'sql/01_schema.sql')
  return { direction: ancestor === current ? 'forward' : ancestor === target ? 'rollback' : 'diverged',
    changes: files.split('\n').filter(Boolean) }
}

async function deploy(opts) {
  if (!shaPattern.test(opts.sha)) throw Error('Expected a full SHA')
  const [site, current, candidate] = await Promise.allSettled([health(), running(opts.host, opts['deploy-path']), release(opts.sha)])
  const result = { status: 'UNKNOWN', health: site.value ?? 'UNKNOWN', current: current.value ?? 'UNKNOWN',
    candidate: candidate.value ?? 'UNKNOWN', migrations: 'UNKNOWN' }
  if (site.value && current.value && candidate.value) {
    try {
      result.migrations = sqlChanges(current.value.commit, opts.sha)
      result.status = result.migrations.direction === 'forward' && !result.migrations.changes.length ? 'VERIFIED' : 'MANUAL_REVIEW'
    } catch { /* 缺少本地 Git 对象时保留 UNKNOWN */ }
  }
  print(result)
  if (result.status !== 'VERIFIED') process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: {
    stage: { type: 'string' }, base: { type: 'string', default: 'origin/main' }, sha: { type: 'string' },
    pr: { type: 'string' }, interval: { type: 'string', default: '10' }, host: { type: 'string' }, 'deploy-path': { type: 'string' }
  } })
  if (values.stage === 'local-handoff') print(handoff(values.base))
  else if (values.stage === 'pr-watch') await watch(values)
  else if (values.stage === 'deploy-check') await deploy(values)
  else throw Error('Expected --stage local-handoff|pr-watch|deploy-check')
}
