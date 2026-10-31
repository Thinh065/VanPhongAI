'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {fork}=require('node:child_process');
const ROOT=path.resolve(__dirname,'..'),scratch=fs.mkdtempSync(path.join(ROOT,'work','file-api-proof-')),home=path.join(scratch,'home'),a=path.join(scratch,'Project A'),b=path.join(scratch,'Project B');
for(const p of [home,a,b])fs.mkdirSync(p,{recursive:true});fs.writeFileSync(path.join(a,'README.md'),'Selected test source\nSecond line\n');fs.writeFileSync(path.join(a,'.env'),'SECRET_NEVER_RETURN');
let child,output='';const delay=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const probe=net.createServer();await new Promise((r,j)=>probe.once('error',j).listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
 const cfg=path.join(scratch,'config.json');fs.writeFileSync(cfg,JSON.stringify({port,host:'127.0.0.1',dataDir:path.join(scratch,'demo-data'),projects:[],ownerName:'Fixture'}));
 const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP,USERPROFILE:home,APPDATA:path.join(home,'AppData/Roaming'),LOCALAPPDATA:path.join(home,'AppData/Local'),VP_CONFIG_FILE:cfg,PORT:String(port)};
 child=fork(path.join(ROOT,'server.js'),[],{env,execArgv:[],windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});child.stdout.on('data',c=>output=(output+c).slice(-5000));child.stderr.on('data',c=>output=(output+c).slice(-5000));
 async function api(route,body,headers={}){const res=await fetch('http://127.0.0.1:'+port+route,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(5000)});const text=await res.text();let data;try{data=JSON.parse(text);}catch{data=text;}return{status:res.status,data,headers:res.headers};}
 try{
  for(let i=0;i<60;i++){try{if((await api('/workspace/status')).status===200)break;}catch{}await delay(100);}
  const entered=await api('/workspace/activate',{path:a});assert.equal(entered.status,200,output);let current=(await api('/workspace/status')).data;const firstId=current.active.id,firstGen=current.generation;
  const listing=await api('/runner/files?projectId='+firstId);assert.equal(listing.status,200);assert.ok(listing.data.entries.some(e=>e.path==='README.md'));assert.ok(!JSON.stringify(listing.data).includes('SECRET_NEVER_RETURN'));assert.ok(!listing.data.entries.some(e=>e.path==='.env'));
  assert.equal((await api('/runner/files?projectId='+('b'.repeat(24)))).status,409);
  assert.equal((await api('/runner/preview',{projectId:firstId,generation:'stale',files:['README.md']})).status,409);
  assert.equal((await api('/runner/preview',{projectId:firstId,generation:firstGen,files:['README.md']},{Origin:'https://outside.invalid'})).status,403);
  const preview=await api('/runner/preview',{projectId:firstId,generation:firstGen,files:['README.md']});assert.equal(preview.status,200);assert.ok(preview.data.preview.files[0].text.includes('Selected test source'));assert.equal(preview.headers.get('cache-control'),'no-store');
  const refused=await api('/runner/preview',{projectId:firstId,generation:firstGen,files:['.env']});assert.equal(refused.status,400);assert.ok(!JSON.stringify(refused.data).includes('SECRET_NEVER_RETURN'));
  const request={projectId:firstId,requestId:'12345678-1234-4234-8234-123456789001',question:'Explain source',mode:'selected-files',previewId:preview.data.preview.id};
  assert.equal((await api('/runner/start',request)).status,400,'Missing consent must be rejected before executable lookup');assert.equal((await api('/runner/status')).data.busy,false);
  await api('/workspace/activate',{path:b});current=(await api('/workspace/status')).data;assert.equal((await api('/runner/start',{...request,projectId:current.active.id,confirmFiles:true})).status,409,'Old project preview rejected before CLI lookup');
  await api('/workspace/activate',{path:a});current=(await api('/workspace/status')).data;assert.notEqual(current.generation,firstGen);assert.equal((await api('/runner/start',{...request,confirmFiles:true})).status,409,'Preview invalid after leaving and returning');
  const final=(await api('/runner/status')).data;assert.equal(final.busy,false);assert.equal(final.tasks.length,0);console.log('PASS: file picker/preview HTTP routes; selected source returned locally only; hidden secrets omitted; origin/project/generation/consent guards; preview cleared after switching; no model or task launched.');
 }finally{if(child){const stopped=new Promise(r=>child.once('exit',r));child.kill();await stopped;}}
})().catch(e=>{console.error(e);console.error(output);process.exitCode=1;});