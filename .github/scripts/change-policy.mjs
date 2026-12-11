export function invalidCommit(message) {
  const subject = message.split(/\r?\n/, 1)[0]
  return !/^[a-z][\w-]*(?:\([^\r\n()]+\))?!?: (?=.*\p{Script=Han})\S/u.test(subject) || /\[skip ci\]/i.test(message)
}

export function migrationViolations(added, changed) {
  const migrations = added.filter(file => file.startsWith('sql/migrations/') && file.endsWith('.sql'))
  const errors = []
  for (const file of migrations) {
    const match = /^sql\/migrations\/(\d{4})(\d{2})(\d{2})_[^/]+\.sql$/.exec(file)
    const date = match && match.slice(1).join('-')
    const ms = date ? Date.parse(date + 'T00:00:00Z') : NaN
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) {
      errors.push('迁移文件名需要 YYYYMMDD_说明.sql：' + file)
    }
  }
  if (migrations.length && !changed.includes('sql/01_schema.sql')) {
    errors.push('请同步更新 sql/01_schema.sql：' + migrations.join(', '))
  }
  return errors
}
