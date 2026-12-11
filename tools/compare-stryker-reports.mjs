import { readFileSync } from 'node:fs'

const statuses = new Set(['Killed', 'Survived', 'Timeout', 'NoCoverage', 'CompileError', 'RuntimeError', 'Ignored'])

function loadMutants(reportPath) {
  const mutants = new Map()
  const counts = Object.create(null)
  const report = JSON.parse(readFileSync(reportPath, 'utf8'))
  for (const [file, entry] of Object.entries(report.files)) {
    for (const { location, mutatorName, replacement, status } of entry.mutants) {
      const { start, end } = location
      const key = JSON.stringify([file.replaceAll('\\', '/'), start.line, start.column, end.line, end.column, mutatorName, replacement])
      if (mutants.has(key) || !statuses.has(status) || typeof mutatorName !== 'string' || typeof replacement !== 'string'
        || ![start.line, start.column, end.line, end.column].every(Number.isInteger)) {
        throw new Error(`Invalid or duplicate mutant in ${reportPath}: ${key} (${status})`)
      }
      mutants.set(key, status)
      counts[status] = (counts[status] ?? 0) + 1
    }
  }
  if (!mutants.size) throw new Error(`No mutants in ${reportPath}`)
  console.log(`${reportPath}: ${JSON.stringify(counts)}`)
  return mutants
}

const [legacyPath, candidatePath] = process.argv.slice(2)
if (!legacyPath || !candidatePath) throw new Error('Usage: compare-stryker-reports.mjs <command mutation.json> <files mutation.json>')
const legacy = loadMutants(legacyPath)
const candidate = loadMutants(candidatePath)
for (const key of new Set([...legacy.keys(), ...candidate.keys()])) {
  if (legacy.get(key) !== candidate.get(key)) {
    console.error(`${key}: ${legacy.get(key) ?? 'missing'} → ${candidate.get(key) ?? 'missing'}`)
    process.exitCode = 1
  }
}
if (!process.exitCode) console.log(`Matched ${legacy.size} mutation identities and statuses`)
