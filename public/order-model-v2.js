window.OrderModel = {
  dateBounds(period, today, start = '', end = '') {
    const [year, month] = today.split('-').map(Number);
    const iso = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
    if (period === 'today') return [today,today];
    if (period === 'week') {
      const first = new Date(year,month-1,Number(today.slice(-2)),12);
      first.setDate(first.getDate()-(first.getDay()+6)%7);
      const last = new Date(first);
      last.setDate(last.getDate()+6);
      return [iso(first),iso(last)];
    }
    if (period === 'month') return [iso(new Date(year,month-1,1,12)),iso(new Date(year,month,0,12))];
    if (period === 'previousMonth') return [iso(new Date(year,month-2,1,12)),iso(new Date(year,month-1,0,12))];
    if (period === 'year') return [year+'-01-01',year+'-12-31'];
    return period === 'custom' ? [start,end] : ['',''];
  },
  filter(orders, filters, normalizeName = name => name) {
    const search = filters.search.trim().normalize('NFC').toLocaleLowerCase('th');
    return orders.filter(order => (!filters.start || order.date >= filters.start) &&
      (!filters.end || order.date <= filters.end) && (!filters.garden || this.gardenIds(order).includes(filters.garden)) &&
      (!filters.customer || normalizeName(order.name) === filters.customer) &&
      (!search || order.name.normalize('NFC').toLocaleLowerCase('th').includes(search)))
      .sort((a,b) => b.date.localeCompare(a.date) || String(b.created||'').localeCompare(String(a.created||'')) || a.id.localeCompare(b.id));
  },
  paginate(rows, page, size) {
    const pages = Math.max(1,Math.ceil(rows.length/size));
    const current = Math.max(1,Math.min(page,pages));
    return {page:current,pages,total:rows.length,rows:rows.slice((current-1)*size,current*size)};
  },
  validItems(items) {
    return Array.isArray(items) && items.length > 0 && items.every(item => item && typeof item === 'object') &&
      items.every(item => item && ['เบอร์ช่อ', 'เบอร์รอง', 'คัดพิเศษ', 'เกรดปกติ'].includes(item.group) &&
        (item.gardenId === undefined || (typeof item.gardenId === 'string' && item.gardenId.trim() && typeof item.plot === 'string' && item.plot.length <= 120 && (item.plotId === undefined || typeof item.plotId === 'string'))) &&
        (item.productName === undefined || (typeof item.productName === 'string' && item.productName.length <= 120)) &&
        Number.isFinite(item.weight) && item.weight > 0 &&
        Number.isFinite(item.pricePerKg) && item.pricePerKg >= 0);
  },
  totals(items) {
    const weight = items.reduce((sum, item) => sum + item.weight, 0);
    const gross = items.reduce((sum, item) => sum + item.weight * item.pricePerKg, 0);
    return { weight, gross, pricePerKg: weight ? gross / weight : null };
  },
  lines(order) {
    return order.orderItems ? order.orderItems.map(item=>({...item,gardenId:item.gardenId||order.gardenId,plot:item.plot||''})) : [{gardenId:order.gardenId,plot:'',group:'',weight:order.weight,pricePerKg:order.pricePerKg}];
  },
  gardenIds(order) { return [...new Set(this.lines(order).map(item=>item.gardenId))]; },
  forGarden(order, gardenId) {
    if (!gardenId) return order;
    const lines=this.lines(order), selected=lines.filter(item=>item.gardenId===gardenId);
    if (!selected.length) return null;
    if (!order.orderItems) return order;
    const totals=this.totals(selected), all=this.totals(lines);
    const share=all.gross>0?totals.gross/all.gross:totals.weight/all.weight;
    return {...order,gardenId,orderItems:selected,weight:totals.weight,pricePerKg:totals.pricePerKg,
      discount:(order.discount||0)*share,paidAmount:(order.paidAmount||0)*share};
  },
  stockKey(item, gardens) {
    const garden=gardens.find(g=>g.id===item.gardenId);
    const plotId=item.plotId || garden?.plots?.find(p=>p.name===(item.plot||''))?.id;
    return JSON.stringify([item.gardenId,plotId?'id:'+plotId:'name:'+(item.plot||''),item.group]);
  },
  stock(records, orders, gardens, excludeId=null) {
    const shared=window.RecordInventory?.(excludeId);if(shared)return shared;
    const balances=new Map();
    const add=(item,sign)=>{const key=this.stockKey(item,gardens);balances.set(key,(balances.get(key)||0)+sign*Math.round(item.weight*1000));};
    for(const record of records)if(record.type==='harvest')for(const item of record.detail.items)
      add({...item,gardenId:record.gardenId,plot:record.plot||'',plotId:record.plotId},1);
    for(const order of orders)if(order.id!==excludeId)for(const item of this.lines(order))add(item,-1);
    return balances;
  },
  available(item, records, orders, gardens, excludeId=null, draft=[], index=-1) {
    const key=this.stockKey(item,gardens), stock=this.stock(records,orders,gardens,excludeId);
    // Unassigned historical sales still consume garden/grade stock. Do not
    // invent a source plot: enforce shared aggregate limits as well as the plot.
    const matches=[
      candidate=>candidate===key,
      candidate=>{const [garden,,group]=JSON.parse(candidate);return garden===item.gardenId&&group===item.group;},
      candidate=>JSON.parse(candidate)[0]===item.gardenId
    ];
    const limits=matches.map(match=>{
      let balance=0;
      for(const [candidate,weight] of stock)if(match(candidate))balance+=weight;
      for(const [i,line] of draft.entries())if(i!==index&&match(this.stockKey(line,gardens)))balance-=Math.round((line.weight||0)*1000);
      return balance;
    });
    return Math.max(0,Math.min(...limits)/1000);
  },
  fitsStock(items, records, orders, gardens, excludeId=null) {
    for(const item of items){
      if(!Number.isFinite(item.weight)||item.weight<=0||!gardens.some(g=>g.id===item.gardenId)||typeof item.plot!=='string')return false;
    }
    return items.every((item,index)=>Math.round(item.weight*1000)<=Math.round(this.available(item,records,orders,gardens,excludeId,items,index)*1000));
  },
  validExtras(order) {
    if (order.contactChannel !== undefined && !(['', 'facebook', 'line', 'phone', 'walkin'].includes(order.contactChannel) || (typeof order.contactChannel === 'string' && /^custom:.{1,60}$/u.test(order.contactChannel)))) return false;
    for (const [key, limit] of [['contactDetail', 200], ['shippingMethod', 200], ['notes', 2000]]) {
      if (order[key] !== undefined && (typeof order[key] !== 'string' || order[key].length > limit)) return false;
    }
    if (order.orderItems === undefined) return true;
    if (!this.validItems(order.orderItems)) return false;
    const totals = this.totals(order.orderItems);
    return Math.abs(order.weight - totals.weight) < 0.000001 &&
      typeof order.pricePerKg === 'number' && Math.abs(order.pricePerKg - totals.pricePerKg) < 0.000001;
  }
};
