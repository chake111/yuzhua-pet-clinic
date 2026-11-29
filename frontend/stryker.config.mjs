export default {
  packageManager: 'npm',
  testRunner: 'command',
  commandRunner: {
    command:
      'node --test tests/allergy.test.mjs tests/brand.test.mjs tests/business-rules.test.mjs tests/consult-governance.test.mjs tests/consult-send.test.mjs tests/consult-socket.test.mjs tests/demo-preset.test.mjs tests/http-error.test.mjs tests/idempotencyKey.test.mjs tests/loading-phase.test.mjs tests/route-progress.test.mjs tests/schedule-period.test.mjs tests/style-guard.test.mjs'
  },
  coverageAnalysis: 'off',
  concurrency: 4,
  timeoutFactor: 3,
  incremental: true,
  incrementalFile: 'reports/mutation/stryker-incremental.json',
  mutate: [
    'src/{utils,stores,api}/**/*.ts',
    '!src/api/schema.d.ts',
    '!src/api/types.ts',
    '!src/**/*.d.ts'
  ],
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
    break: 70
  },
  timeoutMS: 30000
}
