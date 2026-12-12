import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync('public/profile-photo.js','utf8');
const context={window:{},fetch,URL,AbortController,setTimeout,clearTimeout,TypeError};
runInNewContext(source,context);
const P=context.window.ProfilePhoto;
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const photo=()=>new Blob(['test jpeg bytes'],{type:'image/jpeg'});
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};

test('profile input validates type and size and center-crops wide/tall photos',()=>{
 for(const type of ['image/jpeg','image/png','image/webp'])assert.ok(P.validInput({type,size:100}));
 for(const file of [{type:'image/svg+xml',size:10},{type:'text/html',size:10},{type:'image/png',size:0},{type:'image/png',size:10000001}])assert.equal(P.validInput(file),false);
 assert.deepEqual(JSON.parse(JSON.stringify(P.crop(800,400))),{x:200,y:0,size:400});
 assert.deepEqual(JSON.parse(JSON.stringify(P.crop(400,800))),{x:0,y:200,size:400});
 assert.equal(P.validPhoto(new Blob(['x'],{type:'image/png'})),false);
 assert.equal(P.validPhoto(new Blob([new Uint8Array(60001)],{type:'image/jpeg'})),false);
});
test('photo preparation strips original bytes, outputs 256px JPEG and always releases bitmap',async()=>{
 let closed=false,drawn,attempt=0;
 const canvas={getContext:()=>({fillRect(){},drawImage(...args){drawn=args;}}),toBlob(callback,type){attempt++;callback(new Blob([new Uint8Array(attempt===1?60001:100)],{type}));}};
 const env={createImageBitmap:async()=>({width:800,height:400,close(){closed=true;}}),document:{createElement:()=>canvas}};
 const result=await P.prepare({type:'image/png',size:100},env);
 assert.equal(result.type,'image/jpeg');assert.equal(result.size,100);assert.equal(canvas.width,256);assert.equal(canvas.height,256);
 assert.deepEqual(drawn.slice(1),[200,0,400,400,0,0,256,256]);assert.ok(closed);assert.equal(attempt,2);
});
test('storage upload/download/delete are authenticated, scoped to self, binary and never shell-cached',async()=>{
 const calls=[],blob=photo();
 const store=P.createStore({url:'https://test.supabase.co',key:'sb_publishable_TEST',identity:async()=>({id:A,token:'test-token'}),currentUserId:()=>A,
  fetchImpl:async(url,options)=>{calls.push({url,...options});return {ok:true,status:200,blob:async()=>blob};}});
 assert.equal(await store.load(A),blob);await store.save(A,blob);await store.remove(A);
 for(const call of calls){assert.equal(call.cache,'no-store');assert.equal(call.headers.Authorization,'Bearer test-token');assert.ok(call.url.includes('/suanjai-profile-photos'));}
 assert.match(calls[0].url,new RegExp('/object/authenticated/suanjai-profile-photos/'+A+'/avatar.jpg$'));
 assert.equal(calls[1].body,blob);assert.equal(calls[1].headers['x-upsert'],'true');assert.equal(calls[1].headers['Content-Type'],'image/jpeg');
 assert.deepEqual(JSON.parse(calls[2].body),{prefixes:[A+'/avatar.jpg']});
 await assert.rejects(store.load(B),/บัญชีเปลี่ยน/);assert.equal(calls.length,3);
 await assert.rejects(store.save(A,new Blob(['bad'],{type:'image/svg+xml'})),/รูปโปรไฟล์ไม่ถูกต้อง/);
});
test('storage retries expired tokens once and distinguishes missing photo from setup/permission failure',async()=>{
 const attempts=[];let count=0;
 const make=fetchImpl=>P.createStore({url:'https://test.supabase.co',key:'sb_publishable_TEST',identity:async force=>{attempts.push(force);return {id:A,token:'test'};},currentUserId:()=>A,fetchImpl});
 const store=make(async()=>++count===1?{ok:false,status:401}:{ok:true,status:200,blob:async()=>photo()});
 assert.ok(await store.load(A));assert.deepEqual(attempts,[false,true]);
 assert.equal(await make(async()=>({ok:false,status:400,json:async()=>({message:'Object not found'})})).load(A),null);
 await assert.rejects(make(async()=>({ok:false,status:404,json:async()=>({message:'Bucket not found'})})).load(A),/ติดต่อผู้ดูแล/);
 await assert.rejects(make(async()=>({ok:false,status:403,json:async()=>({message:'Forbidden'})})).save(A,photo()),/ไม่มีสิทธิ์/);
});

function editorFixture(){
 const elements=new Map(),headers=[],revoked=[],calls=[];
 const node=id=>{
  if(!elements.has(id))elements.set(id,{id,value:'',disabled:false,hidden:false,open:false,files:[],events:{},attributes:{},
   setAttribute(key,value){this.attributes[key]=value;},removeAttribute(key){delete this[key];},addEventListener(name,fn){this.events[name]=fn;},
   querySelector(){return {focus(){}};},focus(){},showModal(){this.open=true;},close(){const wasOpen=this.open;this.open=false;if(wasOpen)this.events.close?.();}});
  return elements.get(id);
 };
 let user={id:A,email:'example@example.test',user_metadata:{full_name:'ทดสอบ'}},loadValue=null,saveError=false,prepare=async()=>photo();
 const store={load:async()=>loadValue,save:async(...args)=>{calls.push(args);if(saveError)throw Error('บันทึกไม่สำเร็จ');},remove:async(...args)=>calls.push(args)};
 const ctx={window:{ProfilePhoto:P},document:{getElementById:node},URL,AbortController};runInNewContext(source,ctx);
 let sequence=0;
 const editor=ctx.window.createProfilePhotoEditor({store,getUser:()=>user,onPhoto:(id,url)=>headers.push({id,url}),prepare:file=>prepare(file),
  urls:{createObjectURL:()=> 'blob:test-'+ ++sequence,revokeObjectURL:url=>revoked.push(url)}});
 return {editor,node,calls,headers,revoked,setUser:value=>user=value,setLoad:value=>loadValue=value,setSaveError:value=>saveError=value,setPrepare:fn=>prepare=fn,user:()=>user};
}
test('selecting previews locally; only save changes header; failed saves preserve original photo',async()=>{
 const f=editorFixture();f.editor.setAccount(f.user());await settle();f.node('profileHead').onclick();
 f.node('profilePhotoInput').files=[{type:'image/png',size:100}];await f.node('profilePhotoInput').onchange({target:f.node('profilePhotoInput')});
 assert.ok(f.node('profilePhotoPreview').src.startsWith('blob:'));assert.equal(f.calls.length,0);
 f.setSaveError(true);await f.node('profilePhotoForm').onsubmit({preventDefault(){}});assert.equal(f.headers.at(-1).url,'');assert.match(f.node('profilePhotoStatus').textContent,/ไม่สำเร็จ/);
 f.setSaveError(false);await f.node('profilePhotoForm').onsubmit({preventDefault(){}});assert.equal(f.calls.length,2);assert.ok(f.headers.at(-1).url.startsWith('blob:'));assert.equal(f.node('profilePhotoSave').disabled,true);
});
test('cancel ignores late image processing; deletion is staged until save; clear releases URLs',async()=>{
 const f=editorFixture();f.setLoad(photo());f.editor.setAccount(f.user());await settle();f.node('profileHead').onclick();
 f.node('profilePhotoRemove').onclick();assert.equal(f.calls.length,0);f.node('profilePhotoCancel').onclick();
 f.node('profileHead').onclick();assert.equal(f.node('profilePhotoPreview').hidden,false);assert.equal(f.node('profilePhotoSave').disabled,true);
 let finish;f.setPrepare(()=>new Promise(resolve=>finish=resolve));f.node('profilePhotoInput').files=[{}];
 const pending=f.node('profilePhotoInput').onchange({target:f.node('profilePhotoInput')});f.node('profilePhotoCancel').onclick();finish(photo());await pending;
 assert.equal(f.calls.length,0);f.node('profileHead').onclick();f.node('profilePhotoRemove').onclick();await f.node('profilePhotoForm').onsubmit({preventDefault(){}});
 assert.equal(f.calls.length,1);assert.equal(f.headers.at(-1).url,'');f.editor.clear();assert.ok(f.revoked.length>=2);
});
test('account switch discards late save results instead of showing another user photo',async()=>{
 const f=editorFixture();f.editor.setAccount(f.user());await settle();f.node('profileHead').onclick();
 f.node('profilePhotoInput').files=[{}];await f.node('profilePhotoInput').onchange({target:f.node('profilePhotoInput')});
 const before=f.headers.length;f.setUser({id:B,email:'other@example.test'});
 await f.node('profilePhotoForm').onsubmit({preventDefault(){}});assert.equal(f.headers.length,before);
 f.editor.setAccount(f.user());await settle();assert.equal(f.headers.at(-1).id,B);assert.equal(f.headers.at(-1).url,'');
});
test('SQL fences private photos by auth uid and active membership without changing workspace/Auth roles',()=>{
 const sql=readFileSync('supabase/migrations/005_private_profile_photos.sql','utf8');
 assert.match(sql,/false,60000,array\['image\/jpeg'\]/);
 assert.match(sql,/p_name = auth.uid\(\)::text \|\| '\/avatar.jpg'/);
 assert.match(sql,/public.suanjai_account_active\(\)/);assert.match(sql,/m.user_id=auth.uid\(\)/);
 assert.match(sql,/as restrictive for all to authenticated/i);assert.match(sql,/as restrictive for all to anon/i);
 assert.doesNotMatch(sql,/user_metadata|raw_user_meta_data|service_role|update auth\.users|update public\.suanjai_workspaces/i);
 const html=readFileSync('public/index.html','utf8');
 assert.match(html,/profileIdentity\(force=false\)/);assert.match(html,/profileHead'\)\.hidden=false/);
 assert.doesNotMatch(source,/localStorage|sessionStorage|service_role/);
});
