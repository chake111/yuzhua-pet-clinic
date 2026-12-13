import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { DEPT_ICONS, resolveDeptIcon } from '../../src/utils/deptIcons.ts'
import { compileStyle, parse } from 'vue/compiler-sfc'
import { loadWithSavedScroll } from '../../src/utils/listScroll.ts'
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

test('两端控件统一使用 Element Plus，避免手抄组件内部结构或阻塞式确认', () => {
  const cwd = fileURLToPath(root)
  const controls = new Set(['input', 'button', 'select', 'textarea', 'table', 'dialog'])
  const violations = []
  for (const file of globSync('src/**/*.{vue,ts}', { cwd })) {
    const source = read(file.replaceAll('\\', '/'))
    if (/\bwindow\.(?:alert|confirm|prompt)\s*\(/.test(source)) violations.push(file + ' 浏览器弹窗')
    if (!file.endsWith('.vue')) continue
    const { descriptor } = parse(source)
    for (const node of elements(descriptor.template?.ast ?? {})) {
      if (!node.tag) continue
      const manual = node.props.some(p => p.name === 'popover' ||
        (p.name === 'class' && /(?:^|\s)el-/.test(p.value?.content ?? '')))
      const placeholder = node.props.some(p => p.name === 'class' && /(?:^|\s)sk(?:\s|$)/.test(p.value?.content ?? ''))
      if (manual || controls.has(node.tag) || (placeholder && node.tag !== 'el-skeleton-item')) violations.push(file + ':' + node.loc.start.line)
    }
  }
  assert.deepEqual(violations, [])
})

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
  assert.ok(has(main, 'body.client-mode span.chip', /height:\s*auto/))
  assert.ok(has(main, 'body.client-mode span.chip', /white-space:\s*normal/))
  assert.ok(has(main, 'body.client-mode .el-form-item__label', /height:\s*auto/))
  const styles = file => parseRules(parse(read(file)).descriptor.styles.map(s => s.content).join('\n'))
  assert.ok(styles('src/layouts/ClientLayout.vue').some(r => /padding-bottom:\s*calc\(var\(--tab-bar-height\)\s*\+\s*env\(safe-area-inset-bottom\)/.test(r.body)))
  const pet = styles('src/components/PetPicker.vue')
  assert.ok(has(pet, '.pn', /overflow-wrap:\s*anywhere/))
  assert.ok(has(pet, '.pd', /white-space:\s*normal/))
  const booking = styles('src/views/client/Booking.vue')
  assert.ok(has(booking, '.blk', /scroll-margin-top:\s*[1-9]/))
  assert.ok(has(booking, '.blk', /scroll-margin-bottom:[^;]*--cta-bar-height/))
  const chat = styles('src/components/ConsultPanel.vue')
  assert.ok(has(chat, '.focus-room .editor', /padding:[^;]*env\(safe-area-inset-bottom\)/))
  assert.ok(has(chat, '.reply-composer:focus-within', /box-shadow:[^;]*var\(--color-primary-soft\)/))
  assert.ok(has(chat, '.reply-tools .el-button', /border-radius:\s*var\(--radius-full\)/))
  const cards = styles('src/views/client/Home.vue')
  assert.ok(has(cards, '.dept', /border-radius:\s*var\(--radius-/))
  assert.ok(has(cards, '.dept', /transition:[^;]*var\(--ease\)/))
  assert.ok(has(main, 'body.client-mode .el-radio-button', /--el-radio-button-checked-bg-color:\s*var\(--color-ink\)/))
  const filter = styles('src/views/client/components/DoctorFilterBar.vue')
  for (const selector of ['.sorting span::after', '.filter .choice']) {
    assert.ok(has(filter, selector, /background-color\s+(?:0?\.18s|180ms)\s+var\(--ease\)/))
  }
})

test('封面、实体名和首页标语采用各自的标题字号与字重', () => {
  for (const [path, selector, size, weight] of [
    ['views/client/Home', '.hero h1', 23, 700],
    ['views/client/DoctorDetail', '.who h1', 22, 700],
    ['views/client/NoticeDetail', 'h1', 22, 700],
    ['components/LoginScene', 'h1', 28, 650]
  ]) {
    const source = parse(read('src/' + path + '.vue')).descriptor.styles.map(s => s.content).join('\n')
    const heading = parseRules(source).find(rule => rule.selector.trim() === selector)
    assert.ok(heading, path)
    assert.match(heading.body, new RegExp('font-size:\\s*' + size + 'px\\b'), path)
    assert.match(heading.body, new RegExp('font-weight:\\s*' + weight + '\\b'), path)
  }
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

test('品牌、动作和五种状态分别使用自己的颜色', () => {
  const main = read('src/styles/main.css')
  const colors = new Map([...main.matchAll(/--color-([\w-]+):\s*(#[\da-f]{6});/gi)].map(m => [m[1], m[2]]))
  assert.equal(colors.get('primary'), '#ff385c')
  const chips = parseRules(parse(read('src/components/StatusChip.vue')).descriptor.styles[0].content)
  const tones = ['ongoing', 'success', 'warning', 'danger', 'terminated']
  const palette = new Set([colors.get('primary'), colors.get('action')])
  for (const tone of tones) {
    const token = tone === 'danger' ? 'danger-text' : tone
    const body = chips.find(rule => rule.selector.trim() === '.t-' + tone)?.body
    assert.ok(body?.includes('color: var(--color-' + token + ')'), tone)
    assert.ok(body.includes('background: var(--color-' + tone + '-soft)'), tone)
    palette.add(colors.get(token))
  }
  assert.ok(!palette.has(undefined))
  assert.equal(palette.size, tones.length + 2)
})

test('卡片悬停只在支持精细悬停的设备上改变背景、边框或阴影', () => {
  const files = ['views/client/Home', 'views/client/DoctorDetail', 'views/client/ConsultList',
    'views/client/NoticeList', 'components/DoctorCard', 'components/PetPicker']
  for (const name of files) {
    const filename = 'src/' + name + '.vue'
    const source = parse(read(filename)).descriptor.styles.map(s => s.content).join('\n')
    const result = compileStyle({ source, filename, id: 'hover' })
    assert.deepEqual(result.errors, [])
    result.rawResult.root.walkRules(rule => {
      if (!rule.selector.includes(':hover')) return
      const effects = rule.nodes.filter(node => node.type === 'decl' && /^(background|box-shadow|border-color|transform)/.test(node.prop))
      if (!effects.length) return
      assert.equal(rule.parent.name, 'media', filename + ' ' + rule.selector)
      assert.match(rule.parent.params, /\(hover:\s*hover\)/)
      assert.match(rule.parent.params, /\(pointer:\s*fine\)/)
    })
  }
})

test('列表等待数据后恢复历史滚动，期间切换路径则丢弃旧位置', async t => {
  const scroll = { top: 480, left: 0 }
  const positions = []
  const location = { pathname: '/doctors' }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  })
  globalThis.window = { history: { state: { scroll } }, location, scrollTo: value => positions.push(value) }
  const first = Promise.withResolvers()
  const pending = loadWithSavedScroll(() => first.promise)
  assert.deepEqual(positions, [])
  first.resolve()
  await pending
  assert.deepEqual(positions, [scroll])
  await loadWithSavedScroll(async () => { location.pathname = '/doctor/1' })
  assert.deepEqual(positions, [scroll])
})
