import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { DEPT_ICONS, resolveDeptIcon } from '../../src/utils/deptIcons.ts'
import { parse } from 'vue/compiler-sfc'
import { parseRules } from '../../tools/style-guard/index.mjs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

function elements(node) {
  return [node, ...(node.children || []).flatMap(child => typeof child === 'object' ? elements(child) : [])]
}

function usesIllustration(source) {
  const { descriptor, errors } = parse(source)
  assert.equal(errors.length, 0)
  const script = [descriptor.script, descriptor.scriptSetup].map(s => s?.content ?? '').join('\n')
  return /(?:from\s*|import\s*\()\s*['"][^'"]*\/DeptIcon\.vue['"]/.test(script)
    || elements(descriptor.template?.ast ?? {}).some(el => el.tag?.replaceAll('-', '').toLowerCase() === 'depticon')
}

test('科室彩色插画仅用于首页与后台科室管理', () => {
  assert.ok(usesIllustration('<template><dept-icon /></template>'))
  assert.ok(usesIllustration('<script setup>import X from "@/components/DeptIcon.vue"</script><template><X/></template>'))
  const files = globSync('src/**/*.vue', { cwd: fileURLToPath(root) }).map(p => p.replaceAll('\\', '/'))
  assert.deepEqual(files.filter(path => usesIllustration(read(path))).sort(), [
    'src/views/admin/Departments.vue', 'src/views/client/Home.vue'
  ])
})

test('弹窗正文滚动、底栏预留安全区，宠物名称和挂号错误有换行空间', () => {
  const main = parseRules(read('src/styles/main.css'))
  const has = (rules, selector, pattern) => rules.some(r => r.selector.split(',').map(x => x.trim()).includes(selector) && pattern.test(r.body))
  assert.ok(has(main, 'body.client-mode .el-dialog__body', /overflow-y:\s*auto/))
  assert.ok(has(main, 'body.client-mode .el-dialog__footer', /flex-shrink:\s*0/))
  const styles = file => parseRules(parse(read(file)).descriptor.styles.map(s => s.content).join('\n'))
  assert.ok(styles('src/layouts/ClientLayout.vue').some(r => /padding-bottom:\s*calc\(var\(--tab-bar-height\)\s*\+\s*env\(safe-area-inset-bottom\)/.test(r.body)))
  const pet = styles('src/components/PetPicker.vue')
  assert.ok(has(pet, '.pn', /overflow-wrap:\s*anywhere/))
  assert.ok(has(pet, '.pd', /white-space:\s*normal/))
  const booking = styles('src/views/client/Booking.vue')
  assert.ok(has(booking, '.blk', /scroll-margin-top:\s*[1-9]/))
  assert.ok(has(booking, '.blk', /scroll-margin-bottom:[^;]*--cta-bar-height/))
})

test('科室迁移中的键都命中具名插画，旧 emoji 和变体仍可解析', () => {
  const migration = read('../sql/migrations/20261018_department_icon_keys.sql')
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
