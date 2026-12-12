export function workers(value) {
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1 || count > 8) throw Error('workers must be an integer from 1 to 8')
  return count
}

export async function mapLimit(items, limit, fn) {
  const queue = items.entries()
  const results = []
  const failures = []
  await Promise.all(Array.from({ length: Math.min(workers(limit), items.length) }, async () => {
    for (const [index, item] of queue) {
      try {
        results[index] = await fn(item, index)
      } catch (error) {
        failures.push(error)
      }
    }
  }))
  if (failures.length) throw new AggregateError(failures, failures.map(e => e.message).join('\n'))
  return results
}
