// 原因: Stryker 只把 frontend 复制到 .stryker-tmp/sandbox-*/，网关与真实账本用例仍在仓库根目录。
const base = new URL('../../', import.meta.url)
const root = base.pathname.endsWith('/.stryker-tmp/') ? new URL('../../', base) : base
await import(new URL('mock-pay-gateway/gateway.test.mjs', root))
