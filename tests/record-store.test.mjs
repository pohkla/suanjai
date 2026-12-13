import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync('public/record-store.js','utf8'),copy=x=>JSON.parse(JSON.stringify(x));
const garden={id:'g',name:'สวน',fruit:'สละ',location:'',area:3,plots:[{id:'p',name:'แปลง',area:3}]};
const expense=(id,date='2026-12-13',amount=20)=>({id,date,gardenId:'g',category:'other',item:id,amount});
const baseData=()=>({version:6,gardens:[garden],records:[],deliveries:[],expenses:[],tasks:[]});
const valid=data=>data?.version===6&&Array.isArray(data.gardens)&&data.gardens.length>0&&['records','deliveries','expenses','tasks'].every(k=>Array.isArray(data[k]));
function fixture({legacy=false,rows=[expense('old','2025-12-01'),expense('now')],storage=new Map()}={}){
 const ctx={window:{},Map,Set};runInNewContext(source,ctx);
 let head={mode:legacy?'legacy':'rows',revision:1,settingsRevision:1},settings={version:6,gardens:[garden],tasks:[]},counter=0,drop=false,failBackup=false,failSave=false;
 const table=new Map(rows.map(data=>['expenses|'+data.id,{kind:'expenses',id:data.id,date:data.date,revision:1,data:copy(data)}]));
 const operations=new Map(),calls=[],conflicts=[];let current;
 const api=async(path,{body})=>{
  const name=path.split('suanjai_record_')[1];calls.push({name,body:copy(body)});
  if(name==='head')return copy(head);
  if(name==='settings')return {revision:head.settingsRevision,data:copy(settings)};
  if(name==='stock')return {};
  if(name==='usage')return {g:{activityCount:0,cost:[...table.values()].filter(r=>!r.deleted&&r.kind==='expenses').reduce((s,r)=>s+r.data.amount,0),orderCount:0,todayCount:0,monthCount:0,latestHarvest:null}};
  if(name==='activate'){assert.equal(body.expected_revision,1);head.mode='rows';return copy(head);}
  if(name==='page')return [...table.values()].filter(r=>!r.deleted&&r.kind===body.k&&(!body.s||r.date>=body.s)&&(!body.e||r.date<=body.e)&&(!body.after_date||r.date>body.after_date||r.date===body.after_date&&r.id>body.after_id)).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.id<b.id?-1:1).slice(0,body.page_size).map(copy);
  if(name==='restore'){
   if(operations.has(body.operation)){const prior=operations.get(body.operation);assert.deepEqual(copy(body),prior.body);return copy(prior.result);}
   if(body.expected_revision!==head.revision)return {conflict:true,restore:true,rows:[]};
   head.revision++;head.settingsRevision=head.revision;settings={version:6,gardens:copy(body.snapshot.gardens),tasks:copy(body.snapshot.tasks)};
   for(const row of table.values()){row.deleted=true;row.data=null;row.revision=head.revision;}
   const result={restored:true,revision:head.revision,settingsRevision:head.revision,rows:[]};
   for(const kind of ['records','deliveries','expenses'])for(const data of body.snapshot[kind]){table.set(kind+'|'+data.id,{kind,id:data.id,date:data.date,revision:head.revision,data:copy(data),deleted:false});result.rows.push({kind,id:data.id,revision:head.revision});}
   operations.set(body.operation,{body:copy(body),result:copy(result)});return result;
  }
  if(name==='apply'){
   if(operations.has(body.operation)){const prior=operations.get(body.operation);assert.deepEqual(copy(body),prior.body);return copy(prior.result);}
   const stale=body.changes.filter(c=>(table.get(c.kind+'|'+c.id)?.revision??null)!==c.base);
   if(stale.length)return {conflict:true,rows:stale.map(c=>({kind:c.kind,id:c.id,revision:table.get(c.kind+'|'+c.id)?.revision??null,data:table.get(c.kind+'|'+c.id)?.data??null}))};
   if(body.new_settings&&body.expected_settings!==head.settingsRevision)return {conflict:true,settings:{revision:head.settingsRevision,data:copy(settings)},rows:[]};
   head.revision++;if(body.new_settings){settings=copy(body.new_settings);head.settingsRevision=head.revision;}
   for(const c of body.changes)table.set(c.kind+'|'+c.id,{kind:c.kind,id:c.id,revision:head.revision,date:c.data?.date||table.get(c.kind+'|'+c.id)?.date||'2026-12-13',data:copy(c.data),deleted:!c.data});
   const result={revision:head.revision,settingsRevision:head.settingsRevision,rows:body.changes.map(c=>({kind:c.kind,id:c.id,revision:head.revision}))};operations.set(body.operation,{body:copy(body),result:copy(result)});
   if(drop){drop=false;throw Error('connection lost after commit');}return result;
  }
  throw Error('Unexpected RPC '+name);
 };
 const deps={api,storage:{getItem:k=>storage.get(k)??null,setItem(k,v){if(failSave||failBackup&&k.endsWith('conflict-backup'))throw Error('Quota');storage.set(k,v);},removeItem:k=>storage.delete(k)},key:()=> 'rows',legacyKey:()=> 'legacy',workspace:()=> 'workspace',uid:()=> 'operation-'+(++counter),valid,today:()=> '2026-12-13',role:()=> 'member',initialRange:()=>['2026-12-01','2026-12-31'],formsOpen:()=>false,canActivate:()=>true,
  readLegacy:async()=>({revision:1,payload:{...baseData(),expenses:rows}}),lines:order=>order.orderItems||[],stockKey:item=>JSON.stringify([item.gardenId,'id:'+item.plotId,item.group]),onState:env=>{current=copy(env);},onConflict:remote=>conflicts.push(copy(remote))};
 const store=ctx.window.createRecordStore(deps);
 return {store,api,storage,calls,conflicts,table,operations,deps,head,data:()=>copy(current.data),saved:()=>JSON.parse(storage.get('rows')),dropNext:()=>{drop=true;},failBackups:()=>{failBackup=true;},failSaves:()=>{failSave=true;},restart:()=>ctx.window.createRecordStore(deps)};
}

test('record client loads only selected dates, requests bounded pages, and unchanged sync is metadata only',async()=>{
 const f=fixture();await f.store.sync();assert.deepEqual(f.data().expenses.map(r=>r.id),['now']);
 assert.ok(f.calls.filter(c=>c.name==='page').every(c=>c.body.s==='2026-12-01'&&c.body.e==='2026-12-31'&&c.body.page_size===200));
 const n=f.calls.length;await f.store.sync();assert.deepEqual(f.calls.slice(n).map(c=>c.name),['head']);
});
test('editing a loaded row sends one change and preserves unloaded history',async()=>{
 const f=fixture();await f.store.sync();const data=f.data();data.expenses[0].amount=50;f.store.persist(data);await f.store.sync();
 const writes=f.calls.filter(c=>c.name==='apply');assert.equal(writes.length,1);assert.equal(writes[0].body.changes.length,1);assert.equal(writes[0].body.changes[0].base,1);
 assert.equal(f.table.get('expenses|old').data.amount,20);assert.equal(f.saved().queue.length,0);
});
test('offline journal survives restart and repeats the exact operation after a lost acknowledgement',async()=>{
 const f=fixture();await f.store.sync();const data=f.data();data.expenses.push(expense('new'));f.store.persist(data);
 f.dropNext();await assert.rejects(f.store.sync(),/connection lost/);assert.equal(f.saved().queue.length,1);
 const restarted=f.restart();assert.ok(restarted.restore());await restarted.sync();assert.equal(f.operations.size,1);assert.equal(f.saved().queue.length,0);
 assert.equal(f.table.get('expenses|new').data.amount,20);
});
test('several offline edits rebase later operations only after earlier acknowledgement',async()=>{
 const f=fixture();await f.store.sync();let data=f.data();data.expenses[0].amount=30;f.store.persist(data);data=f.data();data.expenses[0].amount=40;f.store.persist(data);
 await f.store.sync();assert.equal(f.table.get('expenses|now').data.amount,40);assert.equal(f.conflicts.length,0);
 const writes=f.calls.filter(c=>c.name==='apply');assert.equal(writes[0].body.changes[0].base,1);assert.equal(writes[1].body.changes[0].base,2);
});
test('two-sided record conflict backup is verified before accepting remote, with quota failure leaving pending intact',async()=>{
 const f=fixture();await f.store.sync();const data=f.data();data.expenses[0].amount=50;f.store.persist(data);
 f.table.get('expenses|now').revision=2;f.table.get('expenses|now').data.amount=70;f.head.revision=2;
 await f.store.sync();assert.equal(f.conflicts.length,1);assert.equal(f.saved().queue.length,1);
 f.failBackups();await assert.rejects(f.store.resolve(false),/Quota/);assert.equal(f.saved().queue.length,1);assert.equal(f.saved().data.expenses[0].amount,50);
});
test('choosing local rebases only conflicting rows, then retries with a new operation ID',async()=>{
 const f=fixture();await f.store.sync();const data=f.data();data.expenses[0].amount=50;f.store.persist(data);
 f.table.get('expenses|now').revision=2;f.table.get('expenses|now').data.amount=70;f.head.revision=2;
 await f.store.sync();await f.store.resolve(true);assert.ok(f.storage.has('rows:conflict-backup'));
 await f.store.sync();assert.equal(f.table.get('expenses|now').data.amount,50);assert.equal(f.saved().queue.length,0);
});
test('activation refuses legacy pending or corrupt caches and preserves a verified backup before migration',async()=>{
 for(const raw of ['{broken',JSON.stringify({dirty:true,base:1,op:'pending',data:baseData()})]){const f=fixture({legacy:true,storage:new Map([['legacy',raw]])});assert.throws(()=>f.store.restore());assert.equal(f.storage.get('legacy'),raw);}
 const f=fixture({legacy:true});await f.store.sync();await f.store.activate();assert.ok(f.storage.has('rows:migration-backup'));assert.equal(f.saved().mode,'rows');
 assert.equal(f.calls.filter(c=>c.name==='activate').length,1);
});
test('full JSON export fetches all periods without replacing the bounded local cache',async()=>{
 const f=fixture();await f.store.sync();const before=f.storage.get('rows');const data=await f.store.exportAll();assert.equal(data.expenses.length,2);assert.equal(f.storage.get('rows'),before);
 assert.ok(f.calls.some(c=>c.name==='page'&&c.body.s===''&&c.body.e===''));
});
test('pagination reads past 200 rows and changing a date window does not delete other periods',async()=>{
 const rows=Array.from({length:205},(_,i)=>expense('row-'+String(i).padStart(3,'0')));const f=fixture({rows});await f.store.sync();assert.equal(f.data().expenses.length,205);
 let done;const loaded=new Promise(resolve=>done=resolve);assert.equal(f.store.ensure({expenses:['2025-01-01','2025-12-31']},()=>done()),false);await loaded;
 assert.equal(f.data().expenses.length,0);assert.equal(f.table.size,205);assert.equal(f.saved().queue.length,0);
});
test('local quota failure does not mutate the acknowledged cache or invent a pending operation',async()=>{
 const f=fixture();await f.store.sync();const before=f.storage.get('rows');const data=f.data();data.expenses.push(expense('new'));f.failSaves();assert.throws(()=>f.store.persist(data),/Quota/);assert.equal(f.storage.get('rows'),before);assert.equal(f.store.envelope().dirty,false);
});
test('record mode is explicit and the legacy snapshot flow remains the build default',()=>{
 const build=readFileSync('scripts/build.mjs','utf8'),html=readFileSync('public/index.html','utf8');assert.match(build,/SUPABASE_RECORD_STORAGE === 'true'/);assert.match(html,/cfg.recordStorage===true/);
 assert.match(html,/rowBridge\.store\.resolve\(useLocal\)/);assert.match(html,/Cloud\.exportData\(\)/);
 const sql=readFileSync('supabase/migrations/006_record_storage.sql','utf8');assert.match(sql,/for update/);assert.match(sql,/record_mode_blocks_legacy/);assert.match(sql,/primary key\(workspace_owner_id,kind,id\)/);assert.match(sql,/request_hash<>fingerprint/);assert.doesNotMatch(sql,/service_role.*to authenticated/i);
});

test('explicit JSON restore replaces unloaded history intentionally and rebases later offline edits',async()=>{
 const f=fixture();await f.store.sync();const imported=baseData();imported.expenses=[expense('restored','2020-01-01',100)];
 f.store.restoreSnapshot(imported);const edited=f.data();edited.expenses[0].amount=120;f.store.persist(edited);
 await f.store.sync();assert.equal(f.table.get('expenses|old').deleted,true);assert.equal(f.table.get('expenses|now').deleted,true);assert.equal(f.table.get('expenses|restored').data.amount,120);assert.equal(f.saved().queue.length,0);
 assert.equal(f.calls.filter(c=>c.name==='restore').length,1);assert.equal(f.calls.find(c=>c.name==='apply').body.changes[0].base,2);
});
test('recovery export contains the durable journal and rejects a different workspace or existing pending edits',async()=>{
 const f=fixture();await f.store.sync();const data=f.data();data.expenses[0].amount=99;f.store.persist(data);const backup=f.store.recovery();
 assert.equal(backup.state.queue.length,1);assert.throws(()=>f.store.restoreRecovery(backup),/ซิงก์/);
 const other=fixture();await other.store.sync();const wrong=copy(backup);wrong.state.workspace='other-workspace';assert.throws(()=>other.store.restoreRecovery(wrong),/ไม่สมบูรณ์/);
 other.store.restoreRecovery(backup);assert.equal(other.saved().queue.length,1);await other.store.sync();assert.equal(other.table.get('expenses|now').data.amount,99);
});
test('cached Viewer cannot create a journal, and changed server membership disables writes',async()=>{
 const f=fixture();f.head.role='viewer';await f.store.sync();assert.equal(f.store.canWrite(),false);assert.throws(()=>f.store.persist(f.data()));
 f.head.role='member';await f.store.sync();assert.equal(f.store.canWrite(),true);
 f.head.role='viewer';await f.store.sync();assert.equal(f.store.canWrite(),false);
});

test('lazy entry-point loads only activities, then fetches expenses without reloading unchanged activities',async()=>{
 const f=fixture();f.deps.initialSpec=()=>({records:['2026-12-01','2026-12-31']});await f.store.sync();
 assert.deepEqual(f.calls.filter(c=>c.name==='page').map(c=>c.body.k),['records']);assert.equal(f.saved().windows.expenses,null);
 const before=f.calls.length;let finish;const ready=new Promise(resolve=>finish=resolve);f.store.ensure({expenses:['2026-12-01','2026-12-31']},()=>finish());await ready;
 assert.deepEqual(f.calls.slice(before).filter(c=>c.name==='page').map(c=>c.body.k),['expenses']);assert.equal(f.data().expenses[0].id,'now');
});

test('an incomplete pending update is rejected instead of being interpreted as a deletion',async()=>{
 const f=fixture();await f.store.sync();const data=f.data();data.expenses[0].amount=99;f.store.persist(data);
 const broken=f.saved();delete broken.queue[0].changes[0].data;const raw=JSON.stringify(broken);f.storage.set('rows',raw);
 const restarted=f.restart();assert.throws(()=>restarted.restore(),/งานรอซิงก์ไม่สมบูรณ์/);assert.equal(f.storage.get('rows'),raw);assert.equal(f.table.get('expenses|now').data.amount,20);
});

test('a healthy row cache never hides pending writes still present in the legacy cache',async()=>{
 const f=fixture();await f.store.sync();const legacy=JSON.stringify({base:1,op:'old-pending',dirty:true,data:baseData()});f.storage.set('legacy',legacy);
 const restarted=f.restart();assert.throws(()=>restarted.restore(),/งานรอซิงก์จากรุ่นเดิม/);assert.equal(f.storage.get('legacy'),legacy);assert.ok(f.storage.has('rows'));
});

test('server stock rejection retains the journal and exports a scoped two-sided recovery bundle',async()=>{
 const f=fixture();await f.store.sync();const data=f.data();data.expenses[0].amount=99;f.store.persist(data);
 const api=f.deps.api;f.deps.api=async(path,options)=>{if(path.endsWith('_apply')){const error=Error('Insufficient harvest stock');error.status=400;throw error;}return api(path,options);};
 await f.store.sync();assert.equal(f.saved().queue.length,1);assert.equal(f.store.canWrite(),false);assert.match(f.conflicts[0].reason,/ผลผลิตคงเหลือ/);
 const recovery=f.store.conflictRecovery();assert.equal(recovery.recordRecoveryVersion,1);assert.ok(recovery.remote);assert.ok(recovery.conflicts);assert.equal(recovery.version,undefined);
 await f.store.resolve(false);assert.equal(f.saved().queue.length,0);assert.equal(f.data().expenses[0].amount,20);assert.ok(f.storage.has('rows:conflict-backup'));
});

test('legacy string IDs cannot collide with dictionary prototypes in versions or garden aggregates',async()=>{
 const f=fixture({rows:[expense('__proto__')]});await f.store.sync();const edited=f.data();edited.expenses[0].amount=99;f.store.persist(edited);await f.store.sync();
 assert.equal(f.table.get('expenses|__proto__').data.amount,99);assert.ok(Object.hasOwn(f.saved().versions.expenses,'__proto__'));
 const imported=baseData();imported.gardens[0].id='__proto__';imported.expenses=[{...expense('constructor'),gardenId:'__proto__',amount:7}];f.store.restoreSnapshot(imported);
 assert.equal(f.store.gardenStats('__proto__').cost,7);
});
