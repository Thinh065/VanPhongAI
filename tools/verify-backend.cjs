'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const {BackendChecks}=require('../lib/backend-checks');
const ROOT=path.resolve(__dirname,'..'),scratch=fs.mkdtempSync(path.join(ROOT,'work/backend-proof-'));
const project={id:'a'.repeat(24),mode:'project',path:path.join(scratch,'TAGZIN')},other={id:'b'.repeat(24),mode:'project',path:path.join(scratch,'Other')};
const folder=path.join(project.path,'Backend');
for(const dir of [folder,path.join(folder,'app'),path.join(folder,'.venv/Lib/site-packages'),other.path])fs.mkdirSync(dir,{recursive:true});
for(const name of ['app/__init__.py','app/main.py','requirements.txt','requirements-lock.txt','.venv/pyvenv.cfg'])fs.writeFileSync(path.join(folder,name),'fixture');
fs.writeFileSync(path.join(folder,'.env'),'SECRET_MUST_NOT_LEAK');
const binary=path.join(scratch,'python.exe');fs.writeFileSync(binary,'fixture python');
let behavior='normal',launches=0;
const proof={status:'passed',runtime:['fastapi','uvicorn','httpx','pydantic-settings','PyJWT'].map(name=>({name,version:'1.0.0',compatible:true})),pipCheck:'passed',lockDifferenceCount:0,configuration:{valid:true,supabaseConfigured:true,goongConfigured:false},health:{httpStatus:200,status:'ok',supabaseConfigured:true},sourceUnchanged:true,stopped:true,externalRequests:0,secret:'SECRET_MUST_NOT_LEAK'};
function launch(executable,args,options){
 launches++;assert.equal(executable,binary);assert.deepEqual(args.slice(0,3),['-I','-B','-S']);assert.equal(options.shell,false);assert.equal(options.windowsHide,true);assert.ok(!options.env.PATH&&!options.env.OPENAI_API_KEY&&!options.env.SUPABASE_URL);assert.ok(!options.cwd.startsWith(project.path));
 const mode=behavior,raw=JSON.stringify({event:'result',result:proof});
 const code=mode==='slow'?"process.stdin.resume();setInterval(()=>{},1000)":mode==='bad'?"process.stdin.once('data',()=>{console.log('SECRET_MUST_NOT_LEAK');process.exit(0)})":mode==='large'?"process.stdin.once('data',()=>process.stdout.write('SECRET_MUST_NOT_LEAK'.repeat(5000)))":`process.stdin.once('data',()=>{console.log(JSON.stringify({event:'phase',phase:'packages'}));console.log(${JSON.stringify(raw)});process.exit(0)})`;
 return spawn(process.execPath,['-e',code],options);
}
const checker=new BackendChecks(path.join(scratch,'store'),{projectPath:project.path,discover:()=>({executable:binary}),launch,timeoutMs:2500});
let number=0;
const plan=()=>checker.plan(project,{projectId:project.id,generation:'g'},'g');
const input=p=>({projectId:project.id,generation:'g',planId:p.id,confirm:true,requestId:'12345678-1234-4234-8234-'+String(++number).padStart(12,'0')});
async function settled(instance=checker){for(let i=0;i<300&&instance.current;i++)await new Promise(r=>setTimeout(r,20));assert.equal(instance.current,null);}
(async()=>{try{
 assert.equal(checker.status(null).run,null);assert.equal(checker.status(other).supported,false);
 assert.throws(()=>checker.plan(other,{projectId:other.id,generation:'g'},'g'),/TAGZIN/);
 assert.throws(()=>checker.plan(project,{projectId:project.id,generation:'old'},'g'),/thay đổi/);
 assert.throws(()=>checker.plan(project,{projectId:project.id,generation:'g',command:'arbitrary'},'g'),/tùy ý/);
 let p=plan(),request=input(p);
 assert.throws(()=>checker.start(project,{...request,confirm:false},'g'),/duyệt/);
 assert.throws(()=>checker.start(project,{...request,args:['install']},'g'),/tùy ý/);
 checker.plans.get(p.id).expiresAt=0;assert.throws(()=>checker.start(project,request,'g'),/hết hạn/);
 p=plan();request=input(p);fs.appendFileSync(path.join(folder,'app/main.py'),'changed');assert.throws(()=>checker.start(project,request,'g'),/thay đổi/);fs.writeFileSync(path.join(folder,'app/main.py'),'fixture');
 p=plan();request=input(p);checker.start(project,request,'g');assert.equal(checker.start(project,request,'g').id,'backend-'+request.requestId);assert.equal(launches,1);assert.throws(()=>checker.start(project,input(plan()),'g'),/Đang có/);await settled();
 assert.equal(checker.status(project).run.status,'passed');assert.equal(require('../lib/check-history').readCheckHistory(path.join(scratch,'store'),project).entries[0].status,'passed');assert.equal(require('../lib/check-history').readCheckDetail(path.join(scratch,'store'),project,'backend-'+request.requestId).details.health.httpStatus,200);assert.equal(checker.status(project).run.stopped,true);assert.equal(checker.start(project,request,'g').status,'passed');assert.equal(launches,1);
 assert.equal(checker.status(other).run,null);
 const stored=fs.readFileSync(path.join(checker.directory(project),'backend-smoke.json'),'utf8');assert.ok(!stored.includes('SECRET_MUST_NOT_LEAK'));
 behavior='slow';checker.start(project,input(plan()),'g');const ending=checker.stop('project-switch');assert.equal(checker.status(project).run.status,'cancelling');assert.ok(checker.current);await ending;assert.equal(checker.status(project).run.status,'cancelled');assert.equal(require('../lib/check-history').readCheckHistory(path.join(scratch,'store'),project).entries[0].status,'cancelled');assert.equal(checker.current,null);
 const timed=new BackendChecks(path.join(scratch,'timed'),{projectPath:project.path,discover:()=>({executable:binary}),launch,timeoutMs:40});const tp=timed.plan(project,{projectId:project.id,generation:'g'},'g');timed.start(project,input(tp),'g');await settled(timed);assert.equal(timed.status(project).run.status,'timed_out');
 for(const mode of ['bad','large']){behavior=mode;checker.start(project,input(plan()),'g');await settled();assert.equal(checker.status(project).run.status,'failed');assert.ok(!fs.readFileSync(path.join(checker.directory(project),'backend-run.json'),'utf8').includes('SECRET_MUST_NOT_LEAK'));}
 const file=path.join(checker.directory(project),'backend-run.json');const old=JSON.parse(fs.readFileSync(file));old.status='running';fs.writeFileSync(file,JSON.stringify(old));assert.equal(checker.status(project).run.status,'interrupted');
 checker.clearPlans();assert.throws(()=>checker.start(project,input(p),'g'),/hết hạn/);
 console.log('PASS: fixed backend plan, consent/expiry/snapshot/generation/command guards, one run, idempotency, cancellation waits for exit, timeout, output limits, secret filtering and interrupted recovery.');
}finally{await checker.stop();}})().catch(e=>{console.error(e);process.exitCode=1;});