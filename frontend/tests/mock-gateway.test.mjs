const base = new URL('../../', import.meta.url)
const root = base.pathname.endsWith('/.stryker-tmp/') ? new URL('../../', base) : base
await import(new URL('mock-pay-gateway/gateway.test.mjs', root))
