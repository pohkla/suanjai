import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const cloudScript = readFileSync('public/index.html', 'utf8').match(/const Cloud=\(\(\)=>\{[\s\S]*?\n\}\)\(\);/)[0];
const url = 'https://test-ref.supabase.co';
const cache = 'suanjai-v2.2:' + url + ':data:owner';
const local = { gardens: [{ id: 'local' }], records: [] };
const remote = { revision: 2, last_op: 'remote', payload: { gardens: [{ id: 'remote' }], records: [] } };

async function boot(raw, { failBackup = false, fetchLogout, fetchWorkspace, role='owner' } = {}) {
  const storage = new Map([
    [cache, raw],
    ['suanjai-v2.2:' + url + ':session', JSON.stringify({
      user: { id: 'owner' }, access_token: 'mock', refresh_token: 'mock', expires_at: 9999999999
    })]
  ]);
  const elements = new Map();
  for(const id of ['gardenEditor','orderEditor','expenseForm','taskForm','record'])elements.set(id,{hidden:true});
  const workspaceRequests = [];
  const events = {};
  const doc = { querySelectorAll: () => [], addEventListener(name,fn) { events[name]=fn; }, hidden: false };
  const nav = { onLine: true, locks: { request: (_, __, callback) => {
    startup = callback({});
    return startup;
  } } };
  let requests = 0;
  let startup;
  let poll;
  const cloud = runInNewContext(cloudScript + '\nCloud', {
    window: { SUANJAI_CONFIG: { url, publishableKey: 'sb_publishable_TEST' }, addEventListener(name,fn) { events[name]=fn; } },
    document: doc,
    location: { hash: '', origin: 'https://app.test', pathname: '/', search: '' },
    history: { replaceState() {} },
    URL, URLSearchParams,
    navigator: nav,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem(key, value) {
        if (failBackup && key.endsWith(':conflict-backup')) throw Error('Quota');
        storage.set(key, value);
      },
      removeItem: key => storage.delete(key)
    },
    fetch: async (path,options) => {
      requests++;
      if (path.includes('/logout')) return fetchLogout();
      let rows = [];
      if (String(path).includes('/rest/v1/suanjai_workspaces')) {
        const request={path:String(path),...options};workspaceRequests.push(request);
        rows = fetchWorkspace ? await fetchWorkspace(request) : new URL(path).searchParams.get('select').includes('payload') ? [remote] : [{revision:remote.revision,last_op:remote.last_op}];
        if(rows && !Array.isArray(rows) && 'ok' in rows)return rows;
      }
      if (String(path).includes('/rest/v1/suanjai_workspace_memberships')) rows = [{workspace_owner_id:'owner',role}];
      return { ok: true, text: async () => JSON.stringify(rows) };
    },
    AbortController, clearTimeout, setTimeout, setInterval(fn) { poll=fn; }, TextEncoder,
    gardens: [], records: [], deliveries: [], expenses: [], tasks: [], storageOK: true,
    refreshGardens() {}, renderDashboard() {}, renderTaskAlert() {},
    renderHistory() {}, renderGardens() {}, renderCustomers() {}, renderFinance() {}, renderCalendar() {},
    uid: () => 'new-op', confirm: () => true, notify() {},
    validState: data => Array.isArray(data?.gardens),
    $: id => {
      if (!elements.has(id)) elements.set(id, { hidden: true });
      return elements.get(id);
    }
  });
  cloud.restore();
  await cloud.start();
  await new Promise(resolve => setTimeout(resolve, 10));
  return { cloud, storage, elements, workspaceRequests, events, nav, doc, poll:()=>poll(), get requests() { return requests; } };
}

test('startup and manual sync preserve unreadable pending cache', async () => {
  const state = await boot('{"dirty":true,');
  const requestsAfterStartup = state.requests;
  await state.elements.get('cloudSync').onclick();
  assert.equal(state.requests, requestsAfterStartup);
  assert.equal(state.storage.get(cache), '{"dirty":true,');
});

test('conflict resolution writes and verifies a complete local/cloud backup before accepting either side', () => {
  const source = readFileSync('public/index.html', 'utf8');
  const resolveBody = source.match(/async function resolve\(useLocal\)\{[\s\S]*?\n/)[0];
  assert.match(resolveBody, /localStorage\.setItem\(backupKey,JSON\.stringify\(backup\)\)/);
  assert.match(resolveBody, /const verified=JSON\.parse\(localStorage\.getItem\(backupKey\)\|\|'null'\)/);
  assert.ok(resolveBody.indexOf('localStorage.setItem(backupKey') < resolveBody.indexOf('acceptRemote(latest)'));
  assert.match(resolveBody, /ข้อมูลเดิมยังไม่ถูกแทนที่/);
});

test('conflict resolution fails closed when backup storage throws', () => {
  const source = readFileSync('public/index.html', 'utf8');
  const resolveBody = source.match(/async function resolve\(useLocal\)\{[\s\S]*?\n/)[0];
  assert.match(resolveBody, /catch\(e\)\{status\('แก้ไขข้อขัดแย้งไม่สำเร็จ/);
  assert.match(resolveBody, /localStorage\.setItem\(backupKey/);
  assert.match(resolveBody, /if\(!verified\|\|!validState/);
});

test('logout blocks mutation while awaiting server and unlocks after failure', async () => {
  let respond;
  const raw = JSON.stringify({ base: 2, op: 'remote', dirty: false, data: local });
  const state = await boot(raw, { fetchLogout: () => new Promise(resolve => { respond = resolve; }) });
  const logout = state.elements.get('cloudLogout').onclick();
  assert.equal(state.cloud.persistData(local), false);
  assert.equal(state.storage.get(cache), raw);
  await new Promise(resolve => setTimeout(resolve, 10));
  respond({ ok: false, status: 503, text: async () => '' });
  await logout;
  assert.equal(state.cloud.persistData(local), true);
  assert.equal(JSON.parse(state.storage.get(cache)).dirty, true);
});

const cached = (overrides={}) => JSON.stringify({base:2,op:'remote',dirty:false,data:local,...overrides});
const wantsPayload = request => new URL(request.path).searchParams.get('select')?.includes('payload');
const tick = () => new Promise(resolve=>setTimeout(resolve,10));

test('unchanged startup, manual sync, timer and visibility check only authenticated metadata',async()=>{
 const raw=cached();const state=await boot(raw,{role:'member'});
 await state.elements.get('cloudSync').onclick();state.poll();await tick();
 state.events.visibilitychange();await tick();
 assert.equal(state.workspaceRequests.length,4);
 for(const request of state.workspaceRequests){
  const query=new URL(request.path).searchParams;
  assert.equal(query.get('select'),'revision,last_op');assert.equal(query.get('owner_id'),'eq.owner');
  assert.equal(request.method,'GET');assert.equal(request.cache,'no-store');assert.equal(request.headers.Authorization,'Bearer mock');
 }
 assert.equal(state.storage.get(cache),raw);
 assert.equal(state.elements.get('cloudGate').hidden,true);
});

test('first load fetches a validated payload once, then unchanged polls omit it',async()=>{
 const state=await boot(null,{role:'viewer'});
 assert.equal(state.workspaceRequests.length,2);
 assert.equal(wantsPayload(state.workspaceRequests[0]),false);
 assert.equal(wantsPayload(state.workspaceRequests[1]),true);
 assert.equal(JSON.parse(state.storage.get(cache)).data.gardens[0].id,'remote');
 await state.elements.get('cloudSync').onclick();
 assert.equal(state.workspaceRequests.length,3);assert.equal(wantsPayload(state.workspaceRequests[2]),false);
});

test('changed revision loads the latest payload even if it changes again after metadata',async()=>{
 let revision=2;
 const state=await boot(cached(),{role:'member',fetchWorkspace:request=>{
  if(wantsPayload(request)){revision=4;return [{...remote,revision,last_op:'newest'}];}
  return [{revision,last_op:revision===4?'newest':'remote'}];
 }});
 revision=3;await state.elements.get('cloudSync').onclick();
 const stored=JSON.parse(state.storage.get(cache));
 assert.equal(stored.base,4);assert.equal(stored.op,'newest');assert.equal(stored.data.gardens[0].id,'remote');
 await state.elements.get('cloudSync').onclick();
 assert.equal(state.workspaceRequests.filter(wantsPayload).length,1);
});

test('open forms defer payload download and forms opened during download preserve local data',async()=>{
 let changed=false,onPayload;
 const raw=cached();const state=await boot(raw,{role:'member',fetchWorkspace:async request=>{
  if(wantsPayload(request)){onPayload?.();return [{...remote,revision:3}];}
  return [{revision:changed?3:2,last_op:'remote'}];
 }});
 changed=true;state.elements.get('orderEditor').hidden=false;
 await state.elements.get('cloudSync').onclick();
 assert.equal(state.workspaceRequests.filter(wantsPayload).length,0);assert.equal(state.storage.get(cache),raw);
 state.elements.get('orderEditor').hidden=true;onPayload=()=>{state.elements.get('gardenEditor').hidden=false;};
 await state.elements.get('cloudSync').onclick();
 assert.equal(state.storage.get(cache),raw);
 state.elements.get('gardenEditor').hidden=true;onPayload=null;
 await state.elements.get('cloudSync').onclick();assert.equal(JSON.parse(state.storage.get(cache)).base,3);
});

test('pending writes use metadata preflight and keep revision CAS without downloading payload',async()=>{
 const state=await boot(cached({dirty:true,op:'pending-op'}),{role:'member',fetchWorkspace:request=>{
  if(request.method==='PATCH')return [{...remote,revision:3,last_op:'pending-op',payload:local}];
  return [{revision:2,last_op:'remote'}];
 }});
 assert.equal(state.workspaceRequests.length,2);
 const [head,write]=state.workspaceRequests;assert.equal(wantsPayload(head),false);
 assert.equal(write.method,'PATCH');assert.equal(new URL(write.path).searchParams.get('revision'),'eq.2');
 const body=JSON.parse(write.body);assert.equal(body.revision,3);assert.equal(body.last_op,'pending-op');
 assert.equal(JSON.parse(state.storage.get(cache)).dirty,false);
});

test('already committed pending operation is acknowledged from metadata without retransmission',async()=>{
 const state=await boot(cached({dirty:true,op:'pending-op'}),{role:'member',fetchWorkspace:()=>[{revision:3,last_op:'pending-op'}]});
 assert.equal(state.workspaceRequests.length,1);
 const stored=JSON.parse(state.storage.get(cache));assert.equal(stored.base,3);assert.equal(stored.dirty,false);assert.equal(stored.data.gardens[0].id,'local');
});

test('concurrent change after metadata fetches complete conflict data and verified two-sided backup',async()=>{
 const raw=cached({dirty:true,op:'pending-op'});
 const state=await boot(raw,{role:'member',fetchWorkspace:request=>{
  if(request.method==='PATCH')return [];
  return wantsPayload(request)?[{...remote,revision:3,last_op:'other-device'}]:[{revision:2,last_op:'remote'}];
 }});
 assert.equal(state.workspaceRequests.length,3);assert.equal(wantsPayload(state.workspaceRequests[2]),true);
 assert.equal(state.storage.get(cache),raw);assert.equal(state.elements.get('cloudConflict').hidden,false);
 await state.elements.get('cloudUseRemote').onclick();
 const backup=JSON.parse(state.storage.get(cache+':conflict-backup'));
 assert.equal(backup.local.data.gardens[0].id,'local');assert.equal(backup.cloud.payload.gardens[0].id,'remote');
 assert.equal(JSON.parse(state.storage.get(cache)).base,3);assert.equal(state.elements.get('cloudConflict').hidden,true);
});

test('changed pending revision downloads full conflict and backup failure preserves both sides',async()=>{
 const raw=cached({dirty:true,op:'pending-op'});
 const state=await boot(raw,{role:'member',failBackup:true,fetchWorkspace:request=>wantsPayload(request)?[remote]:[{revision:3,last_op:'other'}]});
 assert.equal(state.workspaceRequests.length,2);assert.equal(wantsPayload(state.workspaceRequests[1]),true);
 await state.elements.get('cloudUseRemote').onclick();
 assert.equal(state.storage.get(cache),raw);assert.equal(state.elements.get('cloudConflict').hidden,false);
 assert.match(state.elements.get('cloudStatus').textContent,/ข้อมูลเดิมยังไม่ถูกแทนที่/);
});

test('malformed or denied metadata never downloads or replaces cached data and missing workspace locks writes',async()=>{
 const cases=[[],[null],[{revision:'2',last_op:'remote'}],[{revision:2,last_op:null}],[{revision:2,last_op:''}],[{revision:2,last_op:'remote'},{revision:2,last_op:'remote'}],{ok:false,status:403,text:async()=>'{"message":"denied"}'}];
 for(const rows of cases){
  const raw=cached({dirty:true});const state=await boot(raw,{role:'member',fetchWorkspace:()=>rows});
  assert.equal(state.workspaceRequests.length,1);assert.equal(state.storage.get(cache),raw);
  if(Array.isArray(rows)&&rows.length===0)assert.equal(state.cloud.canWrite(),false);
 }
});

test('network failure and invalid downloaded payload preserve cached data; offline polls make no requests',async()=>{
 let mode='same';const raw=cached();
 const state=await boot(raw,{role:'member',fetchWorkspace:request=>{
  if(mode==='network')throw Error('network unavailable');
  if(wantsPayload(request))return [{...remote,revision:3,payload:null}];
  return [{revision:mode==='bad-payload'?3:2,last_op:'remote'}];
 }});
 mode='network';await state.elements.get('cloudSync').onclick();assert.equal(state.storage.get(cache),raw);
 mode='bad-payload';await state.elements.get('cloudSync').onclick();assert.equal(state.storage.get(cache),raw);
 const count=state.workspaceRequests.length;state.nav.onLine=false;state.poll();await tick();assert.equal(state.workspaceRequests.length,count);
 mode='same';state.nav.onLine=true;state.events.online();await tick();assert.equal(state.workspaceRequests.length,count+1);
});

test('first-load payload failure keeps the account gate closed and never saves an incomplete snapshot',async()=>{
 const state=await boot(null,{role:'viewer',fetchWorkspace:request=>wantsPayload(request)?[{...remote,payload:null}]:[{revision:2,last_op:'remote'}]});
 assert.equal(state.storage.get(cache),null);assert.equal(state.cloud.canWrite(),false);
 assert.equal(state.elements.get('cloudGate').hidden,false);
});

test('own write discovered during a full reread is acknowledged without creating a false conflict',async()=>{
 for(const headRevision of [2,3]){
  const state=await boot(cached({dirty:true,op:'pending-op'}),{role:'member',fetchWorkspace:request=>{
   if(request.method==='PATCH')return [];
   return wantsPayload(request)?[{...remote,revision:3,last_op:'pending-op',payload:local}]:[{revision:headRevision,last_op:'other'}];
  }});
  const stored=JSON.parse(state.storage.get(cache));assert.equal(stored.dirty,false);assert.equal(stored.base,3);
  assert.notEqual(state.elements.get('cloudConflict')?.hidden,false);
  assert.equal(state.workspaceRequests.filter(wantsPayload).length,1);
 }
});
