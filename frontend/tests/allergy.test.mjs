import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatPetHealthSummary, hasRealAllergy } from '../src/domain/allergy.ts'

test('空值、空白与纯标点不判定为真实过敏', () => {
  for (const raw of [null, undefined, '', '   ', '\t\n　', '。', '、，；！']) {
    assert.equal(hasRealAllergy(raw), false, `预期 ${JSON.stringify(raw)} 返回 false`)
  }
})

test('精确无过敏表达及首尾中英文标点与 NFKC 归一化均返回 false', () => {
  const nonAllergyCases = [
    '无',
    '暂无',
    '无过敏',
    '无已知过敏',
    ' 无 ',
    '无。',
    '无.',
    '，暂无，',
    '、无过敏！',
    '；无已知过敏;',
    '。。 无 、！ ',
    '无．',
    '\u2F46'
  ]
  for (const raw of nonAllergyCases) {
    assert.equal(hasRealAllergy(raw), false, `预期 ${JSON.stringify(raw)} 返回 false`)
  }
})

test('真实过敏与混合过敏语句一律返回 true（防漏报）', () => {
  const realAllergyCases = [
    '对海鲜过敏',
    '青霉素过敏',
    '虾',
    '无，但对青霉素过敏',
    '无已知药物过敏，对鸡肉过敏',
    '暂无明确结果，疑似花粉过敏',
    '无、过敏',
    '无 过敏'
  ]
  for (const raw of realAllergyCases) {
    assert.equal(hasRealAllergy(raw), true, `预期 ${JSON.stringify(raw)} 返回 true`)
  }
})

test('后台健康摘要不让无过敏遮盖既往病史，并兼顾真实过敏与原文回退', () => {
  assert.equal(formatPetHealthSummary('无', '2024年曾患胃肠炎'), '2024年曾患胃肠炎')
  assert.equal(formatPetHealthSummary('暂无', '髋关节发育不良,定期复查'), '髋关节发育不良,定期复查')
  assert.equal(formatPetHealthSummary('无', null), '无')
  assert.equal(formatPetHealthSummary('暂无', '   '), '暂无')
  assert.equal(formatPetHealthSummary(null, null), '—')
  assert.equal(formatPetHealthSummary('   ', ''), '—')
  assert.equal(formatPetHealthSummary('对海鲜过敏', null), '对海鲜过敏')
  assert.equal(formatPetHealthSummary('对海鲜过敏', '2024年曾患胃肠炎'), '对海鲜过敏；2024年曾患胃肠炎')
  assert.equal(formatPetHealthSummary('无，但对青霉素过敏', '曾患胃肠炎'), '无，但对青霉素过敏；曾患胃肠炎')
})
