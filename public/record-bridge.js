window.createRecordBridge=function(d){
 const $=id=>document.getElementById(id),range=()=>FinanceModel.bounds('month',d.today());
 let store,restoredOffline=false;
 function cachedRanges(env){
  const windows=env?.windows;if(!windows)return;
  const records=windows.records,orders=windows.deliveries,expenses=windows.expenses;
  if(records){if(records[0])$('dashMonth').value=records[0].slice(0,7);[$('activityStart').value,$('activityEnd').value]=records;$('periodMonth').click();}
  if(orders){$('customerPeriod').value=orders[0]||orders[1]?'custom':'all';[$('orderStart').value,$('orderEnd').value]=orders;}
  if(expenses&&orders){$('financePeriod').value='custom';$('financeStart').value=orders[0]&&expenses[0]?orders[0]>expenses[0]?orders[0]:expenses[0]:orders[0]||expenses[0];$('financeEnd').value=orders[1]&&expenses[1]?orders[1]<expenses[1]?orders[1]:expenses[1]:orders[1]||expenses[1];}
  if(!$('financeStart').value||!$('financeEnd').value){$('financePeriod').value='month';$('financeMonth').value=d.today().slice(0,7);}
 }
 function update(){
  $('recordStoragePanel').hidden=false;$('activateRecordStorage').hidden=store.mode()!=='legacy'||!d.canActivate();
  $('recordStorageMessage').textContent=store.mode()==='rows'?'จัดเก็บแยกรายการ · โหลดเฉพาะช่วงวันที่ที่เปิดดู':'ข้อมูลยังอยู่รูปแบบเดิม · เจ้าของ Workspace ต้องยืนยันย้ายหลังสำรองข้อมูล';
 }
 store=createRecordStore({...d,initialRange:range,initialSpec:()=>({records:range()}),onState:next=>{d.setEnvelope(next);if(next)d.apply(next.data);if(!navigator.onLine&&!restoredOffline){cachedRanges(next);restoredOffline=true;}update();},
  onLoaded:d.refresh,onStatus:message=>{d.status(message);$('rowReadMessage').textContent=message;}});
 $('customerPeriod').value='month';[$('activityStart').value,$('activityEnd').value]=range();
 const conflictHelp=$('cloudConflict').querySelector('p');if(conflictHelp)conflictHelp.textContent='สำรองรายการที่โหลดในช่วงนี้ งานรอซิงก์ และข้อมูล Cloud ที่เกี่ยวข้องก่อนเลือก ข้อมูลนอกช่วงจะไม่ถูกแทนที่ ยกเว้นการนำเข้า JSON ทั้งชุดที่ยืนยันไว้';
 $('cloudDownloadRemote').textContent='สำรองข้อขัดแย้งทั้งสองฝั่ง';
 window.RecordInventory=id=>store.inventory(id);
 $('activateRecordStorage').onclick=async()=>{
  if(d.busy()||!confirm('ย้าย Workspace ไปจัดเก็บแยกรายการ? ระบบจะตรวจสำรองก่อนย้าย รุ่นเดิมจะไม่สามารถเปิด Workspace นี้ได้'))return;
  d.setBusy(true);try{await store.activate();d.refresh();d.gate(false);d.notify('ย้ายข้อมูลเรียบร้อยแล้ว');}catch(e){d.status(e.message);d.notify(e.message);}finally{d.setBusy(false);update();d.refresh();}
 };
 $('retryRowRead').onclick=()=>{store.retry();d.refresh();};
 $('useCachedRowRange').onclick=()=>{cachedRanges(store.envelope());store.retry();d.refresh();};
 $('exportRecordRecovery').onclick=()=>{try{d.download('suanjai-pending-records-'+d.today()+'.json',JSON.stringify(store.recovery(),null,2),'application/json');}catch(e){d.notify(e.message);}};
 function rowView(spec,page,render){
  if($(page).hidden)return true;
  const ready=!!d.envelope()&&store.ensure(spec,render);
  $(page).classList.toggle('row-loading',!ready);$(page).setAttribute('aria-busy',String(!ready));$('rowReadNotice').hidden=ready;
  if(!ready&&!store.loading())$('rowReadMessage').textContent='ไม่สามารถโหลดช่วงวันที่นี้ได้ กรุณาตรวจสอบอินเทอร์เน็ตและกดลองใหม่';
  else if(!ready)$('rowReadMessage').textContent='กำลังโหลดช่วงวันที่ที่เลือก…';
  return ready;
 }
 async function ensureAll(){try{await store.all();return true;}catch(e){d.notify(e.message);return false;}}
 return {store,rowView,ensureAll};
};
