interface RandomUuidProvider {
  randomUUID?: () => string
}

export function newIdempotencyKey(cryptoImpl: RandomUuidProvider | undefined = globalThis.crypto): string {
  const uuid = cryptoImpl?.randomUUID?.()
  if (uuid) return uuid
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
