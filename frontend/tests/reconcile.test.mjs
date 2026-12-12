import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reconcileHistory } from '../src/domain/reconcileHistory.ts'

test('历史重验剔除离线隐藏的旧图，遍历 80 条增量，游标仅使用当前会话 ID', async () => {
  const all = Array.from({ length: 120 }, (_, i) => ({ id: i + 1, sessionId: 9 }))
  const visible = all.filter(row => row.id !== 10)
  const fetchPage = async (q) => {
    const data = q.afterId ? visible.filter(x => x.id > q.afterId) : visible.filter(x => x.id < q.beforeId).reverse()
    return data.slice(0, q.pageSize)
  }
  const result = await reconcileHistory(all.slice(0, 40), visible.slice(-20), fetchPage)
  assert.deepEqual(result.map(m => m.id), visible.map(m => m.id))
  assert.deepEqual(await reconcileHistory(all, [], fetchPage), [])
  assert.deepEqual(await reconcileHistory([], visible, fetchPage), visible)
  await assert.rejects(reconcileHistory(all.slice(0, 2), visible.slice(-20), async () => [all[1]]))
})
