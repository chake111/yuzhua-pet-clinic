import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertPaymentCoverage } from '../payment-ticket.browser.mjs'

test('支付回归须完成全部 32 个组合并生成 8 张指定截图', () => {
  const scenarios = ['success', 'retry', 'lost-response', 'unknown', 'expired', 'missing', 'later', 'escape']
  const passed = new Set([0, 1, 2, 3].flatMap((round) => scenarios.map((scenario) => `${round}:${scenario}`)))
  const shots = new Set(['desktop.png', 'processing.png', 'retry.png', 'short-screen-long-error.png',
    'success-0.png', 'success-1.png', 'success-2.png', 'success-3.png'])
  assertPaymentCoverage(passed, shots)
  const withoutEscape = new Set([...passed].filter((key) => !key.endsWith(':escape')))
  assert.throws(() => assertPaymentCoverage(withoutEscape, shots), assert.AssertionError)
  passed.delete('0:escape')
  passed.add('0:unexpected')
  assert.throws(() => assertPaymentCoverage(passed, shots), assert.AssertionError)
  passed.delete('0:unexpected')
  passed.add('0:escape')
  shots.delete('success-3.png')
  shots.add('unexpected.png')
  assert.throws(() => assertPaymentCoverage(passed, shots), assert.AssertionError)
})
