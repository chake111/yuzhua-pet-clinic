import assert from 'node:assert/strict'

const DEFAULT_SEED = 20261130
const DEFAULT_RUNS = 100
const MUTATION_RUNS = 30

export function resolvePbtSeed() {
  const raw = process.env.PBT_SEED
  if (!raw) return DEFAULT_SEED
  const parsed = Number.parseInt(raw, 10)
  return Number.isSafeInteger(parsed) ? parsed : DEFAULT_SEED
}

export function pbtOptions(overrides = {}) {
  const seed = resolvePbtSeed()
  const mutation = Boolean(process.env.STRYKER_MUTATOR_RUNNER)
  const options = {
    seed,
    numRuns: mutation ? MUTATION_RUNS : DEFAULT_RUNS,
    ...(mutation ? { endOnFailure: true } : {}),
    ...overrides
  }
  assert.ok(Number.isSafeInteger(options.numRuns) && options.numRuns > 0, 'numRuns 必须是正整数')
  return options
}
