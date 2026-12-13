import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'

function findRepoRoot(startDir) {
  let dir = startDir
  while (!existsSync(join(dir, 'deploy', 'nginx', 'default.conf'))) {
    const parent = dirname(dir)
    if (parent === dir) {
      throw new Error(`无法从 ${startDir} 向上定位仓库根目录`)
    }
    dir = parent
  }
  return dir
}

const ROOT = findRepoRoot(import.meta.dirname)
const SNIPPET_PATH = resolve(ROOT, 'deploy/nginx/snippets/security-headers.conf')
const NGINX_CONF_PATH = resolve(ROOT, 'deploy/nginx/default.conf')

const EXPECTED_HEADERS = [
  'add_header X-Content-Type-Options "nosniff" always;',
  'add_header X-Frame-Options "DENY" always;',
  'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
  'add_header Permissions-Policy "camera=(), geolocation=(self), microphone=()" always;',
  'add_header Cross-Origin-Opener-Policy "same-origin-allow-popups" always;',
  'add_header Cross-Origin-Resource-Policy "same-origin" always;'
]

function extractLocationBlocks(conf) {
  const blocks = []
  const re = /location\s+[^{]+\{/g
  let match
  while ((match = re.exec(conf)) !== null) {
    let depth = 1
    let idx = match.index + match[0].length
    while (idx < conf.length && depth > 0) {
      if (conf[idx] === '{') depth++
      else if (conf[idx] === '}') depth--
      idx++
    }
    blocks.push(conf.slice(match.index, idx))
  }
  return blocks
}

test('security-headers.conf 包含 6 项带 always 的基础安全头且不含 HSTS', () => {
  const snippet = readFileSync(SNIPPET_PATH, 'utf8')
  for (const line of EXPECTED_HEADERS) {
    assert.ok(snippet.includes(line), `缺少安全响应头: ${line}`)
  }
  assert.equal(snippet.includes('Strict-Transport-Security'), false, '容器层不应下发 HSTS')
})

test('default.conf 正确配置协议映射、real_ip、WS 限流与安全头全覆盖', () => {
  const conf = readFileSync(NGINX_CONF_PATH, 'utf8')

  assert.match(conf, /map\s+\$http_x_forwarded_proto\s+\$forwarded_proto\s*\{/)
  assert.match(conf, /~\*\^https\$\s+https;/)
  assert.match(conf, /~\*\^http\$\s+http;/)
  assert.match(conf, /default\s+\$scheme;/)
  assert.match(conf, /map\s+\$forwarded_proto\s+\$default_forwarded_port\s*\{/)
  assert.match(conf, /https\s+443;/)
  assert.match(conf, /default\s+80;/)
  assert.match(conf, /map\s+\$http_host\s+\$forwarded_port\s*\{/)
  assert.match(conf, /~\*:\(\\d\+\)\$\s+\$1;/)
  assert.match(conf, /default\s+\$default_forwarded_port;/)

  assert.match(conf, /limit_conn_zone\s+\$binary_remote_addr\s+zone=ws_conn:10m;/)
  assert.match(conf, /limit_req_zone\s+\$binary_remote_addr\s+zone=ws_req:10m\s+rate=10r\/s;/)

  assert.match(conf, /server_tokens\s+off;/)
  for (const cidr of ['127.0.0.1', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16']) {
    assert.ok(conf.includes(`set_real_ip_from ${cidr};`), `缺少 set_real_ip_from ${cidr}`)
  }
  assert.match(conf, /real_ip_header\s+X-Forwarded-For;/)
  assert.match(conf, /real_ip_recursive\s+on;/)
  assert.ok(conf.includes('include /etc/nginx/snippets/security-headers.conf;'))

  assert.equal(conf.includes('error_log /dev/null'), false, '不应屏蔽 /api/ws/ 错误日志')

  const blocks = extractLocationBlocks(conf)
  const addHeaderBlocks = blocks.filter((b) => /\badd_header\b/.test(b))
  assert.ok(addHeaderBlocks.length >= 5)
  for (const block of addHeaderBlocks) {
    assert.ok(
      block.includes('include /etc/nginx/snippets/security-headers.conf;'),
      `含 add_header 的 location 必须重新 include security-headers.conf:\n${block}`
    )
  }

  const wsBlock = blocks.find((b) => b.startsWith('location /api/ws/'))
  assert.ok(wsBlock, '缺少 location /api/ws/')
  assert.ok(wsBlock.includes('if ($args ~* "(^|&)token(=|&|$)") { return 400; }'))
  assert.match(wsBlock, /limit_conn\s+ws_conn\s+32;/)
  assert.match(wsBlock, /limit_conn_status\s+429;/)
  assert.match(wsBlock, /limit_req\s+zone=ws_req\s+burst=20\s+nodelay;/)
  assert.match(wsBlock, /limit_req_status\s+429;/)
  assert.match(wsBlock, /proxy_set_header\s+X-Forwarded-Host\s+\$host;/)
  assert.match(wsBlock, /proxy_set_header\s+X-Forwarded-Port\s+\$forwarded_port;/)
  assert.match(wsBlock, /proxy_set_header\s+X-Forwarded-Proto\s+\$forwarded_proto;/)

  const apiBlock = blocks.find((b) => b.startsWith('location /api/'))
  assert.ok(apiBlock, '缺少 location /api/')
  assert.match(apiBlock, /proxy_set_header\s+X-Forwarded-Host\s+\$host;/)
  assert.match(apiBlock, /proxy_set_header\s+X-Forwarded-Port\s+\$forwarded_port;/)
  assert.match(apiBlock, /proxy_set_header\s+X-Forwarded-Proto\s+\$forwarded_proto;/)
})

test('两层 REST 和 WS 代理覆盖来源并移除外部 Forwarded 链', () => {
  for (const path of [NGINX_CONF_PATH, resolve(ROOT, 'deploy/upgrade/edge-locations.conf')]) {
    const conf = readFileSync(path, 'utf8')
    const locations = extractLocationBlocks(conf).filter(block => /^location (?:\^~ )?\/api\/(?:ws\/)?\s*\{/.test(block))
    assert.equal(locations.length, 2)
    for (const block of locations) {
      assert.match(block, /proxy_set_header\s+X-Forwarded-For\s+\$remote_addr;/)
      assert.match(block, /proxy_set_header\s+X-Real-IP\s+\$remote_addr;/)
      assert.match(block, /proxy_set_header\s+Forwarded\s+"";/)
      assert.doesNotMatch(block, /\$proxy_add_x_forwarded_for/)
    }
  }
})
