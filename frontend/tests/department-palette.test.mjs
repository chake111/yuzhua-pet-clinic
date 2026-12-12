import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DEPT_ICONS, resolveDeptIcon } from '../src/utils/deptIcons.ts'

const css = readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const migration = readFileSync(new URL('../../sql/migrations/20261018_department_icon_keys.sql', import.meta.url), 'utf8')

function token(name) {
  const value = css.match(new RegExp('--color-' + name + ':\\s*(#[\\da-f]{6})\\s*;', 'i'))?.[1]
  assert.ok(value, name)
  return value
}

function xyz(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const s = Number.parseInt(pair, 16) / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return [0.4124564 * r + 0.3575761 * g + 0.1804375 * b,
    0.2126729 * r + 0.7151522 * g + 0.0721750 * b,
    0.0193339 * r + 0.1191920 * g + 0.9503041 * b]
}

function lab(hex) {
  const white = [0.95047, 1, 1.08883]
  const [x, y, z] = xyz(hex).map((n, i) => {
    const t = n / white[i]
    return t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29
  })
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

function distance(a, b) {
  const other = lab(b)
  return Math.hypot(...lab(a).map((v, i) => v - other[i]))
}

function checkPalette(icons) {
  const semantic = ['primary', 'action', 'success', 'ongoing', 'warning', 'danger-text', 'terminated'].map(token)
  for (const [i, icon] of icons.entries()) {
    assert.ok(1.05 / (xyz(icon.color)[1] + 0.05) >= 3, icon.key + ' 白底对比度')
    assert.ok(semantic.every(s => distance(icon.color, s) >= 15), icon.key + ' 与状态色或动作色重叠')
    assert.ok(icons.slice(0, i).every(s => distance(icon.color, s.color) >= 20), icon.key + ' 与其他科室色重叠')
    const paints = [...icon.svg.matchAll(/(?:fill|stroke)="(#[\da-f]{6})"/ig)].map(match => match[1])
    assert.ok(icon.svg.includes('fill="' + icon.color + '"') && paints.some(p => xyz(p)[1] > xyz(icon.color)[1])
      && paints.some(p => xyz(p)[1] < xyz(icon.color)[1]), icon.key + ' 图形层次')
  }
}

test('科室迁移中的键都命中具名插画，旧 emoji 和变体仍可解析', () => {
  const seeded = [...migration.matchAll(/\bTHEN '([^']+)'/g)].map(match => match[1])
  assert.equal(new Set(seeded).size, 10)
  for (const key of seeded) {
    const icon = resolveDeptIcon(key)
    assert.equal(icon.key, key)
    assert.match(icon.label, /\p{Script=Han}/u)
  }
  assert.equal(resolveDeptIcon('👁️').key, 'eye')
  assert.equal(resolveDeptIcon('不存在').key, DEPT_ICONS[0].key)
})

test('白底科室插画保留填色、高光、描边及可辨的色差', () => {
  checkPalette(DEPT_ICONS)
  assert.throws(() => checkPalette([{ ...DEPT_ICONS[0], color: '#ffffff' }]), /白底对比度/)
  assert.throws(() => checkPalette([DEPT_ICONS[0], DEPT_ICONS[0]]), /其他科室色重叠/)
  assert.throws(() => checkPalette([{ ...DEPT_ICONS[0], color: token('success') }]), /状态色/)
  assert.ok(1.05 / (xyz(token('action'))[1] + 0.05) >= 4.5)
})
