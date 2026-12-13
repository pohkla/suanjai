// Manual integration check after record-storage-fixture.sql in a local test DB.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile),[psql='psql',database='',port='55487']=process.argv.slice(2);
if(!/^suanjai_[a-z0-9_]*test[a-z0-9_]*$/.test(database)||!/^\d{4,5}$/.test(port))throw Error('Disposable loopback test database required');
const workspace='11111111-1111-4111-8111-111111111111';
const query=sql=>run(psql,['-h','127.0.0.1','-p',port,'-U','postgres','-d',database,'-v','ON_ERROR_STOP=1','-At','-c',sql],{env:{...process.env,PGCLIENTENCODING:'UTF8'},windowsHide:true});
const sell=id=>{
 const data={id,date:'2026-12-13',gardenId:'g1',name:'concurrent fixture',weight:7,pricePerKg:25,orderItems:[{gardenId:'g1',plot:'แปลง 1',plotId:'p1',group:'เบอร์รอง',weight:7,pricePerKg:25}]};
 const json=JSON.stringify([{kind:'deliveries',id,base:null,data}]).replace(/[^\x00-\x7f]/g,char=>'\\u'+char.charCodeAt(0).toString(16).padStart(4,'0'));
 return query(`begin;set role authenticated;select set_config('request.jwt.claim.sub','${workspace}',true);select public.suanjai_record_apply('${workspace}','${id}','${json}');select pg_sleep(0.4);commit;`);
};
const results=await Promise.allSettled([sell('concurrent-a'),sell('concurrent-b')]);
if(results.filter(r=>r.status==='fulfilled').length!==1||results.filter(r=>r.status==='rejected'&&/Insufficient .*stock/.test(r.reason.stderr||'')).length!==1)throw Error('Concurrent sales did not serialize safely: '+JSON.stringify(results));
const final=await query("select count(*)::text||'|'||sum((data->>'weight')::numeric)::text from public.suanjai_entries where kind='deliveries' and id in ('concurrent-a','concurrent-b') and not deleted");
if(final.stdout.trim()!=='1|7')throw Error('Concurrent test changed an unexpected number of orders: '+final.stdout);
console.log('PASS: two concurrent 7 kg orders against 10 kg remaining commit exactly one order; the second rolls back.');
