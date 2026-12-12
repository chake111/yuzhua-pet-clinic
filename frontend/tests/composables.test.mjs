import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, nextTick, reactive, ref, shallowRef, effectScope } from 'vue'
import { matchedRouteKey, routerKey, routeLocationKey } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import { useDialogDirtyGuard } from '../src/composables/useDialogDirtyGuard.ts'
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
  window.confirm=()=>true
  const {router,matched,app}=setupPage(t,()=>{
    draft=useFormDraft(form,'order',5)
    close=useDialogDirtyGuard(open,()=>form)
    online=useNetworkStatus()
    back=useSafeBack('/fallback')
    sync=useRouteQuerySync(filters)
    table=useTableColumns([['a',120],['b',150],['c',210]])
  })
  draft.start()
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
  window.confirm=()=>false
  close()
  assert.equal(open.value,true)
  for(const guard of matched.leaveGuards) assert.equal(guard(),false)
  assert.ok(store.read().data.includes('团子'))
  window.confirm=()=>true
  close()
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
