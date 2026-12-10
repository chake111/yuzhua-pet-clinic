const FORBIDDEN = /[\\/]node_modules[\\/](?:element-plus|@element-plus[\\/]icons-vue|echarts)[\\/]/

/** @param {import('vite').Rollup.OutputBundle} bundle */
export function assertNoForbiddenEntryModules(bundle) {
  const pending = Object.values(bundle).filter((output) => output.type === 'chunk' && output.isEntry)
  const visited = new Set()
  for (const chunk of pending) {
    if (visited.has(chunk.fileName)) continue
    visited.add(chunk.fileName)
    const forbidden = Object.keys(chunk.modules).find((id) => FORBIDDEN.test(id))
    if (forbidden) throw new Error('首屏静态依赖包含 ' + forbidden.replaceAll('\\', '/') + '，所在 chunk 为 ' + chunk.fileName)
    for (const file of chunk.imports) {
      const dependency = bundle[file]
      if (dependency?.type === 'chunk') pending.push(dependency)
    }
  }
}
