import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
const files=['contact-channels.js','record-store.js','record-bridge.js','profile-photo.js','finance-model.js','finance-dashboard.js','finance-dashboard.css','index.html','cloud-config.js','manifest.webmanifest','sw.js','icon-192.png','icon-512.png','login-orchard.png','app-shell.css','app-shell.js','activity-list-model.js','activity-list.js','order-model-v2.js','order-directory.js'];
const env={...process.env,SUPABASE_URL:'',SUPABASE_PUBLISHABLE_KEY:'',SUPABASE_RECORD_STORAGE:'',VERCEL_ENV:''};
test('assets exist and script syntax is valid',()=>{for(const f of files)assert.ok(existsSync('public/'+f),f);const h=readFileSync('public/index.html','utf8');const dir=mkdtempSync(join(tmpdir(),'suandee-'));for(const [i,m] of [...h.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].entries()){const f=join(dir,`${i}.js`);writeFileSync(f,m[1]);execFileSync(process.execPath,['--check',f]);}for(const f of ['contact-channels.js','record-store.js','record-bridge.js','profile-photo.js','finance-model.js','finance-dashboard.js','sw.js','cloud-config.js','app-shell.js','activity-list-model.js','activity-list.js'])execFileSync(process.execPath,['--check','public/'+f]);const manifest=JSON.parse(readFileSync('public/manifest.webmanifest'));for(const icon of manifest.icons)assert.ok(existsSync('public/'+icon.src));});
test('build local and cloud; production refuses missing config',()=>{execFileSync(process.execPath,['scripts/build.mjs'],{env});for(const f of files)assert.ok(existsSync('dist/'+f));assert.match(readFileSync('dist/cloud-config.js','utf8'),/"url":""/);assert.notEqual(spawnSync(process.execPath,['scripts/build.mjs'],{env:{...env,VERCEL_ENV:'production'}}).status,0);execFileSync(process.execPath,['scripts/build.mjs'],{env:{...env,VERCEL_ENV:'production',SUPABASE_URL:'https://test-ref.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_TEST_ONLY'}});assert.match(readFileSync('dist/cloud-config.js','utf8'),/test-ref/);execFileSync(process.execPath,['scripts/build.mjs'],{env});});

test('record mode requires explicit configured opt-in and is absent from the default local mode',()=>{
 execFileSync(process.execPath,['scripts/build.mjs'],{env});assert.match(readFileSync('dist/cloud-config.js','utf8'),/"recordStorage":false/);
 assert.notEqual(spawnSync(process.execPath,['scripts/build.mjs'],{env:{...env,SUPABASE_RECORD_STORAGE:'true'}}).status,0);
 execFileSync(process.execPath,['scripts/build.mjs'],{env:{...env,SUPABASE_URL:'https://test-ref.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_TEST_ONLY',SUPABASE_RECORD_STORAGE:'true'}});
 assert.match(readFileSync('dist/cloud-config.js','utf8'),/"recordStorage":true/);execFileSync(process.execPath,['scripts/build.mjs'],{env});
});

test('app shell keeps garden workflow hooks and responsive navigation',()=>{
 const h=readFileSync('public/index.html','utf8');
 for(const id of ['gardenTotal','gardenAreaTotal','gardenFruitTotal','gardenListCount','gardenForm','gardenList']) assert.match(h,new RegExp('id=\"'+id+'\"'));
 for(const page of ['dashboard','gardens','record','finance','calendar','activities','customers','settings']) assert.match(h,new RegExp('data-page=\"'+page+'\"'));
 const css=readFileSync("public/app-shell.css","utf8"); assert.match(css,/--sidebar-full: 232px/);
 assert.match(css,/@media \(max-width: 767px\)/);
 assert.match(h,/function renderGardens\(\)[\s\S]*gardenAreaTotal/);
 assert.match(readFileSync('public/sw.js','utf8'),/suanjai-v2\.2\.4-contact-channels-r1/);
});

test('restoring a session starts with the login controls hidden', () => {
  const html = readFileSync('public/index.html', 'utf8');
  assert.match(html, /<div id="cloudAuthActions"[^>]*\bhidden>/);
  assert.match(html, /<form id="cloudLoginForm" hidden>/);
});

test('compiled app shell uses the package version and caches its assets', () => {
 const {version} = JSON.parse(readFileSync('package.json','utf8'));
 const html = readFileSync('dist/index.html','utf8');
 assert.ok(html.includes('<meta name="app-version" content="' + version + '">'));
 const sw = readFileSync('public/sw.js','utf8');
 for(const asset of ['app-shell.css','app-shell.js']) {
  assert.ok(html.includes('"' + asset + (asset.endsWith('.css')?'?v=record-storage"':'?v=profile-photo"')));
  assert.ok(sw.includes("'./" + asset + "'"));
 }
});

test('garden photos validate without requiring images in older backups', async () => {
 const {runInNewContext} = await import('node:vm');
 const html = readFileSync('public/index.html','utf8');
 const source = ['validGardenPhoto','plotArea','validGardenPlots','validGarden'].map(name=>html.split('\n').find(line=>line.startsWith('function '+name+'('))).join('\n');
 const validGarden = runInNewContext(source+'\nvalidGarden');
 const garden = {id:'garden-1',name:'สวนหลัก',fruit:'',location:'',area:null};
 assert.ok(validGarden(garden));
 assert.ok(validGarden({...garden,photo:'data:image/jpeg;base64,/9j/'}));
 assert.equal(validGarden({...garden,photo:'https://example.test/image.jpg'}),false);
 assert.equal(validGarden({...garden,photo:'data:image/jpeg;base64,'+'A'.repeat(100000)}),false);
});
