import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const runner = fileURLToPath(new URL('../../tools/stryker-file-run.mjs', import.meta.url))

test('变异按文件执行，保留模块顶层、悬空 Promise、定时器 mock 和清理的原生行为', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'stryker-file-run-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const telemetry = join(cwd, 'telemetry.jsonl')
  mkdirSync(join(cwd, 'tests'))
  writeFileSync(join(cwd, 'tests/covered.test.mjs'), `
    import assert from 'node:assert/strict'
    import { afterEach, test } from 'node:test'
    import { appendFileSync } from 'node:fs'
    const scope = globalThis.__stryker__ ??= {}
    const hits = scope.mutantCoverage = {static: {}, perTest: {file: {}}}
    function isActive(id) {
      const counter = scope.currentTestId ? hits.perTest.file : hits.static
      counter[id] = 1
      return process.env.__STRYKER_ACTIVE_MUTANT__ === id
    }
    const staticResult = isActive('top')
    afterEach(() => appendFileSync('cleanup.log', 'covered\\n'))
    test('top level', () => assert.equal(staticResult, false))
    test('unresolved promise', async () => {
      if (isActive('pending')) await new Promise(() => {})
    })
    test('mock timer', (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] })
      let reached = false
      setTimeout(() => { reached = true }, 10)
      t.mock.timers.tick(isActive('timer') ? 9 : 10)
      assert.equal(reached, true)
    })
  `)
  writeFileSync(join(cwd, 'tests/unrelated.test.mjs'), `
    import { test } from 'node:test'
    import { appendFileSync } from 'node:fs'
    test('unrelated', () => appendFileSync('cleanup.log', 'unrelated\\n'))
  `)

  function run(mutant, status) {
    const env = { ...process.env, STRYKER_FILE_TELEMETRY: telemetry }
    delete env.NODE_TEST_CONTEXT
    if (mutant) env.__STRYKER_ACTIVE_MUTANT__ = mutant
    else delete env.__STRYKER_ACTIVE_MUTANT__
    const result = spawnSync(process.execPath, [runner], { cwd, env, encoding: 'utf8' })
    assert.equal(result.status, status, `${result.stdout}\n${result.stderr}`)
    return result.stdout
  }

  run(undefined, 0)
  assert.match(run('pending', 1), /Promise resolution is still pending/)
  assert.match(run('timer', 1), /mock timer/)
  assert.match(run('top', 1), /top level/)
  run('missing', 0)
  writeFileSync(join(cwd, 'reports/mutation/file-coverage.json'), '{invalid')
  run('pending', 1)

  const [dryRun, ...events] = readFileSync(telemetry, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  assert.equal(dryRun.mapped, 2)
  assert.deepEqual(events.map((event) => [event.mutant, event.files.length, event.fallback]), [
    ['pending', 1, false], ['timer', 1, false], ['top', 2, true], ['missing', 2, true], ['pending', 2, true]
  ])
  const cleanup = readFileSync(join(cwd, 'cleanup.log'), 'utf8')
  assert.equal(cleanup.match(/^covered$/gm).length, 16)
  assert.equal(cleanup.match(/^unrelated$/gm).length, 4)
})
