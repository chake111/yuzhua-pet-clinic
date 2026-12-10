import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { analyzeWorkflowPolicy, runWorkflowPolicyCheck } from './check-workflow-policy.mjs'

const COMMENT_GATE = `name: Comment Quality Gate
on:
  pull_request_target:
    branches: [main]
  schedule:
    - cron: '0 2 * * 1'
`
const LOCALIZE = `name: Localize Dependabot PR
# 这里用 pull_request_target 拿写权限，但只读事件元数据
on:
  pull_request_target:
    types: [opened, synchronize]
`
const CI = `name: CI
on:
  pull_request:
`

test('部署已有镜像时由发布解析结果决定是否进入生产审批', () => {
  const deploy = fs.readFileSync(new URL('../workflows/deploy.yml', import.meta.url), 'utf8')
  assert.match(deploy, /\n  deploy:\r?\n(?:    [^\r\n]+\r?\n)*?    needs: resolve\r?\n    if: \$\{\{ !cancelled\(\) && needs\.resolve\.result == 'success' \}\}/)
})

function workflow(filePath, content) {
  return { path: filePath, content }
}

function entry(filePath, policyId, events) {
  return { workflow_path: filePath, policy_id: policyId, allowed_events: events }
}

function allowlist(...policies) {
  return { schemaVersion: 1, policies }
}

function makeTempRepo(workflows, policies) {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-workflow-policy-'))
  const workflowsDir = path.join(repoDir, '.github', 'workflows')
  fs.mkdirSync(workflowsDir, { recursive: true })
  for (const { path: filePath, content } of workflows) {
    fs.writeFileSync(path.join(repoDir, filePath), content)
  }
  fs.writeFileSync(
    path.join(repoDir, '.github', 'actions-policy-allowlist.json'),
    JSON.stringify(allowlist(...policies))
  )
  return repoDir
}

test('已登记的 pull_request_target / schedule 工作流通过检查', () => {
  const res = analyzeWorkflowPolicy({
    workflows: [
      workflow('.github/workflows/comment-quality-gate.yml', COMMENT_GATE),
      workflow('.github/workflows/localize-dependabot.yml', LOCALIZE),
      workflow('.github/workflows/ci.yml', CI),
    ],
    allowlist: allowlist(
      entry('.github/workflows/comment-quality-gate.yml', 27597, ['pull_request_target', 'schedule']),
      entry('.github/workflows/localize-dependabot.yml', 27605, ['pull_request_target'])
    ),
  })
  assert.equal(res.ok, true)
  assert.deepEqual(res.errors, [])
})

test('新增 pull_request_target 工作流未登记策略时阻断', () => {
  const res = analyzeWorkflowPolicy({
    workflows: [workflow('.github/workflows/new-gate.yml', LOCALIZE)],
    allowlist: allowlist(),
  })
  assert.equal(res.ok, false)
  assert.ok(res.errors.some((e) => e.includes('WORKFLOW-POLICY-MISSING') && e.includes('new-gate.yml')))
})

test('清单条目对应的工作流已删除或改名时阻断', () => {
  const res = analyzeWorkflowPolicy({
    workflows: [workflow('.github/workflows/renamed-gate.yml', LOCALIZE)],
    allowlist: allowlist(entry('.github/workflows/old-gate.yml', 12345, ['pull_request_target'])),
  })
  assert.equal(res.ok, false)
  assert.ok(res.errors.some((e) => e.includes('WORKFLOW-POLICY-STALE') && e.includes('old-gate.yml')))
})

test('工作流的 pull_request_target 未在清单放行时阻断', () => {
  const res = analyzeWorkflowPolicy({
    workflows: [workflow('.github/workflows/comment-quality-gate.yml', COMMENT_GATE)],
    allowlist: allowlist(entry('.github/workflows/comment-quality-gate.yml', 27597, ['schedule'])),
  })
  assert.equal(res.ok, false)
  assert.ok(res.errors.some((e) => e.includes('WORKFLOW-POLICY-EVENT') && e.includes('pull_request_target')))
})

test('仅使用 schedule 的工作流无需策略', () => {
  const res = analyzeWorkflowPolicy({
    workflows: [workflow('.github/workflows/scheduled-quality.yml', 'name: Scheduled\non:\n  schedule:\n    - cron: \'0 3 * * 0\'\n')],
    allowlist: allowlist(),
  })
  assert.equal(res.ok, true)
  assert.deepEqual(res.errors, [])
})

test('注释中提及 pull_request_target 不视为触发事件', () => {
  const res = analyzeWorkflowPolicy({
    workflows: [workflow('.github/workflows/ci.yml', CI)],
    allowlist: allowlist(),
  })
  assert.equal(res.ok, true)
  assert.deepEqual(res.errors, [])
})

test('从仓库目录读取清单与工作流并执行检查', () => {
  const repoDir = makeTempRepo(
    [workflow('.github/workflows/comment-quality-gate.yml', COMMENT_GATE)],
    [entry('.github/workflows/comment-quality-gate.yml', 27597, ['pull_request_target', 'schedule'])]
  )
  const res = runWorkflowPolicyCheck({ repoDir })
  assert.equal(res.ok, true)
  assert.deepEqual(res.errors, [])
})
