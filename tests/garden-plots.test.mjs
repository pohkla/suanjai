import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync('public/index.html','utf8');
const ctx={};
for(const name of ['validGardenPhoto','plotArea','validGardenPlots','validGarden'])runInNewContext(html.split('\n').find(line=>line.startsWith('function '+name+'(')),ctx);
const legacy={id:'a',name:'สวน A',fruit:'สละ',location:'',area:6};
const garden={...legacy,plots:[{id:'p1',name:'แปลง 1',area:3},{id:'p2',name:'แปลง 2',area:3}]};
test('legacy gardens remain valid and two plots preserve six rai through backup roundtrip',()=>{
 assert.ok(ctx.validGarden(legacy));assert.ok(ctx.validGarden({...legacy,area:null}));
 const restored=JSON.parse(JSON.stringify(garden));assert.ok(ctx.validGarden(restored));assert.equal(ctx.plotArea(restored.plots),6);
});
test('reject invalid plots and totals without accepting corrupt snapshots',()=>{
 for(const plots of [[],[null],[{id:'x',name:'',area:3}],[{id:'x',name:'แปลง',area:-1}],[{id:'x',name:'แปลง',area:Infinity}],[garden.plots[0],garden.plots[0]]])assert.equal(ctx.validGarden({...garden,plots}),false);
 assert.equal(ctx.validGarden({...garden,area:7}),false);
});
test('offline shell launches and cache update removes old shell only',async()=>{
 const handlers={};const deleted=[];const cached=[];let fallback;
 const scope={self:{location:{origin:'http://localhost'},addEventListener:(name,fn)=>handlers[name]=fn,skipWaiting:async()=>{},clients:{claim:async()=>{}}},URL,fetch:async()=>{throw Error('offline');},caches:{open:async()=>({addAll:async assets=>cached.push(...assets)}),keys:async()=>['suanjai-v2.2.4-garden-plots','suanjai-v2.2.4-record-storage-r1','other-app'],delete:async key=>deleted.push(key),match:async key=>{fallback=key;return 'cached shell';}}};
 runInNewContext(readFileSync('public/sw.js','utf8'),scope);
 let pending;handlers.install({waitUntil:p=>pending=p});await pending;assert.ok(cached.includes('./index.html'));
 handlers.activate({waitUntil:p=>pending=p});await pending;assert.deepEqual(deleted,['suanjai-v2.2.4-garden-plots','suanjai-v2.2.4-record-storage-r1']);
 handlers.fetch({request:{method:'GET',url:'http://localhost/',mode:'navigate'},respondWith:p=>pending=p});assert.equal(await pending,'cached shell');assert.equal(fallback,'./index.html');
 let intercepted=false;handlers.fetch({request:{method:'GET',url:'https://example.supabase.co/auth/v1/user'},respondWith:()=>intercepted=true});assert.equal(intercepted,false);
});

const plotContext={fmt:String};
runInNewContext(html.slice(html.indexOf('function activityPlotOptions('),html.indexOf("$('entryGarden').addEventListener")),plotContext);
test('activity dropdown follows selected garden and preserves legacy values only when supplied',()=>{
 const elements={entryGarden:{value:'a'},plot:{value:'',replaceChildren(...options){this.options=options;}},plotHelp:{textContent:''}};
 plotContext.$=id=>elements[id];plotContext.Option=function(label,value){this.label=label;this.value=value;};
 plotContext.gardens=[{id:'a',plots:garden.plots},{id:'b',plots:[{id:'other',name:'แปลง B',area:2}]},{id:'legacy'}];
 plotContext.refreshActivityPlots();assert.equal(elements.plot.options.length,3);assert.equal(elements.plot.options[1].label,'แปลง 1 · 3 ไร่');
 elements.entryGarden.value='b';plotContext.refreshActivityPlots();assert.equal(elements.plot.value,'');assert.equal(elements.plot.options.length,2);assert.equal(elements.plot.options[1].value,'แปลง B');
 plotContext.refreshActivityPlots('ต้นเก่า 9');assert.equal(elements.plot.value,'ต้นเก่า 9');assert.match(elements.plot.options[2].label,/ข้อมูลเดิม/);
 elements.entryGarden.value='legacy';plotContext.refreshActivityPlots();assert.equal(elements.plot.options.length,1);assert.match(elements.plotHelp.textContent,/ยังไม่ได้เพิ่มแปลง/);
});

test('activity form requires a plot and submit guard rejects empty values before persistence',()=>{
 assert.match(html,/<select id="plot" required/);
 for(const value of ['', '   ']){
  let error='',focused=false;
  const plot={value,focus(){focused=true;}};
  const form={};
  const context={savingActivity:false,$:id=>id==='entryForm'?form:plot,showActivityError:(field,text)=>error=text};
  runInNewContext(html.split('\n').find(line=>line.startsWith("$('entryForm').onsubmit=")),context);
  form.onsubmit({preventDefault(){}});
  assert.match(error,/กรุณาเลือกแปลง/);assert.ok(focused);
 }
});
