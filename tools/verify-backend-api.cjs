'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {fork}=require('node:child_process');
const ROOT=path.resolve(__dirname,'..'),scratch=fs.mkdtempSync(path.join(ROOT,'work/backend-api-proof-')),home=path.join(scratch,'home'),a=path.join(scratch,'TAGZIN'),b=path.join(scratch,'Other');
for(const dir of [home,a,b,path.join(a,'Backend/app'),path.join(a,'Backend/.venv/Lib/site-packages')])fs.mkdirSync(dir,{recursive:true});
for(const name of ['app/main.py','requirements.txt','requirements-lock.txt','.venv/pyvenv.cfg'])fs.writeFileSync(path.join(a,'Backend',name),'fixture');
const binary=path.join(scratch,'python.exe');fs.writeFileSync(binary,'fixture');
const preloader=path.join(scratch,'preload.cjs');
fs.writeFileSync(preloader,`const {spawn}=require('node:child_process');const mod=require(${JSON.stringify(path.join(ROOT,'lib/backend-checks.js'))});const Original=mod.BackendChecks;mod.BackendChecks=class extends Original{constructor(store){super(store,{projectPath:${JSON.stringify(a)},discover:()=>({executable:${JSON.stringify(binary)}}),launch:(exe,args,options)=>spawn(process.execPath,['-e',"process.stdin.once('data',()=>console.log(JSON.stringify({event:'phase',phase:'starting'})));process.stdin.on('data',data=>{if(data.toString().includes('stop'))process.exit(0)});setInterval(()=>{},1000)"],options)});}};`);
let child,output='';const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const probe=net.createServer();await new Promise((r,j)=>probe.once('error',j).listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const cfg=path.join(scratch,'config.json');fs.writeFileSync(cfg,JSON.stringify({port,host:'127.0.0.1',dataDir:path.join(scratch,'data'),ownerName:'Fixture'}));
const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP,USERPROFILE:home,APPDATA:path.join(home,'AppData/Roaming'),LOCALAPPDATA:path.join(home,'AppData/Local'),VP_CONFIG_FILE:cfg,PORT:String(port)};
child=fork(path.join(ROOT,'server.js'),[],{env,execArgv:['--require',preloader],windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});child.stdout.on('data',c=>output=(output+c).slice(-3000));child.stderr.on('data',c=>output=(output+c).slice(-3000));
async function api(route,body,headers={}){const response=await fetch('http://127.0.0.1:'+port+route,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(8000)});const text=await response.text();let data;try{data=JSON.parse(text)}catch{data=text}return{status:response.status,data};}
try{
 for(let i=0;i<60;i++){try{if((await api('/workspace/status')).status===200)break;}catch{}await wait(100);}
 await api('/workspace/activate',{path:a});let current=(await api('/workspace/status')).data;
 const id=current.active.id,generation=current.generation,input={projectId:id,generation};
 assert.equal((await api('/environment/status')).data.backendStatus.supported,true);
 assert.equal((await api('/backend/plan',{...input,command:'anything'})).status,400);
 assert.equal((await api('/backend/plan',{...input,generation:'old'})).status,409);
 assert.equal((await api('/backend/plan',input,{Origin:'https://outside.invalid'})).status,403);
 const plan=(await api('/backend/plan',input)).data.plan,request={...input,planId:plan.id,requestId:'12345678-1234-4234-8234-123456789001'};
 assert.equal((await api('/backend/start',request)).status,400);
 assert.equal((await api('/backend/start',{...request,confirm:true,executable:'arbitrary'})).status,400);
 assert.equal((await api('/backend/start',{...request,confirm:true})).status,202);
 assert.equal((await api('/backend/start',{...request,confirm:true})).data.run.id,'backend-'+request.requestId);
 assert.equal((await api('/environment/status')).data.backendStatus.busy,true);
 assert.equal((await api('/runner/status')).data.busy,true);
 assert.equal((await api('/environment/start',{...input})).status,409);
 assert.equal((await api('/runner/start',{...input})).status,409);
 assert.equal((await api('/backend/cancel',{...input,runId:'old-run'})).status,409);
 const next=(await api('/backend/plan',input)).data.plan;
 await api('/workspace/activate',{path:b});
 let run=JSON.parse(fs.readFileSync(path.join(scratch,'workspaces',id,'environment/backend-run.json')));
 assert.equal(run.status,'cancelled');assert.equal(run.stopped,true);
 assert.equal((await api('/environment/status')).data.backendStatus.run,null);
 assert.equal((await api('/backend/plan',{projectId:(await api('/workspace/status')).data.active.id,generation:(await api('/workspace/status')).data.generation})).status,400);
 await api('/workspace/activate',{path:a});current=(await api('/workspace/status')).data;
 assert.equal((await api('/backend/start',{...request,generation:current.generation,planId:next.id,requestId:'12345678-1234-4234-8234-123456789002',confirm:true})).status,409);
 const newer=(await api('/backend/plan',{projectId:id,generation:current.generation})).data.plan;
 await api('/backend/start',{projectId:id,generation:current.generation,planId:newer.id,requestId:'12345678-1234-4234-8234-123456789003',confirm:true});
 await api('/workspace/leave',{});
 run=JSON.parse(fs.readFileSync(path.join(scratch,'workspaces',id,'environment/backend-run.json')));assert.equal(run.status,'cancelled');assert.equal(run.stopped,true);
 assert.equal((await api('/environment/status')).data.backendStatus.run,null);
 console.log('PASS: backend HTTP origin/consent/generation/command guards; mutual exclusion; idempotency; stale cancel rejected; switch and leave wait for stop; old plans invalid; per-project isolation.');
}finally{if(child){const ended=new Promise(r=>child.once('exit',r));child.kill();await ended;}}
})().catch(e=>{console.error(e);console.error(output);process.exitCode=1;});