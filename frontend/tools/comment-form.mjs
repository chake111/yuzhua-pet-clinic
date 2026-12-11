export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: { form: '脚本注释应独占一行并说明原因或 TODO 编号，文档注释限 16 行。' }
  },
  create(context) {
    return {
      Program() {
        const source = context.sourceCode
        let continuationUntil = 0
        let previousLine = 0
        let indent = -1
        for (const comment of source.getAllComments()) {
          const { start, end } = comment.loc
          const value = comment.value.trim()
          const before = source.lines[start.line - 1].slice(0, start.column)
          let valid
          if (comment.type === 'Block') {
            valid = (comment.value.startsWith('*') && end.line - start.line < 16)
              || (value === '@vite-ignore' && /\bimport\(\s*$/.test(before)
                && /^\s*\/\/ 原因:/.test(source.lines[start.line - 2] ?? ''))
          } else {
            const labelled = /^(?:原因:|TODO\(#\d+\):)\s*\S/.test(value)
            const directive = /^\/\s*<reference\b/.test(value)
              || /^(?:@ts-expect-error|eslint-disable-next-line)\b.*原因:.*\(#\d+\)/.test(value)
            const continuation = start.line === previousLine + 1 && start.line <= continuationUntil && indent === start.column
            valid = !before.trim() && (labelled || directive || continuation)
            if (valid && labelled) {
              continuationUntil = start.line + 5
              indent = start.column
            }
          }
          previousLine = valid ? end.line : 0
          if (!valid) context.report({ loc: comment.loc, messageId: 'form' })
        }
      }
    }
  }
}
