#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const BUNDLE_PATH = 'deploy/deploy-bundle.json'
const NGINX_PATH = 'deploy/nginx/default.conf'
const DOCKERFILE_PATH = 'deploy/web/Dockerfile'
const COMPOSE_PATH = 'compose.yaml'
const MIN_CONTAINER_PORT = 1024

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function collectPorts(text, pattern) {
  const ports = new Set()
  for (const match of text.matchAll(pattern)) ports.add(Number(match[1]))
  return [...ports]
}

function extractServiceBlock(content, name) {
  const lines = content.split(/\r?\n/)
  const header = new RegExp(`^  ${escapeRegExp(name)}:\\s*(?:#.*)?$`)
  const start = lines.findIndex((line) => header.test(line))
  if (start < 0) return ''
  const block = []
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]
    if (/^  \S/.test(line) || /^\S/.test(line)) break
    block.push(line)
  }
  return block.join('\n')
}

function collectHealthzPorts(text) {
  return collectPorts(text, /http:\/\/127\.0\.0\.1:(\d+)\/healthz/g)
}

function collectPublishedTargetPorts(block) {
  const ports = new Set()
  for (const line of block.split(/\r?\n/)) {
    const match = /^\s*-\s*["']?([^"'\s]+)["']?\s*$/.exec(line)
    if (!match) continue
    const segments = match[1].split(':')
    const target = segments[segments.length - 1]
    if (/^\d+$/.test(target)) ports.add(Number(target))
  }
  return [...ports]
}

function collectRelativeBindSources(content) {
  const sources = []
  for (const line of content.split(/\r?\n/)) {
    const match = /^\s*-\s+["']?(\.\/[^"'\s:]+)(?::[^"'\s]+)?/.exec(line)
    if (match) sources.push(match[1].slice(2))
  }
  return sources
}

export function analyzeDeployContract({
  nginxConf = '',
  webDockerfile = '',
  composeYaml = '',
  bundle = {},
  fileExists = () => true,
}) {
  const errors = []
  const ports = {
    nginx: collectPorts(nginxConf, /^\s*listen\s+(?:\[[^\]]+\]:)?(\d+)\s*;/gm),
    dockerHealthcheck: [],
    dockerBuildProbe: [],
    composeTarget: collectPublishedTargetPorts(extractServiceBlock(composeYaml, 'web')),
    composeHealthcheck: collectHealthzPorts(extractServiceBlock(composeYaml, 'web')),
  }
  const healthcheckMatch = /^HEALTHCHECK\b[^\n]*\n?\s*CMD[^\n]*http:\/\/127\.0\.0\.1:(\d+)\/healthz/im.exec(webDockerfile)
  const buildProbeMatch = /^RUN\s+nginx\b[\s\S]*?http:\/\/127\.0\.0\.1:(\d+)\/healthz/im.exec(webDockerfile)
  if (healthcheckMatch) ports.dockerHealthcheck = [Number(healthcheckMatch[1])]
  if (buildProbeMatch) ports.dockerBuildProbe = [Number(buildProbeMatch[1])]
  if (!healthcheckMatch) errors.push('DOCKERFILE-HEALTHCHECK-MISSING: deploy/web/Dockerfile 没有带 /healthz 的 HEALTHCHECK')
  if (!buildProbeMatch) errors.push('DOCKERFILE-BUILD-PROBE-MISSING: deploy/web/Dockerfile 没有构建期 nginx 探活')

  const candidates = []
  for (const [name, values] of Object.entries(ports)) {
    if (values.length !== 1) {
      errors.push(`PORT-AMBIGUOUS: ${name} 期望唯一端口，实际 ${values.join(',') || '无'}`)
      continue
    }
    candidates.push({ name, value: values[0] })
  }
  if (new Set(candidates.map((item) => item.value)).size > 1) {
    errors.push(`PORT-MISMATCH: ${candidates.map((item) => `${item.name}=${item.value}`).join(' ')}`)
  }
  const containerPort = candidates[0]?.value
  if (containerPort !== undefined && containerPort < MIN_CONTAINER_PORT) {
    errors.push(`PORT-PRIVILEGED: 容器内监听端口 ${containerPort} < ${MIN_CONTAINER_PORT}，与 USER nginx 非 root 化冲突`)
  }

  if (bundle.schemaVersion !== 1) errors.push('BUNDLE-SCHEMA: deploy/deploy-bundle.json 的 schemaVersion 必须为 1')
  const bundlePaths = Array.isArray(bundle.paths) ? bundle.paths : []
  if (bundlePaths.length === 0) errors.push('BUNDLE-EMPTY: deploy/deploy-bundle.json 的 paths 不能为空')
  for (const source of collectRelativeBindSources(composeYaml)) {
    const covered = bundlePaths.some((entry) => source === entry || source.startsWith(`${entry}/`))
    if (!covered) errors.push(`BUNDLE-MISSING: compose.yaml 的绑定挂载 ./${source} 未被投递清单覆盖`)
  }
  for (const entry of bundlePaths) {
    if (!fileExists(entry)) errors.push(`BUNDLE-FILE-MISSING: ${entry} 不存在`)
  }

  return { ok: errors.length === 0, errors, ports }
}

export function runDeployContractCheck({ repoDir }) {
  const read = (relative) => fs.readFileSync(path.join(repoDir, relative), 'utf8')
  try {
    const bundle = JSON.parse(read(BUNDLE_PATH))
    return analyzeDeployContract({
      nginxConf: read(NGINX_PATH),
      webDockerfile: read(DOCKERFILE_PATH),
      composeYaml: read(COMPOSE_PATH),
      bundle,
      fileExists: (entry) => fs.existsSync(path.join(repoDir, entry)),
    })
  } catch (err) {
    return { ok: false, errors: [`BUNDLE-INVALID: ${err.message}`], ports: {} }
  }
}

function main() {
  const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const result = runDeployContractCheck({ repoDir })
  if (!result.ok) {
    for (const error of result.errors) console.error(`[check-deploy-contract] ${error}`)
    process.exit(1)
  }
  console.log('[check-deploy-contract] passed')
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main()
}
