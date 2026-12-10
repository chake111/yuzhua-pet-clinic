import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { formatPetHealthSummary, hasRealAllergy } from '../src/domain/allergy.ts'
import { pbtOptions } from './helpers/pbt.mjs'

const EDGE_CHARS = ['。', '.', '．', ',', '，', '、', '!', '！', ';', '；', ' ', '\t', '\n', '\u3000']
const NO_ALLERGY_TOKENS = ['', '无', '暂无', '无过敏', '无已知过敏', '\u2F46']
const REAL_ALLERGEN_TOKENS = ['海鲜', '青霉素', '花粉', '尘螨', '鸡肉', '鸡蛋', '牛肉', '牛奶', '虾', '磺胺']
const SEPARATORS = ['，但对', '、', ' ', '；']

const edgeNoiseArb = fc
  .array(fc.constantFrom(...EDGE_CHARS), { minLength: 0, maxLength: 6 })
  .map((chars) => chars.join(''))

const noAllergyArb = fc.constantFrom(...NO_ALLERGY_TOKENS)
const realAllergenArb = fc.constantFrom(...REAL_ALLERGEN_TOKENS)
const separatorArb = fc.constantFrom(...SEPARATORS)

test('属性：EDGE_PUNCTUATION 及其全角 NFKC 噪声包裹无过敏词恒返回 false 且 NFKC 归一化不变', () => {
  fc.assert(
    fc.property(edgeNoiseArb, noAllergyArb, edgeNoiseArb, (prefix, base, suffix) => {
      const sample = `${prefix}${base}${suffix}`
      assert.equal(hasRealAllergy(sample), false)
      assert.equal(hasRealAllergy(sample.normalize('NFKC')), false)
    }),
    pbtOptions()
  )
})

test('属性：真实过敏短语首尾叠加噪声标点或前置无过敏词缀仍保持 true（防漏报单调性）', () => {
  fc.assert(
    fc.property(
      edgeNoiseArb,
      fc.constantFrom('无', '暂无', '无过敏', '无已知过敏'),
      separatorArb,
      realAllergenArb,
      edgeNoiseArb,
      (prefix, calmPrefix, sep, allergen, suffix) => {
        const direct = `${prefix}${allergen}${suffix}`
        const mixed = `${prefix}${calmPrefix}${sep}${allergen}过敏${suffix}`
        assert.equal(hasRealAllergy(allergen), true)
        assert.equal(hasRealAllergy(direct), true)
        assert.equal(hasRealAllergy(direct.normalize('NFKC')), true)
        assert.equal(hasRealAllergy(mixed), true)
      }
    ),
    pbtOptions()
  )
})

test('属性：formatPetHealthSummary 对无过敏输入绝不遮盖既往病史，真实过敏必保留在摘要中', () => {
  const historyArb = fc.constantFrom('2024年胃肠炎', '定期驱虫复查', '关节炎随访')
  fc.assert(
    fc.property(edgeNoiseArb, noAllergyArb, realAllergenArb, historyArb, edgeNoiseArb, (p, calm, real, hist, s) => {
      const calmWrapped = `${p}${calm}${s}`
      assert.equal(formatPetHealthSummary(calmWrapped, `${p}${hist}`), `${p}${hist}`.trim())

      const realWrapped = `${p}${real}${s}`
      const summary = formatPetHealthSummary(realWrapped, hist)
      assert.ok(summary.includes(realWrapped.trim()))
      assert.ok(summary.includes(hist))

      assert.equal(formatPetHealthSummary(null, null), '—')
    }),
    pbtOptions()
  )
})
