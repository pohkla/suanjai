import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const context={window:{},Intl,Date};
runInNewContext(readFileSync('public/activity-list-model.js','utf8'),context);
const model=context.window.ActivityListModel;
const gardens=[{id:'a',name:'สวนมะม่วง'},{id:'b',name:'สวนลำไย'}];
const records=[
 {id:'1',gardenId:'a',date:'2026-12-10',type:'spray',plot:'A',notes:'ป้องกัน',detail:{name:'สารเก่า'}},
 {id:'2',gardenId:'b',date:'2026-12-09',type:'harvest',detail:{items:[]}},
 {id:'3',gardenId:'a',date:'2026-11-01',type:'water',detail:{minutes:30}}
];
const types={spray:{name:'ฉีดยา'},harvest:{name:'เก็บผลผลิต'},water:{name:'รดน้ำ'}};
const describe=record=>record.detail.name||'';
const filters={search:'',garden:'',type:'',start:'',end:'',sort:'date',size:10,page:1};
const query=overrides=>model.query(records,gardens,{...filters,...overrides},describe,types);
test('summary uses Bangkok date and selected garden across all filters',()=>{
 assert.equal(model.bangkokToday(new Date('2026-12-09T18:00:00Z')),'2026-12-10');
 const summary=model.summary(records,'a','2026-12-10');
 assert.equal(summary.today,1);
 assert.equal(summary.month,1);
 assert.equal(summary.harvest,null);
 assert.equal(model.summary(records,'','2026-12-10').harvest.id,'2');
});
test('search finds Thai garden, plot, notes and legacy descriptions',()=>{
 for(const text of ['มะม่วง','A','ป้องกัน','สารเก่า'])assert.equal(query({search:text,garden:'a',type:'spray'}).rows[0].id,'1');
 assert.equal(query({search:'ไม่มี'}).total,0);
});
test('date garden and type filters combine and sort without changing source records',()=>{
 const before=JSON.stringify(records);
 assert.equal(query({garden:'a',type:'spray',start:'2026-12-01',end:'2026-12-31'}).total,1);
 assert.equal(query({start:'2026-12-11',end:'2026-12-01'}).total,0);
 assert.equal(query({sort:'date'}).rows[0].id,'1');
 const expected=[...records].sort((a,b)=>gardens.find(g=>g.id===a.gardenId).name.localeCompare(gardens.find(g=>g.id===b.gardenId).name,'th'))[0].gardenId;
 assert.equal(query({sort:'garden'}).rows[0].gardenId,expected);
 assert.equal(JSON.stringify(records),before);
});
test('pagination clamps after data changes and supports empty input',()=>{
 const page=query({size:1,page:2});
 assert.equal(page.rows[0].id,'2');
 assert.equal(query({garden:'b',size:1,page:20}).page,1);
 const empty=model.query([],gardens,filters,describe,types);
 assert.equal(empty.total,0);
 assert.equal(empty.pages,1);
});

test('cloud write permission rejects viewer, blocked cache, missing session and pending operations',()=>{
 const source=readFileSync('public/index.html','utf8');
 const expression=source.match(/canWrite:[(][)]=>(.*?),readHealthy:/)[1];
 const writable=overrides=>runInNewContext(expression,{configured:true,session:{},env:{},locked:true,busy:false,cacheBlocked:false,reauth:false,memberRole:'member',rowBridge:null,...overrides});
 assert.equal(writable({}),true);
 for(const denied of [{memberRole:'viewer'},{cacheBlocked:true},{busy:true},{reauth:true},{session:null},{env:null},{locked:false}])assert.equal(writable(denied),false);
 assert.equal(writable({configured:false}),true);
 assert.equal(writable({rowBridge:{store:{canWrite:()=>false}}}),false);
});
