export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: { form: '禁止代码注释，请将说明写入文档。' }
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          context.report({ loc: comment.loc, messageId: 'form' })
        }
      }
    }
  }
}
