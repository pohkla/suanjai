import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync('public/index.html','utf8');
const nodes={details:{innerHTML:''},activityDetailsLabel:{},pruneUnit:{value:'trees'},pruneQuantity:{value:''}};
const ctx={TYPES:{prune:{name:'ตัดแต่งกิ่ง'}},MIX_TYPES:[],selectedType:'prune',$:id=>nodes[id],pad:x=>String(x).padStart(2,'0'),fmt:String,inputField:(label,id,value)=>`<input id="${id}" value="${value??''}">`};
for(const prefix of ['function drawDetails(','function number(','function sorted(','function validRecord('])runInNewContext(html.split('\n').find(line=>line.startsWith(prefix)),ctx);
const record=detail=>({id:'prune-1',date:'2026-12-24',type:'prune',gardenId:'garden',detail});
test('pruning preserves optional legacy tree counts and validates explicit rai/ngan quantities',()=>{
 for(const detail of [{},{trees:12},{trees:null},{areaAmount:2.5,areaUnit:'rai'},{areaAmount:0,areaUnit:'ngan'},{areaAmount:null,areaUnit:'ngan'}]){
  assert.ok(ctx.validRecord(record(detail)));assert.ok(ctx.validRecord(JSON.parse(JSON.stringify(record(detail)))));
 }
 for(const detail of [{areaAmount:1},{areaAmount:-1,areaUnit:'rai'},{areaAmount:'2',areaUnit:'rai'},{areaAmount:Infinity,areaUnit:'ngan'},{areaAmount:1,areaUnit:'acre'},{areaAmount:1,areaUnit:null},{trees:2,areaAmount:1,areaUnit:'rai'}])assert.equal(ctx.validRecord(record(detail)),false);
});
test('pruning form reopens the saved unit and quantity and collects distinct tree/area fields',()=>{
 ctx.drawDetails({trees:12});assert.match(nodes.details.innerHTML,/value="trees" selected/);assert.match(nodes.details.innerHTML,/value="12"/);
 for(const [unit,label] of [['rai','ไร่'],['ngan','งาน']]){
  ctx.drawDetails({areaAmount:1.5,areaUnit:unit});assert.ok(nodes.details.innerHTML.includes(`value="${unit}" selected`));assert.match(nodes.details.innerHTML,/value="1.5"/);
  nodes.pruneUnit.value=unit;nodes.pruneQuantity.value='1.5';const saved=JSON.parse(JSON.stringify(ctx.collectDetail()));assert.deepEqual(saved,{areaAmount:1.5,areaUnit:unit});assert.equal(ctx.desc(record(saved)),`1.5 ${label}`);
 }
 nodes.pruneUnit.value='trees';nodes.pruneQuantity.value='12';assert.deepEqual(JSON.parse(JSON.stringify(ctx.collectDetail())),{trees:12});assert.equal(ctx.desc(record({trees:12})),'12 ต้น');
 nodes.pruneQuantity.value='';assert.equal(ctx.collectDetail().trees,null);
});
test('area export columns do not replace the existing tree-count CSV column',()=>{
 assert.ok(html.includes("'จำนวนต้น'"));assert.ok(html.includes("'พื้นที่ตัดแต่งกิ่ง','หน่วยพื้นที่ตัดแต่งกิ่ง'"));assert.ok(html.includes("d.areaUnit==='rai'?'ไร่':'งาน'"));
 const sql=readFileSync('supabase/migrations/20261224074549_pruning_area_units.sql','utf8');assert.match(sql,/create or replace function public.suanjai_record_valid/);assert.match(sql,/not in \('rai','ngan'\)/);assert.match(sql,/areaAmount'\)::numeric<0/);assert.doesNotMatch(sql,/update public\.|delete from|drop table/i);
});
