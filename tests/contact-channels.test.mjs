import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const window={};runInNewContext(readFileSync('public/contact-channels.js','utf8'),{window});
const model=window.ContactChannelModel;
test('contact channels include LINE and stable legacy values',()=>{
 assert.equal(model.value('LINE'),'line');assert.equal(model.value('Facebook'),'facebook');
 assert.equal(model.value('เว็บไซต์'),'custom:เว็บไซต์');
 assert.deepEqual([...model.parse('LINE\n เว็บไซต์ ')],['LINE','เว็บไซต์']);
 for(const text of ['', 'LINE\nLINE','x'.repeat(61),Array.from({length:31},(_,i)=>'ช่อง '+i).join('\n')])assert.throws(()=>model.parse(text));
});
test('LINE and retired custom order contacts survive snapshot validation',()=>{
 const context={window:{}};runInNewContext(readFileSync('public/order-model-v2.js','utf8'),context);
 for(const contactChannel of ['line','facebook','custom:เว็บไซต์'])assert.equal(context.window.OrderModel.validExtras({contactChannel}),true);
 for(const contactChannel of ['invalid','custom:',null,'custom:'+'x'.repeat(61)])assert.equal(context.window.OrderModel.validExtras({contactChannel}),false);
});
test('settings access is restricted on the server and updates check revision',()=>{
 const sql=readFileSync('supabase/migrations/009_order_contact_channels.sql','utf8');
 assert.match(sql,/enable row level security/);assert.match(sql,/suanjai_account_active\(\) and exists\(select 1 from public.suanjai_platform_admins/g);
 assert.match(sql,/grant update\(names,revision\)/);assert.match(sql,/new.revision<>old.revision\+1/);
 const js=readFileSync('public/contact-channels.js','utf8');assert.match(js,/revision=eq\./);assert.match(js,/if\(selected&&!choices.some/);
});
function ui(admin=true){
 const nodes=new Map();const document={getElementById(id){if(!nodes.has(id))nodes.set(id,{value:'',hidden:true,textContent:'',replaceChildren(...options){this.options=options;}});return nodes.get(id);}};
 const context={window:{},document,Option:function(text,value){this.text=text;this.value=value;}};
 runInNewContext(readFileSync('public/contact-channels.js','utf8'),context);
 const calls=[];let response=[{names:['LINE','เว็บไซต์'],revision:2}];
 const controller=context.window.createContactChannels({configured:true,admin:()=>admin,notify:()=>{},api:async(path,options)=>{calls.push([path,options]);return response;}});
 return {controller,nodes,calls,setResponse:value=>{response=value;}};
}
test('settings preserve retired selections and reject stale writes without losing draft',async()=>{
 const u=ui();u.controller.render('facebook');await u.controller.load();
 assert.equal(u.nodes.get('orderContactChannel').value,'facebook');
 assert.ok(u.nodes.get('orderContactChannel').options.some(x=>x.value==='facebook'));
 u.nodes.get('contactSettingsNames').value='LINE\nโทรศัพท์';u.nodes.get('contactSettingsNames').oninput();u.setResponse([]);
 await u.nodes.get('contactSettingsForm').onsubmit({preventDefault(){}});
 assert.match(u.calls.at(-1)[0],/revision=eq.2/);assert.match(u.nodes.get('contactSettingsStatus').textContent,/เปลี่ยนไป/);
 assert.equal(u.nodes.get('contactSettingsNames').value,'LINE\nโทรศัพท์');
});
test('ordinary users cannot submit settings',async()=>{
 const u=ui(false);await u.controller.load();assert.equal(u.nodes.get('contactSettingsPanel').hidden,true);
 await u.nodes.get('contactSettingsForm').onsubmit({preventDefault(){}});
 assert.equal(u.calls.length,1);
});
test('service worker installs updated assets, removes older shell and launches cached shell offline',async()=>{
 const handlers={},deleted=[],assets=[];
 const caches={open:async()=>({addAll:async items=>assets.push(...items)}),keys:async()=>['suanjai-v2.2.4-record-storage-r1','suanjai-v2.2.4-other-activity-r1'],delete:async key=>deleted.push(key),match:async key=>'cached:'+key};
 const self={location:{origin:'http://localhost'},addEventListener:(name,handler)=>{handlers[name]=handler;},skipWaiting:async()=>{},clients:{claim:async()=>{}}};
 runInNewContext(readFileSync('public/sw.js','utf8'),{self,caches,URL,fetch:async()=>{throw Error('offline');}});
 let pending;handlers.install({waitUntil:p=>{pending=p;}});await pending;assert.ok(assets.includes('./contact-channels.js'));
 handlers.activate({waitUntil:p=>{pending=p;}});await pending;assert.deepEqual(deleted,['suanjai-v2.2.4-record-storage-r1']);
 handlers.fetch({request:{method:'GET',url:'http://localhost/',mode:'navigate'},respondWith:p=>{pending=p;}});assert.equal(await pending,'cached:./index.html');
 let intercepted=false;handlers.fetch({request:{method:'GET',url:'https://test.supabase.co/rest/v1/suanjai_contact_channels'},respondWith:()=>{intercepted=true;}});assert.equal(intercepted,false);
});

test('contact configuration grants workspace Owner/Admin and Super Admin with an active session',()=>{
 const html=readFileSync('public/index.html','utf8');
 const expression=html.match(/contactAdmin:\(\)=>(Boolean\(session&&workspaceOwnerId[^\n]*?\)\)),restore/)[1];
 for(const memberRole of ['owner','admin','member','viewer'])for(const isPlatformAdmin of [true,false]){
  const context={session:{},workspaceOwnerId:'workspace',reauth:false,memberRole,isPlatformAdmin};
  assert.equal(runInNewContext(expression,context),isPlatformAdmin||['owner','admin'].includes(memberRole));
  for(const deny of [{session:null},{workspaceOwnerId:null},{reauth:true}])assert.equal(runInNewContext(expression,{...context,...deny}),false);
 }
});
test('Owner/Admin database policy checks own membership on both old and new rows and keeps suspension guard',()=>{
 const sql=readFileSync('supabase/migrations/20261224074417_contact_owner_admin.sql','utf8');
 assert.match(sql,/for update to authenticated/);assert.match(sql,/with check/);
 assert.equal((sql.match(/suanjai_account_active\(\)/g)||[]).length,2);
 assert.equal((sql.match(/suanjai_platform_admins where user_id=\(select auth.uid\(\)\)/g)||[]).length,2);
 assert.equal((sql.match(/suanjai_workspace_memberships where user_id=\(select auth.uid\(\)\) and role in \('owner','admin'\)/g)||[]).length,2);
 assert.doesNotMatch(sql,/security definer|grant .*service_role|role in \('owner','admin','member'/);
});
