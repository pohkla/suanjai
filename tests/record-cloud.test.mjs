import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync('public/index.html','utf8'),cloudSource=html.match(/const Cloud=\(\(\)=>\{[\s\S]*?\n\}\)\(\);/)[0];
const prefix='suanjai-v2.2:https://test-ref.supabase.co:',cache=prefix+'data:owner',rowKey=cache+':rows-v1';
const data=()=>({version:6,gardens:[{id:'g',name:'สวน',fruit:'',location:'',area:null}],records:[],deliveries:[],expenses:[],tasks:[]});
function cached(role){const value=data();return {version:1,workspace:'owner',mode:'rows',memberRole:role,head:{revision:2,settingsRevision:1},data:value,server:{records:[],deliveries:[],expenses:[]},versions:{records:{},deliveries:{},expenses:{}},windows:{records:['2026-12-01','2026-12-31'],deliveries:['2026-12-01','2026-12-31'],expenses:['2026-12-01','2026-12-31']},inventory:{},usage:{g:{activityCount:0,cost:0,orderCount:0,todayCount:0,monthCount:0,latestHarvest:null}},queue:[]};}
async function boot(role,{online=false,storage=new Map([[rowKey,JSON.stringify(cached(role))]]),rpc}={}){
 storage.set(prefix+'session',JSON.stringify({user:{id:'owner',email:'fixture@example.test'},access_token:'fixture-token',refresh_token:'fixture-refresh',expires_at:9999999999}));
 const nodes=new Map(),requests=[],get=id=>{
  if(!nodes.has(id))nodes.set(id,{hidden:true,value:'',textContent:'',classList:{toggle(){}},setAttribute(){},append(){},click(){},querySelector(){return null;}});return nodes.get(id);
 };
 let ready;const started=new Promise(resolve=>{ready=resolve;});
 const ctx={window:{SUANJAI_CONFIG:{url:'https://test-ref.supabase.co',publishableKey:'sb_publishable_TEST',recordStorage:true},addEventListener(){}},
  document:{hidden:false,getElementById:get,querySelectorAll:()=>[],querySelector:()=>({id:'dashboard'}),addEventListener(){}},location:{hash:'',origin:'https://fixture.test',pathname:'/',search:''},history:{replaceState(){}},
  navigator:{onLine:online,locks:{request:(_,__,fn)=>fn({})}},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  fetch:async(path,options)=>{requests.push({path,options});let rows=[];
   if(path.includes('/suanjai_workspace_memberships'))rows=[{workspace_owner_id:'owner',role}];
   if(path.includes('/rpc/'))rows=await rpc(path.split('suanjai_record_')[1],JSON.parse(options.body));
   return {ok:true,status:200,text:async()=>JSON.stringify(rows)};
  },
  AbortController,URL,URLSearchParams,TextEncoder,setTimeout,clearTimeout,setInterval:()=>{ready();},$:get,
  today:()=> '2026-12-13',uid:()=> 'fixture-new-op',confirm:()=>true,notify(){},download(){},
  gardens:[],records:[],deliveries:[],expenses:[],tasks:[],storageOK:true,
  validState:d=>d?.version===6&&Array.isArray(d.gardens)&&d.gardens.length>0&&['records','deliveries','expenses','tasks'].every(k=>Array.isArray(d[k])),
  refreshGardens(){},renderDashboard(){},renderTaskAlert(){},renderGardens(){},renderCustomers(){},renderFinance(){},renderCalendar(){}
 };
 const modules=['finance-model.js','order-model-v2.js','record-store.js','record-bridge.js'].map(name=>readFileSync('public/'+name,'utf8')).join('\n');
 const cloud=runInNewContext(modules+'\nconst FinanceModel=window.FinanceModel,OrderModel=window.OrderModel,createRecordStore=window.createRecordStore,createRecordBridge=window.createRecordBridge;\n'+cloudSource+'\nCloud',ctx);
 cloud.restore();await cloud.start();let timeout;
 try{await Promise.race([started,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('startup did not finish')),1500);})]);}finally{clearTimeout(timeout);}
 return {cloud,storage,nodes,requests};
}
test('record-mode cold offline launch uses verified cached membership and makes no Auth/API requests',async()=>{
 const f=await boot('member');assert.equal(f.requests.length,0);assert.equal(f.nodes.get('cloudGate').hidden,true);assert.equal(f.cloud.readHealthy(),true);assert.equal(f.cloud.canWrite(),true);
 const value=data();value.expenses.push({id:'e',date:'2026-12-13',gardenId:'g',category:'other',item:'offline',amount:10});
 assert.equal(f.cloud.persistData(value),true);assert.equal(JSON.parse(f.storage.get(rowKey)).queue.length,1);assert.equal(f.requests.length,0);
 assert.equal(f.cloud.rowsCover({expenses:['2025-01-01','2025-12-31']}),false);
});
test('cached Viewer remains read-only while offline',async()=>{
 const f=await boot('viewer');assert.equal(f.cloud.canWrite(),false);assert.equal(f.cloud.persistData(data()),false);assert.equal(JSON.parse(f.storage.get(rowKey)).queue.length,0);assert.equal(f.requests.length,0);
});
test('online cached startup rechecks workspace membership and reads only record head when unchanged',async()=>{
 const f=await boot('member',{online:true,rpc:async name=>{assert.equal(name,'head');return {mode:'rows',revision:2,settingsRevision:1,role:'member'};}});
 assert.equal(f.requests.filter(r=>r.path.includes('/rpc/')).length,1);assert.equal(f.requests.filter(r=>r.path.includes('select=revision,last_op,payload')).length,0);
 assert.equal(f.nodes.get('cloudGate').hidden,true);assert.equal(f.cloud.canWrite(),true);
});

test('legacy-named pending storage blocks record mode even when a healthy row cache exists',async()=>{
 const legacyKey='suandee-v2:https://test-ref.supabase.co:data:owner',pending=JSON.stringify({base:1,op:'legacy-pending',dirty:true,data:data()});
 const rowRaw=JSON.stringify(cached('member')),storage=new Map([[rowKey,rowRaw],[legacyKey,pending]]);
 const f=await boot('member',{storage,rpc:()=>{throw Error('must not sync pending legacy cache');}});
 assert.equal(f.cloud.canWrite(),false);assert.equal(f.storage.get(legacyKey),pending);assert.equal(f.storage.get(rowKey),rowRaw);assert.equal(f.storage.get(cache),pending);
 assert.equal(f.requests.some(r=>r.path.includes('/rpc/')),false);
});
