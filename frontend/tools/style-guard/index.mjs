import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_ROOT = fileURLToPath(new URL('../..', import.meta.url))

export function collectSources(root = DEFAULT_ROOT) {
  const out = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walk(full)
      else if (/\.(css|vue)$/.test(entry)) {
        out.push({ path: relative(root, full).replace(/\\/g, '/'), text: readFileSync(full, 'utf8') })
      }
    }
  }
  walk(join(root, 'src'))
  return out
}

export const TABLE_BUDGET = 1142

const ALLOWED_PAGE_PROPS = new Set(['gap', 'max-width', 'align-self'])

export function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
}

export function extractStyleBlocks(source) {
  const blocks = []
  const re = /<style\b[^>]*>([\s\S]*?)<\/style>/g
  let match
  while ((match = re.exec(source))) {
    const raw = match[1]
    const head = source.slice(0, match.index + match[0].indexOf(raw))
    const lead = raw.startsWith('\n') ? 1 : 0
    blocks.push({ css: lead ? raw.slice(1) : raw, startLine: head.split('\n').length + lead })
  }
  return blocks
}

export function parseRules(css, lineOffset = 1) {
  const text = stripComments(css)
  const rules = []
  const stack = []
  let buffer = ''
  let line = lineOffset
  let quote = ''
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '\n') line++
    if (quote) {
      if (char === '\\') {
        buffer += char + (text[index + 1] ?? '')
        index++
        continue
      }
      if (char === quote) quote = ''
      buffer += char
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      buffer += char
      continue
    }
    if (char === '{') {
      stack.push(buffer.trim())
      buffer = ''
      continue
    }
    if (char === '}') {
      const selector = stack.pop() ?? ''
      if (selector && !selector.startsWith('@') && buffer.trim()) {
        rules.push({ selector, body: buffer.trim(), line })
      }
      buffer = ''
      continue
    }
    buffer += char
  }
  return rules
}

export function lineOf(text, needle) {
  const index = text.indexOf(needle)
  return index < 0 ? 0 : text.slice(0, index).split('\n').length
}

export function declaredProps(body) {
  const props = new Set()
  for (const chunk of body.split(';')) {
    const index = chunk.indexOf(':')
    if (index > 0) props.add(chunk.slice(0, index).trim().toLowerCase())
  }
  return props
}

export function parseTableColumns(template) {
  const columns = []
  const re = /<el-table-column\b([^>]*?)\/?>/g
  let match
  while ((match = re.exec(template))) {
    const attrs = match[1]
    const label = /label="([^"]*)"/.exec(attrs)?.[1] ?? ''
    const width = Number(/[^-]width="(\d+)"/.exec(attrs)?.[1] ?? 0)
    const minWidth = Number(/min-width="(\d+)"/.exec(attrs)?.[1] ?? 0)
    const cond = /v-if="([^"]*)"/.exec(attrs)?.[1] ?? null
    columns.push({ label, width: width || minWidth, minWidth, cond })
  }
  return columns
}

export function extractTables(template) {
  const dialogs = []
  const dialogRe = /<el-dialog\b[\s\S]*?<\/el-dialog>/g
  let dialogMatch
  while ((dialogMatch = dialogRe.exec(template))) {
    dialogs.push([dialogMatch.index, dialogMatch.index + dialogMatch[0].length])
  }

  const tables = []
  const tableRe = /<el-table\b[\s\S]*?<\/el-table>/g
  let match
  while ((match = tableRe.exec(template))) {
    const inDialog = dialogs.some(([start, end]) => match.index >= start && match.index < end)
    tables.push({ columns: parseTableColumns(match[0]), inDialog })
  }
  return tables
}

export function columnBudget(columns) {
  return columns.reduce((sum, column) => sum + (column.width || column.minWidth || 0), 0)
}

export function auditSources(sources, options = {}) {
  const budget = options.budget ?? TABLE_BUDGET
  const pageTitleFile = options.pageTitleFile ?? 'src/styles/main.css'
  const violations = []
  const report = (rule, file, line, message) => violations.push({ rule, file, line, message })

  for (const { path, text } of sources) {
    const isVue = path.endsWith('.vue')
    const styles = isVue ? extractStyleBlocks(text) : [{ css: text, startLine: 1 }]

    if (text.includes('pc-page-heading')) {
      report('page-title', path, lineOf(text, 'pc-page-heading'), '页标题只走 h1.pc-title 一档，.pc-page-heading 已废弃')
    }

    for (const block of styles) {
      for (const rule of parseRules(block.css, block.startLine)) {
        const selector = rule.selector.replace(/\s+/g, ' ')

        if (/\.pc-title\b/.test(selector) && declaredProps(rule.body).has('font-size') && path !== pageTitleFile) {
          report('page-title', path, rule.line, '页标题字号只在 main.css 的 h1.pc-title 声明，页面不要再覆写')
        }

        if (path.startsWith('src/views/admin/')) {
          const skeleton = /^\.(page|filter|pager)(?:\[[^\]]*\])?(?::[\w-]+)?$/.exec(selector)
          if (skeleton) {
            const extra = [...declaredProps(rule.body)].filter((prop) => !ALLOWED_PAGE_PROPS.has(prop))
            if (extra.length) {
              report('admin-skeleton', path, rule.line,
                `.${skeleton[1]} 的布局属性由 admin.css 的公共骨架提供，页面里不应再写 ${extra.join('、')}`)
            }
          }
        }

        const literal = /\(\s*100%\s*-\s*\d{3}px\s*\)/.exec(rule.body) || /max-width:\s*(7[0-9]{2})px/.exec(rule.body)
        if (literal && /\.(top|tabs|pc-cta-bar|pc-narrow)\b/.test(selector)) {
          report('shell-width', path, rule.line,
            `外壳宽度要从 --content-width / --page-margin 推导，不要写死 ${literal[1] ?? literal[0]}`)
        }
      }
    }

    if (isVue && text.includes('<el-table')) {
      for (const table of extractTables(text)) {
        if (table.inDialog) continue
        const total = columnBudget(table.columns)
        if (total > budget) {
          report('table-budget', path, 1,
            `表格列宽合计 ${total}px 超出 ${budget}px 预算 ${total - budget}px；状态列会被固定操作列压住`)
        }
      }
    }
  }

  return violations
}
