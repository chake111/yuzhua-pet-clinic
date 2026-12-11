const rawFile = /\.(?:log|txt|jsonl?|xml|csv|tsv|lcov)$/i
const metric = /(?:\b(?:p95|qps)\b\s*[:=为约]?\s*\d|\d+(?:\.\d+)?\s*(?:req\/s|QPS)\b|(?:实测|测得|实跑)[^\n。]{0,60}\d+(?:\.\d+)?\s*(?:%|KB|KiB|个用例)|\d+\s*\/\s*\d+\s*通过)/i

export function evidenceErrors(markdown, isFile) {
  const errors = []
  for (const paragraph of markdown.replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const links = [...paragraph.matchAll(/\]\((?:\.\/)?(docs\/test-evidence\/[^)\s#]*)(?:#[^)]*)?\)/g)]
      .map(match => match[1]).filter(link => rawFile.test(link))
    const raw = links.filter(link => !link.split('/').some(part => part === '..' || part === '.')
      && !/[%\\?]/.test(link) && isFile(link))
    for (const link of links) if (!raw.includes(link)) errors.push(link)
    const measurements = paragraph.replace(/(?:默认|预算|目标|阈值)\s*\d+(?:\.\d+)?\s*(?:req\/s|QPS)\b/gi, '')
    if (metric.test(measurements) && !raw.length) errors.push(paragraph.slice(0, 100))
  }
  return errors
}
