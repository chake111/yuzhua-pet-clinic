import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { spawnSync } from 'node:child_process'

test('生产检查只公开汇总，拒绝镜像不符、迁移不全和意外输出', t => {
  const dir = mkdtempSync(join(tmpdir(), 'clinic-status-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const ssh = join(dir, 'ssh')
  writeFileSync(ssh, `#!/usr/bin/env bash
set -eu
script=$(cat)
bash -n <<< "$script"
# 读取首页的命令必须与 bash -s 分离标准输入，后面的数据库事务仍由 bash 读取。
grep -q 'exec -T web .* </dev/null$' <<< "$script"
grep -q 'START TRANSACTION READ ONLY;' <<< "$script"
printf '%s\\n' "$SAMPLE"
`)
  chmodSync(ssh, 0o700)
  const id = 'sha256:' + 'a'.repeat(64)
  const data = ['b'.repeat(40), id, id, id, id, id, id, '8200', '410', '/assets/index-h9_Z.js', '3', '0', '21']
  function inspect(changes = {}) {
    const result = spawnSync('bash', ['.github/scripts/inspect-production.sh'], { encoding: 'utf8',
      env: { ...process.env, PATH: dir + delimiter + process.env.PATH, TMPDIR: dir, SSH_USER: 'demo',
        SSH_HOST: 'offline.invalid', DEPLOY_PATH: '/srv/example', SSH_PRIVATE_KEY: 'temporary-key',
        SSH_KNOWN_HOSTS: 'temporary-hosts', SAMPLE: Object.assign([...data], changes).join('\n') } })
    assert.deepEqual(readdirSync(dir), ['ssh'])
    assert.doesNotMatch(result.stdout + result.stderr, /temporary-key|temporary-hosts|unexpected-secret|sha256:/)
    return result
  }
  const ok = inspect()
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /8200 MiB/)
  assert.match(ok.stdout, /index-h9_Z\.js/)
  assert.equal(inspect({ 11: '4' }).status, 0)
  assert.equal(inspect({ 11: '2' }).status, 1)
  assert.equal(inspect({ 3: 'sha256:' + 'c'.repeat(64) }).status, 1)
  assert.equal(inspect({ 9: 'unexpected-secret' }).status, 1)
  assert.equal(inspect({ 13: 'unexpected-secret' }).status, 1)
})
