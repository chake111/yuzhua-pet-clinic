import { confirmation } from '../src/utils/confirmation.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, nextTick, reactive, ref, shallowRef, effectScope } from 'vue'
import { matchedRouteKey, routerKey, routeLocationKey } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import { useDialogDirtyGuard } from '../src/composables/useDialogDirtyGuard.ts'
import { bookingIntent } from '../src/domain/bookingIntent.ts'
import { usePetDraft } from '../src/composables/usePetDraft.ts'
import { useFormDraft } from '../src/composables/useFormDraft.ts'
import { useSafeBack } from '../src/composables/useSafeBack.ts'
import { useRouteQuerySync } from '../src/composables/useRouteQuerySync.ts'
import { useTableColumns } from '../src/composables/useTableColumns.ts'
import { useNetworkStatus } from '../src/composables/useNetworkStatus.ts'
import { createSession } from '../src/stores/session.ts'
import { useAdminStore } from '../src/stores/admin.ts'
import { draftStore } from '../src/utils/drafts.ts'
import { clinicalHistory, clinicalPet } from '../src/api/admin.ts'

function storage() {
  return {getItem(k){return this[k] ?? null},setItem(k,v){this[k]=v},removeItem(k){delete this[k]}}
}
function globals(t) {
  for (const [key,value] of Object.entries({
    window:new EventTarget(), document:new EventTarget(), history:{state:{}}, navigator:{onLine:true},
    localStorage:storage(),sessionStorage:storage(), location:{pathname:'/admin/dashboard',reload:t.mock.fn()}
  })) {
    const previous=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>previous ? Object.defineProperty(globalThis,key,previous) : delete globalThis[key])
  }
}

function setupPage(t, setup) {
  const render = createRenderer({insert(){},remove(){},createComment:()=>({})})
  const app = render.createApp({setup(){setup();return ()=>null}})
  const matched = {leaveGuards:new Set(),updateGuards:new Set()}
  const router = {back:t.mock.fn(),replace:t.mock.fn(),resolve:()=>({matched:[matched],fullPath:'/other'})}
  app.provide(matchedRouteKey,shallowRef(matched))
  app.provide(routerKey,router)
  app.provide(routeLocationKey,{path:'/test',query:{page:'3',keyword:'private'}})
  app.mount({})
  return {router,matched,app}
}

test('草稿恢复、修改与保存、过期保护和退出守卫', async t => {
  globals(t)
  localStorage.yuzhua_client_token='a'
  const store=draftStore('client',5,'order')
  store.save('{"name":"芝麻"}','old')
  const form=reactive({name:''})
  let draft,close,online,back,sync,table
  let disconnected=0
  globalThis.ResizeObserver=class {
    constructor(cb){this.cb=cb}
    observe(){this.cb([{contentRect:{width:424}}])}
    disconnect(){disconnected++}
  }
  t.after(()=>{delete globalThis.ResizeObserver})
  const open=ref(false)
  const filters=reactive({pageNum:1,keyword:''})
  const ask = t.mock.method(confirmation, 'ask', async () => true)
  const {router,matched,app}=setupPage(t,()=>{
    draft=useFormDraft(form,'order',5)
    close=useDialogDirtyGuard(open,()=>form)
    online=useNetworkStatus()
    back=useSafeBack('/fallback')
    sync=useRouteQuerySync(filters)
    table=useTableColumns([['a',120],['b',150],['c',210]])
  })
  await draft.start()
  assert.equal(form.name,'芝麻')
  assert.equal(draft.dirty(),true)
  assert.equal(filters.pageNum,3)
  assert.equal(filters.keyword,'')
  sync.sync()
  assert.equal(router.replace.mock.calls[0].arguments[0].query.page,'3')
  sync.reset()
  assert.equal(filters.pageNum,1)
  back()
  assert.equal(router.replace.mock.calls[1].arguments[0],'/fallback')
  history.state.back='/visits'
  back()
  assert.equal(router.back.mock.callCount(),1)
  open.value=true
  table.container.value={}
  await nextTick()
  assert.equal(table.pin.value,false)
  assert.deepEqual([...table.visible.value],['a','b'])
  table.container.value=undefined
  form.name='团子'
  await nextTick()
  assert.equal(disconnected,1)
  ask.mock.mockImplementation(async () => false)
  await close()
  assert.equal(open.value,true)
  for(const guard of matched.leaveGuards) assert.equal(await guard(),false)
  assert.ok(store.read().data.includes('团子'))
  ask.mock.mockImplementation(async () => true)
  await close()
  assert.equal(open.value,false)
  const unload = new Event('beforeunload',{cancelable:true})
  Object.defineProperty(unload,'returnValue',{value:'',writable:true})
  window.dispatchEvent(unload)
  assert.equal(unload.defaultPrevented,true)
  draft.saved()
  assert.equal(store.read(),null)
  navigator.onLine=false
  window.dispatchEvent(new Event('offline'))
  assert.equal(online.value,false)
  form.name='到期前'
  document.dispatchEvent(new Event('visibilitychange'))
  window.dispatchEvent(new CustomEvent('yuzhua:expired',{detail:'client'}))
  assert.equal(draft.active(),false)
  assert.ok(store.read().data.includes('到期前'))
  app.unmount()
})

test('跨页会话更新后忽略旧资料响应，换号与主动退出均清草稿', async t=>{
  globals(t)
  const scope=effectScope()
  const session=scope.run(()=>createSession({kind:'admin',userKey:'account',fetchProfile:async()=>({name:'新资料'})}))
  assert.equal(await session.refresh(),null)
  session.apply({token:'a',id:1})
  assert.equal((await session.refresh()).name,'新资料')
  const draft=draftStore('admin',1,'order')
  draft.save('x')
  const stale=session.refresh()
  localStorage.yuzhua_admin_token='b'
  localStorage.account=JSON.stringify({id:2})
  window.dispatchEvent(Object.assign(new Event('storage'),{key:'account'}))
  assert.equal(await stale,null)
  assert.equal(session.user.value.id,2)
  assert.equal(location.reload.mock.callCount(),1)
  assert.equal(draft.read(),null)
  session.logout()
  assert.equal(session.user.value,null)
  scope.stop()
})

test('共享未读请求，待接诊和有未读消息的会话分别计数，临床请求带就诊上下文',async t=>{
  globals(t)
  setActivePinia(createPinia())
  const store=useAdminStore()
  assert.equal(await store.refreshUnread(),0)
  store.apply({token:'a',id:1,role:'DOCTOR'})
  const requests=[]
  t.mock.method(globalThis,'fetch',async url=>{
    requests.push(String(url))
    return new Response(JSON.stringify({code:200,data:String(url).includes('unread')?3:{total:7}}))
  })
  await Promise.all([store.refreshUnread(),store.refreshUnread()])
  assert.equal(requests.length,2)
  assert.equal(store.unread,3)
  assert.equal(store.pending,7)
  await clinicalPet(11,{sessionId:42})
  await clinicalHistory(11,{appointmentId:9})
  assert.match(requests[2],/11\/clinical\?sessionId=42/)
  assert.match(requests[3],/pet\/11\?appointmentId=9/)
})

test('换宠物时立即保存原症状和图片，新宠物重置授权，切回时只恢复本宠物草稿', async t => {
  globals(t)
  localStorage.yuzhua_client_token = 'pet-test'
  const answer = Promise.withResolvers()
  const ask = t.mock.method(confirmation, 'ask', () => answer.promise)
  const form = reactive({ petId: 11, symptom: '', images: '' })
  let details
  const { app } = setupPage(t, () => {
    details = usePetDraft(form, 'book:7', 13)
  })
  await details.draft.start()
  form.symptom = '症状一'
  form.images = '附件一'
  details.shareHistory.value = true
  details.shareSummary.value = true
  form.petId = 12
  assert.deepEqual([form.symptom, form.images, details.shareHistory.value, details.shareSummary.value], ['', '', false, false])
  form.symptom = '症状二'
  form.petId = 11
  assert.equal(ask.mock.callCount(), 1)
  form.petId = 13
  answer.resolve(true)
  await nextTick()
  assert.deepEqual([form.symptom, form.images], ['', ''])
  form.petId = 11
  await nextTick()
  assert.deepEqual([form.symptom, form.images], ['症状一', '附件一'])
  assert.equal(draftStore('client', 13, 'consult:7:pet:11').read(), null)
  assert.equal(draftStore('client', 14, 'book:7:pet:11').read(), null)
  app.unmount()
})

test('后台表单等待确认时只询问一次，切换记录或重开同一记录后保留新表单', async t => {
  globals(t)
  const open = ref(false)
  const row = ref(1)
  const text = ref('原文')
  let close
  const { app } = setupPage(t, () => {
    close = useDialogDirtyGuard(open, () => [row.value, text.value])
  })
  const answer = Promise.withResolvers()
  const ask = t.mock.method(confirmation, 'ask', () => answer.promise)
  open.value = true
  text.value = '修改'
  const first = close()
  await close()
  assert.equal(ask.mock.callCount(), 1)
  row.value = 2
  answer.resolve(true)
  await first
  assert.equal(open.value, true)

  const again = Promise.withResolvers()
  ask.mock.mockImplementation(() => again.promise)
  const second = close()
  open.value = false
  open.value = true
  again.resolve(true)
  await second
  assert.equal(open.value, true)
  app.unmount()
})

test('关闭恢复提示保留草稿，主动放弃才删除，账号切换使迟到的回复失效', async t => {
  globals(t)
  localStorage.yuzhua_client_token = 'owner'
  const store = draftStore('client', 5, 'profile')
  const form = reactive({ name: '' })
  const ask = t.mock.method(confirmation, 'ask', async () => undefined)
  let draft
  const { app } = setupPage(t, () => { draft = useFormDraft(form, 'profile', 5) })
  store.save('{"name":"芝麻"}')
  await draft.start()
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(draft.canRefresh(), false)
  assert.equal(store.read().data, '{"name":"芝麻"}')
  ask.mock.mockImplementation(async () => false)
  await draft.start()
  assert.equal(store.read(), null)
  assert.equal(draft.canRefresh(), true)
  draftStore('client', 5, 'profile').save('{"name":"芝麻"}')
  const answer = Promise.withResolvers()
  ask.mock.mockImplementation(() => answer.promise)
  const restoring = draft.start()
  localStorage.yuzhua_client_token = 'new-owner'
  answer.resolve(true)
  await restoring
  assert.equal(form.name, '')
  assert.equal(store.read().data, '{"name":"芝麻"}')
  app.unmount()
})

test('丢失响应时刷新能恢复旧键和原始负载，换账号不可读，迟到回执不清除另约意图', t => {
  globals(t)
  const input = { doctorId: 7, petId: 1, scheduleId: 2, symptom: '模拟', conditionVersion: '9' }
  const first = bookingIntent(11).start(input, '测试时间')
  input.symptom = '修改中'
  const refreshed = bookingIntent(11)
  assert.equal(refreshed.read().key, first.key)
  assert.equal(refreshed.retry(first).symptom, '模拟')
  assert.equal(bookingIntent(12).read(), null)
  assert.throws(() => refreshed.start(input, '另一个院区'), /核对/)
  refreshed.clear(first)
  const next = refreshed.start(input, '另约')
  refreshed.clear(first)
  assert.equal(refreshed.read().key, next.key)
  refreshed.clear(next)
  assert.equal(refreshed.read(), null)
})
