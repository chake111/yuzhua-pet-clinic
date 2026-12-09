import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const POLICY_REQUIRED_EVENT = 'pull_request_target'
const EVENT_LINE = /^ {2}(pull_request_target|schedule)\s*:/
const ALLOWLIST_RELATIVE_PATH = '.github/actions-policy-allowlist.json'
const WORKFLOWS_RELATIVE_PATH = '.github/workflows'

function detectEvents(content) {
  const events = new Set()
  for (const line of content.split(/\r?\n/)) {
    if (line.trimStart().startsWith('#')) continue
    // 原因: 只识别 on: 下的顶层事件行（2 空格缩进），避免把 jobs 内同名键或注释当触发事件。
    const match = EVENT_LINE.exec(line)
    if (match) events.add(match[1])
  }
  return [...events]
}

export function analyzeWorkflowPolicy({ workflows, allowlist }) {
  const errors = []
  const policies = Array.isArray(allowlist?.policies) ? allowlist.policies : []
  const workflowsByPath = new Map(workflows.map((w) => [w.path, w]))

  for (const workflow of workflows) {
    const events = detectEvents(workflow.content)
    if (!events.includes(POLICY_REQUIRED_EVENT)) continue
    const entry = policies.find((p) => p?.workflow_path === workflow.path)
    if (!entry) {
      errors.push(`WORKFLOW-POLICY-MISSING: ${workflow.path} 使用 ${POLICY_REQUIRED_EVENT} 但未登记 Actions 策略`)
      continue
    }
    const allowed = Array.isArray(entry.allowed_events) ? entry.allowed_events : []
    if (!allowed.includes(POLICY_REQUIRED_EVENT)) {
      errors.push(`WORKFLOW-POLICY-EVENT: ${workflow.path} 的 ${POLICY_REQUIRED_EVENT} 未在策略 ${entry.policy_id} 中放行`)
    }
  }

  for (const entry of policies) {
    if (!workflowsByPath.has(entry?.workflow_path)) {
      errors.push(`WORKFLOW-POLICY-STALE: ${entry.workflow_path} 已不存在，请同步删除或更新策略 ${entry.policy_id}`)
    }
  }

  return { ok: errors.length === 0, errors }
}

export function runWorkflowPolicyCheck({ repoDir }) {
  const allowlistPath = path.join(repoDir, ALLOWLIST_RELATIVE_PATH)
  const workflowsDir = path.join(repoDir, WORKFLOWS_RELATIVE_PATH)
  if (!fs.existsSync(allowlistPath)) {
    return { ok: false, errors: [`WORKFLOW-POLICY-ALLOWLIST-MISSING: ${ALLOWLIST_RELATIVE_PATH} 不存在`] }
  }
  if (!fs.existsSync(workflowsDir)) {
    return { ok: false, errors: [`WORKFLOW-POLICY-WORKFLOWS-MISSING: ${WORKFLOWS_RELATIVE_PATH} 不存在`] }
  }
  let allowlist
  try {
    allowlist = JSON.parse(fs.readFileSync(allowlistPath, 'utf8'))
  } catch (err) {
    return { ok: false, errors: [`WORKFLOW-POLICY-ALLOWLIST-INVALID: ${err.message}`] }
  }
  const workflows = fs
    .readdirSync(workflowsDir)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .map((name) => ({
      path: `${WORKFLOWS_RELATIVE_PATH}/${name}`,
      content: fs.readFileSync(path.join(workflowsDir, name), 'utf8'),
    }))
  return analyzeWorkflowPolicy({ workflows, allowlist })
}

function main() {
  const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const res = runWorkflowPolicyCheck({ repoDir })
  if (!res.ok) {
    for (const err of res.errors) console.error(`[check-workflow-policy] ${err}`)
    process.exit(1)
  }
  console.log('[check-workflow-policy] passed')
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main()
}
