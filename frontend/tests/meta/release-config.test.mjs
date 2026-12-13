import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parse } from 'yaml'
import { ownedFiles } from '../../../.github/scripts/control-plane-summary.mjs'

const read = file => readFileSync(new URL('../../../' + file, import.meta.url), 'utf8')
const nginx = read('deploy/nginx/default.conf').replace(/#.*$/gm, '')
const locations = new Map(Array.from(nginx.matchAll(/location\s+([^{}]+?)\s*\{([^{}]*)\}/g), m => [m[1], m[2]]))

test('Nginx separates versioned assets, demo media, mutable entry points and private manifest', () => {
  for (const [path, expected] of [
    ['/assets/', 'public, max-age=31536000, immutable'],
    ['/demo/agent-assets/', 'public, max-age=604800'],
    ['= /index.html', 'no-cache'],
    ['= /demo-preload.json', 'no-cache'],
    ['/demo/', 'no-cache'],
  ]) {
    const directives = locations.get(path)
    assert.ok(directives, path)
    assert.deepEqual(Array.from(directives.matchAll(/add_header\s+Cache-Control\s+"([^"]+)"/gi), m => m[1]), [expected], path)
    if (expected.startsWith('public')) assert.match(directives, /try_files\s+\$uri\s+=404;/)
  }
  assert.match(locations.get('/.vite/'), /^\s*return\s+404;\s*$/)
  assert.match(locations.get('/'), /try_files\s+\$uri\s+\$uri\/\s+\/index\.html;/)
  assert.match(locations.get('/demo/'), /try_files\s+\$uri\s+\$uri\/\s+\/demo\/index\.html;/)
  assert.match(locations.get('= /demo'), /absolute_redirect\s+off;\s*return\s+301\s+\/demo\/;/)
})

test('Web build publishes precompressed dist and accepts HTTP 1.0 gzip upstream', () => {
  assert.match(nginx, /\bgzip_static\s+on;/)
  assert.match(nginx, /\bgzip_http_version\s+1\.0;/)
  assert.match(nginx, /\bgzip_proxied\s+any;/)
  assert.match(JSON.parse(read('frontend/package.json')).scripts.build, /vite\.js build && node tools\/postbuild-assets\.mjs/)
  const docker = read('deploy/web/Dockerfile').replace(/^\s*#.*$/gm, '')
  assert.doesNotMatch(docker, /VITE_DEMO_PASSWORD/)
  assert.doesNotMatch(read('docker-bake.hcl'), /VITE_DEMO_PASSWORD/)
  assert.doesNotMatch(read('.github/workflows/deploy.yml'), /VITE_DEMO_PASSWORD/)
  assert.match(docker, /^COPY --from=build \/src\/frontend\/dist \/usr\/share\/nginx\/html\s*$/m)
})

test('Compose accepts both image overrides and retains local build defaults', () => {
  const { backend, web } = parse(read('compose.yaml')).services
  assert.equal(backend.image, '${YUZHUA_BACKEND_IMAGE:-yuzhua-backend:local}')
  assert.equal(web.image, '${YUZHUA_WEB_IMAGE:-yuzhua-web:local}')
  assert.equal(web.build.args?.VITE_DEMO_PASSWORD, undefined)
  const env = parse(read('compose.infrastructure.yaml')).services.backend.environment
  assert.equal(env.YUZHUA_DEMO_ENABLED, '${YUZHUA_DEMO_ENABLED:-false}')
  assert.equal(env.YUZHUA_PAYMENT_CHANNEL, '${YUZHUA_PAYMENT_CHANNEL:-AUTO}')
})

test('PR validation remains read-only and summarizes the control plane on failure', () => {
  const ci = parse(read('.github/workflows/ci.yml'))
  assert.deepEqual(ci.permissions, { contents: 'read' })
  const jobs = Object.values(ci.jobs)
  for (const job of jobs) assert.equal(job.permissions, undefined)
  const summary = jobs.flatMap(j => j.steps).find(s => s.run?.includes('control-plane-summary.mjs'))
  assert.equal(summary.if, "always() && github.event_name == 'pull_request'")
  assert.ok(summary.env.FRONTEND_STATUS)
  const aggregate = ci.jobs.frontend
  assert.equal(aggregate.name, 'frontend')
  assert.equal(aggregate.if, 'always()')
  assert.deepEqual(aggregate.needs, ['frontend-checks', 'frontend-mutation'])
  assert.ok(aggregate.steps.some(step => step.with?.['fetch-depth'] === 0))
  const gate = aggregate.steps.find(step => step.env?.MUTATION)
  assert.match(gate.env.CHECKS, /needs\.frontend-checks\.result/)
  assert.match(gate.env.MUTATION, /needs\.frontend-mutation\.result/)
  assert.match(gate.run, /"\$CHECKS" == success && "\$MUTATION" == success/)
  for (const mode of ['checks', 'mutation']) {
    const steps = ci.jobs['frontend-' + mode].steps
    assert.ok(steps.some(s => s.run?.includes('frontend-ci.mjs --mode ' + mode)))
    assert.ok(steps.some(s => s.with?.path === 'output/frontend-ci-timings.json'))
  }
  assert.deepEqual(ci.jobs['stryker-compare'].needs, ['frontend', 'stryker-files'])
})

test('Scheduled scans keep both CodeQL languages, SARIF and blocking Trivy steps', () => {
  const { on, jobs } = parse(read('.github/workflows/security.yml'))
  assert.deepEqual(on.schedule, [{ cron: '30 2 * * 0' }])
  assert.ok(Object.hasOwn(on, 'workflow_dispatch'))
  for (const event of ['pull_request', 'push']) assert.ok(on[event].branches.includes('main'))
  assert.equal(jobs.codeql.if, "github.event_name != 'pull_request'")
  assert.deepEqual(jobs.codeql.strategy.matrix.language.toSorted(), ['java-kotlin', 'javascript-typescript'])
  assert.ok(jobs.codeql.steps.some(step => step.uses?.startsWith('github/codeql-action/analyze@')))
  const image = jobs['trivy-image']
  assert.equal(image.if, "github.event_name != 'pull_request' && github.ref == 'refs/heads/main'")
  assert.deepEqual(image.strategy.matrix.include.map(row => row.service).toSorted(), ['backend', 'web'])
  assert.equal(jobs['trivy-fs'].if, undefined)
  for (const type of ['fs', 'image']) {
    const { steps } = jobs['trivy-' + type]
    const scans = steps.filter(s => s.uses?.startsWith('aquasecurity/trivy-action@') && s.with['scan-type'] === type).map(s => s.with)
    const report = scans.find(s => s.format === 'sarif')
    assert.ok(report.output)
    assert.ok(steps.some(s => s.uses?.startsWith('github/codeql-action/upload-sarif@') && s.with.sarif_file === report.output))
    assert.ok(scans.some(s => s['exit-code'] === '1' && s.severity === 'CRITICAL' && s['ignore-unfixed'] === true))
    if (type === 'fs') {
      assert.deepEqual(report.scanners.split(',').sort(), ['misconfig', 'secret', 'vuln'])
      assert.ok(scans.every(s => s['trivy-config'] === '.trivy.yaml'))
      assert.ok(scans.some(s => s.scanners === 'secret' && s['exit-code'] === '1'))
    }
  }
})

test('Trivy exceptions stay file-specific and scan configuration has an owner', () => {
  const scan = parse(read('.trivy.yaml')).scan
  for (const path of scan['skip-files']) {
    assert.doesNotMatch(path, /[*?[\]]/)
    assert.ok(read(path).length > 0, path)
  }
  const paths = ['.trivy.yaml', '.trivyignore.yaml', '.github/workflows/security.yml', 'frontend/tests/meta/release-config.test.mjs',
    'deploy/web/Dockerfile', 'contracts/openapi.json', 'backend/src/main/java/com/yuzhua/security/JwtUtils.java',
    'tools/run-incremental-mutation.mjs', 'backend/pom.xml', 'frontend/stryker.config.mjs', '.jscpd.json',
    ...['arch', 'contract', 'it', 'security'].map(dir => 'backend/src/test/java/com/yuzhua/' + dir + '/NewTest.java')]
  const owners = read('.github/CODEOWNERS').split(/\r?\n/).filter(line => /\s@chake111\s*$/.test(line)).join('\n')
  assert.deepEqual(ownedFiles(owners, paths), paths)
})

test('Deployment requires a manual main run and successful manifest resolution before production', () => {
  const { on, jobs } = parse(read('.github/workflows/deploy.yml'))
  assert.deepEqual(on.push.branches, ['main'])
  assert.equal(on.workflow_dispatch.inputs.image_tag.required, false)
  assert.match(jobs.build.if, /github\.event_name == 'push' \|\| inputs\.image_tag == ''/)
  assert.equal(jobs.resolve.needs, 'build')
  assert.ok(jobs.resolve.if.startsWith("github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && !cancelled() &&"))
  const resolve = jobs.resolve.steps.find(s => s.id === 'release')
  assert.match(resolve.run, /select-release\.sh/)
  assert.equal(resolve.env.INPUT_TAG, '${{ inputs.image_tag }}')
  const selector = read('.github/scripts/select-release.sh').replace(/^\s*#.*$/gm, '')
  assert.match(selector, /commit=\$\{INPUT_TAG:-\$GITHUB_SHA\}/)
  assert.match(selector, /\.commit == \$commit and \.run_id == \$run and \.run_attempt == \$attempt/)
  for (const name of ['backend', 'web']) assert.ok(selector.includes('.' + name + ' | test("^sha256:[a-f0-9]{64}$")'))
  assert.equal(jobs.deploy.needs, 'resolve')
  assert.equal(jobs.deploy.if, "${{ !cancelled() && needs.resolve.result == 'success' }}")
  assert.equal(jobs.deploy.environment.name, 'production')
  const steps = jobs.deploy.steps
  const positions = ['ssh-release.sh activate', 'check-deploy-image-sync.mjs', 'smoke_check()', 'ssh-release.sh commit',
    'ssh-release.sh rollback'].map(value => steps.findIndex(step => step.run?.includes(value)))
  assert.ok(positions[0] >= 0 && positions.every((pos, i) => !i || pos >= positions[i - 1]))
  assert.match(steps[positions.at(-1)].if, /always\(\) && \(failure\(\) \|\| cancelled\(\)\)/)
})

test('Schema uses a department icon key, a single staff role and no persisted palette', () => {
  const ddl = read('sql/01_schema.sql')
  const columns = table => ddl.split('CREATE TABLE `' + table + '` (')[1].split(') ENGINE')[0]
  const department = columns('department')
  assert.match(department, /`icon`\s+VARCHAR/i)
  assert.doesNotMatch(department, /`\w*(?:color|colour|palette)\w*`/i)
  const account = columns('admin_user')
  assert.match(account, /`role`\s+VARCHAR\(\d+\)\s+NOT NULL/i)
  assert.match(account, /`doctor_id`\s+BIGINT/i)
})

test('WebSocket access logs select only method, path without query and status', () => {
  assert.match(nginx, /log_format\s+ws_safe\s+'\$request_method \$uri \$status';/)
  const block = nginx.split('location /api/ws/ {')[1].split(/\n\s*}\s*\n/)[0]
  assert.deepEqual(Array.from(block.matchAll(/access_log\s+[^;]+;/g), m => m[0]), [
    'access_log /var/log/nginx/access.log ws_safe;'
  ])
})

test('Smoke exhaustion fails the deploy job even when its rollback succeeds', () => {
  const job = parse(read('.github/workflows/deploy.yml')).jobs.deploy
  assert.ok(!job['continue-on-error'])
  const smoke = job.steps.find(step => step.run?.includes('smoke_check()'))
  assert.ok(!smoke['continue-on-error'])
  assert.match(smoke.run.trim(), /ok=0\s+for [^]*if smoke_check; then\s+ok=1\s+break[^]*done\s+test "\$ok" -eq 1$/)
  const rollback = job.steps.find(step => step.run?.includes('ssh-release.sh rollback'))
  assert.match(rollback.if, /failure\(\)/)
  assert.ok(job.steps.at(-1).if === 'always()')
})
