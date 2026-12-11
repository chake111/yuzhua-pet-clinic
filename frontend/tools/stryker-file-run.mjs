import { spawnSync } from 'node:child_process'
import { appendFileSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'

const testPattern = 'tests/*.test.mjs'
const mapPath = 'reports/mutation/file-coverage.json'
const allTests = globSync(testPattern).map((file) => file.replaceAll('\\', '/')).sort()
const mutant = process.env.__STRYKER_ACTIVE_MUTANT__
const telemetryPath = process.env.STRYKER_FILE_TELEMETRY

function record(event) {
  if (telemetryPath) appendFileSync(telemetryPath, `${JSON.stringify(event)}\n`)
}

function runNative(files, flags = [], env = process.env) {
  const result = spawnSync(process.execPath, ['--test', ...flags, ...files], {
    encoding: 'utf8', env, maxBuffer: 4 * 1024 * 1024
  })
  if (result.status !== 0) {
    process.stdout.write(result.stdout ?? '')
    process.stderr.write(result.stderr ?? '')
    const testFailure = result.status === 1 && /^# (?:fail|cancelled) [1-9]\d*\r?$/m.test(result.stdout)
    if (!testFailure) throw result.error ?? new Error(`node --test exited with ${result.signal ?? result.status}`)
  }
  return result.status
}

function collectCoverage() {
  mkdirSync('reports/mutation', { recursive: true })
  rmSync(mapPath, { force: true })
  const directory = mkdtempSync(resolve('reports/mutation/probe-'))
  try {
    const status = runNative([testPattern], ['--import', new URL('./stryker-coverage-probe.mjs', import.meta.url).href], {
      ...process.env, STRYKER_FILE_PROBE_DIR: directory
    })
    if (status !== 0) throw new Error('instrumented dry run failed')
    const staticMutants = new Set()
    const testFilesByMutant = new Map()
    for (const file of allTests) {
      const { staticHits, runtimeHits } = JSON.parse(readFileSync(resolve(directory, basename(file)), 'utf8'))
      for (const id of staticHits) staticMutants.add(id)
      for (const id of runtimeHits) {
        if (!testFilesByMutant.has(id)) testFilesByMutant.set(id, [])
        testFilesByMutant.get(id).push(file)
      }
    }
    for (const id of staticMutants) testFilesByMutant.delete(id)
    writeFileSync(mapPath, JSON.stringify(Object.fromEntries(testFilesByMutant)))
    return testFilesByMutant.size
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function selectFiles(id) {
  try {
    const files = JSON.parse(readFileSync(mapPath, 'utf8'))[id]
    if (Array.isArray(files) && files.length && files.every((file) => allTests.includes(file))) return files
  } catch {
    return undefined
  }
}

try {
  if (mutant === undefined) {
    let mapped
    try {
      mapped = collectCoverage()
    } catch (error) {
      console.warn(`[stryker-files] Coverage fallback: ${error.message}`)
      process.exitCode = runNative([testPattern])
    }
    record({ dryRun: true, mapped: mapped ?? 0, totalFiles: allTests.length })
  } else {
    const files = selectFiles(mutant)
    record({ mutant, files: files ?? allTests, fallback: files === undefined })
    process.exitCode = runNative(files ?? [testPattern])
  }
} catch (error) {
  console.error(error)
  record({ mutant, error: error.message })
  process.exitCode = 2
}
