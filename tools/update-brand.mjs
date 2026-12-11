import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const [input, ...options] = process.argv.slice(2)
if (!input || input.startsWith('--') || (options.length && (options.length !== 2 || options[0] !== '--base'))) {
  throw new Error('用法：npm run brand:update -- <新图标.svg> [--base 本地开发服务地址]')
}

const source = new URL('../frontend/src/assets/logo.svg', import.meta.url)
const original = readFileSync(source)
const next = readFileSync(input)
if (!/<svg[\s>]/.test(next.toString('utf8'))) throw new Error('输入文件需包含 SVG 标志')
writeFileSync(source, next)
try {
  const script = fileURLToPath(new URL('./screenshots.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [script, '--brand', ...options], { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('品牌预览生成失败')
} catch (error) {
  if (readFileSync(source).equals(next)) writeFileSync(source, original)
  throw error
}

