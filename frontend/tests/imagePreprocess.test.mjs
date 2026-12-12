import {test} from 'node:test'
import assert from 'node:assert/strict'
import {imageError, prepareImage} from '../src/utils/imagePreprocess.ts'

test('只接收指定格式，GIF 保留动画，过大文件拒绝', async () => {
  assert.ok(imageError({ type:'image/svg+xml', size:5 }))
  assert.ok(imageError({ type:'image/png', size:5242881 }))
  const gif = new File(['GIF'], 'a.gif', {type:'image/gif'})
  assert.equal(await prepareImage(gif), gif)
  await assert.rejects(prepareImage(new File([''], 'bad.exe')))
})

test('长边缩放、实际扩展名、释放位图、较大的结果保留原件', async t => {
  const pic = new File(['1234567'],'p.png',{type:'image/png'})
  let closed = 0
  let blob = new Blob(['ab'],{type:'image/webp'})
  const canvas = {getContext:()=>({drawImage(){}}), toBlob:cb=>cb(blob)}
  globalThis.createImageBitmap = async () => ({width:4096,height:2048,close:()=>{closed++}})
  globalThis.document = {createElement:()=>canvas}
  t.after(()=>{ delete globalThis.document; delete globalThis.createImageBitmap })
  assert.equal((await prepareImage(pic)).name,'p.webp')
  assert.equal(canvas.width,2048)
  assert.equal(canvas.height,1024)
  blob = new Blob(['abcdefgh'])
  assert.equal(await prepareImage(pic),pic)
  assert.equal(closed,2)
})
