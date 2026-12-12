import {test} from 'node:test'
import assert from 'node:assert/strict'
import { visibleColumns } from '../src/utils/tableDensity.ts'
import { previewBatch } from '../src/domain/batchPreview.ts'
import { readFilters } from '../src/domain/adminFilters.ts'

test('宽表按优先级保留列，450–1800 px 无溢出', () => {
  const tables = [[120,88,110,112,170,100,170,112,150],[140,220,90,90,104,90,150,160],[130,170,90,110,240,110,80,70],[120,180,150,180,150,92,100,92],[160,150,110,104,220,104,180]]
  for (const widths of tables) {
    const cols = widths.map((width,i)=>({width,key:String(i)}))
    for (let w=450;w<=1800;w++) {
      const chosen=visibleColumns(w,cols)
      assert.ok(chosen.has('0') && chosen.has('1'))
      assert.ok(cols.reduce((sum,c)=>sum+(chosen.has(c.key)?c.width:0),0)<=w)
    }
  }
})
test('批量排班按周几统计，重复时段不计入新增', () => {
  const batch = {startDate:'2026-12-11',endDate:'2026-12-14',weekDays:[1,5],periods:[{period:1,totalNum:10},{period:2,totalNum:8}]}
  assert.deepEqual(previewBatch(batch,[{workDate:'2026-12-11',period:1}]),{created:3,skipped:1,total:26})
  assert.deepEqual(previewBatch({...batch,overrideTotalNum:3},[]),{created:4,skipped:0,total:12})
  assert.throws(()=>previewBatch({...batch,endDate:'2027-12-11'},[]))
})
test('筛选地址拒绝非法分页、关键词和未知键',()=>{
  const base = {pageNum:1,keyword:'',status:null,doctorId:null}
  assert.deepEqual(readFilters(base,{page:'-1',status:'1',keyword:'隐私',extra:'x'}),{status:1})
  assert.deepEqual(readFilters(base,{page:'3',doctorId:'7',status:'0'}),{pageNum:3,doctorId:7,status:0})
})
