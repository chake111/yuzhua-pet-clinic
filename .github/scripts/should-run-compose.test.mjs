import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shouldRunCompose } from './should-run-compose.mjs'

test('Compose classification includes Dockerfiles, seed images, and backend runtime packages', () => {
  for (const file of [
    'backend/Dockerfile', 'backend/uploads/seed/doctor-01.jpg', 'backend/src/main/resources/application.yml',
    'backend/src/main/java/com/yuzhua/security/AuthInterceptor.java', '.github/workflows/docker.yml',
    '.github/actions/setup-playwright/action.yml', 'tools/main_flow_browser.mjs', 'docker-bake.hcl',
    '.github/scripts/deploy-release.sh', '.github/scripts/deploy-release.test.py', '.github/scripts/upgrade-gate.test.py',
    'compose.infrastructure.yaml', 'compose.ha.yaml', 'compose.budget.yaml', 'mock-pay-gateway/Dockerfile',
    'tools/load/local-fixture.mjs', 'tools/load/consult-latency.mjs', 'tools/load/relay.conf.template',
    'tools/demo-check.mjs', 'tools/hospital-check.mjs', 'tools/schema-smoke.py', 'tools/lib/isolated-stack.mjs'
  ]) {
    assert.equal(shouldRunCompose('pull_request', () => [file]), true, file)
  }
  assert.equal(shouldRunCompose('pull_request', () => ['docs/designs/architecture-control-plane-and-refactoring.md']), false)
  assert.equal(shouldRunCompose('pull_request', () => ['docs/Dockerfile', 'backend/Dockerfile']), true)
})

test('manual and indeterminate diffs run the full Compose check', () => {
  assert.equal(shouldRunCompose('workflow_dispatch', () => ['docs/readme.md']), true)
  assert.equal(shouldRunCompose('pull_request', () => []), true)
  assert.equal(shouldRunCompose('pull_request', () => { throw new Error('no merge base') }), true)
})
