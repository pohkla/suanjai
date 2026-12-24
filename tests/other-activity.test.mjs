import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync('public/index.html','utf8');
function context(){
 const nodes={details:{innerHTML:''},activityDetailsLabel:{},otherActivityName:{value:'  กำจัดวัชพืช  '},otherActivityDescription:{value:'  รอบโคนต้น  '},exportCsv:{}};
 const ctx={selectedType:'other',MIX_TYPES:[],pad:x=>String(x).padStart(2,'0'),$:id=>nodes[id],fmt:String,esc:value=>String(value??'').replaceAll('<','&lt;').replaceAll('>','&gt;'),inputField:(label,id,value)=>`<input id="${id}" value="${String(value??'')}">`};
 runInNewContext(html.split('\n').find(line=>line.startsWith('const TYPES='))+'\nthis.TYPES=TYPES;',ctx);
 for(const prefix of ['function drawDetails(','function number(','function sorted(','function validRecord('])runInNewContext(html.split('\n').find(line=>line.startsWith(prefix)),ctx);
 return {ctx,nodes};
}
const record=detail=>({id:'other-1',date:'2026-12-24',gardenId:'g',type:'other',detail});
test('Other activity collects text, validates and survives JSON roundtrip',()=>{
 const {ctx}=context();const detail=JSON.parse(JSON.stringify(ctx.collectDetail()));assert.deepEqual(detail,{activityName:'กำจัดวัชพืช',description:'รอบโคนต้น'});
 assert.ok(ctx.validRecord(record(detail)));assert.ok(ctx.validRecord(JSON.parse(JSON.stringify(record(detail)))));
 assert.equal(ctx.desc(record(detail)),'กำจัดวัชพืช · รอบโคนต้น');assert.ok(ctx.validRecord(record({activityName:'ซ่อมรั้ว'})));
 for(const detail of [{},{activityName:''},{activityName:'  '},{activityName:42},{activityName:'x'.repeat(121)},{activityName:'งาน',description:null},{activityName:'งาน',description:'x'.repeat(2001)}])assert.equal(ctx.validRecord(record(detail)),false);
});
test('Other appears among choices and restores free text safely in edit form',()=>{
 const {ctx,nodes}=context();assert.equal(ctx.TYPES.other.name,'อื่นๆ');assert.equal(Object.keys(ctx.TYPES).length,7);
 ctx.drawDetails({activityName:'ซ่อมรั้ว',description:'</textarea><script>alert(1)</script>'});assert.match(nodes.details.innerHTML,/otherActivityName/);assert.match(nodes.details.innerHTML,/ซ่อมรั้ว/);assert.match(nodes.details.innerHTML,/&lt;\/textarea&gt;/);
 assert.ok(nodes.details.innerHTML.includes('maxlength="2000"'));assert.equal(nodes.activityDetailsLabel.textContent,'รายละเอียดกิจกรรม (อื่นๆ)');
});
test('Other is searchable through description and exports its text without harvest fields',async()=>{
 const {ctx,nodes}=context();runInNewContext(readFileSync('public/activity-list-model.js','utf8'),Object.assign(ctx,{window:{},Intl,Date}));
 const rows=[record({activityName:'กำจัดวัชพืช',description:'รอบโคนต้น'})];
 const result=ctx.window.ActivityListModel.query(rows,[{id:'g',name:'สวน'}],{search:'โคนต้น',garden:'',type:'other',start:'',end:'',sort:'date',size:10,page:1},ctx.desc,ctx.TYPES);assert.equal(result.total,1);
 let output;Object.assign(ctx,{Cloud:{ensureAll:async()=>true},records:rows,gardenName:()=> 'สวน',today:()=> '2026-12-24',download:(name,text)=>{output=text;},csvCell:value=>JSON.stringify(value??'')});
 const line=html.split('\n').find(line=>line.startsWith("$('exportJson').onclick="));runInNewContext(line.slice(line.indexOf("$('exportCsv').onclick=")),ctx);await nodes.exportCsv.onclick();
 assert.match(output,/ชื่อกิจกรรมอื่นๆ/);assert.match(output,/กำจัดวัชพืช/);assert.match(output,/รอบโคนต้น/);
});
test('row validator allows Other and retains pruning validation without widening permissions',()=>{
 const sql=readFileSync('supabase/migrations/20261224100628_other_activity_type.sql','utf8');assert.match(sql,/'harvest','other'\)/);assert.match(sql,/activityName'\)>120/);assert.match(sql,/description'\)>2000/);assert.match(sql,/not in \('rai','ngan'\)/);assert.doesNotMatch(sql,/grant |drop table|delete from|update public\./i);
});
