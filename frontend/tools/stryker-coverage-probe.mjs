import { createHook, executionAsyncId } from 'node:async_hooks'
import { writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { basename, dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const file = process.argv[1] && resolve(process.argv[1])
const directory = process.env.STRYKER_FILE_PROBE_DIR

if (directory && file && dirname(file) === resolve('tests') && /^[\w.-]+\.test\.mjs$/.test(basename(file))) {
  const scope = globalThis.__stryker__ ??= {}
  const sourceRoot = pathToFileURL(resolve('src')).href + '/'
  const testContexts = new Set()
  let ranTest = false
  let lateSourceLoad = false
  createHook({
    init(id, type, parent) {
      if (type === 'Test' || type === 'TestHook' || testContexts.has(parent)) testContexts.add(id)
    },
    before(id) {
      if (testContexts.has(id)) ranTest = true
    },
    destroy(id) {
      testContexts.delete(id)
    }
  }).enable()
  Object.defineProperty(scope, 'currentTestId', {
    get: () => testContexts.has(executionAsyncId()) ? 'file' : undefined
  })
  registerHooks({
    load(url, context, nextLoad) {
      if (ranTest && url.startsWith(sourceRoot)) lateSourceLoad = true
      return nextLoad(url, context)
    }
  })
  process.on('exit', () => {
    const staticHits = Object.keys(scope.mutantCoverage?.static ?? {})
    const runtimeHits = Object.keys(scope.mutantCoverage?.perTest?.file ?? {})
    const coverage = lateSourceLoad
      ? { staticHits: [...staticHits, ...runtimeHits], runtimeHits: [] }
      : { staticHits, runtimeHits }
    writeFileSync(resolve(directory, basename(file)), JSON.stringify(coverage))
  })
}
