import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

test('Logical references use column comments and preserve unspecified targets without guessing', () => {
  const win = process.platform === 'win32'
  const result = spawnSync(win ? 'wsl.exe' : 'python3', [...(win ? ['--exec', 'python3'] : []), '-B', '-'], {
    cwd: new URL('../../', import.meta.url), encoding: 'utf8',
    input: `
from tools.gen_data_model import logical_fks, parse, SRC
import json
tables = parse(SRC)
rows = logical_fks(tables)
assert any(r[:2] == ('medical_record', 'appointment_id') and r[3] == 'appointment' for r in rows)
fields = [dict(name="owner_id", comment="", null="否"), dict(name="editor", comment="doctor.id", null="是"),
          dict(name="label", comment="", null="是")]
print(json.dumps(logical_fks([dict(table="sample", cols=fields)])))
`
  })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), [
    ['sample', 'owner_id', '是', '（注释未注明）', ''],
    ['sample', 'editor', '否', 'doctor', 'doctor.id']
  ])
})
