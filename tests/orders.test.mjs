import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const context={window:{},Number,Set,Date};
runInNewContext(readFileSync('public/order-model-v2.js','utf8'),context);
const OrderModel=context.window.OrderModel;
const html=readFileSync('public/index.html','utf8');
for(const name of ['validDelivery','deliveryTotal','deliveryDue']){
 const line=html.split('\n').find(line=>line.startsWith('function '+name+'('));
 runInNewContext(line,context);
}
context.OrderModel=OrderModel;
context.gardens=[{id:'garden-1'}];
context.localISO=date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
const legacy={id:'order-1',date:'2026-12-11',gardenId:'garden-1',name:'ลูกค้า',weight:3,pricePerKg:50,discount:0,paidAmount:0};
const items=[{group:'เบอร์ช่อ',weight:2,pricePerKg:100},{group:'เบอร์รอง',weight:3,pricePerKg:60}];
const totals=OrderModel.totals(items);
const order={...legacy,weight:totals.weight,pricePerKg:totals.pricePerKg,orderItems:items};
test('legacy deliveries keep original total and missing-price behavior',()=>{
 assert.ok(context.validDelivery(legacy));
 assert.equal(context.deliveryTotal(legacy),150);
 assert.ok(context.validDelivery({...legacy,pricePerKg:null}));
 assert.equal(context.deliveryTotal({...legacy,pricePerKg:null}),null);
});
test('grade totals preserve revenue and receivables after JSON roundtrip',()=>{
 const restored=JSON.parse(JSON.stringify({...order,discount:20,paidAmount:100}));
 assert.ok(context.validDelivery(restored));
 assert.equal(restored.weight,5);
 assert.equal(context.deliveryTotal(restored),360);
 assert.equal(context.deliveryDue(restored),260);
 assert.equal(restored.weight*restored.pricePerKg,380);
});
test('orders reject invalid grade lines and mismatched aggregated data',()=>{
 for(const data of [[],[null],[{...items[0],weight:-1}],[{...items[0],pricePerKg:Infinity}]])assert.equal(OrderModel.validItems(data),false);
 assert.equal(context.validDelivery({...order,weight:99}),false);
 assert.equal(context.validDelivery({...order,pricePerKg:1}),false);
 assert.equal(context.validDelivery({...order,paidAmount:999}),false);
 assert.equal(context.validDelivery({...order,gardenId:'other-workspace'}),false);
});
test('optional order contacts and notes survive and are validated',()=>{
 const data={...order,contactChannel:'facebook',contactDetail:'เพจลูกค้า',shippingMethod:'รับที่สวน',notes:'รีวิว'};
 assert.ok(context.validDelivery(data));
 assert.ok(context.validDelivery(JSON.parse(JSON.stringify(data))));
 assert.equal(context.validDelivery({...data,contactChannel:'invalid'}),false);
 assert.equal(context.validDelivery({...data,notes:'x'.repeat(2001)}),false);
});

test('order date presets cover month/year boundaries and custom ranges',()=>{
 assert.deepEqual([...OrderModel.dateBounds('previousMonth','2026-01-11')],['2025-12-01','2025-12-31']);
 assert.deepEqual([...OrderModel.dateBounds('month','2024-02-11')],['2024-02-01','2024-02-29']);
 assert.deepEqual([...OrderModel.dateBounds('week','2026-12-11')],['2026-12-07','2026-12-13']);
 assert.deepEqual([...OrderModel.dateBounds('year','2026-12-11')],['2026-01-01','2026-12-31']);
 assert.deepEqual([...OrderModel.dateBounds('all','2026-12-11')],['','']);
 assert.deepEqual([...OrderModel.dateBounds('custom','2026-12-11','2026-01-01','2026-02-01')],['2026-01-01','2026-02-01']);
});
test('directory combines search date garden and customer filters without mutating orders',()=>{
 const rows=[{...legacy,id:'b',date:'2026-12-10',name:'สมชาย'},{...order,id:'a',date:'2026-12-11',name:'สมชาย'},{...legacy,id:'c',gardenId:'other',name:'สมหญิง'}];
 const before=JSON.stringify(rows);
 const filters={search:'สม',start:'2026-12-11',end:'2026-12-31',garden:'garden-1',customer:'สมชาย'};
 const filtered=OrderModel.filter(rows,filters);
 assert.equal(filtered.length,1);
 assert.equal(filtered[0].id,'a');
 assert.equal(JSON.stringify(rows),before);
 const all=OrderModel.filter(rows,{...filters,search:'',start:'',end:'',garden:'',customer:''});
 assert.equal(all.length,3);
 assert.equal(OrderModel.paginate(all,2,1).rows.length,1);
 assert.equal(OrderModel.paginate(filtered,9,10).page,1);
});

test('orders support several products and repeated grades with exact totals',()=>{
 const lines=[
  {id:'a',productName:'สละ',group:'เบอร์ช่อ',weight:2,pricePerKg:100},
  {id:'b',productName:'มะม่วง',group:'คัดพิเศษ',weight:3,pricePerKg:80},
  {id:'c',productName:'ลำไย',group:'เกรดปกติ',weight:1,pricePerKg:50},
  {id:'d',productName:'สละอีกแปลง',group:'เบอร์ช่อ',weight:1,pricePerKg:90}
 ];
 assert.ok(OrderModel.validItems(lines));
 const sum=OrderModel.totals(lines);
 assert.equal(sum.weight,7);
 assert.equal(sum.gross,580);
 const saved={...legacy,weight:sum.weight,pricePerKg:sum.pricePerKg,orderItems:lines};
 assert.ok(context.validDelivery(JSON.parse(JSON.stringify(saved))));
 assert.equal(context.deliveryTotal(saved),580);
 assert.equal(OrderModel.validItems([{...lines[0],group:'ไม่รองรับ'}]),false);
 assert.equal(OrderModel.validItems([{...lines[0],productName:'x'.repeat(121)}]),false);
});

const stockGardens=[{id:'garden-1',plots:[{id:'p1',name:'แปลง 1'},{id:'p2',name:'แปลง 2'}]},{id:'garden-2',plots:[{id:'p3',name:'แปลง 1'}]}];
const source={gardenId:'garden-1',plot:'แปลง 1',plotId:'p1',group:'เบอร์ช่อ'};
const harvest=(id,data,weight)=>({id,type:'harvest',gardenId:data.gardenId,plot:data.plot,plotId:data.plotId,detail:{items:[{group:data.group,grade:'1',weight}]}});
const stockRecords=[harvest('h1',source,10),harvest('h2',{...source,group:'เบอร์รอง'},20),harvest('h3',{...source,plot:'แปลง 2',plotId:'p2'},30),harvest('h4',{...source,gardenId:'garden-2',plotId:'p3'},40)];
const sale=(id,weight)=>({id,gardenId:'garden-1',orderItems:[{...source,weight,pricePerKg:100}]});
test('inventory isolates garden plot and grade, aggregates harvests and subtracts all saved orders',()=>{
 const orders=[sale('s1',3),sale('s2',2)];
 assert.equal(OrderModel.available(source,stockRecords,orders,stockGardens),5);
 assert.equal(OrderModel.available({...source,group:'เบอร์รอง'},stockRecords,orders,stockGardens),20);
 assert.equal(OrderModel.available({...source,plot:'แปลง 2',plotId:'p2'},stockRecords,orders,stockGardens),30);
 assert.equal(OrderModel.available({...source,gardenId:'garden-2',plotId:'p3'},stockRecords,orders,stockGardens),40);
 assert.equal(OrderModel.available(source,[...stockRecords,harvest('h5',source,2)],orders,stockGardens),7);
});
test('editing returns own allocation and repeated rows cannot oversell the same stock',()=>{
 const orders=[sale('editing',7),sale('other',2)];
 const draft=[{...source,weight:5},{...source,weight:4}];
 assert.equal(OrderModel.available(source,stockRecords,orders,stockGardens,'editing',draft,0),4);
 assert.equal(OrderModel.fitsStock(draft,stockRecords,orders,stockGardens,'editing'),false);
 assert.ok(OrderModel.fitsStock([{...source,weight:8}],stockRecords,orders,stockGardens,'editing'));
 assert.equal(OrderModel.fitsStock([{...source,weight:8.001}],stockRecords,orders,stockGardens,'editing'),false);
 assert.equal(OrderModel.available(source,stockRecords,[sale('other',12)],stockGardens),0);
});
test('inventory uses gram precision and deleting an order releases its allocation',()=>{
 const records=[harvest('h',source,0.3)];
 const orders=[sale('s1',0.1)];
 assert.ok(OrderModel.fitsStock([{...source,weight:0.2}],records,orders,stockGardens));
 assert.equal(OrderModel.available(source,records,[],stockGardens),0.3);
 assert.equal(OrderModel.available(source,records,orders,stockGardens),0.2);
});
test('legacy unassigned plots are separate and stable plot ids survive renaming',()=>{
 const oldHarvest={...stockRecords[0],plotId:undefined};
 assert.equal(OrderModel.available(source,[oldHarvest],[],stockGardens),10);
 const renamed=[{...stockGardens[0],plots:[{id:'p1',name:'ชื่อใหม่'}]}];
 assert.equal(OrderModel.available({...source,plot:'ชื่อใหม่'},stockRecords,[sale('s',2)],renamed),8);
 assert.equal(OrderModel.available(source,[{...oldHarvest,plot:''}],[],stockGardens),0);
 const oldSale={id:'old',gardenId:'garden-1',orderItems:[{group:'เบอร์ช่อ',weight:2,pricePerKg:1}]};
 assert.equal(OrderModel.available({...source,plot:'',plotId:undefined},[{...oldHarvest,plot:''}],[oldSale],stockGardens),8);
});
test('mixed garden reports split revenue discounts and payments proportionally without duplication',()=>{
 const lines=[{...source,weight:2,pricePerKg:100},{...source,gardenId:'garden-2',plotId:'p3',weight:3,pricePerKg:100}];
 const order={...legacy,id:'mixed',orderItems:lines,weight:5,pricePerKg:100,discount:50,paidAmount:200};
 assert.deepEqual([...OrderModel.gardenIds(order)],['garden-1','garden-2']);
 const a=OrderModel.forGarden(order,'garden-1'),b=OrderModel.forGarden(order,'garden-2');
 assert.equal(a.weight,2);assert.equal(b.weight,3);assert.equal(a.discount,20);assert.equal(b.discount,30);
 assert.equal(a.paidAmount+b.paidAmount,200);assert.equal(context.deliveryTotal(a)+context.deliveryTotal(b),450);
 assert.equal(OrderModel.filter([order],{search:'',garden:'garden-2'}).length,1);
 assert.equal(OrderModel.forGarden(order,'missing'),null);
 context.gardens=stockGardens;assert.ok(context.validDelivery(order));
 assert.equal(context.validDelivery({...order,orderItems:[{...lines[0],gardenId:'outside'},{...lines[1]}]}),false);
});

test('legacy 179 kg sales without plots consume named-plot harvest and edits release only their own weight',()=>{
 const records=[harvest('h1',source,123),harvest('h2',source,56)];
 const orders=[50,73,56].map((weight,i)=>({id:'old-'+i,gardenId:source.gardenId,orderItems:[{group:source.group,weight,pricePerKg:25}]}));
 const before=JSON.stringify({records,orders});
 assert.equal(OrderModel.available(source,records,orders,stockGardens),0);
 assert.equal(OrderModel.fitsStock([{...source,weight:179}],records,orders,stockGardens),false);
 assert.equal(OrderModel.available(source,records,orders,stockGardens,'old-0'),50);
 assert.ok(OrderModel.fitsStock([{...source,weight:50}],records,orders,stockGardens,'old-0'));
 assert.equal(OrderModel.fitsStock([{...source,weight:50.001}],records,orders,stockGardens,'old-0'),false);
 assert.equal(JSON.stringify({records,orders}),before);
});

test('legacy shared liabilities cannot be spent twice across plots or grades',()=>{
 const second={...source,plot:'แปลง 2',plotId:'p2'};
 const records=[harvest('a',source,10),harvest('b',second,10)];
 const old={id:'old',gardenId:source.gardenId,orderItems:[{group:source.group,weight:12,pricePerKg:1}]};
 assert.equal(OrderModel.available(source,records,[old],stockGardens),8);
 assert.equal(OrderModel.fitsStock([{...source,weight:5},{...second,weight:4}],records,[old],stockGardens),false);
 assert.ok(OrderModel.fitsStock([{...source,weight:4},{...second,weight:4}],records,[old],stockGardens));
 const ungraded={id:'aggregate',gardenId:source.gardenId,weight:20,pricePerKg:1};
 assert.equal(OrderModel.available(source,records,[ungraded],stockGardens),0);
 assert.equal(OrderModel.available({...source,gardenId:'garden-2',plotId:'p3'},stockRecords,[old],stockGardens),40);
});
