window.ProfilePhoto = (() => {
  const BUCKET='suanjai-profile-photos', MAX_BYTES=60000;
  const INPUT_TYPES=['image/jpeg','image/png','image/webp'];
  function validInput(file){return !!file&&INPUT_TYPES.includes(file.type)&&file.size>0&&file.size<=10000000;}
  function validPhoto(blob){return !!blob&&blob.type==='image/jpeg'&&blob.size>0&&blob.size<=MAX_BYTES;}
  function crop(width,height){const size=Math.min(width,height);return {x:(width-size)/2,y:(height-size)/2,size};}
  async function prepare(file,env=window){
    if(!validInput(file))throw Error('เลือกไฟล์ JPG, PNG หรือ WebP ขนาดไม่เกิน 10 MB');
    let bitmap;
    try{
      bitmap=await env.createImageBitmap(file);
      if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>40000000)throw Error('รูปมีขนาดใหญ่เกินไป กรุณาย่อรูปแล้วเลือกใหม่');
      const square=crop(bitmap.width,bitmap.height),canvas=env.document.createElement('canvas');
      canvas.width=canvas.height=256;
      const ctx=canvas.getContext('2d',{alpha:false});
      if(!ctx)throw Error('เบราว์เซอร์นี้ไม่รองรับการเตรียมรูป');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,256,256);
      ctx.drawImage(bitmap,square.x,square.y,square.size,square.size,0,0,256,256);
      for(const quality of [.82,.65,.45]){
        const photo=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
        if(validPhoto(photo))return photo;
      }
      throw Error('เตรียมรูปไม่สำเร็จ กรุณาเลือกรูปอื่น');
    }catch(error){
      if(error.name==='InvalidStateError'||error.name==='EncodingError')throw Error('เปิดรูปนี้ไม่ได้ กรุณาเลือกรูปอื่น');
      throw error;
    }finally{bitmap?.close();}
  }
  function createStore({url,key,identity,currentUserId,fetchImpl=fetch}){
    const base=url.replace(/\/$/,'');
    const path=id=>{
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id||''))throw Error('กรุณาเข้าสู่ระบบใหม่');
      return id+'/avatar.jpg';
    };
    async function call(id,method,blob,signal){
      const objectPath=path(id);
      for(let attempt=0;attempt<2;attempt++){
        if(currentUserId()!==id)throw Error('บัญชีเปลี่ยนแล้ว กรุณาเปิดโปรไฟล์ใหม่');
        const user=await identity(attempt===1);
        if(user.id!==id||currentUserId()!==id)throw Error('บัญชีเปลี่ยนแล้ว กรุณาเปิดโปรไฟล์ใหม่');
        const controller=new AbortController(),abort=()=>controller.abort();
        if(signal?.aborted)controller.abort();else signal?.addEventListener('abort',abort,{once:true});
        const timeout=setTimeout(abort,15000);
        const headers={apikey:key,Authorization:'Bearer '+user.token};
        let endpoint=base+'/storage/v1/object/'+(method==='GET'?'authenticated/':'')+BUCKET+(method==='DELETE'?'':'/'+objectPath);
        let body;
        if(method==='POST'){headers['Content-Type']='image/jpeg';headers['x-upsert']='true';headers['cache-control']='max-age=0';body=blob;}
        if(method==='DELETE'){headers['Content-Type']='application/json';body=JSON.stringify({prefixes:[objectPath]});}
        try{
          const response=await fetchImpl(endpoint,{method,headers,body,signal:controller.signal,cache:'no-store'});
          if(response.status===401&&attempt===0)continue;
          if(!response.ok){
            let detail={};try{detail=await response.json();}catch{}
            const message=String(detail.message||detail.error||'');
            if(/bucket.*not found/i.test(message))throw Error('ยังไม่พร้อมใช้งานรูปโปรไฟล์ กรุณาติดต่อผู้ดูแล');
            if(method==='GET'&&(/object not found/i.test(message)||response.status===404))return null;
            if(response.status===401||response.status===403)throw Error('ไม่มีสิทธิ์จัดการรูปโปรไฟล์ กรุณาเข้าสู่ระบบใหม่หรือติดต่อผู้ดูแล');
            throw Error('จัดการรูปโปรไฟล์ไม่สำเร็จ กรุณาลองใหม่');
          }
          if(currentUserId()!==id)throw Error('บัญชีเปลี่ยนแล้ว กรุณาเปิดโปรไฟล์ใหม่');
          if(method!=='GET')return;
          const photo=await response.blob();
          if(!validPhoto(photo))throw Error('รูปโปรไฟล์ไม่ถูกต้อง กรุณาติดต่อผู้ดูแล');
          return photo;
        }catch(error){
          if(error.name==='AbortError')throw Error('การเชื่อมต่อหมดเวลา กรุณาลองใหม่');
          if(error instanceof TypeError)throw Error('เชื่อมต่อไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
          throw error;
        }finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort);}
      }
    }
    return {
      load:(id,signal)=>call(id,'GET',undefined,signal),
      save:(id,photo,signal)=>{if(!validPhoto(photo))return Promise.reject(Error('รูปโปรไฟล์ไม่ถูกต้อง'));return call(id,'POST',photo,signal);},
      remove:(id,signal)=>call(id,'DELETE',undefined,signal)
    };
  }
  return {validInput,validPhoto,crop,prepare,createStore};
})();

window.createProfilePhotoEditor = function({store,getUser,onPhoto,prepare=window.ProfilePhoto.prepare,urls=URL}){
  const $=id=>document.getElementById(id),dialog=$('profilePhotoDialog');
  let user=null,saved=null,draft=null,dirty=false,loading=false,preparing=false,saving=false,loaded=false;
  let generation=0,request=0,network=null,previewUrl='',headerUrl='';
  const initial=()=>[...String(user?.user_metadata?.full_name||user?.email||'บัญชี').trim()][0]?.toLocaleUpperCase()||'บ';
  function revoke(url){if(url)urls.revokeObjectURL(url);}
  function preview(){
    revoke(previewUrl);previewUrl=draft?urls.createObjectURL(draft):'';
    const image=$('profilePhotoPreview');image.hidden=!previewUrl;
    if(previewUrl)image.src=previewUrl;else image.removeAttribute('src');
    $('profilePhotoInitial').textContent=initial();$('profilePhotoInitial').hidden=!!previewUrl;
  }
  function controls(){
    const busy=loading||preparing||saving;
    $('profilePhotoInput').disabled=busy||!loaded;
    $('profilePhotoRemove').disabled=busy||!loaded||!draft;
    $('profilePhotoSave').disabled=busy||!loaded||!dirty;
    $('profilePhotoCancel').disabled=saving;
    $('profilePhotoSave').textContent=saving?'กำลังบันทึก…':'บันทึกรูปโปรไฟล์';
    $('profilePhotoForm').setAttribute('aria-busy',String(busy));
  }
  function header(){revoke(headerUrl);headerUrl=saved?urls.createObjectURL(saved):'';onPhoto(user?.id,headerUrl);}
  function cancelDraft(){request++;preparing=false;dirty=false;draft=saved;$('profilePhotoInput').value='';revoke(previewUrl);previewUrl='';}
  function clear(){
    generation++;request++;network?.abort();network=null;revoke(previewUrl);revoke(headerUrl);previewUrl=headerUrl='';
    const oldId=user?.id;user=null;saved=draft=null;dirty=loaded=loading=preparing=saving=false;
    onPhoto(oldId,'');if(dialog.open)dialog.close();controls();
  }
  async function load(){
    if(!user)return;
    const id=user.id,version=++generation;network?.abort();network=new AbortController();
    loading=true;loaded=false;$('profilePhotoRetry').hidden=true;$('profilePhotoStatus').textContent='กำลังโหลดรูปโปรไฟล์…';controls();
    try{
      const photo=await store.load(id,network.signal);
      if(version!==generation||getUser()?.id!==id)return;
      saved=draft=photo;dirty=false;loaded=true;header();preview();
      $('profilePhotoStatus').textContent='เลือกไฟล์ JPG, PNG หรือ WebP ขนาดไม่เกิน 10 MB';
    }catch(error){
      if(version!==generation)return;
      $('profilePhotoStatus').textContent=error.message;$('profilePhotoRetry').hidden=false;
    }finally{if(version===generation){loading=false;controls();}}
  }
  function setAccount(next){
    if(next?.id===user?.id){user=next;return;}
    clear();if(!next?.id)return;user=next;void load();
  }
  $('profileHead').onclick=()=>{
    const current=getUser();if(!current?.id)return;
    if(user?.id!==current.id)setAccount(current);
    dirty=false;draft=saved;request++;preparing=false;preview();
    $('profilePhotoName').textContent=String(current.user_metadata?.full_name||current.email||'บัญชีของฉัน');
    $('profilePhotoEmail').textContent=current.email||'';$('accountMenu').open=false;
    if(loaded)$('profilePhotoStatus').textContent='เลือกไฟล์ JPG, PNG หรือ WebP ขนาดไม่เกิน 10 MB';
    dialog.showModal();controls();$('profilePhotoCancel').focus();
  };
  $('profilePhotoRetry').onclick=()=>void load();
  $('profilePhotoInput').onchange=async event=>{
    const file=event.target.files[0];if(!file||saving||!loaded)return;
    const current=++request,version=generation;preparing=true;$('profilePhotoStatus').textContent='กำลังเตรียมรูปภาพ…';controls();
    try{
      const photo=await prepare(file);
      if(current!==request||version!==generation||!dialog.open)return;
      draft=photo;dirty=true;preview();$('profilePhotoStatus').textContent='รูปใหม่จะแสดงเมื่อกดบันทึก';
    }catch(error){if(current===request&&version===generation)$('profilePhotoStatus').textContent=error.message;}
    finally{if(current===request&&version===generation){preparing=false;event.target.value='';controls();}}
  };
  $('profilePhotoRemove').onclick=()=>{if(saving||!loaded)return;draft=null;dirty=true;preview();$('profilePhotoStatus').textContent='จะใช้ตัวอักษรแทนรูปเมื่อกดบันทึก';controls();};
  $('profilePhotoForm').onsubmit=async event=>{
    event.preventDefault();if(!user||!loaded||!dirty||saving||preparing)return;
    const id=user.id,version=generation,photo=draft;saving=true;network=new AbortController();controls();
    try{
      if(photo)await store.save(id,photo,network.signal);else await store.remove(id,network.signal);
      if(version!==generation||getUser()?.id!==id)return;
      saved=photo;dirty=false;header();$('profilePhotoStatus').textContent='บันทึกรูปโปรไฟล์แล้ว';
    }catch(error){if(version===generation)$('profilePhotoStatus').textContent=error.message;}
    finally{if(version===generation){saving=false;controls();}}
  };
  function close(event){if(saving){event?.preventDefault();return;}cancelDraft();dialog.close();}
  $('profilePhotoCancel').onclick=()=>close();dialog.addEventListener('cancel',close);
  dialog.addEventListener('close',()=>{cancelDraft();$('accountMenu').querySelector('summary')?.focus();});
  return {setAccount,clear,isBusy:()=>saving||preparing};
};
