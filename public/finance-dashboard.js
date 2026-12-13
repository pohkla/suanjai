window.createFinanceDashboard = function(d) {
  const $=id=>document.getElementById(id), M=window.FinanceModel;
  const esc=d.escape, money=d.money, fmt=d.formatNumber;
  let tab='overview',expensePage=1,salePage=1,transactionPage=1,detailTrigger;
  const empty=()=>'<p class="finance-empty">ยังไม่มีข้อมูลในช่วงเวลานี้</p>';
  const icon=name=>'<svg class="shell-icon" aria-hidden="true"><use href="#shell-'+name+'"></use></svg>';
  const gardenNames=order=>OrderModel.gardenIds(order).map(d.gardenName).join(' / ');
  const amount=value=>value===null?'ยังไม่ระบุราคา':money(value);
  const currentYear=Number(d.today().slice(0,4));
  const years=new Set(Array.from({length:11},(_,i)=>currentYear-5+i));
  for(const row of [...d.getData().orders,...d.getData().expenses])years.add(Number(row.date.slice(0,4)));
  [...years].sort((a,b)=>a-b).forEach(year=>$('financeYear').add(new Option(String(year+543),String(year))));
  function setYear(year){
    if(![...$('financeYear').options].some(option=>option.value===String(year)))$('financeYear').add(new Option(String(Number(year)+543),String(year)));
    $('financeYear').value=String(year);
  }
  function resetDates(){
    const now=d.today();$('financeWeek').value=now;$('financeMonth').value=now.slice(0,7);setYear(now.slice(0,4));
    const month=M.bounds('month',now);$('financeStart').value=month[0];$('financeEnd').value=month[1];d.syncMonths();
  }
  resetDates();
  for(const [key,name] of Object.entries(d.categories))$('financeExpenseCategory').add(new Option(name,key));
  function includeDate(value){
    setYear(value.slice(0,4));
    if($('financePeriod').value==='custom'&&(!d.range()||value<d.range()[0]||value>d.range()[1]))$('financeStart').value=$('financeEnd').value=value;
    d.syncMonths();
  }
  function filterFields(){
    const mode=$('financePeriod').value;
    for(const [key,id] of [['week','financeWeekField'],['month','financeMonthField'],['year','financeYearField'],['custom','financeStartField'],['custom','financeEndField']])$(id).hidden=key!==mode;
  }
  function dataFor(range){const data=d.getData();return M.rows(data.orders,data.expenses,range,$('financeGarden').value,OrderModel);}
  function summary(data){return M.summary(data,d.total,d.due);}
  function expenseRows(data){return M.expensesFilter(data.expenses,$('financeExpenseSearch').value,$('financeExpenseCategory').value);}
  function saleRows(data){return M.salesFilter(data.sales,$('financeSaleSearch').value,$('financePaymentStatus').value,$('financePricingStatus').value,d.total,d.due);}
  function setTab(key,focus=false){
    tab=key;
    for(const button of document.querySelectorAll('[data-finance-tab]')){
      const active=button.dataset.financeTab===key;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
      $(button.getAttribute('aria-controls')).hidden=!active;
      if(active&&focus)button.focus();
    }
    render();
  }
  for(const button of document.querySelectorAll('[data-finance-tab]')){
    button.onclick=()=>setTab(button.dataset.financeTab);
    button.onkeydown=event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      event.preventDefault();const tabs=[...document.querySelectorAll('[data-finance-tab]')],index=tabs.indexOf(button);
      const next=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs[(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];
      setTab(next.dataset.financeTab,true);
    };
  }
  function table(headers,rows,label){
    if(!rows.length)return empty();
    return '<div class="finance-table-scroll" tabindex="0" role="region" aria-label="'+esc(label)+'"><table class="finance-table"><caption class="finance-sr-only">'+esc(label)+'</caption><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((cell,i)=>'<td data-label="'+esc(headers[i])+'">'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  }
  function pages(id,result,update){
    const el=$(id);el.hidden=result.total===0;
    el.innerHTML='<span>'+fmt(result.total)+' รายการ · หน้า '+result.page+' / '+result.pages+'</span><div><button type="button" class="btn outline" data-page-step="-1" '+(result.page===1?'disabled':'')+' aria-label="หน้าก่อนหน้า">‹</button><button type="button" class="btn outline" data-page-step="1" '+(result.page===result.pages?'disabled':'')+' aria-label="หน้าถัดไป">›</button></div>';
    el.querySelectorAll('button').forEach(button=>button.onclick=()=>{update(result.page+Number(button.dataset.pageStep));render();});
  }
  function actions(kind,id){
    return '<div class="finance-row-actions">'+[['view','eye','ดูรายละเอียด'],['edit','edit','แก้ไข'],...(kind==='expense'?[['delete','trash','ลบค่าใช้จ่าย']]:[])].map(([action,svg,label])=>'<button type="button" class="btn outline" data-finance-action="'+action+'" data-finance-kind="'+kind+'" data-id="'+esc(id)+'" aria-label="'+label+'" title="'+label+'" '+(action!=='view'&&!d.canWrite()?'disabled':'')+'>'+icon(svg)+'</button>').join('')+'</div>';
  }
  function transactionTable(rows){
    return table(['วันที่','รายละเอียด','สวน','ประเภท','จำนวนเงิน (บาท)'],rows.map(row=>[
      esc(d.formatDate(row.date)),esc(row.description),esc(row.kind==='sale'?gardenNames(row):d.gardenName(row.gardenId)),
      '<span class="finance-badge '+row.kind+'">'+(row.kind==='sale'?'รายได้':'ค่าใช้จ่าย')+'</span>',
      '<span class="finance-money '+(row.kind==='sale'?'positive':'negative')+'">'+(row.amount===null?'ยังไม่ระบุราคา':(row.kind==='sale'?'+ ':'− ')+money(row.amount))+'</span>'
    ]),'รายการขายและค่าใช้จ่าย');
  }
  function renderOverview(data,range){
    const sums=summary(data),buckets=M.buckets($('financePeriod').value,range,data,d.total);
    const max=Math.max(1,...buckets.flatMap(row=>[row.revenue,row.cost]));
    const hasChart=buckets.some(row=>row.revenue!==0||row.cost!==0);
    $('financeRevenueChart').innerHTML=!hasChart?empty():
      '<div class="finance-axis"><span>'+money(max)+'</span><span>0 บาท</span></div><div class="finance-grouped-chart" style="--groups:'+buckets.length+'">'+buckets.map((row,index)=>{
        const rangeText=d.formatDate(row.start)+(row.start!==row.end?' – '+d.formatDate(row.end):'');
        const label=$('financePeriod').value==='year'||(M.days(...range)>90)?new Intl.DateTimeFormat('th-TH',{month:'short'}).format(new Date(row.start+'T12:00:00')):row.start===row.end?String(Number(row.start.slice(-2))):String(Number(row.start.slice(-2)))+'–'+String(Number(row.end.slice(-2)));
        return '<div class="finance-chart-group"><div class="finance-bars">'+[['revenue','รายได้'],['cost','ค่าใช้จ่าย']].map(([key,name])=>'<button type="button" class="finance-bar '+key+'" style="--bar-height:'+Math.max(row[key]>0?1:0,row[key]/max*100)+'%" aria-label="'+esc(rangeText+' '+name+' '+money(row[key]))+'" title="'+esc(rangeText+' · '+name+' '+money(row[key]))+'"><span class="finance-bar-tooltip">'+esc(name+' '+money(row[key])+' · '+rangeText)+'</span></button>').join('')+'</div><span class="finance-chart-label" title="'+esc(rangeText)+'">'+esc(label)+'</span></div>';
      }).join('')+'</div><p class="finance-caption">หน่วย: บาท · '+($('financePeriod').value==='year'?'รายเดือน':$('financePeriod').value==='week'?'รายวัน':'ช่วงวันที่ตามป้ายกำกับ')+'</p><details class="finance-chart-data"><summary>ดูข้อมูลกราฟเป็นตาราง</summary>'+table(['ช่วงเวลา','รายได้','ค่าใช้จ่าย'],buckets.map(row=>[esc(d.formatDate(row.start)+' – '+d.formatDate(row.end)),money(row.revenue),money(row.cost)]),'ข้อมูลรายได้และค่าใช้จ่าย')+'</details>';
    const cats=M.categories(data.expenses,d.categories),colors=['#386641','#6a994e','#a7c957','#d6dfb3','#f2e8cf'];
    if(!cats.length)$('expenseCategoryChart').innerHTML=empty();
    else{
      let cursor=0;const stops=cats.map((row,i)=>{const begin=cursor;cursor+=row.value/sums.cost*100;return colors[i]+' '+begin+'% '+cursor+'%';});
      $('expenseCategoryChart').innerHTML='<div class="finance-donut-layout"><div class="finance-donut" role="img" aria-label="'+esc('ค่าใช้จ่ายรวม '+money(sums.cost))+'" style="background:conic-gradient('+stops.join(',')+')"><div><strong>'+money(sums.cost)+'</strong><span>รวมค่าใช้จ่าย</span></div></div><ul class="finance-donut-legend">'+cats.map((row,i)=>'<li><span class="finance-swatch" style="background:'+colors[i]+'" aria-hidden="true"></span><div><strong>'+esc(row.name)+'</strong><span>'+money(row.value)+' · '+fmt(row.value/sums.cost*100)+'%</span></div></li>').join('')+'</ul></div>';
    }
    $('financeRecent').innerHTML=transactionTable(M.transactions(data,d.total).slice(0,5));
  }
  function renderExpenses(data){
    const rows=expenseRows(data),result=OrderModel.paginate(rows,expensePage,10);expensePage=result.page;
    $('financeExpenseSummary').textContent=fmt(rows.length)+' รายการ · รวม '+money(rows.reduce((s,row)=>s+row.amount,0));
    $('expenseCategoryTable').innerHTML=Object.entries(d.categories).map(([key,name])=>({name,value:rows.filter(row=>row.category===key).reduce((s,row)=>s+row.amount,0)})).filter(row=>row.value>0).map(row=>'<span>'+esc(row.name)+' <strong>'+money(row.value)+'</strong></span>').join('');
    $('expenseHistory').innerHTML=table(['วันที่','สวน','ประเภท','รายละเอียด','จำนวนเงิน (บาท)','จัดการ'],result.rows.map(row=>[
      esc(d.formatDate(row.date)),esc(d.gardenName(row.gardenId)),esc(d.categories[row.category]),esc(row.item),'<strong class="finance-money negative">'+money(row.amount)+'</strong>',actions('expense',row.id)
    ]),'รายการค่าใช้จ่าย');pages('financeExpensePages',result,page=>expensePage=page);
  }
  function renderSales(data){
    const rows=saleRows(data),s=summary({sales:rows,expenses:[]}),result=OrderModel.paginate(rows,salePage,10);salePage=result.page;
    $('financeSalesSummary').innerHTML=[['ยอดขาย',money(s.revenue)],['รับชำระแล้ว',money(s.paid)],['ค้างชำระ',money(s.due)]].map(([label,value])=>'<div><span>'+label+'</span><strong>'+value+'</strong></div>').join('')+'<p class="finance-caption">ยังไม่ระบุราคา '+fmt(s.unknown)+' รายการ (ไม่นับเป็นรายได้)</p>';
    const customers=new Map();rows.filter(row=>d.total(row)!==null).forEach(row=>{const key=d.normalizeCustomer(row.name);customers.set(key,{name:row.name,value:(customers.get(key)?.value||0)+d.total(row)});});
    const customerRows=[...customers.values()].sort((a,b)=>b.value-a.value);
    d.chart($('financeCustomerChart'),customerRows.map(row=>({...row,color:'#386641'})));if(!customerRows.length)$('financeCustomerChart').innerHTML=empty();
    $('financeSalesHistory').innerHTML=table(['วันที่ขาย','ลูกค้า','สวน','ผลผลิต','ยอดขาย','รับชำระแล้ว','คงเหลือ','สถานะ','จัดการ'],result.rows.map(row=>[
      esc(d.formatDate(row.date)),esc(row.name),esc(gardenNames(row)),esc(row.orderItems?row.orderItems.map(item=>[item.productName,item.group,fmt(item.weight)+' กก.'].filter(Boolean).join(' · ')).join(' / '):fmt(row.weight)+' กก.'),
      amount(d.total(row)),amount(d.total(row)===null?null:row.paidAmount||0),amount(d.due(row)),d.paymentLabel(row),actions('sale',row.id)
    ]),'การขายและรับชำระ');pages('financeSalePages',result,page=>salePage=page);
  }
  function renderTransactions(data){
    const rows=M.transactions(data,d.total).filter(row=>!$('financeTransactionKind').value||row.kind===$('financeTransactionKind').value);
    const result=OrderModel.paginate(rows,transactionPage,10);transactionPage=result.page;
    $('financeTransactions').innerHTML=transactionTable(result.rows);pages('financeTransactionPages',result,page=>transactionPage=page);
  }
  function render(){
    if(d.ensure&&!d.ensure())return;
    filterFields();for(const row of [...d.getData().orders,...d.getData().expenses]){const year=row.date.slice(0,4);if(![...$('financeYear').options].some(option=>option.value===year))$('financeYear').add(new Option(String(Number(year)+543),year));}const range=d.range(),healthy=d.healthy();
    $('addExpense').disabled=!d.canWrite();
    const unavailable=!range||!healthy;
    $('financeRange').textContent=range?d.formatDate(range[0])+' – '+d.formatDate(range[1])+' · '+($('financeGarden').value?d.gardenName($('financeGarden').value):'ทุกสวน'):'';
    $('financeReadStatus').hidden=!unavailable;$('financeBody').hidden=unavailable;
    $('finance').setAttribute('aria-busy',String(!healthy&&d.readState()==='loading'));
    if(unavailable){
      const loading=!healthy&&d.readState()==='loading';
      $('financeReadMessage').textContent=!range?'กรุณาระบุช่วงวันที่ให้ถูกต้อง โดยวันที่เริ่มต้องไม่เกินวันที่สิ้นสุด':loading?'กำลังโหลดข้อมูลบัญชี…':'ไม่สามารถอ่านข้อมูลบัญชีได้ ข้อมูลเดิมยังไม่ถูกแทนที่ กรุณาลองใหม่';
      $('financeSkeleton').hidden=!loading;$('financeRetry').hidden=!!(!range||loading);return;
    }
    const data=dataFor(range),s=summary(data),previousRange=M.move($('financePeriod').value,range,-1),previousAvailable=!d.comparisonAvailable||d.comparisonAvailable(previousRange),previous=previousAvailable?summary(dataFor(previousRange)):null;
    $('financeRange').textContent=d.formatDate(range[0])+' – '+d.formatDate(range[1])+' · '+($('financeGarden').value?d.gardenName($('financeGarden').value):'ทุกสวน');
    for(const [id,key] of [['Revenue','revenue'],['Costs','cost'],['Profit','profit'],['Receivable','due']]){
      $('finance'+id).textContent=money(s[key]);
      if(id!=='Receivable'){
        const difference=previousAvailable?M.change(s[key],previous[key]):null;
        $('finance'+id+'Change').textContent=!previousAvailable?'ไม่มีข้อมูลช่วงก่อนในเครื่อง':difference===null?'— เทียบช่วงก่อน':(difference>=0?'+':'')+fmt(difference)+'% จากช่วงก่อน';
      }
    }
    $('financeProfit').classList.toggle('negative',s.profit<0);
    $('financeReceivableChange').textContent=fmt(s.dueCount)+' รายการ · ยอดขายในช่วงที่เลือก';
    $('financeDueCard').setAttribute('aria-label','ลูกหนี้ค้างชำระ '+money(s.due)+' จากยอดขายในช่วงที่เลือก '+fmt(s.dueCount)+' รายการ เปิดรายการค้างชำระ');
    $('financeNotice').textContent='ลูกหนี้นับจากยอดขายในช่วงวันที่ข้างต้น · รับชำระแล้ว '+money(s.paid)+' · ยังไม่ระบุราคา '+fmt(s.unknown)+' รายการ (ไม่นับเป็นรายได้)';
    if(tab==='overview')renderOverview(data,range);
    else if(tab==='farm-comparison')d.comparison(...range);
    else if(tab==='expenses')renderExpenses(data);
    else renderSales(data);
    if($('financeTransactionsDialog').open)renderTransactions(data);
  }
  function changed(){expensePage=salePage=transactionPage=1;render();d.syncMonths();}
  for(const id of ['financePeriod','financeWeek','financeMonth','financeYear','financeStart','financeEnd','financeGarden'])$(id).addEventListener('change',changed);
  for(const id of ['financeExpenseSearch','financeExpenseCategory','financeSaleSearch','financePaymentStatus','financePricingStatus'])$(id).addEventListener(id.endsWith('Search')?'input':'change',changed);
  function move(step){
    const range=d.range();if(!range)return;
    const next=M.move($('financePeriod').value,range,step);
    $('financeWeek').value=next[0];$('financeMonth').value=next[0].slice(0,7);setYear(next[0].slice(0,4));$('financeStart').value=next[0];$('financeEnd').value=next[1];changed();
  }
  $('financePrev').onclick=()=>move(-1);$('financeNext').onclick=()=>move(1);$('financeNow').onclick=()=>{resetDates();changed();};
  $('financeDueCard').onclick=()=>{$('financeSaleSearch').value='';$('financePricingStatus').value='';$('financePaymentStatus').value='due';salePage=1;setTab('sales-payments',true);};
  $('financeRetry').onclick=()=>{d.retry();render();};$('goCustomers').onclick=d.goCustomers;
  $('financeViewAll').onclick=()=>{detailTrigger=$('financeViewAll');transactionPage=1;$('financeTransactionKind').value='';renderTransactions(dataFor(d.range()));$('financeTransactionsDialog').showModal();};
  $('financeTransactionKind').onchange=()=>{transactionPage=1;renderTransactions(dataFor(d.range()));};
  document.querySelectorAll('#finance [data-finance-close]').forEach(button=>button.onclick=()=>button.closest('dialog').close());
  for(const id of ['financeTransactionsDialog','financeDetailDialog'])$(id).addEventListener('close',()=>{if(detailTrigger?.isConnected)detailTrigger.focus();});
  $('finance').addEventListener('click',event=>{
    const button=event.target.closest('[data-finance-action]');if(!button)return;
    const data=d.getData(),kind=button.dataset.financeKind,rows=kind==='expense'?data.expenses:data.orders,row=rows.find(row=>row.id===button.dataset.id);if(!row)return;
    const action=button.dataset.financeAction;
    if(action==='edit'&&d.canWrite()){if(kind==='expense')d.openExpense(row);else d.openOrder(row);}
    else if(action==='delete'&&d.canWrite()&&confirm('ยืนยันลบรายการค่าใช้จ่ายนี้?')){if(d.removeExpense(row.id))render();}
    else if(action==='view'){
      detailTrigger=button;
      const fields=kind==='expense'?[['วันที่',d.formatDate(row.date)],['สวน',d.gardenName(row.gardenId)],['ประเภท',d.categories[row.category]],['รายละเอียด',row.item],['จำนวน',row.quantity==null?'—':fmt(row.quantity)+' '+(row.unit||'')],['ราคาต่อหน่วย',row.unitPrice==null?'—':money(row.unitPrice)],['จำนวนเงิน',money(row.amount)],['หมายเหตุ',row.notes||'—']]:
        [['วันที่ขาย',d.formatDate(row.date)],['ลูกค้า',row.name],['สวน',gardenNames(row)],['สินค้า',row.orderItems?OrderModel.lines(row).map(item=>[d.gardenName(item.gardenId),item.plot,item.productName,item.group,fmt(item.weight)+' กก.'].filter(Boolean).join(' · ')).join('\n'):fmt(row.weight)+' กก.'],['ยอดขาย',amount(d.total(row))],['ส่วนลด',money(row.discount||0)],['รับชำระแล้ว',amount(d.total(row)===null?null:row.paidAmount||0)],['คงเหลือ',amount(d.due(row))],['หมายเหตุ',row.notes||'—']];
      $('financeDetailBody').innerHTML=fields.map(([name,value])=>'<div><dt>'+esc(name)+'</dt><dd>'+esc(value)+'</dd></div>').join('');$('financeDetailDialog').showModal();
    }
  });
  $('exportExpenseCsv').onclick=()=>{
    const range=d.range();if(!range)return;const rows=expenseRows(dataFor(range));
    d.csv('suanjai-expenses-'+range.join('-')+'.csv',[['รหัสรายการ','วันที่','สวน','หมวดหมู่','รายการ','จำนวน','หน่วย','ราคาต่อหน่วย','ยอดรวม (บาท)','หมายเหตุ'],...rows.map(row=>[row.id,row.date,d.gardenName(row.gardenId),d.categories[row.category],row.item,row.quantity??'',row.unit??'',row.unitPrice??'',row.amount,row.notes||''])]);
  };
  $('financeSalesCsv').onclick=()=>{
    const range=d.range();if(!range)return;const rows=saleRows(dataFor(range));
    d.csv('suanjai-sales-'+range.join('-')+'.csv',[['รหัสรายการ','วันที่ขาย','ลูกค้า','สวน','รายการสินค้า','ยอดขายหลังส่วนลด','รับชำระแล้ว','คงเหลือ','สถานะ'],...rows.map(row=>[row.id,row.date,row.name,gardenNames(row),row.orderItems?JSON.stringify(row.orderItems):row.weight+' กก.',d.total(row)??'',d.total(row)===null?'':row.paidAmount||0,d.due(row)??'',({paid:'ชำระแล้ว',partial:'ชำระบางส่วน',unpaid:'ค้างชำระ',unknown:'ยังไม่ระบุราคา'})[M.status(row,d.total,d.due)]])]);
  };
  return {render,setTab,includeDate};
};
