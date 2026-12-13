/* Record-mode client. Legacy envelopes stay untouched until explicit activation. */
window.createRecordStore=function(d){
 const kinds=['records','deliveries','expenses'],clone=value=>JSON.parse(JSON.stringify(value));
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),key=(k,id)=>k+'|'+id;
 let state=null,conflict=null,loading=null,wanted=null,failed='',work=null,denied=false;
 async function exclusive(task){while(work)await work;let done;const token=new Promise(resolve=>{done=resolve;});work=token;try{return await task();}finally{if(work===token)work=null;done();}}
 const empty=()=>({version:6,gardens:[],records:[],deliveries:[],expenses:[],tasks:[]});
  const rpc=async(name,body={})=>{try{const result=await d.api('/rest/v1/rpc/suanjai_record_'+name,{method:'POST',body:{w:d.workspace(),...body}});if(name==='head')denied=false;return result;}catch(error){if(error.status===401||error.status===403)denied=true;throw error;}};
 function validate(next){
  if(!next||next.version!==1||next.workspace!==d.workspace()||!['legacy','rows'].includes(next.mode)||!d.valid(next.data)||!Array.isArray(next.queue))throw Error('ข้อมูลแยกรายการในเครื่องไม่สมบูรณ์');
  if(next.mode==='rows'){
   if(!['owner','admin','member','viewer'].includes(next.memberRole))throw Error('ข้อมูลสิทธิ์ในเครื่องไม่สมบูรณ์');
   if(!next.head||!Number.isSafeInteger(next.head.revision)||!Number.isSafeInteger(next.head.settingsRevision))throw Error('Revision ไม่ถูกต้อง');
   for(const k of kinds)if(!next.versions?.[k]||!Object.hasOwn(next.windows||{},k)||!(next.windows[k]===null||Array.isArray(next.windows[k]))||!Array.isArray(next.server?.[k]))throw Error('ขอบเขตข้อมูลในเครื่องไม่สมบูรณ์');
   for(const op of next.queue)if(typeof op.id!=='string'||!op.id||!Array.isArray(op.changes)||op.changes.some(c=>!c||!kinds.includes(c.kind)||typeof c.id!=='string'||!c.id||!Object.hasOwn(c,'data')||!Object.hasOwn(c,'before')||!(c.data===null||typeof c.data==='object'&&c.data.id===c.id)||!(c.before===null||typeof c.before==='object'&&c.before.id===c.id)||!(c.base===null||Number.isSafeInteger(c.base)&&c.base>0))||op.restore&&(!d.valid(op.restore)||!Number.isSafeInteger(op.headBase)))throw Error('งานรอซิงก์ไม่สมบูรณ์');
  }
  return next;
 }
 function save(next){validate(next);d.storage.setItem(d.key(),JSON.stringify(next));state=next;failed='';d.onState?.(envelope());}
 function envelope(){return state?{base:state.head?.revision||state.legacyRevision,op:state.queue[0]?.id||'row-cache',dirty:state.queue.length>0,data:state.data,memberRole:state.memberRole,windows:state.windows}:null;}
 function restore(){
  const old=d.legacyRaw?d.legacyRaw():d.storage.getItem(d.legacyKey());
  if(old!==null){let parsed;try{parsed=JSON.parse(old);}catch{throw Error('Pending Cache เดิมอ่านไม่ได้');}
   if(typeof parsed.dirty!=='boolean'||!d.valid(parsed.data)||!Number.isInteger(parsed.base)||typeof parsed.op!=='string')throw Error('Pending Cache เดิมไม่สมบูรณ์');
   if(parsed.dirty)throw Error('มีงานรอซิงก์จากรุ่นเดิม กรุณาซิงก์ด้วยรุ่นเดิมก่อนย้ายข้อมูล');
  }
  const raw=d.storage.getItem(d.key());
  if(raw!==null){state=validate(JSON.parse(raw));d.onState?.(envelope());return true;}
  return false;
 }
 function covers(have,need){return have&&(!have[0]||(need[0]&&have[0]<=need[0]))&&(!have[1]||(need[1]&&have[1]>=need[1]));}
 function matches(spec){return state?.mode==='rows'&&Object.entries(spec).every(([k,range])=>covers(state.windows[k],range));}
 async function fetchView(spec){
  for(let attempt=0;attempt<3;attempt++){
   const head=await rpc('head');if(head?.mode!=='rows'||!Number.isSafeInteger(head.revision)||!Number.isSafeInteger(head.settingsRevision))throw Error('ยังไม่ได้เปิดการจัดเก็บแยกรายการ');
   const settings=await rpc('settings');if(!settings||settings.revision!==head.settingsRevision)continue;
   const data={...empty(),...settings.data},server={},versions={},windows={};
   for(const k of kinds){
    const initial=d.initialSpec?d.initialSpec():Object.fromEntries(kinds.map(kind=>[kind,d.initialRange()]));
    const range=Object.hasOwn(spec,k)?spec[k]:state?state.windows[k]:initial[k]||null;
    if(range===null){data[k]=[];server[k]=[];versions[k]={};windows[k]=null;continue;}
    if(!Array.isArray(range)||range.length!==2||range.some(s=>typeof s!=='string'||(s&&!/^\d{4}-\d{2}-\d{2}$/.test(s)))||(range[0]&&range[1]&&range[0]>range[1]))throw Error('กรุณาตรวจสอบช่วงวันที่');
    if(state?.fetchedRevision===head.revision&&covers(state.windows[k],range)){
     data[k]=clone(state.server[k]);server[k]=clone(state.server[k]);versions[k]=clone(state.versions[k]);windows[k]=clone(state.windows[k]);continue;
    }
    const rows=[],seen=new Set();let cursor={after_date:'',after_id:''};versions[k]=Object.create(null);
    for(;;){
     const page=await rpc('page',{k,s:range[0],e:range[1],...cursor,page_size:200});
     if(!Array.isArray(page)||page.length>200)throw Error('รายการจาก Cloud ไม่ถูกต้อง');
     for(const row of page){
      if(!row||typeof row.id!=='string'||typeof row.date!=='string'||!Number.isSafeInteger(row.revision)||row.revision<1||!row.data||row.data.id!==row.id||row.data.date!==row.date||seen.has(row.id)||range[0]&&row.date<range[0]||range[1]&&row.date>range[1]||cursor.after_date&&(row.date<cursor.after_date||row.date===cursor.after_date&&row.id===cursor.after_id))throw Error('ลำดับหรือขอบเขตรายการไม่ถูกต้อง');
      seen.add(row.id);rows.push(row.data);versions[k][row.id]=row.revision;
      cursor={after_date:row.date,after_id:row.id};
     }
     if(page.length<200)break;
    }
    data[k]=rows;server[k]=clone(rows);windows[k]=range;
   }
   const inventory=canonicalInventory(await rpc('stock')),usage=await rpc('usage'),end=await rpc('head');
   if(end.revision!==head.revision||end.settingsRevision!==head.settingsRevision)continue;
   return validate({version:1,workspace:d.workspace(),mode:'rows',head,fetchedRevision:head.revision,data,server,versions,windows,inventory,usage,memberRole:head.role||d.role?.()||'viewer',queue:[]});
  }
  throw Error('ข้อมูลเปลี่ยนระหว่างโหลด กรุณาลองใหม่');
 }
 function inventoryDelta(stock,changes){
  const add=(kind,row,sign)=>{
   if(!row)return;let lines=[];
   if(kind==='records'&&row.type==='harvest')lines=row.detail.items.map(i=>({...i,gardenId:row.gardenId,plot:row.plot||'',plotId:row.plotId}));
   if(kind==='deliveries'){lines=d.lines(row);sign=-sign;}
   for(const line of lines){const source=d.stockKey(line,state.data.gardens);stock[source]=(stock[source]||0)+sign*Math.round(line.weight*1000);}
  };
  for(const c of changes){add(c.kind,c.before,-1);add(c.kind,c.data,1);}
  return stock;
 }
 function canonicalInventory(value){const result={};for(const [k,v] of Object.entries(value||{})){const parsed=JSON.parse(k);if(!Array.isArray(parsed)||parsed.length!==3||!Number.isSafeInteger(Number(v)))throw Error('ยอดสต็อกไม่ถูกต้อง');result[JSON.stringify(parsed)]=Number(v);}return result;}
 function usageDelta(usage,changes){
  const day=d.today(),add=(kind,row,sign)=>{
   if(!row)return;const ids=kind==='deliveries'?[...new Set(d.lines(row).map(i=>i.gardenId))]:[row.gardenId];
   for(const id of ids){let u=Object.hasOwn(usage,id)?usage[id]:null;if(!u){u={activityCount:0,cost:0,orderCount:0,todayCount:0,monthCount:0,latestHarvest:null};Object.defineProperty(usage,id,{value:u,enumerable:true,writable:true,configurable:true});}
    if(kind==='records'){u.activityCount+=sign;if(row.date===day)u.todayCount+=sign;if(row.date.slice(0,7)===day.slice(0,7))u.monthCount+=sign;
     if(row.type==='harvest'&&row.date<=day){if(sign<0&&u.latestHarvest?.id===row.id){u.latestHarvest=null;u.harvestPending=true;}if(sign>0&&(!u.latestHarvest||row.date>=u.latestHarvest.date)){u.latestHarvest=row;u.harvestPending=false;}}
    }else if(kind==='expenses')u.cost+=sign*row.amount;else if(kind==='deliveries')u.orderCount+=sign;
   }
  };
  for(const c of changes){add(c.kind,c.before,-1);add(c.kind,c.data,1);}return usage;
 }
 function inventory(excludeId){
  if(state?.mode!=='rows')return null;
  let stock=canonicalInventory(state.inventory);for(const op of state.queue){if(op.restore)stock=inventoryDelta({},snapshotChanges(op.restore));else inventoryDelta(stock,op.changes);}
  const order=state.data.deliveries.find(row=>row.id===excludeId);if(order)for(const line of d.lines(order)){const k=d.stockKey(line,state.data.gardens);stock[k]=(stock[k]||0)+Math.round(line.weight*1000);}
  return new Map(Object.entries(stock));
 }
 function persist(data){
  if(state?.mode==='legacy')throw Error('ให้เจ้าของเปิดจัดการข้อมูลและย้ายรูปแบบข้อมูลก่อนเริ่มบันทึก');
  if(state?.mode!=='rows'||state.memberRole==='viewer'||loading||work||conflict||denied)throw Error('รอโหลดข้อมูล ตรวจสอบสิทธิ์ หรือแก้ไขข้อขัดแย้งก่อนบันทึก');
  if(!d.valid(data))throw Error('ข้อมูลไม่ผ่านการตรวจสอบ');
  const next=clone(state),changes=[];
  for(const k of kinds){
   const before=new Map(state.data[k].map(row=>[row.id,row])),after=new Map(data[k].map(row=>[row.id,row]));
   for(const id of new Set([...before.keys(),...after.keys()]))if(!same(before.get(id),after.get(id)))changes.push({kind:k,id,base:Object.hasOwn(state.versions[k],id)?state.versions[k][id]:null,before:before.get(id)||null,data:after.get(id)||null});
  }
  const settings={version:6,gardens:data.gardens,tasks:data.tasks},oldSettings={version:6,gardens:state.data.gardens,tasks:state.data.tasks};
  if(!changes.length&&same(settings,oldSettings))return true;
  next.queue.push({id:d.uid(),changes,settings:same(settings,oldSettings)?null:settings,settingsBase:state.head.settingsRevision});next.data=clone(data);save(next);d.schedule?.();return true;
 }
 function snapshotChanges(snapshot){return kinds.flatMap(kind=>snapshot[kind].map(data=>({kind,id:data.id,data,before:null})));}
 function restoreSnapshot(snapshot){
  if(state?.mode!=='rows'||!d.valid(snapshot)||state.memberRole==='viewer'||state.queue.length||work||loading||conflict||denied)throw Error('ซิงก์งานเดิมและตรวจสอบสิทธิ์ก่อนนำเข้าข้อมูลทั้งหมด');
  const next=clone(state);next.data=clone(snapshot);next.windows=Object.fromEntries(kinds.map(k=>[k,['','']]));next.queue.push({id:d.uid(),restore:clone(snapshot),headBase:state.head.revision,changes:[]});save(next);d.schedule?.();return true;
 }
 async function flush(){
  while(state?.queue.length){
   const operation=clone(state.queue[0]);
   let result;
   try{result=operation.restore?await rpc('restore',{operation:operation.id,expected_revision:operation.headBase,snapshot:operation.restore}):await rpc('apply',{operation:operation.id,changes:operation.changes,new_settings:operation.settings,expected_settings:operation.settings?operation.settingsBase:null});}
   catch(error){if(error.status===400&&/Insufficient .*stock|Garden still in use/.test(error.message)){conflict={result:{rows:[],rejected:error.message},remote:await fetchView(state.windows)};d.onConflict?.({revision:conflict.remote.head.revision,last_op:'row-conflict',payload:conflict.remote.data,reason:/Garden/.test(error.message)?'สวนยังมีรายการอ้างอิงอยู่ กรุณารับข้อมูล Cloud ก่อนตรวจสอบอีกครั้ง':'ผลผลิตคงเหลือไม่เพียงพอ กรุณารับข้อมูล Cloud แล้วปรับออร์เดอร์ใหม่ ระบบยังเก็บงานในเครื่องไว้'});return false;}throw error;}
   if(result?.conflict){conflict={result,remote:await fetchView(state.windows)};d.onConflict?.({revision:conflict.remote.head.revision,last_op:'row-conflict',payload:conflict.remote.data});return false;}
   const acknowledged=operation.restore?snapshotChanges(operation.restore):operation.changes;
   if(!result||!Number.isSafeInteger(result.revision)||!Number.isSafeInteger(result.settingsRevision)||!Array.isArray(result.rows)||result.rows.length!==acknowledged.length||result.rows.some((row,i)=>row.kind!==acknowledged[i].kind||row.id!==acknowledged[i].id||row.revision!==result.revision))throw Error('Cloud ยังไม่ยืนยันการบันทึก กรุณาลองซิงก์อีกครั้ง');
   const next=clone(state);next.queue.shift();
   next.inventory=inventoryDelta(operation.restore?{}:canonicalInventory(next.inventory),acknowledged);
   next.usage=usageDelta(operation.restore?{}:next.usage||{},acknowledged);
   if(operation.restore)for(const k of kinds){next.server[k]=[];next.versions[k]={};}
   for(const c of acknowledged){Object.defineProperty(next.versions[c.kind],c.id,{value:result.revision,enumerable:true,writable:true,configurable:true});next.server[c.kind]=next.server[c.kind].filter(row=>row.id!==c.id);if(c.data)next.server[c.kind].push(c.data);
    for(const pending of next.queue)for(const change of pending.changes)if(key(change.kind,change.id)===key(c.kind,c.id))change.base=result.revision;
   }
   if(operation.settings||operation.restore)for(const pending of next.queue)if(pending.settings)pending.settingsBase=result.settingsRevision;
   for(const pending of next.queue)if(pending.restore)pending.headBase=result.revision;
   next.head={mode:'rows',revision:result.revision,settingsRevision:result.settingsRevision};save(next);
  }
  return true;
 }
 async function sync(){
  const head=await rpc('head');
  if(head?.mode==='legacy'){
   if(state?.mode==='rows')throw Error('โหมดฐานข้อมูลเปลี่ยน กรุณาติดต่อผู้ดูแล');
   const old=await d.readLegacy();save({version:1,workspace:d.workspace(),mode:'legacy',legacyRevision:old.revision,data:old.payload,queue:[]});return;
  }
  if(head?.mode!=='rows')throw Error('โหมดข้อมูลไม่ถูกต้อง');
  if(state?.mode==='legacy')state=null;
  if(!state){save(await fetchView({}));return;}
  if(head.role&&head.role!==state.memberRole){const next=clone(state);next.memberRole=head.role;save(next);}
  if(state.queue.length){if(!await flush())return;save(await fetchView(state.windows));return;}
  if(head.revision===state.head.revision)return;
  if(d.formsOpen())return;
  save(await fetchView(state.windows));
 }
 async function load(spec){
  if(loading)throw Error('กำลังโหลดข้อมูล กรุณารอสักครู่');
  if(conflict)throw Error('กรุณาแก้ไขข้อขัดแย้งก่อนเปลี่ยนช่วงวันที่');
  if(!await flush())return false;
  save(await fetchView({...state?.windows,...spec}));return true;
 }
 function ensure(spec,render){
  if(state?.mode==='legacy')return true;
  if(matches(spec)&&!loading)return true;
  wanted={spec,render};
  if(!loading&&!failed){
   loading=exclusive(()=>load(spec)).then(ok=>{if(ok)failed='';}).catch(error=>{failed=error.message;d.onStatus?.(failed);}).finally(()=>{
    loading=null;const next=wanted;wanted=null;
    if(next&&!failed){if(matches(next.spec))next.render();else ensure(next.spec,next.render);}
   });
  }
  return false;
 }
 async function all(){
  if(state?.mode==='legacy')return;
  if(conflict)throw Error('แก้ไขข้อขัดแย้งก่อนสำรองหรือนำเข้าข้อมูล');
  await load(Object.fromEntries(kinds.map(k=>[k,['','']])));
 }
 async function activate(){
  if(state?.mode!=='legacy'||!d.canActivate())throw Error('เฉพาะเจ้าของ Workspace ที่ย้ายข้อมูลได้');
  const oldRaw=d.legacyRaw?d.legacyRaw():d.storage.getItem(d.legacyKey());if(oldRaw&&JSON.parse(oldRaw).dirty)throw Error('มีงานรอซิงก์จากรุ่นเดิม');
  const current=await d.readLegacy();if(!d.valid(current.payload))throw Error('ข้อมูลเดิมไม่สมบูรณ์');
  const backup={version:6,...current.payload,revision:current.revision};const backupKey=d.key()+':migration-backup';
  d.storage.setItem(backupKey,JSON.stringify(backup));const verified=JSON.parse(d.storage.getItem(backupKey)||'null');
  if(!d.valid(verified)||!same(backup,verified))throw Error('ตรวจสอบสำรองก่อนย้ายไม่สำเร็จ');
  await rpc('activate',{expected_revision:current.revision});
  // Keep the old cache and verified migration backup intact.
  state=null;save(await fetchView({}));d.onLoaded?.();
 }
 async function resolve(useLocal){
  if(!conflict)return;
  const remote=await fetchView(state.windows),backup={local:clone(state),cloud:remote,conflicts:conflict.result};
  const backupKey=d.key()+':conflict-backup';d.storage.setItem(backupKey,JSON.stringify(backup));
  const verified=JSON.parse(d.storage.getItem(backupKey)||'null');
  if(!verified||!same(verified,backup)||!d.valid(verified.local.data)||!d.valid(verified.cloud.data))throw Error('ตรวจสอบสำรองทั้งสองฝั่งไม่สำเร็จ ข้อมูลเดิมยังไม่ถูกแทนที่');
  if(useLocal){
   const next=clone(state);next.queue[0].id=d.uid();
   if(next.queue[0].restore)next.queue[0].headBase=remote.head.revision;
   for(const c of next.queue[0].changes){const actual=conflict.result.rows?.find(r=>r.kind===c.kind&&r.id===c.id);if(actual)c.base=actual.revision??null;}
   if(next.queue[0].settings)next.queue[0].settingsBase=remote.head.settingsRevision;save(next);
  }else save(remote);
  conflict=null;d.onResolved?.();d.onLoaded?.();if(useLocal)d.schedule?.();
 }
 function usage(){let value=clone(state.usage||{});for(const op of state.queue){if(op.restore)value=usageDelta({},snapshotChanges(op.restore));else usageDelta(value,op.changes);}return value;}
 function gardenStats(id){return state?.mode==='rows'?usage()[id]||{activityCount:0,cost:0,orderCount:0}:null;}
 function summary(garden){if(state?.mode!=='rows')return null;const rows=Object.entries(usage()).filter(([id])=>!garden||garden===id).map(([,v])=>v);return {today:rows.reduce((s,r)=>s+r.todayCount,0),month:rows.reduce((s,r)=>s+r.monthCount,0),harvestPending:rows.some(r=>r.harvestPending),harvest:rows.map(r=>r.latestHarvest).filter(Boolean).sort((a,b)=>b.date.localeCompare(a.date))[0]||null};}
 async function exportAll(){if(state?.mode==='legacy')return clone(state.data);if(conflict||!await flush())throw Error('แก้ไขข้อขัดแย้งก่อนสำรอง');return (await fetchView(Object.fromEntries(kinds.map(k=>[k,['','']])))).data;}
 function recovery(){if(!state)throw Error('ยังไม่มีข้อมูลในเครื่อง');return {recordRecoveryVersion:1,state:clone(state)};}
 function conflictRecovery(){if(!conflict)throw Error('ไม่มีข้อขัดแย้ง');return {...recovery(),remote:clone(conflict.remote),conflicts:clone(conflict.result)};}
 function restoreRecovery(backup){if(state?.mode!=='rows'||state.memberRole==='viewer'||denied||work||loading||state.queue.length||backup?.recordRecoveryVersion!==1)throw Error('ซิงก์หรือสำรองงานในเครื่องและตรวจสอบสิทธิ์ก่อนกู้คืน');const next=validate(clone(backup.state));if(next.mode!=='rows')throw Error('ไฟล์กู้คืนไม่ถูกต้อง');next.memberRole=state.memberRole;save(next);conflict=null;d.onResolved?.();d.schedule?.();}
 return {restore,persist,restoreSnapshot,sync:()=>exclusive(sync),ensure,covers:matches,all:()=>exclusive(all),exportAll:()=>exclusive(exportAll),recovery,conflictRecovery,restoreRecovery,activate:()=>exclusive(activate),resolve:useLocal=>exclusive(()=>resolve(useLocal)),envelope,inventory,gardenStats,summary,mode:()=>state?.mode,canWrite:()=>state?.mode==='rows'&&state.memberRole!=='viewer'&&!loading&&!work&&!conflict&&!denied,loading:()=>!!loading,retry:()=>{failed='';},clear:()=>{d.storage.removeItem(d.key());state=null;}};
};
