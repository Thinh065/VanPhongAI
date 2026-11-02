'use strict';
// One stable localhost entry point; one isolated office worker for the selected project.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {fork}=require('node:child_process');
const {loadConfig}=require('./lib/config');
const ROOT=__dirname,base=loadConfig(ROOT);
if(!base)throw Error('Missing config.json');
const PORT=Number(process.env.PORT||base.port),HOST='127.0.0.1';
const configFile=process.env.VP_CONFIG_FILE||path.join(ROOT,'config.json');
const STORE=path.join(path.dirname(configFile),'workspaces');
fs.mkdirSync(STORE,{recursive:true});
const { AgentRunner } = require('./lib/agent-runner');
const { DesktopActions, programs } = require('./tools/desktop-actions.cjs');
const desktop = new DesktopActions({root:ROOT});
const { EnvironmentChecks } = require('./lib/environment-checks');
const environment = new EnvironmentChecks(STORE);
const { BackendChecks } = require('./lib/backend-checks');
const accountUsage = require('./lib/account-usage');
const { liveAccount } = require('./lib/codex-live');
// Hạn mức trực tiếp: chỉ hỏi thư mục Codex có file đăng nhập (chỉ kiểm tồn tại, không mở); Codex CLI tự đọc đăng nhập của nó.
const liveQuota=home=>{if(process.env.VP_LIVE_QUOTA==='0')return Promise.resolve(null); // bài kiểm thử tắt để không gọi Codex thật
 let binary=null;try{binary=require('./lib/agent-runner').executable();}catch{}return fs.existsSync(path.join(home,'auth.json'))?liveAccount(home,{binary,timeoutMs:10000}):Promise.resolve(null);};
const runner = new AgentRunner(STORE,{profiles:base.modelProfiles,live:liveQuota});
const { readSignals, withSignal } = require('./lib/session-signals');
const backend = new BackendChecks(STORE);
const { recordCheck, readCheckHistory, readCheckDetail, exportCheckReport } = require('./lib/check-history');
const selectionFile=path.join(STORE,'selection.json'),visitsFile=path.join(STORE,'visits.jsonl');
let worker=null,active=null,generation=crypto.randomUUID(),changing=false,lastError=null;
const proxied=new Set();
const read=(f,otherwise)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch{return otherwise;}};
function save(f,value){const temporary=f+'.tmp';fs.writeFileSync(temporary,JSON.stringify(value,null,2));fs.renameSync(temporary,f);}
function journal(action,project){fs.appendFileSync(visitsFile,JSON.stringify({at:new Date().toISOString(),action,id:project.id,name:project.name,path:project.path,mode:project.mode,...(action==='leave'?{durationMs:Date.now()-project.enteredAt}:{})})+'\n');}
function history(){let rows=[];try{rows=fs.readFileSync(visitsFile,'utf8').trim().split('\n').filter(Boolean).map(l=>{try{return JSON.parse(l);}catch{return null;}}).filter(Boolean);}catch{}return rows.slice(-60).reverse();}
function recent(){const seen=new Set(),out=[];for(const row of history())if(row.mode==='project'&&!seen.has(row.id)){seen.add(row.id);out.push({id:row.id,name:row.name,path:row.path});}return out.slice(0,12);}
function folder(p){if(typeof p!=='string'||p.length>1000||!path.isAbsolute(p)||p.startsWith('\\\\'))throw Error('Hãy chọn đường dẫn folder cục bộ đầy đủ.');let resolved;try{resolved=fs.realpathSync(p);if(!fs.statSync(resolved).isDirectory())throw Error();}catch{throw Error('Không tìm thấy folder hoặc chưa có quyền đọc. Hãy kiểm tra đường dẫn.');}if(path.dirname(resolved)===resolved)throw Error('Hãy chọn folder dự án, không chọn toàn bộ ổ đĩa.');return resolved;}
function describe(input){if(input.mode==='demo')return {id:'demo',name:'Văn phòng mẫu',path:ROOT,mode:'demo'};const p=folder(input.path);return {id:crypto.createHash('sha256').update(p.replace(/\\/g,'/').toLowerCase()).digest('hex').slice(0,24),name:path.basename(p),path:p,mode:'project'};}
function projectConfig(project){
 if(project.mode==='demo')return {...base,modelProfiles:undefined,port:0,host:HOST,sourceMode:'demo',accessKey:''};
 const data=path.join(STORE,project.id,'data');fs.mkdirSync(path.join(data,'hop-thu'),{recursive:true});
 const rules=path.join(data,'NOI-QUY.md');if(!fs.existsSync(rules))fs.writeFileSync(rules,'# '+project.name+'\n\n## Phạm vi\nChỉ quan sát nhật ký thuộc folder đang chọn. Sổ công việc và hòm thư lưu riêng tại văn phòng.\n\n## Nhận việc\nNhắn tin chỉ ghi hòm thư. Chưa cài luật hoặc hook cho agent tự nhận việc.\n');
 return {...base,modelProfiles:undefined,title:'Văn phòng · '+project.name,subtitle:'Dự án đang chọn · '+project.path,port:0,host:HOST,projects:[project.path],claudeDir:path.join(os.homedir(),'.claude'),codexDir:path.join(os.homedir(),'.codex'),sourceMode:'project',dataDir:data,rulesFile:rules,staff:[],hide:[],dockerFilter:'',accessKey:''};
}
async function stopWorker(){
 for(const stream of proxied){stream.response.destroy();stream.request.destroy();}proxied.clear();
 const old=worker;worker=null;
 if(!old||old.child.exitCode!==null||old.child.signalCode!==null)return;
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{old.child.kill('SIGKILL');},3000);const deadline=setTimeout(()=>reject(Error('Không dừng được văn phòng cũ.')),6000);old.child.once('exit',()=>{clearTimeout(timer);clearTimeout(deadline);resolve();});old.child.kill();});
}
// Văn phòng chỉ đọc nhật ký toàn máy (mọi dự án trong keepHours) cho "Cần bạn xử lý" và thanh phiên; không đổi theo dự án đang chọn.
// Mỗi thư mục đăng nhập Codex (~/.codex và home của hồ sơ codex-cli) một bản, để biết phiên thuộc tài khoản nào; Claude chỉ đọc ở bản đầu cho khỏi trùng.
const machines=new Map(),machineStarting=new Map();
const shortLabel=p=>{let t=String(p.label||p.id);for(const part of [p.model,p.effort])if(part)t=t.split(' · '+part).join('');return t;};
function codexAccounts(){
 const out=[{id:'codex',home:path.join(os.homedir(),'.codex'),label:'Codex · .codex'}],same=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
 for(const p of base.modelProfiles||[])if(p.provider==='codex-cli'&&typeof p.home==='string'&&path.isAbsolute(p.home)&&!out.some(o=>same(o.home,p.home)))out.push({id:'codex-'+out.length,home:p.home,label:shortLabel(p)});
 return out;
}
function machineConfig(account,first){
 const dir=path.join(STORE,first?'_toan-may':'_toan-may-'+account.id),data=path.join(dir,'data');fs.mkdirSync(path.join(data,'hop-thu'),{recursive:true});
 const rules=path.join(data,'NOI-QUY.md');if(!fs.existsSync(rules))fs.writeFileSync(rules,'# Toàn máy\n\nChỉ đọc nhật ký phiên để báo việc cần chủ văn phòng xử lý.\n');
 return {dir,cfg:{...base,modelProfiles:undefined,title:'Toàn máy',subtitle:'Mọi dự án trên máy',port:0,host:HOST,projects:[],claudeDir:first?path.join(os.homedir(),'.claude'):path.join(dir,'khong-doc-claude'),codexDir:account.home,sourceMode:'machine',dataDir:data,rulesFile:rules,staff:[],hide:[],dockerFilter:'',accessKey:''}};
}
function machineWorker(account,first){
 const w=machines.get(account.id);if(w&&w.child.exitCode===null&&w.child.signalCode===null)return Promise.resolve(w);
 if(!machineStarting.has(account.id)){const {dir,cfg}=machineConfig(account,first);machineStarting.set(account.id,spawnOffice(dir,cfg,child=>{if(machines.get(account.id)?.child===child)machines.delete(account.id);}).then(x=>{machines.set(account.id,x);return x;}).finally(()=>machineStarting.delete(account.id)));}
 return machineStarting.get(account.id);
}
const projectName=cwd=>{cwd=String(cwd||'').replace(/^\\\\\?\\/,'');return cwd?path.basename(cwd)||cwd:'Không rõ dự án';};
// Mỗi tab hỏi vài giây một lần (thanh điều hướng + trang); dùng chung một lần đọc trong 3 giây.
let machineCache={at:0,promise:null};
function machineState(){
 if(machineCache.promise&&Date.now()-machineCache.at<3000)return machineCache.promise;
 const promise=(async()=>{
  const accounts=codexAccounts(),parts=await Promise.all(accounts.map(async(a,i)=>{
   if(i>0&&!fs.existsSync(path.join(a.home,'sessions')))return {sessions:[],sessionAsks:[]}; // tài khoản chưa có phiên tương tác nào
   const w=await machineWorker(a,i===0),r=await fetch('http://127.0.0.1:'+w.port+'/state',{signal:AbortSignal.timeout(6000)});if(!r.ok)throw Error('Chưa đọc được nhật ký các phiên.');return r.json();
  }));
  // Hai thư mục Codex đăng nhập cùng một email là một tài khoản: dùng chung mã và nhãn theo email (Codex tự trả email; email chỉ hiện dạng che).
  const who=await Promise.all(accounts.map(a=>liveQuota(a.home).catch(()=>null))),ids=new Map();
  accounts.forEach((a,i)=>{const e=who[i]&&who[i].email&&who[i].email.toLowerCase();if(!e)return;if(!ids.has(e))ids.set(e,{id:a.id,label:'Codex · '+accountUsage.displayEmail(who[i].email)});a.id=ids.get(e).id;a.label=ids.get(e).label;});
  const sessions=[],sessionAsks=[],events=[];
  parts.forEach((s,i)=>{for(const x of s.sessions||[])sessions.push({...x,account:x.platform==='claude'?'claude':accounts[i].id});sessionAsks.push(...(s.sessionAsks||[]));events.push(...(s.events||[]));});
  const uniq=[...new Map(accounts.map(a=>[a.id,{id:a.id,label:a.label}])).values()];
  const list=[{id:'claude',label:'Claude'},...uniq].map(a=>({...a,count:sessions.filter(x=>x.account===a.id).length}));
  return {now:parts[0]?.now||Date.now(),sessions,sessionAsks,events,accounts:list};
 })();
 machineCache={at:Date.now(),promise};promise.catch(()=>{if(machineCache.promise===promise)machineCache={at:0,promise:null};});
 return promise;
}
async function startWorker(project){
 const dir=path.join(STORE,project.id);
 return spawnOffice(dir,projectConfig(project),child=>{if(worker?.child===child){worker=null;lastError='Văn phòng dừng ngoài dự kiến. Hãy vào lại dự án.';generation=crypto.randomUUID();}});
}
async function spawnOffice(dir,cfg,onExit){
 fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'config.json');save(file,cfg);
 const output=fs.createWriteStream(path.join(dir,'office.log'),{flags:'a'}),errors=fs.createWriteStream(path.join(dir,'office-error.log'),{flags:'a'});
 const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP,USERPROFILE:os.homedir(),TZ:'Asia/Tomsk',PORT:'0',VP_CONFIG_FILE:file};
 const child=fork(path.join(ROOT,'office-server.js'),[],{cwd:ROOT,env,execArgv:[],windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
 child.stdout.pipe(output);child.stderr.pipe(errors);
 child.once('exit',()=>{output.end();errors.end();onExit(child);});
 try{return await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill();reject(Error('Văn phòng chưa sẵn sàng.'));},10000);child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('exit',()=>{clearTimeout(timer);reject(Error('Không mở được văn phòng; xem log riêng của dự án.'));});child.on('message',m=>{if(m?.type==='ready'){clearTimeout(timer);resolve({child,port:m.port});}});});}
 catch(e){child.kill();throw e;}
}
async function switchProject(input){
 if(changing){const e=Error('Đang chuyển dự án, vui lòng chờ.');e.status=409;throw e;}
 changing=true;lastError=null;
 try{
  const next=input?describe(input):null;
  if(next&&active?.id===next.id&&worker)return;
  const previous=active;await backend.stop("project-switch");backend.clearPlans();await environment.stop();environment.clearPlans();await runner.stop("project-switch");runner.fileInputs.clear();await stopWorker();
  if(previous)journal('leave',previous);
  active=null;generation=crypto.randomUUID();save(selectionFile,null);
  if(next){worker=await startWorker(next);active={...next,enteredAt:Date.now()};journal('enter',active);save(selectionFile,next);}
 }catch(e){lastError=e.message;throw e;}
 finally{changing=false;}
}
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function body(req,limit=4096){return new Promise((resolve,reject)=>{let text='';req.on('data',chunk=>{text+=chunk;if(Buffer.byteLength(text)>limit){reject(Error('Yêu cầu quá dài.'));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(text));}catch{reject(Error('Nội dung không hợp lệ.'));}});req.on('error',reject);});}
function headers(req,res){
 const allowed=new Set(['localhost:'+PORT,'127.0.0.1:'+PORT]);
 if(!allowed.has(String(req.headers.host||'').toLowerCase())||req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&![...allowed].some(h=>req.headers.origin==='http://'+h))){res.writeHead(403);res.end('Local office only');return false;}
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'");res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method==='POST'&&!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')){res.writeHead(415);res.end('JSON required');return false;}return true;
}
const assets=new Map([['/session-rail.js',['session-rail.js','text/javascript; charset=utf-8']],['/session-rail.css',['session-rail.css','text/css; charset=utf-8']],['/attention.html',['attention.html','text/html; charset=utf-8']],['/attention.js',['attention.js','text/javascript; charset=utf-8']],['/session-attention.js',['session-attention.js','text/javascript; charset=utf-8']],['/operations.css',['operations.css','text/css; charset=utf-8']],['/harness.html',['harness.html','text/html; charset=utf-8']],['/harness.js',['harness.js','text/javascript; charset=utf-8']],['/home.html',['home.html','text/html; charset=utf-8']],['/home.js',['home.js','text/javascript; charset=utf-8']],['/home.css',['home.css','text/css; charset=utf-8']],['/glass.css',['glass.css','text/css; charset=utf-8']],['/environment.html',['environment.html','text/html; charset=utf-8']],['/environment.js',['environment.js','text/javascript; charset=utf-8']],['/environment.css',['environment.css','text/css; charset=utf-8']],['/agent.html',['agent.html','text/html; charset=utf-8']],['/agent.js',['agent.js','text/javascript; charset=utf-8']],['/agent.css',['agent.css','text/css; charset=utf-8']],['/projects.html',['projects.html','text/html; charset=utf-8']],['/projects.js',['projects.js','text/javascript; charset=utf-8']],['/projects.css',['projects.css','text/css; charset=utf-8']],['/taikhoan.html',['taikhoan.html','text/html; charset=utf-8']],['/taikhoan.js',['taikhoan.js','text/javascript; charset=utf-8']],['/workspace-ui.js',['workspace-ui.js','text/javascript; charset=utf-8']],['/phien.html',['phien.html','text/html; charset=utf-8']],['/phien.js',['phien.js','text/javascript; charset=utf-8']],['/phien.css',['phien.css','text/css; charset=utf-8']]]);
async function handle(req,res){
 if(!headers(req,res))return;
 const url=new URL(req.url,'http://localhost:'+PORT);
 if(url.pathname==='/environment/history/export' && req.method==='GET') {
  if(changing || active?.mode!=='project' || url.searchParams.get('projectId')!==active.id) throw Object.assign(Error('Dự án đang chọn đã thay đổi.'),{status:409});
  const id=url.searchParams.get('runId'),report=exportCheckReport(STORE,active,id);
  res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="kiem-chung-'+id+'.txt"','Cache-Control':'no-store'});return res.end(report);
 }
 if(url.pathname==='/environment/history/detail' && req.method==='GET') {
  if(changing || active?.mode!=='project' || url.searchParams.get('projectId')!==active.id) throw Object.assign(Error('Dự án đang chọn đã thay đổi.'),{status:409});
  return json(res,200,readCheckDetail(STORE,active,url.searchParams.get('runId')));
 }
 if(url.pathname==='/environment/history' && req.method==='GET') {
  if(changing || active?.mode!=='project' || url.searchParams.get('projectId')!==active.id) throw Object.assign(Error('Dự án đang chọn đã thay đổi.'),{status:409});
  const metadata=environment.latest(active), run=backend.latest(active);
  const metadataSaved=recordCheck(STORE,'metadata',metadata),backendSaved=recordCheck(STORE,'backend',run&&{...run,directory:'Backend'});
  const history=readCheckHistory(STORE,active,{kind:url.searchParams.get('kind')||'all',status:url.searchParams.get('status')||'all',q:url.searchParams.get('q')||'',page:url.searchParams.get('page')||'1'});
  if(!metadataSaved || !backendSaved)history.error='Một lượt gần nhất chưa lưu được vào lịch sử.';
  return json(res,200,{projectId:active.id,...history});
 }
 if(url.pathname==='/environment/status' && req.method==='GET') { const backendStatus=backend.status(active);return json(res,200,{...environment.status(active),agentBusy:!!runner.current,backendStatus}); }
 if(url.pathname==='/backend/plan' && req.method==='POST') {
  const input=await body(req);
  if(changing || !worker) throw Object.assign(Error('Dự án chưa sẵn sàng.'),{status:409});
  return json(res,200,{plan:backend.plan(active,input,generation)});
 }
 if(url.pathname==='/backend/start' && req.method==='POST') {
  const input=await body(req);
  if(changing || !worker || runner.current || environment.current) throw Object.assign(Error('Dự án đang đổi hoặc đang có kiểm tra/tác vụ khác.'),{status:409});
  return json(res,202,{run:backend.start(active,input,generation)});
 }
 if(url.pathname==='/backend/cancel' && req.method==='POST') {
  const input=await body(req);
  if(!active || input.projectId!==active.id || input.generation!==generation || (backend.current && input.runId!==backend.current.run.id)) throw Object.assign(Error('Lượt thử không thuộc dự án đang chọn.'),{status:409});
  await backend.stop();return json(res,200,{ok:true});
 }
 if(url.pathname.startsWith('/backend/'))return json(res,404,{error:'Không có kiểm chứng này.'});
 if(url.pathname==='/environment/plan' && req.method==='POST') {
  const input=await body(req);
  if(changing || !worker) throw Object.assign(Error('Dự án chưa sẵn sàng.'),{status:409});
  return json(res,200,{plan:environment.plan(active,input,generation)});
 }
 if(url.pathname==='/environment/start' && req.method==='POST') {
  const input=await body(req);
  if(changing || !worker || runner.current || backend.current) throw Object.assign(Error('Dự án đang đổi hoặc agent đang chạy.'),{status:409});
  return json(res,202,{result:environment.start(active,input,generation)});
 }
 if(url.pathname==='/environment/cancel' && req.method==='POST') {
  const input=await body(req);
  if(!active || input.projectId!==active.id || (environment.current && environment.current.result.projectId!==active.id)) throw Object.assign(Error('Kiểm tra không thuộc dự án đang chọn.'),{status:409});
  await environment.stop();return json(res,200,{ok:true});
 }
 if(url.pathname.startsWith('/environment/'))return json(res,404,{error:'Không có kiểm tra này.'});
 if(url.pathname==='/runner/files' && req.method==='GET') {
  if(changing || !active || active.mode!=='project' || url.searchParams.get('projectId')!==active.id) throw Object.assign(Error('Dự án đang chọn đã thay đổi.'),{status:409});
  return json(res,200,runner.fileInputs.list(active,url.searchParams.get('directory')||''));
 }
 if(url.pathname==='/runner/preview' && req.method==='POST') {
  const input=await body(req);
  if(changing || !active || active.mode!=='project' || input.projectId!==active.id || input.generation!==generation) throw Object.assign(Error('Dự án đang chọn đã thay đổi.'),{status:409});
  return json(res,200,{preview:runner.fileInputs.preview(active,input.files,generation)});
 }
 if(url.pathname==='/runner/status' && req.method==='GET') return json(res,200,{...runner.status(active),busy:!!runner.current||!!environment.current||!!backend.current});
 if(url.pathname==='/runner/health' && req.method==='GET') {
  if(changing || active?.mode!=='project' || url.searchParams.get('projectId')!==active.id) throw Object.assign(Error('Dự án đang chọn đã thay đổi.'),{status:409});
  return json(res,200,await runner.health(url.searchParams.get('profile')||undefined));
 }
 if(url.pathname==='/runner/start' && req.method==='POST') {
  if(changing || !worker) throw Object.assign(Error('Dự án chưa sẵn sàng.'),{status:409});
  const input=await body(req);
  if(input?.profile===undefined||input?.profile==='auto')await runner.warmAuto();
  if(changing || !worker || environment.current || backend.current) throw Object.assign(Error('Dự án đang đổi hoặc đang kiểm tra môi trường.'),{status:409});
  const task=runner.start(active,input,{generation});return json(res,202,{task});
 }
 if(url.pathname==='/runner/proposal/export' && req.method==='GET') {
  if(changing || active?.mode!=='project' || url.searchParams.get('projectId')!==active.id) throw Object.assign(Error('Dự án đang chọn đã thay đổi.'),{status:409});
  const id=url.searchParams.get('taskId'),patch=runner.exportProposal(active,id,url.searchParams.get('proposalHash'));
  res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="de-xuat-'+id+'.patch"','Cache-Control':'no-store'});return res.end(patch);
 }
 if(url.pathname==='/runner/review' && req.method==='POST') {
  const input=await body(req);
  if(changing || !worker) throw Object.assign(Error('Dự án chưa sẵn sàng.'),{status:409});
  return json(res,200,{task:runner.review(active,input,{generation})});
 }
 if((url.pathname==='/runner/apply'||url.pathname==='/runner/rollback') && req.method==='POST') {
  const input=await body(req);
  if(changing || !worker || runner.current || environment.current || backend.current) throw Object.assign(Error('Văn phòng đang bận hoặc đang đổi dự án; chưa ghi file.'),{status:409});
  return json(res,200,{task:runner.changeFiles(url.pathname==='/runner/apply'?'apply':'rollback',active,input,{generation})});
 }
 if(url.pathname==='/runner/cancel' && req.method==='POST') {
  const input=await body(req);
  if(!active || input.projectId!==active.id || (runner.current && (runner.current.task.projectId!==active.id || runner.current.task.id!==input.taskId))) throw Object.assign(Error('Tác vụ không thuộc dự án đang chọn.'),{status:409});
  await runner.stop('user');return json(res,200,{ok:true});
 }
 if(url.pathname.startsWith('/runner/'))return json(res,404,{error:'Không có chức năng này.'});
 if(url.pathname==='/accounts/usage'&&req.method==='GET'){
  // Chỉ đọc số liệu token; không cần chọn dự án. Không trả token đăng nhập, đường dẫn đầy đủ hay nội dung hội thoại.
  try{return json(res,200,await accountUsage.collect({store:STORE,configProfiles:base.modelProfiles,live:liveQuota}));}
  catch{return json(res,500,{error:'Chưa tổng hợp được lượng token của các tài khoản. Thử lại sau.'});}
 }
 if(url.pathname==='/attention/state'&&req.method==='GET'){
  // Phiên của mọi dự án trên máy (chỉ trên máy này, cho chủ văn phòng); không cần chọn dự án. Kèm folder đang làm và phiên con của Claude.
  const s=await machineState(),signals=readSignals(STORE);
  const sessions=(s.sessions||[]).map(a=>withSignal(a,signals)).map(a=>({key:a.key,sessionId:a.sessionId,platform:a.platform,account:a.account,name:a.name,status:a.status,flag:a.flag,lastText:a.lastText,lastTextAt:a.lastTextAt,lastUserAt:a.lastUserAt,completedAt:a.completedAt,lastActive:a.lastActive,signal:a.signal||null,project:projectName(a.cwd),folder:a.cwd?String(a.cwd).replace(/^\\\\\?\\/,''):'',sub:a.sub||0,subs:a.subs||[],auto:a.auto===true}));
  return json(res,200,{now:s.now,sessions,sessionAsks:s.sessionAsks||[],accounts:s.accounts});
 }
 if(url.pathname==='/attention/session'&&req.method==='GET'){
  // Trao đổi gần nhất của một phiên cho khung chi tiết (thanh phiên, trang Phiên): tin bạn gửi và tin phiên trả (mặc định 12, tối đa 24 dòng),
  // tin nhắn qua lại với phiên khác, các lần kết thúc lượt và số lệnh 1 giờ qua. Hỏi văn phòng toàn máy đang giữ phiên (/talk); không có thì lùi về sự kiện chung.
  const s=await machineState(),session=(s.sessions||[]).find(x=>x.sessionId===url.searchParams.get('sessionId')&&x.platform===url.searchParams.get('platform'));
  if(!session)return json(res,404,{error:'Phiên không còn trong nhật ký trên máy.'});
  const limit=Math.min(Math.max(parseInt(url.searchParams.get('limit'),10)||12,1),24),q='/talk?platform='+encodeURIComponent(session.platform)+'&sessionId='+encodeURIComponent(session.sessionId)+'&limit='+limit;
  let talk=null;
  for(const w of machines.values()){try{const r=await fetch('http://127.0.0.1:'+w.port+q,{signal:AbortSignal.timeout(4000)});const d=r.ok?await r.json():null;if(d&&d.found){talk=d;break;}}catch{}}
  const names=new Map((s.sessions||[]).map(x=>[x.key,x.name]));
  if(!talk){
   const rows=(s.events||[]).filter(e=>e.from===session.key||(e.from==='ceo'&&e.to===session.key)).sort((a,b)=>a.t-b.t).slice(-limit).map(e=>({t:e.t,mine:e.from==='ceo',text:String(e.body||e.title||'')}));
   return json(res,200,{events:rows,messages:[],done:[],tools:null});
  }
  const messages=(talk.msgs||[]).map(m=>({t:m.t,out:!!m.out,peer:names.get(m.peer)||'Phiên khác',text:String(m.text||'')}));
  return json(res,200,{events:(talk.talk||[]).map(r=>({t:r.t,mine:!!r.mine,text:String(r.text||'')})),messages,done:(talk.done||[]).filter(Number.isFinite),tools:talk.tools||null});
 }
 if(url.pathname==='/workspace/status')return json(res,200,{active,changing,generation,ready:!!worker,error:lastError,recent:recent(),history:history()});
 if(url.pathname==='/desktop/status'&&req.method==='GET')return json(res,200,{available:programs().available});
 if((url.pathname==='/desktop/open-session'||url.pathname==='/desktop/start-harness')&&req.method==='POST'){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw Object.assign(Error('Yêu cầu cần nội dung JSON.'),{status:415});
  const input=await body(req,12288), project=active, version=generation;
  if(url.pathname==='/desktop/open-session'&&input.scope==='machine'){
   // Mở phiên từ "Cần bạn xử lý" toàn máy: phiên phải có trong nhật ký toàn máy; mở tại đúng folder của phiên.
   const state=await machineState(),session=(state.sessions||[]).find(s=>s.sessionId===input.sessionId&&s.platform===input.platform);
   if(!session)throw Object.assign(Error('Phiên không còn trong nhật ký trên máy.'),{status:404});
   const sessionFolder=folder(String(session.cwd||'').replace(/^\\\\\?\\/,''));
   return json(res,200,await desktop.openSession({id:'machine',name:path.basename(sessionFolder),path:sessionFolder,mode:'project'},session,input));
  }
  if(changing||!worker||!project||project.mode!=='project'||input.projectId!==project.id||input.generation!==version)throw Object.assign(Error('Hãy chọn lại đúng dự án trước khi mở phiên.'),{status:409});
  if(url.pathname==='/desktop/start-harness')return json(res,200,await desktop.startHarness(project,input,base.modelProfiles));
  const stateResponse=await fetch('http://127.0.0.1:'+worker.port+'/state',{signal:AbortSignal.timeout(4000)});
  if(!stateResponse.ok)throw Error('Chưa đọc được danh sách phiên.');
  const state=await stateResponse.json();
  if(changing||active!==project||generation!==version)throw Object.assign(Error('Dự án đã đổi; chưa mở phiên.'),{status:409});
  const session=(state.sessions||[]).find(s=>s.sessionId===input.sessionId&&s.platform===input.platform);
  if(!session)throw Object.assign(Error('Phiên không còn trong dự án đang chọn.'),{status:404});
  let sessionCwd=session.cwd||project.path;
  if(sessionCwd.startsWith('\\\\?\\')&&/^[A-Za-z]:[\\/]/.test(sessionCwd.slice(4)))sessionCwd=sessionCwd.slice(4);
  const sessionFolder=folder(sessionCwd),relative=path.relative(project.path,sessionFolder);
  if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Object.assign(Error('Folder phiên không thuộc dự án.'),{status:403});
  return json(res,200,await desktop.openSession({...project,path:sessionFolder},session,input));
 }
 if(url.pathname.startsWith('/desktop/'))return json(res,404,{error:'Không có thao tác này.'});
 if(url.pathname==='/workspace/activate'&&req.method==='POST'){await switchProject(await body(req));return json(res,200,{ok:true,active,generation});}
 if(url.pathname==='/workspace/leave'&&req.method==='POST'){await body(req);await switchProject(null);return json(res,200,{ok:true,generation});}
 if(url.pathname==='/workspace/folders'&&req.method==='GET'){
  const p=folder(url.searchParams.get('path')||'C:\\Code');
  const dirs=fs.readdirSync(p,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&!e.name.startsWith('.')).map(e=>({name:e.name,path:path.join(p,e.name)})).sort((a,b)=>a.name.localeCompare(b.name));
  return json(res,200,{path:p,parent:path.dirname(path.dirname(p))===path.dirname(p)?null:path.dirname(p),folders:dirs});
 }
 if(assets.has(url.pathname)){
  const [file,type]=assets.get(url.pathname);res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});return fs.createReadStream(path.join(ROOT,'public',file)).pipe(res);
 }
 if(url.pathname.startsWith('/workspace/'))return json(res,404,{error:'Không có chức năng này.'});
 if(changing)return json(res,503,{error:'Đang chuyển dự án.'});
 if(!worker){if(req.headers.accept?.includes('text/html')||url.pathname==='/'){res.writeHead(302,{Location:'/projects.html'});return res.end();}return json(res,409,{error:lastError||'Chưa chọn dự án.'});}
 // Văn phòng là màn chính; các trang sổ sách giữ trong Công cụ.
 if(url.pathname==='/'&&req.headers.accept?.includes('text/html')){res.writeHead(302,{Location:'/index.html'});return res.end();}
 const current=worker;
 const forward={...req.headers,host:'localhost:'+current.port};delete forward.origin;
 const proxy=http.request({hostname:HOST,port:current.port,path:req.url,method:req.method,headers:forward},upstream=>{res.writeHead(upstream.statusCode,upstream.headers);upstream.pipe(res);});
 const stream={request:proxy,response:res};proxied.add(stream);res.on('close',()=>{proxied.delete(stream);proxy.destroy();});proxy.on('error',()=>{if(!res.headersSent)json(res,503,{error:'Văn phòng đang đổi hoặc đã dừng.'});else res.destroy();});req.pipe(proxy);
}
const server=http.createServer((req,res)=>{handle(req,res).catch(e=>{if(!res.headersSent)json(res,e.status||400,{error:e.message});else res.destroy();});});
server.listen(PORT,HOST,async()=>{console.log('Văn phòng AI: http://localhost:'+PORT);const selected=read(selectionFile,null);if(selected){try{await switchProject(selected);}catch(e){console.error(e.message);}}});
async function shutdown(){changing=true;await backend.stop("shutdown");await environment.stop();await runner.stop("shutdown");await stopWorker();for(const w of machines.values())w.child.kill();server.close();process.exit(0);}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
