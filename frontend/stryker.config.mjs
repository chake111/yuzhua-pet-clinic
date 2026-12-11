import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const policyPath = path.resolve(import.meta.dirname, '..', '.guardrails', 'mutation-policy.json')
const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'))
const tier1Mutate = policy.ts.tier1.map((p) => p.replace(/^frontend\//, ''))
const concurrency = Number(process.env.STRYKER_CONCURRENCY ?? '4')
if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error('STRYKER_CONCURRENCY requires a positive integer')

export default {
  packageManager: 'npm',
  testRunner: 'command',
  commandRunner: {
    command: process.env.STRYKER_FILE_TELEMETRY
      ? 'node tools/stryker-file-run.mjs'
      : 'node --test tests/*.test.mjs'
  },
  coverageAnalysis: 'off',
  concurrency,
  timeoutFactor: 3,
  incremental: true,
  incrementalFile: 'reports/mutation/stryker-incremental.json',
  mutate: tier1Mutate,
  ignorePatterns: [
    'dist',
    'reports',
    '.stryker-tmp',
    'coverage'
  ],
  reporters: ['progress', 'clear-text', 'html', 'json'],
  htmlReporter: {
    fileName: 'reports/mutation/index.html'
  },
  jsonReporter: {
    fileName: 'reports/mutation/mutation.json'
  },
  thresholds: {
    high: 80,
    low: 70,
    break: null
  },
  timeoutMS: 30000
}
