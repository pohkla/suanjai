/* System-wide order contact choices. Existing order values are never rewritten. */
window.ContactChannelModel={
 defaults:['Facebook','LINE','โทรศัพท์','Walk in'],
 value(name){return ({Facebook:'facebook',LINE:'line','โทรศัพท์':'phone','Walk in':'walkin'})[name]||'custom:'+name;},
 parse(text){const names=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(!names.length||names.length>30||names.some(x=>x.length>60)||new Set(names).size!==names.length)throw Error('ระบุ 1–30 ช่องทาง ชื่อละไม่เกิน 60 ตัวอักษร และไม่ซ้ำกัน');return names;}
};
window.createContactChannels=function({api,admin,configured,notify}){
 const model=window.ContactChannelModel,$=id=>document.getElementById(id);
 let names=[...model.defaults],revision=null,loading=false,editing=false;
 const endpoint='/rest/v1/suanjai_contact_channels';
 function render(selected=$('orderContactChannel').value){
  const choices=[['','ยังไม่ระบุ'],...names.map(name=>[model.value(name),name])];
  if(selected&&!choices.some(([value])=>value===selected))choices.push([selected,(selected.startsWith('custom:')?selected.slice(7):({facebook:'Facebook',line:'LINE',phone:'โทรศัพท์',walkin:'Walk in'})[selected]||selected)+' (เดิม)']);
  $('orderContactChannel').replaceChildren(...choices.map(([value,label])=>new Option(label,value)));$('orderContactChannel').value=selected;
 }
 async function load(){
  $('contactSettingsPanel').hidden=!configured||!admin();
  if(!configured||loading)return;loading=true;
  try{const rows=await api(endpoint+'?id=eq.1&select=revision,names');if(rows.length!==1)throw Error('ไม่พบการตั้งค่าช่องทาง');const next=model.parse(rows[0].names.join('\n'));names=next;revision=rows[0].revision;render();if(!editing)$('contactSettingsNames').value=names.join('\n');$('contactSettingsStatus').textContent='';}
  catch(e){$('contactSettingsStatus').textContent='โหลดการตั้งค่าไม่สำเร็จ กรุณาเชื่อมต่อและตรวจสอบการติดตั้งฐานข้อมูล';}
  finally{loading=false;}
 }
 $('contactSettingsNames').oninput=()=>{editing=true;};
 $('contactSettingsForm').onsubmit=async event=>{
  event.preventDefault();if(!configured||!admin()||revision===null){notify('ต้องเป็น Super Admin, Owner หรือ Admin และโหลดการตั้งค่าออนไลน์ก่อน');return;}
  const button=$('saveContactSettings');button.disabled=true;
  try{const next=model.parse($('contactSettingsNames').value);const rows=await api(endpoint+'?id=eq.1&revision=eq.'+revision,{method:'PATCH',body:{names:next,revision:revision+1},prefer:'return=representation'});if(rows.length!==1)throw Error('การตั้งค่าหรือสิทธิ์เปลี่ยนไป กรุณาเปิดหน้านี้ใหม่ก่อนบันทึก');names=next;revision=rows[0].revision;editing=false;render();$('contactSettingsStatus').textContent='บันทึกช่องทางแล้ว';notify('บันทึกช่องทางแล้ว');}
  catch(e){$('contactSettingsStatus').textContent=e.message;}
  finally{button.disabled=false;}
 };
 render();return {load,render};
};
