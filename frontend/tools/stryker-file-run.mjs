import { spawnSync } from 'node:child_process'
import { appendFileSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'

const testPattern = 'tests/*.test.mjs'
const mapPath = 'reports/mutation/file-coverage.json'
const allTests = globSync(testPattern).map((file) => file.replaceAll('\\', '/')).sort()
const mutant = process.env.__STRYKER_ACTIVE_MUTANT__
const telemetryPath = process.env.STRYKER_FILE_TELEMETRY
const reporter = new URL('./stryker-test-reporter.mjs', import.meta.url).href

function record(event) {
  if (telemetryPath) appendFileSync(telemetryPath, `${JSON.stringify(event)}\n`)
}

function runNative(files, flags = [], env = process.env) {
  if (!files.length) throw new Error('No Stryker test files found')
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-reporter-destination=stderr',
    `--test-reporter=${reporter}`, '--test-reporter-destination=stdout', ...flags, ...files], {
    encoding: 'utf8', env, maxBuffer: 4 * 1024 * 1024
  })
  if (result.status === 0) return 0
  process.stdout.write(result.stderr ?? '')
  if (result.status !== 1) throw result.error ?? new Error(`node --test exited with ${result.signal ?? result.status}`)
  const { completed, testFailure, processError } = JSON.parse(result.stdout)
  if (processError) throw new Error(processError)
  // 原因: 文件已有失败用例时，Node 可能省略随后异常退出的文件事件。
  const unfinished = files.find((file) => !completed.includes(resolve(file)))
  if (unfinished) throw new Error(`Missing node:test completion for ${unfinished}`)
  if (!testFailure) throw new Error('node --test exited without a failed or cancelled test')
  return 1
}

function collectCoverage() {
  mkdirSync('reports/mutation', { recursive: true })
  rmSync(mapPath, { force: true })
  const directory = mkdtempSync(resolve('reports/mutation/probe-'))
  try {
    const status = runNative(allTests, ['--import', new URL('./stryker-coverage-probe.mjs', import.meta.url).href], {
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
      process.exitCode = runNative(allTests)
    }
    record({ dryRun: true, mapped: mapped ?? 0, totalFiles: allTests.length })
  } else {
    const files = selectFiles(mutant)
    record({ mutant, files: files ?? allTests, fallback: files === undefined })
    process.exitCode = runNative(files ?? allTests)
  }
} catch (error) {
  console.error(error)
  record({ mutant, error: error.message })
  process.exitCode = 2
}
