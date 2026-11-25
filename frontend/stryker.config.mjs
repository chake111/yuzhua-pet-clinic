export default {
  packageManager: 'npm',
  testRunner: 'command',
  commandRunner: {
    command: 'node --test tests/*.test.mjs'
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
