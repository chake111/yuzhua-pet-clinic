import { resolve } from 'node:path'

export default async function* report(events) {
  const completed = new Set()
  let testFailure = false
  let processError
  for await (const { type, data } of events) {
    if (type === 'test:summary' && data.file) {
      completed.add(data.file)
      if (data.counts.failed || data.counts.cancelled) testFailure = true
    } else if (type === 'test:pass' && data.file && resolve(data.name) === data.file) {
      // 原因: 未注册用例的文件由 Node 父进程直接报告通过。
      completed.add(data.file)
    } else if (type === 'test:fail') {
      const error = data.details.error
      if (Object.hasOwn(error, 'exitCode') || error.signal) {
        processError = `${data.file} terminated with ${error.signal ?? `exit code ${error.exitCode}`}`
      }
    }
  }
  yield JSON.stringify({ completed: [...completed], testFailure, processError })
}
