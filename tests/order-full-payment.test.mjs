import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync('public/index.html','utf8');
function setup(){
 const nodes={deliveryPayFull:{checked:false,dataset:{manualPaid:'25'}},deliveryPayFullAmount:{},deliveryPaid:{value:'25'},deliveryDiscount:{value:'10'},deliveryWeight:{value:'2'},deliveryPrice:{value:'100'},orderItemRows:{children:[]},deliveryTotalPreview:{}};
 const ctx={$:id=>nodes[id],legacyOrder:false,updateOrderStockLimits(){},orderItemsFromForm:()=>[],OrderModel:{totals:()=>({weight:2,gross:200})},money:n=>'฿'+n.toFixed(2),fmt:String,esc:String};
 runInNewContext(html.slice(html.indexOf('function updateFullPayment('),html.indexOf('function renderCustomers(')),ctx);
 runInNewContext(html.split('\n').find(x=>x.startsWith("$('deliveryPayFull').onchange=")),ctx);
 return {nodes,ctx};
}
test('full payment displays net after discount and tracks later order changes',()=>{
 const {nodes,ctx}=setup();ctx.updateDeliveryPreview();assert.equal(nodes.deliveryPayFullAmount.textContent,'(฿190.00)');
 nodes.deliveryPayFull.checked=true;nodes.deliveryPayFull.onchange();assert.equal(nodes.deliveryPaid.value,'190');assert.equal(nodes.deliveryPaid.readOnly,true);
 nodes.deliveryDiscount.value='30';ctx.updateDeliveryPreview();assert.equal(nodes.deliveryPaid.value,'170');assert.match(nodes.deliveryTotalPreview.innerHTML,/฿0.00/);
 nodes.deliveryPayFull.checked=false;nodes.deliveryPayFull.onchange();assert.equal(nodes.deliveryPaid.value,'25');assert.equal(nodes.deliveryPaid.readOnly,false);
});
test('unpriced legacy orders and invalid net cannot activate full payment',()=>{
 const {nodes,ctx}=setup();ctx.legacyOrder=true;nodes.deliveryPrice.value='';ctx.updateDeliveryPreview();assert.equal(nodes.deliveryPayFull.disabled,true);assert.equal(nodes.deliveryPaid.value,'25');
 nodes.deliveryPrice.value='100';nodes.deliveryPayFull.checked=true;nodes.deliveryPayFull.onchange();nodes.deliveryDiscount.value='201';ctx.updateDeliveryPreview();
 assert.equal(nodes.deliveryPayFull.checked,false);assert.equal(nodes.deliveryPayFull.disabled,true);assert.equal(nodes.deliveryPaid.readOnly,false);assert.equal(nodes.deliveryPaid.value,'25');
});
test('zero net and fractional prices use existing exact totals without changing manual payment',()=>{
 const {nodes,ctx}=setup();ctx.updateFullPayment(0);assert.equal(nodes.deliveryPayFull.disabled,false);assert.equal(nodes.deliveryPaid.value,'25');
 nodes.deliveryPayFull.checked=true;ctx.updateFullPayment(0);assert.equal(nodes.deliveryPaid.value,'0');
 ctx.updateFullPayment(10.005);assert.equal(nodes.deliveryPaid.value,'10.005');
 assert.match(html,/id="deliveryPaid"[^>]+step="any"/);
});
test('opening orders initializes full payment from persisted totals and form reset clears it',()=>{
 assert.match(html,/deliveryPayFull'\).checked=Boolean\(r&&deliveryTotal\(r\)!==null/);
 assert.match(html,/deliveryPayFull'\).dataset.manualPaid=String\(r\?\.paidAmount\?\?0\)/);
 assert.match(html,/function closeDelivery\(\)[\s\S]*?deliveryForm'\).reset\(\)/);
});
