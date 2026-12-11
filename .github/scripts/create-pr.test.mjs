import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPullRequest } from '../../tools/create-pr.mjs'

test('仅当前机器人身份可以发送草稿 PR', () => {
  for (const account of ['chake111', '', 'yuzhua-ai-bot']) {
    const calls = []
    const gh = (...args) => { calls.push(args); return account + '\n' }
    if (account === 'yuzhua-ai-bot') {
      createPullRequest(['--title', '示例'], gh)
      assert.deepEqual(calls[1], ['pr', 'create', '--draft', '--title', '示例'])
    } else {
      assert.throws(() => createPullRequest([], gh))
      assert.deepEqual(calls, [['api', 'user', '--jq', '.login']])
    }
  }
})
