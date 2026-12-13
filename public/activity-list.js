window.createActivityList = function(deps) {
  const {getRecords,getGardens,types,describe,dateText,escape:esc,canWrite,onNew,onEdit,onCopy,onDelete,isHealthy}=deps;
  const $=id=>document.getElementById(id);
  const filterDetails=document.querySelector('.activity-filters');
  const narrow=matchMedia('(max-width: 767px)');
  filterDetails.open=!narrow.matches;
  const closeFilters=document.createElement('button');
  closeFilters.type='button';closeFilters.className='btn outline';closeFilters.textContent='ปิดตัวกรอง';
  closeFilters.onclick=()=>{filterDetails.open=false;filterDetails.querySelector('summary').focus();};
  filterDetails.querySelector('div').append(closeFilters);
  narrow.addEventListener('change',()=>{filterDetails.open=!narrow.matches;});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&narrow.matches&&filterDetails.open){filterDetails.open=false;filterDetails.querySelector('summary').focus();}});
  let page=1;
  let searchTimer;
  let selectedId=null;
  const detail=$('activityDetail');
  const deleteDialog=$('activityDeleteDialog');
  let returnFocus;
  const icons={view:'eye',edit:'edit',copy:'copy',delete:'trash'};
  const labels={view:'ดูรายละเอียด',edit:'แก้ไข',copy:'คัดลอก',delete:'ลบกิจกรรม'};
  function actions(record) {
    const writable=canWrite();
    return '<div class="activity-row-actions">'+Object.entries(labels).map(([action,label])=>
      '<button type="button" data-activity-action="'+action+'" data-id="'+esc(record.id)+'" aria-label="'+label+'" title="'+label+'" '+(action!=='view'&&!writable?'disabled':'')+'><svg class="shell-icon" aria-hidden="true"><use href="#shell-'+icons[action]+'"></use></svg></button>'
    ).join('')+'</div>';
  }
  function badge(record) {
    const type=types[record.type];
    return '<span class="activity-type-badge" data-type="'+esc(record.type)+'"><span aria-hidden="true">'+type.icon+'</span>'+esc(type.name)+'</span>';
  }
  function filters() {
    return {garden:$('activityGarden').value,type:$('activityType').value,search:$('activitySearch').value,start:$('activityStart').value,end:$('activityEnd').value,sort:$('activitySort').value,size:Number($('activityPageSize').value),page};
  }
  function render() {
    if(deps.ensure&&!deps.ensure())return;
    const gardens=getGardens(),records=getRecords();
    const names=new Map(gardens.map(garden=>[garden.id,garden.name]));
    const selected=$('activityGarden').value;
    $('activityGarden').replaceChildren(new Option('ทุกสวน',''),...gardens.map(garden=>new Option(garden.name,garden.id)));
    if(names.has(selected))$('activityGarden').value=selected;
    const current=filters();
    const healthy=isHealthy();
    $('activityListError').hidden=healthy;
    $('activityResults').hidden=!healthy;
    $('activityListSummary').hidden=!healthy;
    if(!healthy)return;
    const summary=deps.getSummary?.(current.garden)||ActivityListModel.summary(records,current.garden,ActivityListModel.bangkokToday());
    $('activityTodayCount').textContent=summary.today.toLocaleString('th-TH')+' กิจกรรม';
    $('activityMonthCount').textContent=summary.month.toLocaleString('th-TH')+' กิจกรรม';
    $('activityLatestHarvest').textContent=summary.harvestPending?'รอซิงก์เพื่อตรวจสอบ':summary.harvest?dateText(summary.harvest.date):'ยังไม่มีข้อมูล';
    $('activityLatestGarden').textContent=summary.harvest?names.get(summary.harvest.gardenId)||'':'';
    const result=ActivityListModel.query(records,gardens,current,describe,types);
    page=result.page;
    $('activityResultCount').textContent=result.total.toLocaleString('th-TH')+' รายการ';
    $('activityRangeError').hidden=!(current.start&&current.end&&current.start>current.end);
    $('activityTableRows').innerHTML=result.rows.map(record=>
      '<tr><td>'+esc(dateText(record.date))+'</td><td>'+esc(names.get(record.gardenId)||'')+'</td><td>'+esc(record.plot||'–')+'</td><td>'+badge(record)+'</td><td><div class="activity-summary-text" title="'+esc(describe(record))+'">'+esc(describe(record))+'</div></td><td>'+actions(record)+'</td></tr>'
    ).join('');
    $('activityMobileRows').innerHTML=result.rows.map(record=>
      '<article class="activity-list-card"><div class="topline">'+badge(record)+'<span>'+esc(dateText(record.date))+'</span></div><h3>'+esc(names.get(record.gardenId)||'')+'</h3>'+(record.plot?'<p>'+esc(record.plot)+'</p>':'')+'<p class="activity-summary-text">'+esc(describe(record))+'</p>'+actions(record)+'</article>'
    ).join('');
    $('activityEmpty').hidden=result.total!==0;
    $('activityEmptyTitle').textContent=records.length?'ไม่พบกิจกรรมที่ตรงกับเงื่อนไข':'ยังไม่มีรายการกิจกรรม';
    $('activityEmptyDescription').textContent=records.length?'ปรับตัวกรองเพื่อดูรายการอื่น':'เริ่มบันทึกกิจกรรมการดูแลสวน เพื่อสร้างประวัติและติดตามการทำงานของคุณ';
    $('activityTableWrap').hidden=!result.total;
    $('activityPagination').hidden=!result.total;
    $('activityPageRange').textContent='แสดง '+((page-1)*current.size+1)+'–'+Math.min(page*current.size,result.total)+' จาก '+result.total+' รายการ';
    $('activityPrev').disabled=page===1;
    $('activityNext').disabled=page===result.pages;
    $('activityPageNumber').textContent=page+' / '+result.pages;
    for(const button of document.querySelectorAll('[data-new-activity]'))button.disabled=!canWrite();
  }
  function reset() {
    clearTimeout(searchTimer);
    for(const id of ['activitySearch','activityGarden','activityType','activityStart','activityEnd'])$(id).value='';
    page=1;
    render();
  }
  function openDetail(record) {
    selectedId=record.id;
    $('activityDetailTitle').textContent=types[record.type].name;
    const pairs=[['วันที่',dateText(record.date)],['สวน',getGardens().find(g=>g.id===record.gardenId)?.name||''],['แปลง / ต้น',record.plot||'–'],['รายละเอียด',describe(record)],['หมายเหตุ',record.notes||'–']];
    if(record.created&&Number.isFinite(Date.parse(record.created)))pairs.push(['วันที่สร้าง',new Intl.DateTimeFormat('th-TH',{dateStyle:'long',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(new Date(record.created))]);
    $('activityDetailBody').innerHTML='<dl>'+pairs.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>';
    detail.showModal();
  }
  $('activities').addEventListener('click',event=>{
    const button=event.target.closest('[data-activity-action]');
    if(!button)return;
    const record=getRecords().find(record=>record.id===button.dataset.id);
    if(!record)return;
    returnFocus=button;
    const action=button.dataset.activityAction;
    if(action==='view')openDetail(record);
    else if(canWrite()){
      if(action==='edit')onEdit(record.id);
      if(action==='copy')onCopy(record.id);
      if(action==='delete'){
        selectedId=record.id;
        $('activityDeleteError').textContent='';
        $('activityDeleteTarget').textContent=dateText(record.date)+' · '+types[record.type].name+' · '+(getGardens().find(g=>g.id===record.gardenId)?.name||'');
        deleteDialog.showModal();
      }
    }
  });
  $('activityConfirmDelete').onclick=()=>{
    const record=getRecords().find(record=>record.id===selectedId);
    if(!record||!canWrite()){deleteDialog.close();render();return;}
    const button=$('activityConfirmDelete');
    button.disabled=true;
    try{
      if(!onDelete(record.id)){
        $('activityDeleteError').textContent='ลบไม่สำเร็จ กรุณาตรวจสอบสถานะการบันทึกและซิงก์';
        return;
      }
      deleteDialog.close();
      render();
      $('activityResultCount').focus();
    }finally{button.disabled=false;}
  };
  for(const dialog of [detail,deleteDialog])dialog.addEventListener('close',()=>{if(returnFocus?.isConnected)returnFocus.focus();});
  $('activitySearch').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{page=1;render();},300);});
  for(const id of ['activityGarden','activityType','activityStart','activityEnd','activitySort','activityPageSize'])$(id).addEventListener('change',()=>{page=1;render();});
  for(const button of document.querySelectorAll('[data-reset-activities]'))button.onclick=reset;
  for(const button of document.querySelectorAll('[data-new-activity]'))button.onclick=()=>{if(canWrite())onNew();};
  for(const [id,move] of [['activityPrev',-1],['activityNext',1]])$(id).onclick=()=>{page+=move;render();};
  $('activityRetry').onclick=render;
  $('activityType').replaceChildren(new Option('ทุกประเภท',''),...Object.entries(types).map(([id,type])=>new Option(type.name,id)));
  function openMonth(garden,month) {
    reset();
    $('activityGarden').value=garden;
    if(month){
      $('activityStart').value=month+'-01';
      const [year,number]=month.split('-').map(Number);
      $('activityEnd').value=month+'-'+new Date(year,number,0).getDate();
    }
    page=1;
    render();
  }
  return {render,openMonth};
};
