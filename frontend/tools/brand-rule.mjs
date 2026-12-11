import { BRAND } from '../src/brand.ts'

const names = Object.values(BRAND).filter(Boolean)

export default {
  meta: {
    schema: [],
    messages: { inline: '请从 src/brand.ts 读取品牌文案。' }
  },
  create(context) {
    const inspect = (node) => {
      const text = node.type === 'TemplateElement' ? node.value.cooked : node.value
      if (typeof text === 'string' && names.some(name => text.includes(name))) {
        context.report({ node, messageId: 'inline' })
      }
    }
    const script = { Literal: inspect, TemplateElement: inspect }
    const services = context.sourceCode.parserServices
    return services?.defineTemplateBodyVisitor
      ? services.defineTemplateBodyVisitor({ ...script, VText: inspect, VLiteral: inspect }, script)
      : script
  }
}
