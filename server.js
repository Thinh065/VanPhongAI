'use strict';
// One stable localhost entry point; one isolated office worker for the selected project.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {fork,spawn}=require('node:child_process');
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
const { queryAgyUsage, queryAgyModels, readCodexModelsCache } = require('./lib/agy-live');
// Hạn mức & định danh trực tiếp cục bộ: chỉ hỏi chính CLI trên máy (không mở auth.json / .credentials.json / oauth_creds.json).
// Cache 120s theo từng home để /attention/state không gọi trùng tiến trình codex app-server mỗi 3 giây.
const liveQuotaCache=new Map();
const LIVE_QUOTA_TTL_MS=120000;
const liveQuota=(home,fresh=false)=>{
 if(process.env.VP_LIVE_QUOTA==='0')return Promise.resolve(null);
 if(!fs.existsSync(path.join(home,'auth.json')))return Promise.resolve(null);
 const key=path.resolve(home).toLowerCase();
 const hit=liveQuotaCache.get(key);
 const trigger=()=>{
  let binary=null;try{binary=require('./lib/agent-runner').executable();}catch{}
  const p=liveAccount(home,{binary,timeoutMs:10000}).then(val=>{
   liveQuotaCache.set(key,{at:Date.now(),value:val,inflight:null});
   if(typeof realtimeHub!=='undefined')realtimeHub.notifyVaultChanged('codex-refresh');
   return val;
  }).catch(()=>{
   liveQuotaCache.set(key,{at:Date.now(),value:hit?.value||null,inflight:null});
   return hit?.value||null;
  });
  liveQuotaCache.set(key,{at:hit?.at||0,value:hit?.value||null,inflight:p});
  return p;
 };
 if(!fresh){
  if(hit&&Date.now()-hit.at<LIVE_QUOTA_TTL_MS)return Promise.resolve(hit.value);
  if(hit&&hit.value){if(!hit.inflight)trigger();return Promise.resolve(hit.value);}
  if(!hit?.inflight)trigger();
  return Promise.resolve(null);
 }
 return hit?.inflight||trigger();
};
function readClaudePublicAccount(){
 const cf=path.join(os.homedir(),'.claude.json');
 try{
  if(!fs.existsSync(cf))return null;
  const oa=JSON.parse(fs.readFileSync(cf,'utf8'))?.oauthAccount;
  if(!oa||typeof oa.emailAddress!=='string'||!oa.emailAddress.includes('@'))return null;
  const rawPlan=typeof oa.seatTier==='string'&&oa.seatTier?oa.seatTier:(typeof oa.organizationType==='string'?oa.organizationType:null);
  const subAt=Date.parse(oa.subscriptionCreatedAt||'');
  return {loggedIn:true,maskedEmail:accountUsage.displayEmail(oa.emailAddress),shortMask:accountUsage.maskEmail(oa.emailAddress),plan:rawPlan,cycleAnchorMs:Number.isFinite(subAt)?subAt:0};
 }catch{return null;}
}
let claudeAuthCache={at:0,value:null,inflight:null};
function claudeAuthLive(){
 if(process.env.VP_LIVE_QUOTA==='0')return Promise.resolve(null);
 if(claudeAuthCache.value&&Date.now()-claudeAuthCache.at<600000)return Promise.resolve(claudeAuthCache.value);
 if(claudeAuthCache.inflight)return claudeAuthCache.inflight;
 const fallback=readClaudePublicAccount();
 const p=new Promise(resolve=>{
  const exe=process.platform==='win32'?'cmd.exe':'claude';
  const args=process.platform==='win32'?['/d','/s','/c','claude auth status']:['auth','status'];
  let out='',done=false;
  const finish=val=>{if(done)return;done=true;clearTimeout(timer);claudeAuthCache.inflight=null;resolve(val);};
  let child;
  try{child=spawn(exe,args,{stdio:['pipe','pipe','pipe'],windowsHide:true});if(child.stdin){child.stdin.on('error',()=>{});child.stdin.end();}}
  catch{return finish(fallback||claudeAuthCache.value);}
  const timer=setTimeout(()=>{try{child.kill();}catch{}finish(fallback||claudeAuthCache.value);},10000);
  child.stdout.on('data',c=>{if(out.length<16384)out+=c.toString('utf8');});
  child.stderr.on('data',()=>{});
  child.on('error',()=>finish(fallback||claudeAuthCache.value));
  child.on('close',()=>{
   const s=out.indexOf('{'),e=out.lastIndexOf('}');
   if(s>=0&&e>s){
    try{
     const j=JSON.parse(out.slice(s,e+1));
     if(j&&typeof j.loggedIn==='boolean'){
      const email=typeof j.email==='string'&&j.email.includes('@')?j.email:null;
      const val={
       loggedIn:!!j.loggedIn,
       maskedEmail:email?accountUsage.displayEmail(email):(fallback?.maskedEmail||null),
       shortMask:email?accountUsage.maskEmail(email):(fallback?.shortMask||null),
       plan:typeof j.subscriptionType==='string'&&j.subscriptionType?j.subscriptionType:(fallback?.plan||null),
       cycleAnchorMs:fallback?.cycleAnchorMs||0,
      };
      claudeAuthCache={at:Date.now(),value:val,inflight:null};return finish(val);
     }
    }catch{}
   }
   if(fallback){claudeAuthCache={at:Date.now(),value:fallback,inflight:null};return finish(fallback);}
   finish(claudeAuthCache.value);
  });
 });
 claudeAuthCache.inflight=p;
 return p;
}
function geminiAccountLive(){
 if(process.env.VP_LIVE_QUOTA==='0')return Promise.resolve(null);
 // Ưu tiên đọc email đang đăng nhập thực tế của Antigravity Desktop trước, rồi mới lùi về google_accounts.json của Gemini CLI
 const appData=process.env.APPDATA||path.join(os.homedir(),'AppData','Roaming');
 const agyStorage=path.join(appData,'Antigravity','app_storage.json');
 try{
  if(fs.existsSync(agyStorage)){
   const j=JSON.parse(fs.readFileSync(agyStorage,'utf8'));
   const em=typeof j?.['agy.onboarding.lastLoginUsername']==='string'?j['agy.onboarding.lastLoginUsername'].trim():'';
   if(em&&em.includes('@')){
    return Promise.resolve({maskedEmail:accountUsage.displayEmail(em),shortMask:accountUsage.maskEmail(em),plan:null});
   }
  }
 }catch{}
 const gaFile=path.join(os.homedir(),'.gemini','google_accounts.json');
 try{
  if(!fs.existsSync(gaFile))return Promise.resolve(null);
  const j=JSON.parse(fs.readFileSync(gaFile,'utf8'));
  if(j&&typeof j.active==='string'&&j.active.includes('@')){
   return Promise.resolve({maskedEmail:accountUsage.displayEmail(j.active),shortMask:accountUsage.maskEmail(j.active),plan:null});
  }
 }catch{}
 return Promise.resolve(null);
}
let agyUsageCache={at:0,value:null,inflight:null};
function agyUsageLive(fresh=false){
 if(process.env.VP_LIVE_QUOTA==='0')return Promise.resolve(null);
 const trigger=()=>{
  const p=queryAgyUsage({timeoutMs:22000}).then(val=>{
   agyUsageCache={at:Date.now(),value:val||agyUsageCache.value,inflight:null};
   if(val&&typeof realtimeHub!=='undefined')realtimeHub.notifyVaultChanged('agy-usage');
   return agyUsageCache.value;
  }).catch(()=>{agyUsageCache.inflight=null;return agyUsageCache.value;});
  agyUsageCache.inflight=p;
  return p;
 };
 if(!fresh){
  if(agyUsageCache.value&&Date.now()-agyUsageCache.at<120000)return Promise.resolve(agyUsageCache.value);
  if(!agyUsageCache.inflight)trigger();
  return Promise.resolve(agyUsageCache.value);
 }
 return agyUsageCache.inflight||trigger();
}
let agyModelsCache={at:0,value:[],inflight:null};
function agyModelsLive(fresh=false){
 if(process.env.VP_LIVE_QUOTA==='0')return Promise.resolve([]);
 const trigger=()=>{
  const p=queryAgyModels({timeoutMs:22000}).then(val=>{
   agyModelsCache={at:Date.now(),value:Array.isArray(val)&&val.length?val:agyModelsCache.value,inflight:null};
   if(Array.isArray(val)&&val.length&&typeof realtimeHub!=='undefined')realtimeHub.notifyVaultChanged('agy-models');
   return agyModelsCache.value;
  }).catch(()=>{agyModelsCache.inflight=null;return agyModelsCache.value;});
  agyModelsCache.inflight=p;
  return p;
 };
 if(!fresh){
  if(agyModelsCache.value.length&&Date.now()-agyModelsCache.at<600000)return Promise.resolve(agyModelsCache.value);
  if(!agyModelsCache.inflight)trigger();
  return Promise.resolve(agyModelsCache.value);
 }
 return agyModelsCache.inflight||trigger();
}
const collectFullUsage=(fresh=false)=>{
 if(fresh){liveQuotaCache.clear();accountUsage.clearCache();claudeAuthCache={at:0,value:null,inflight:null};agyUsageCache={at:0,value:agyUsageCache.value,inflight:null};}
 return accountUsage.collect({store:STORE,configProfiles:base.modelProfiles,live:h=>liveQuota(h,fresh),claudeLive:claudeAuthLive,geminiLive:geminiAccountLive,agyLive:()=>agyUsageLive(fresh),includeAllClis:process.env.VP_LIVE_QUOTA!=='0',cacheMs:fresh?0:20000});
};
const runner = new AgentRunner(STORE,{profiles:base.modelProfiles,live:liveQuota});
const { readSignals, withSignal } = require('./lib/session-signals');
const backend = new BackendChecks(STORE);
const { recordCheck, readCheckHistory, readCheckDetail, exportCheckReport } = require('./lib/check-history');
const { AgySlotVault } = require('./lib/agy-slots');
const { AgyCouncilEngine } = require('./lib/agy-council');
const { scanLocalPorts, ArtifactStore, listProjectTree, readProjectFile, readProjectGitDiff, TerminalManager } = require('./lib/workbench-tools');
const { LiveChatEngine } = require('./lib/live-chat-engine');
const { LibraryStore, PluginRegistry, ScheduleManager, EXPLORE_TEMPLATES, searchAll } = require('./lib/workbench-extras');
const { RealtimeHub, inspectRepoStatus } = require('./lib/realtime-watcher');
const slotsVault = new AgySlotVault(STORE);
const councilEngine = new AgyCouncilEngine(STORE, slotsVault);
const artifacts = new ArtifactStore();
const terminalMgr = new TerminalManager();
const liveChat = new LiveChatEngine();
const libraryStore = new LibraryStore(STORE);
const pluginRegistry = new PluginRegistry(STORE);
const realtimeHub = new RealtimeHub(STORE, {
 userHome: os.homedir(),
 onVaultInvalidate: () => {
  liveQuotaCache.clear();
  accountUsage.clearCache();
  claudeAuthCache = { at: 0, value: null, inflight: null };
  agyUsageCache = { at: 0, value: agyUsageCache.value, inflight: null };
 },
});
const scheduleMgr = new ScheduleManager(STORE, {
 onRun: async (item) => {
  const targetPath = resolveWorkbenchPath(item.projectPath || item.projectName);
  if (item.kind === 'prompt') {
   const vault = slotsVault.listPublic();
   if (!vault.slots.length) return { ok: false, summary: 'Kho tài khoản chưa có slot nào để chạy lịch.' };
   const proj = { id: 'sch', name: item.projectName || path.basename(targetPath), path: targetPath, mode: 'project' };
   const created = councilEngine.createSession({ slotId: vault.slots[0].id, project: proj, mode: 'plan', initialPrompt: item.target });
   return { ok: true, sessionId: created.id, summary: 'Đã tạo phiên ' + created.shortId + ' · ' + created.title };
  }
  const done = await new Promise((resolve, reject) => {
   try { terminalMgr.run(targetPath, item.target, { onDone: resolve }); }
   catch (err) { reject(err); }
  });
  return {
   ok: done.exitCode === 0 && !done.timedOut,
   summary: (done.output || '').trim().split(/\r?\n/).slice(-3).join(' | ') || ('Mã thoát ' + done.exitCode),
  };
 },
});
const selectionFile=path.join(STORE,'selection.json'),visitsFile=path.join(STORE,'visits.jsonl'),addedProjectsFile=path.join(STORE,'added-projects.json');
let worker=null,active=null,generation=crypto.randomUUID(),changing=false,lastError=null;
const proxied=new Set();
const read=(f,otherwise)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch{return otherwise;}};
function save(f,value){const temporary=f+'.tmp';fs.writeFileSync(temporary,JSON.stringify(value,null,2));fs.renameSync(temporary,f);}
const MAX_VISITS_BYTES=256*1024,KEEP_VISITS=200,MAX_LOG_BYTES=2*1024*1024,KEEP_LOG_BYTES=512*1024;
let visitsCache={sig:'',rows:[]};
function allVisits(){
 let st;try{st=fs.statSync(visitsFile);}catch{visitsCache={sig:'',rows:[]};return [];}
 const sig=st.mtimeMs+':'+st.size;if(visitsCache.sig===sig)return visitsCache.rows;
 let rows=[];try{rows=fs.readFileSync(visitsFile,'utf8').trim().split('\n').filter(Boolean).map(l=>{try{return JSON.parse(l);}catch{return null;}}).filter(Boolean);}catch{}
 visitsCache={sig,rows};return rows;
}
function journal(action,project){
 const line=JSON.stringify({at:new Date().toISOString(),action,id:project.id,name:project.name,path:project.path,mode:project.mode,...(action==='leave'?{durationMs:Date.now()-project.enteredAt}:{})})+'\n';
 fs.appendFileSync(visitsFile,line);
 try{
  const st=fs.statSync(visitsFile);
  if(st.size>MAX_VISITS_BYTES){const kept=fs.readFileSync(visitsFile,'utf8').trim().split('\n').filter(Boolean).slice(-KEEP_VISITS);const tmp=visitsFile+'.tmp';fs.writeFileSync(tmp,kept.join('\n')+'\n');fs.renameSync(tmp,visitsFile);}
 }catch{}
 visitsCache.sig='';
}
function history(){return allVisits().slice(-60).reverse();}
function recent(hist=history()){const seen=new Set(),out=[];for(const row of hist)if(row.mode==='project'&&!seen.has(row.id)){seen.add(row.id);out.push({id:row.id,name:row.name,path:row.path});}return out.slice(0,12);}
function capLogFile(file){
 try{
  const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.size<=MAX_LOG_BYTES)return;
  const buf=Buffer.alloc(KEEP_LOG_BYTES),fd=fs.openSync(file,'r');
  let n=0;try{n=fs.readSync(fd,buf,0,KEEP_LOG_BYTES,st.size-KEEP_LOG_BYTES);}finally{fs.closeSync(fd);}
  const text=buf.subarray(0,n).toString('utf8'),nl=text.indexOf('\n'),tmp=file+'.tmp';
  fs.writeFileSync(tmp,nl>=0?text.slice(nl+1):text);fs.renameSync(tmp,file);
 }catch{}
}
function folder(p){if(typeof p!=='string'||p.length>1000||!path.isAbsolute(p)||p.startsWith('\\\\'))throw Error('Hãy chọn đường dẫn folder cục bộ đầy đủ.');let resolved;try{resolved=fs.realpathSync(p);if(!fs.statSync(resolved).isDirectory())throw Error();}catch{throw Error('Không tìm thấy folder hoặc chưa có quyền đọc. Hãy kiểm tra đường dẫn.');}if(path.dirname(resolved)===resolved)throw Error('Hãy chọn folder dự án, không chọn toàn bộ ổ đĩa.');return resolved;}
function describe(input){if(input.mode==='demo')return {id:'demo',name:'Văn phòng mẫu',path:ROOT,mode:'demo'};const p=folder(input.path);return {id:crypto.createHash('sha256').update(p.replace(/\\/g,'/').toLowerCase()).digest('hex').slice(0,24),name:path.basename(p),path:p,mode:'project'};}

// Danh sách thư mục dự án do chủ văn phòng chủ động thêm vào (không lôi toàn bộ ổ đĩa/máy vào thanh bên).
function getAddedProjects(){
 let list=read(addedProjectsFile,null);
 if(!Array.isArray(list)){
  list=[];
  for(const p of base.projects||[]){try{const d=describe({path:p});if(!list.some(x=>x.id===d.id))list.push({id:d.id,name:d.name,path:d.path});}catch{}}
  if(active&&active.mode==='project'&&!list.some(x=>x.id===active.id))list.push({id:active.id,name:active.name,path:active.path});
  save(addedProjectsFile,list);
 }
 return list.filter(x=>x&&typeof x.path==='string'&&fs.existsSync(x.path));
}
function addManagedProject(rawPath){
 const d=describe({path:rawPath});
 const list=getAddedProjects();
 if(!list.some(x=>x.id===d.id)){list.push({id:d.id,name:d.name,path:d.path});save(addedProjectsFile,list);}
 return {id:d.id,name:d.name,path:d.path};
}
function removeManagedProject(idOrPath){
 const list=getAddedProjects();
 const norm=String(idOrPath||'').replace(/\\/g,'/').toLowerCase();
 const next=list.filter(x=>x.id!==idOrPath&&x.path.replace(/\\/g,'/').toLowerCase()!==norm);
 save(addedProjectsFile,next);
 return next;
}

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
let machineCache={at:0,promise:null,lastGood:null};
function machineState(){
 if(machineCache.promise&&Date.now()-machineCache.at<3000)return machineCache.promise;
 const promise=(async()=>{
  const accounts=codexAccounts(),parts=await Promise.all(accounts.map(async(a,i)=>{
   if(i>0&&!fs.existsSync(path.join(a.home,'sessions')))return {sessions:[],sessionAsks:[],events:[]};
   try{
    const w=await machineWorker(a,i===0),r=await fetch('http://127.0.0.1:'+w.port+'/state',{signal:AbortSignal.timeout(12000)});
    if(!r.ok)return {sessions:[],sessionAsks:[],events:[]};
    return await r.json();
   }catch{
    return {sessions:[],sessionAsks:[],events:[]};
   }
  }));
  const who=await Promise.all(accounts.map(a=>liveQuota(a.home).catch(()=>null))),ids=new Map();
  accounts.forEach((a,i)=>{const e=who[i]&&who[i].email&&who[i].email.toLowerCase();if(!e)return;if(!ids.has(e))ids.set(e,{id:a.id,label:'Codex · '+accountUsage.displayEmail(who[i].email)});a.id=ids.get(e).id;a.label=ids.get(e).label;});
  const sessions=[],sessionAsks=[],events=[];
  parts.forEach((s,i)=>{for(const x of s.sessions||[])sessions.push({...x,account:x.platform==='claude'?'claude':accounts[i].id});sessionAsks.push(...(s.sessionAsks||[]));events.push(...(s.events||[]));});
  const uniq=[...new Map(accounts.map(a=>[a.id,{id:a.id,label:a.label}])).values()];
  const list=[{id:'claude',label:'Claude'},...uniq].map(a=>({...a,count:sessions.filter(x=>x.account===a.id).length}));
  const out={now:parts[0]?.now||Date.now(),sessions,sessionAsks,events,accounts:list};
  if(sessions.length||!machineCache.lastGood)machineCache.lastGood=out;
  return out;
 })();
 machineCache={at:Date.now(),promise,lastGood:machineCache.lastGood};promise.catch(()=>{if(machineCache.promise===promise)machineCache={at:0,promise:null,lastGood:machineCache.lastGood};});
 return promise;
}
async function startWorker(project){
 const dir=path.join(STORE,project.id);
 return spawnOffice(dir,projectConfig(project),child=>{if(worker?.child===child){worker=null;lastError='Văn phòng dừng ngoài dự kiến. Hãy vào lại dự án.';generation=crypto.randomUUID();}});
}
async function spawnOffice(dir,cfg,onExit){
 fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'config.json');save(file,cfg);
 const logOut=path.join(dir,'office.log'),logErr=path.join(dir,'office-error.log');capLogFile(logOut);capLogFile(logErr);
 const output=fs.createWriteStream(logOut,{flags:'a'}),errors=fs.createWriteStream(logErr,{flags:'a'});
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
  if(next&&active?.id===next.id&&worker){if(next.mode==='project')addManagedProject(next.path);return;}
  const previous=active;await backend.stop("project-switch");backend.clearPlans();await environment.stop();environment.clearPlans();await runner.stop("project-switch");runner.fileInputs.clear();await stopWorker();
  if(previous)journal('leave',previous);
  active=null;generation=crypto.randomUUID();save(selectionFile,null);
  if(next){
   worker=await startWorker(next);active={...next,enteredAt:Date.now()};journal('enter',active);save(selectionFile,next);
   if(next.mode==='project')addManagedProject(next.path);
  }
 }catch(e){lastError=e.message;throw e;}
 finally{changing=false;}
}
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function body(req,limit=4096){return new Promise((resolve,reject)=>{let text='';req.on('data',chunk=>{text+=chunk;if(Buffer.byteLength(text)>limit){reject(Error('Yêu cầu quá dài.'));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(text));}catch{reject(Error('Nội dung không hợp lệ.'));}});req.on('error',reject);});}
function headers(req,res){
 const allowed=new Set(['localhost:'+PORT,'127.0.0.1:'+PORT]);
 if(!allowed.has(String(req.headers.host||'').toLowerCase())||req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&![...allowed].some(h=>req.headers.origin==='http://'+h))){res.writeHead(403);res.end('Local office only');return false;}
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-src 'self' http://localhost:* http://127.0.0.1:* https:; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'");res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method==='POST'&&!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')){res.writeHead(415);res.end('JSON required');return false;}return true;
}
function sseWrite(res,event,data){
 if(res.writableEnded||res.destroyed)return;
 try{res.write('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n');}catch{}
}
function resolveWorkbenchPath(rawPath,sessionId){
 if(typeof rawPath==='string'&&rawPath.trim()){
  const trimmed=rawPath.trim();
  if(path.isAbsolute(trimmed))return folder(trimmed);
  const byName=getAddedProjects().find(p=>p.name.toLowerCase()===trimmed.toLowerCase());
  if(byName)return byName.path;
  if(active&&active.path&&active.name.toLowerCase()===trimmed.toLowerCase())return active.path;
 }
 if(sessionId){
  try{const raw=councilEngine.getRawSession(sessionId);if(raw?.projectPath&&fs.existsSync(raw.projectPath))return raw.projectPath;}catch{}
 }
 if(active&&active.path&&fs.existsSync(active.path))return active.path;
 const added=getAddedProjects();
 if(added.length)return added[0].path;
 return ROOT;
}
const MIME_STATIC={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.json':'application/json; charset=utf-8'};
const LEGACY_REDIRECTS=new Map([['/home.html','/index.html'],['/2d.html','/index.html'],['/board.html','/hoi-dong.html'],['/harness.html','/hoi-dong.html'],['/attention.html','/phien.html'],['/tinnhan.html','/phien.html'],['/hieusuat.html','/taikhoan.html'],['/tongquan.html','/index.html'],['/projects.html','/phien.html']]);
const assets=new Map([
 ['/design-system.css',['design-system.css','text/css; charset=utf-8']],
 ['/i18n.js',['i18n.js','text/javascript; charset=utf-8']],
 ['/markdown-view.js',['markdown-view.js','text/javascript; charset=utf-8']],
 ['/browser-pane.js',['browser-pane.js','text/javascript; charset=utf-8']],
 ['/sidebar-hub.js',['sidebar-hub.js','text/javascript; charset=utf-8']],
 ['/ui-shell.js',['ui-shell.js','text/javascript; charset=utf-8']],
 ['/stage-3d.js',['stage-3d.js','text/javascript; charset=utf-8']],
 ['/session-attention.js',['session-attention.js','text/javascript; charset=utf-8']],
 ['/index.html',['index.html','text/html; charset=utf-8']],
 ['/index.js',['index.js','text/javascript; charset=utf-8']],
 ['/chi-huy.html',['chi-huy.html','text/html; charset=utf-8']],
 ['/chi-huy.css',['chi-huy.css','text/css; charset=utf-8']],
 ['/chi-huy.js',['chi-huy.js','text/javascript; charset=utf-8']],
 ['/ngan-ha.js',['ngan-ha.js','text/javascript; charset=utf-8']],
 ['/hoi-dong.html',['hoi-dong.html','text/html; charset=utf-8']],
 ['/hoi-dong.js',['hoi-dong.js','text/javascript; charset=utf-8']],
 ['/taikhoan.html',['taikhoan.html','text/html; charset=utf-8']],
 ['/taikhoan.js',['taikhoan.js','text/javascript; charset=utf-8']],
 ['/phien-moi.html',['phien-moi.html','text/html; charset=utf-8']],
 ['/phien-moi.js',['phien-moi.js','text/javascript; charset=utf-8']],
 ['/phien.html',['phien.html','text/html; charset=utf-8']],
 ['/phien.js',['phien.js','text/javascript; charset=utf-8']],
]);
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
  const fresh=url.searchParams.get('fresh')==='1';
  try{return json(res,200,await collectFullUsage(fresh));}
  catch{return json(res,500,{error:'Chưa tổng hợp được lượng token của các tài khoản. Thử lại sau.'});}
 }
 // ---------- KHO TÀI KHOẢN OAUTH CỤC BỘ (_agy-slots) ----------
 if(url.pathname==='/agy/watch'&&req.method==='GET'){
  return realtimeHub.subscribeVault(res);
 }
 if(url.pathname==='/agy/slots'&&req.method==='GET'){
  const fresh=url.searchParams.get('fresh')==='1';
  let usage=null,agyModels=[];
  const codexModels=readCodexModelsCache();
  try{[usage,agyModels]=await Promise.all([collectFullUsage(fresh).catch(()=>null),agyModelsLive(fresh).catch(()=>[])]);}catch{}
  return json(res,200,slotsVault.listPublic({usage,agyModels,codexModels}));
 }
 if(url.pathname==='/agy/slots'&&req.method==='POST'){
  const input=await body(req,4096);
  let usage=null,agyModels=[];
  const codexModels=readCodexModelsCache();
  try{[usage,agyModels]=await Promise.all([collectFullUsage(false).catch(()=>null),agyModelsLive(false).catch(()=>[])]);}catch{}
  const out={slot:slotsVault.upsertSlot(input,{usage,agyModels,codexModels}),vault:slotsVault.listPublic({usage,agyModels,codexModels})};
  realtimeHub.notifyVaultChanged('slot-update');
  return json(res,200,out);
 }
 if(url.pathname==='/agy/slots/discover'&&req.method==='POST'){
  await body(req,1024);
  let usage=null,agyModels=[];
  const codexModels=readCodexModelsCache();
  try{[usage,agyModels]=await Promise.all([collectFullUsage(true).catch(()=>null),agyModelsLive(true).catch(()=>[])]);}catch{}
  const discovered=slotsVault.discoverHostClis({userHome:os.homedir(),configProfiles:base.modelProfiles,usage});
  const out={...discovered,vault:slotsVault.listPublic({usage,agyModels,codexModels})};
  realtimeHub.notifyVaultChanged('discover');
  return json(res,200,out);
 }
 if(url.pathname==='/agy/slots/delete'&&req.method==='POST'){
  const input=await body(req,1024);
  let usage=null,agyModels=[];
  const codexModels=readCodexModelsCache();
  try{[usage,agyModels]=await Promise.all([collectFullUsage(false).catch(()=>null),agyModelsLive(false).catch(()=>[])]);}catch{}
  const out={...slotsVault.deleteSlot(input?.id),vault:slotsVault.listPublic({usage,agyModels,codexModels})};
  realtimeHub.notifyVaultChanged('delete');
  return json(res,200,out);
 }
 if(url.pathname==='/agy/slots/oauth-start'&&req.method==='POST'){
  const input=await body(req,1024);
  return json(res,200,slotsVault.launchLocalOAuth(input?.id,{confirm:input?.confirm===true}));
 }
 if(url.pathname.startsWith('/agy/'))return json(res,404,{error:'Không có API ngăn tài khoản này.'});
 // ---------- PHIÊN CHAT CÓ ID THẬT (_sessions) ----------
 if(url.pathname==='/chat-sessions/list'&&req.method==='GET'){
  const summary=url.searchParams.get('summary')==='1';
  return json(res,200,{sessions:councilEngine.listSessions({projectId:url.searchParams.get('projectId')||undefined,summary}),activeProject:active?{id:active.id,name:active.name}:null});
 }
 if(url.pathname==='/chat-sessions/detail'&&req.method==='GET'){
  return json(res,200,{session:councilEngine.getSession(url.searchParams.get('id'))});
 }
 if(url.pathname==='/chat-sessions/create'&&req.method==='POST'){
  const input=await body(req,12288);
  let proj=active;
  if(input?.projectPath){const p=folder(input.projectPath);proj=describe({path:p});addManagedProject(p);}
  else if(input?.projectName&&!proj){const cand=path.join('C:\\Code',path.basename(String(input.projectName)));try{if(fs.existsSync(cand)&&fs.statSync(cand).isDirectory())proj=describe({path:cand});}catch{}}
  const session=councilEngine.createSession({slotId:input?.slotId,project:proj,useWorktree:input?.useWorktree!==false,hitlEnabled:input?.hitlEnabled!==false,mode:input?.mode||'ask',initialPrompt:input?.initialPrompt||''});
  realtimeHub.notifySessionsChanged('create');
  return json(res,201,{session});
 }
 if(url.pathname==='/chat-sessions/message'&&req.method==='POST'){
  const input=await body(req,16384);
  const session=councilEngine.sendMessage(input?.id,{text:input?.text,autoFailover:input?.autoFailover===true,project:active});
  realtimeHub.notifySessionsChanged('message');
  return json(res,200,{session});
 }
 if(url.pathname==='/chat-sessions/stream'&&req.method==='POST'){
  const input=await body(req,32768);
  const cleanText=String(input?.text||'').trim();
  if(!cleanText)throw Object.assign(Error('Nội dung tin nhắn không được để trống.'),{status:400});
  let proj=active;
  if(input?.projectPath){const p=folder(input.projectPath);proj=describe({path:p});addManagedProject(p);}
  let rawSession=null;
  if(input?.id){
   rawSession=councilEngine.getRawSession(input.id);
   if(input?.mode&&input.mode!==rawSession.mode){councilEngine.setSessionMode(rawSession.id,input.mode);rawSession=councilEngine.getRawSession(rawSession.id);}
  }else{
   const created=councilEngine.createSession({slotId:input?.slotId,project:proj,useWorktree:input?.useWorktree!==false,hitlEnabled:input?.hitlEnabled!==false,mode:input?.mode||'ask',initialPrompt:''});
   rawSession=councilEngine.getRawSession(created.id);
  }
  const pubBefore=councilEngine.getSession(rawSession.id);
  const targetPath=resolveWorkbenchPath(input?.projectPath||rawSession.projectPath,rawSession.id);
  const effectiveProj=proj||(targetPath?{id:rawSession.projectId||'local',name:rawSession.projectName||path.basename(targetPath),path:targetPath,mode:'project'}:null);
  const activeMode=input?.mode||rawSession.mode||'ask';
  const attachments=Array.isArray(input?.attachments)?input.attachments.slice(0,5):[];

  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});
  sseWrite(res,'session',{session:pubBefore});

  let finished=false;
  res.on('close',()=>{if(!finished)liveChat.abort(rawSession.id);});

  try{
   if(rawSession.slotId==='council'||/^\/council\b/i.test(cleanText)){
    sseWrite(res,'step',{text:'Đang triệu tập Hội đồng Đàn Ong cục bộ...'});
    const updated=councilEngine.sendMessage(rawSession.id,{text:cleanText,project:effectiveProj});
    const last=updated.messages[updated.messages.length-1];
    if(last?.text)sseWrite(res,'delta',{delta:last.text,text:last.text});
    if(updated.diffSummary?.files?.length)sseWrite(res,'diff',{diffSummary:updated.diffSummary});
    finished=true;
    sseWrite(res,'done',{session:updated,live:false});
    return res.end();
   }

   const slot=slotsVault.getSlot(rawSession.slotId)||slotsVault.listPublic().slots[0];
   const slotEnv=slot&&!slot.isHostSlot?slotsVault.buildSlotEnv(slot.id):null;
   const turn=await liveChat.runTurn({
    sessionId:rawSession.id,
    slot,
    prompt:cleanText,
    projectPath:targetPath,
    mode:activeMode,
    attachments,
    cliSessionId:rawSession.cliSessionId||null,
    slotEnv,
    modelId:input?.modelId||slot?.modelId||null,
    effort:input?.effort||slot?.effort||null,
    onStep:s=>sseWrite(res,'step',{text:s}),
    onDelta:(delta,full)=>sseWrite(res,'delta',{delta,text:full}),
   });

   if(turn.ok){
    const updated=councilEngine.appendLiveTurn(rawSession.id,{
     userText:cleanText,
     assistantText:turn.text,
     steps:turn.steps,
     cliSessionId:turn.cliSessionId,
     attachments:turn.attachedNames||attachments,
     mode:activeMode,
     project:effectiveProj,
     aborted:!!turn.aborted,
    });
    if(updated.diffSummary?.files?.length)sseWrite(res,'diff',{diffSummary:updated.diffSummary});
    finished=true;
    realtimeHub.notifySessionsChanged('stream');
    sseWrite(res,'done',{session:updated,live:true,aborted:!!turn.aborted});
    return res.end();
   }

   const reasonNote=turn.fallbackReason==='offline-test-mode'
    ?'Chế độ kiểm thử cục bộ (không gọi CLI bên ngoài).'
    :('Chuyển sang chế độ ghi nhận cục bộ: '+(turn.fallbackReason||'CLI chưa sẵn sàng'));
   sseWrite(res,'step',{text:reasonNote});
   const updated=councilEngine.sendMessage(rawSession.id,{text:cleanText,autoFailover:input?.autoFailover===true,project:effectiveProj});
   const last=updated.messages[updated.messages.length-1];
   if(last?.text)sseWrite(res,'delta',{delta:last.text,text:last.text});
   if(updated.diffSummary?.files?.length)sseWrite(res,'diff',{diffSummary:updated.diffSummary});
   finished=true;
   realtimeHub.notifySessionsChanged('stream-fallback');
   sseWrite(res,'done',{session:updated,live:false,fallbackReason:turn.fallbackReason||null});
   return res.end();
  }catch(err){
   finished=true;
   sseWrite(res,'error',{error:err?.message||'Lỗi luồng hội thoại.'});
   return res.end();
  }
 }
 if(url.pathname==='/chat-sessions/abort'&&req.method==='POST'){
  const input=await body(req,1024);
  return json(res,200,{ok:true,aborted:liveChat.abort(input?.id)});
 }
 if(url.pathname==='/chat-sessions/rename'&&req.method==='POST'){
  const input=await body(req,2048);
  const out={ok:true,session:councilEngine.renameSession(input?.id,input?.title)};
  realtimeHub.notifySessionsChanged('rename');
  return json(res,200,out);
 }
 if(url.pathname==='/chat-sessions/mode'&&req.method==='POST'){
  const input=await body(req,1024);
  return json(res,200,{ok:true,session:councilEngine.setSessionMode(input?.id,input?.mode)});
 }
 if(url.pathname==='/chat-sessions/delete'&&req.method==='POST'){
  const input=await body(req,1024);
  liveChat.abort(input?.id);
  const out=councilEngine.deleteSession(input?.id);
  realtimeHub.notifySessionsChanged('delete');
  return json(res,200,out);
 }
 if(url.pathname==='/chat-sessions/export'&&req.method==='GET'){
  const id=url.searchParams.get('id');
  const md=councilEngine.exportSessionMarkdown(id);
  const shortId=String(id||'phien').replace(/[^0-9a-f]/gi,'').slice(0,8)||'phien';
  res.writeHead(200,{'Content-Type':'text/markdown; charset=utf-8','Content-Disposition':'attachment; filename="phien-'+shortId+'.md"','Cache-Control':'no-store'});
  return res.end(md);
 }
 if(url.pathname==='/chat-sessions/switch-slot'&&req.method==='POST'){
  const input=await body(req,2048);
  const session=councilEngine.switchSessionSlot(input?.id,input?.targetSlotId);
  return json(res,200,{session});
 }
 if(url.pathname.startsWith('/chat-sessions/'))return json(res,404,{error:'Không có API phiên chat này.'});
 // ---------- TRÌNH DUYỆT TÍCH HỢP & ARTIFACT PREVIEW (/browser/*) ----------
 if(url.pathname==='/browser/ports'&&req.method==='GET'){
  return json(res,200,await scanLocalPorts([PORT]));
 }
 if(url.pathname==='/browser/artifact'&&req.method==='POST'){
  const input=await body(req,307200);
  return json(res,201,artifacts.create(input));
 }
 if(url.pathname.startsWith('/browser/artifact/')&&req.method==='GET'){
  const id=url.pathname.slice('/browser/artifact/'.length);
  const item=artifacts.get(id);
  if(!item){res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});return res.end('Artifact không tồn tại hoặc đã hết hạn.');}
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  return res.end(item.html);
 }
 if(url.pathname.startsWith('/browser/'))return json(res,404,{error:'Không có API trình duyệt này.'});
 // ---------- CÔNG CỤ BÀN LÀM VIỆC DỰ ÁN (/workbench/*) ----------
 if(url.pathname==='/workbench/watch'&&req.method==='GET'){
  let target=null;
  const rawP=url.searchParams.get('path'),sid=url.searchParams.get('sessionId');
  if(rawP||sid){try{target=resolveWorkbenchPath(rawP,sid);}catch{}}
  else if(active?.path){target=active.path;}
  return realtimeHub.subscribeWorkbench(res,target);
 }
 if(url.pathname==='/workbench/repo-info'&&req.method==='GET'){
  const target=resolveWorkbenchPath(url.searchParams.get('path'),url.searchParams.get('sessionId'));
  return json(res,200,{...inspectRepoStatus(target),watching:true});
 }
 if(url.pathname==='/workbench/tree'&&req.method==='GET'){
  const target=resolveWorkbenchPath(url.searchParams.get('path'),url.searchParams.get('sessionId'));
  const dir=url.searchParams.get('dir')||'';
  const flat=url.searchParams.get('flat')==='1';
  return json(res,200,listProjectTree(target,dir,{flat}));
 }
 if(url.pathname==='/workbench/file'&&req.method==='GET'){
  const target=resolveWorkbenchPath(url.searchParams.get('path'),url.searchParams.get('sessionId'));
  const rel=url.searchParams.get('file')||'';
  return json(res,200,readProjectFile(target,rel));
 }
 if(url.pathname==='/workbench/diff'&&req.method==='GET'){
  const target=resolveWorkbenchPath(url.searchParams.get('path'),url.searchParams.get('sessionId'));
  return json(res,200,readProjectGitDiff(target));
 }
 if(url.pathname==='/workbench/terminal/run'&&req.method==='POST'){
  const input=await body(req,4096);
  const target=resolveWorkbenchPath(input?.path,input?.sessionId);
  const wantsSse=String(req.headers.accept||'').includes('text/event-stream');
  if(wantsSse){
   res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});
   let finished=false,activeRunId=null;
   res.on('close',()=>{if(!finished&&activeRunId)terminalMgr.stop(activeRunId);});
   try{
    const started=terminalMgr.run(target,input?.command,{
     onChunk:ev=>sseWrite(res,'chunk',ev),
     onDone:ev=>{finished=true;sseWrite(res,'done',ev);res.end();},
    });
    activeRunId=started.runId;
    sseWrite(res,'start',started);
   }catch(err){
    finished=true;
    sseWrite(res,'error',{error:err?.message||'Không chạy được lệnh.'});
    res.end();
   }
   return;
  }
  const done=await new Promise((resolve,reject)=>{
   try{terminalMgr.run(target,input?.command,{onDone:resolve});}
   catch(err){reject(err);}
  });
  return json(res,200,{ok:done.exitCode===0&&!done.timedOut,...done});
 }
 if(url.pathname==='/workbench/terminal/stop'&&req.method==='POST'){
  const input=await body(req,1024);
  return json(res,200,{ok:true,stopped:terminalMgr.stop(input?.runId)});
 }
 if(url.pathname==='/workbench/search'&&req.method==='GET'){
  const q=url.searchParams.get('q')||'';
  let projPath='';try{projPath=resolveWorkbenchPath(url.searchParams.get('path'));}catch{}
  const plugins=pluginRegistry.list({projectPath:projPath,userHome:os.homedir(),skipHostScan:process.env.VP_LIVE_QUOTA==='0'});
  return json(res,200,searchAll({q,sessions:councilEngine.listSessions(),addedProjects:getAddedProjects(),libraryItems:libraryStore.list(),plugins}));
 }
 if(url.pathname.startsWith('/workbench/'))return json(res,404,{error:'Không có API bàn làm việc này.'});
 // ---------- THƯ VIỆN, TIỆN ÍCH, LỊCH TỰ ĐỘNG & KHÁM PHÁ ----------
 if(url.pathname==='/library/list'&&req.method==='GET'){
  return json(res,200,{items:libraryStore.list({kind:url.searchParams.get('kind')||'all',q:url.searchParams.get('q')||''})});
 }
 if(url.pathname==='/library/save'&&req.method==='POST'){
  const input=await body(req,307200);
  return json(res,201,{item:libraryStore.save(input)});
 }
 if(url.pathname==='/library/delete'&&req.method==='POST'){
  const input=await body(req,1024);
  return json(res,200,libraryStore.delete(input?.id));
 }
 if(url.pathname.startsWith('/library/'))return json(res,404,{error:'Không có API thư viện này.'});
 if(url.pathname==='/plugins/list'&&req.method==='GET'){
  let projPath='';try{projPath=resolveWorkbenchPath(url.searchParams.get('path'));}catch{}
  return json(res,200,{plugins:pluginRegistry.list({projectPath:projPath,userHome:os.homedir(),skipHostScan:process.env.VP_LIVE_QUOTA==='0'})});
 }
 if(url.pathname==='/plugins/toggle'&&req.method==='POST'){
  const input=await body(req,1024);
  return json(res,200,pluginRegistry.toggle(input?.id,input?.enabled));
 }
 if(url.pathname.startsWith('/plugins/'))return json(res,404,{error:'Không có API tiện ích này.'});
 if(url.pathname==='/schedules/list'&&req.method==='GET'){
  return json(res,200,{schedules:scheduleMgr.listPublic()});
 }
 if(url.pathname==='/schedules/save'&&req.method==='POST'){
  const input=await body(req,4096);
  let projPath='';try{projPath=resolveWorkbenchPath(input?.projectPath||input?.projectName);}catch{}
  const schedule=scheduleMgr.save({...input,projectPath:projPath,projectName:input?.projectName||(projPath?path.basename(projPath):'van-phong-ai')});
  return json(res,201,{schedule});
 }
 if(url.pathname==='/schedules/toggle'&&req.method==='POST'){
  const input=await body(req,1024);
  return json(res,200,{schedule:scheduleMgr.toggle(input?.id,input?.enabled)});
 }
 if(url.pathname==='/schedules/delete'&&req.method==='POST'){
  const input=await body(req,1024);
  return json(res,200,scheduleMgr.delete(input?.id));
 }
 if(url.pathname==='/schedules/run'&&req.method==='POST'){
  const input=await body(req,1024);
  return json(res,200,{schedule:await scheduleMgr.runNow(input?.id)});
 }
 if(url.pathname.startsWith('/schedules/'))return json(res,404,{error:'Không có API lịch tự động này.'});
 if(url.pathname==='/explore/templates'&&req.method==='GET'){
  return json(res,200,{templates:EXPLORE_TEMPLATES});
 }
 // ---------- HỘI ĐỒNG ĐÀN ONG ĐỒNG THUẬN & CỔNG CHỦ DUYỆT (HITL) ----------
 if(url.pathname==='/council/state'&&req.method==='GET'){
  const runs=councilEngine.listCouncilRuns();
  let usage=null;try{usage=await collectFullUsage(false);}catch{}
  return json(res,200,{current:runs[0]||null,runs,vault:slotsVault.listPublic({usage,agyModels:agyModelsCache.value,codexModels:readCodexModelsCache()})});
 }
 if(url.pathname==='/council/dispatch'&&req.method==='POST'){
  const input=await body(req,12288);
  let current=councilEngine.dispatchCouncil({prompt:input?.prompt,mode:input?.mode||'council',project:active});
  let usage=null,agyModels=[];
  try{[usage,agyModels]=await Promise.all([collectFullUsage(false).catch(()=>null),agyModelsLive(false).catch(()=>[])]);}catch{}
  const pubVault=slotsVault.listPublic({usage,agyModels,codexModels:readCodexModelsCache()});
  // Chạy đề xuất song song thật qua các CLI đang xác thực khi không ở chế độ test offline
  if(process.env.VP_LIVE_QUOTA!=='0'&&process.env.VP_NO_LIVE_CLI!=='1'&&input?.live!==false){
   const projPath=active?.path||getAddedProjects()[0]?.path||ROOT;
   const tasks=(current.proposals||[]).slice(0,3).map((prop,idx)=>{
    const sl=pubVault.slots.find(x=>x.id===prop.authorSlotId&&x.authReady&&x.enabled);
    if(!sl)return Promise.resolve(null);
    const slotEnv=!sl.isHostSlot?slotsVault.buildSlotEnv(sl.id):null;
    const briefPrompt=`Bạn đang đóng vai "${sl.roleLabel}" trong Hội đồng Đàn Ong. Hãy đề xuất phương án tối gọn (tối đa 3 câu ngắn bằng tiếng Việt, không sửa file) cho yêu cầu sau:\n${current.prompt}`;
    return Promise.race([
     liveChat.runTurn({sessionId:current.id+'-p'+idx,slot:sl,prompt:briefPrompt,projectPath:projPath,mode:'plan',slotEnv,modelId:sl.modelId}),
     new Promise(resolve=>setTimeout(()=>{liveChat.abort(current.id+'-p'+idx);resolve({ok:false});},35000)),
    ]).then(res=>res?.ok&&res.text?{proposalId:prop.id,slotId:sl.id,summary:res.text}:null).catch(()=>null);
   });
   const settled=await Promise.all(tasks);
   const liveEntries=settled.filter(Boolean);
   if(liveEntries.length){
    current=councilEngine.applyLiveProposals(current.id,liveEntries)||current;
   }
  }
  return json(res,201,{current,runs:councilEngine.listCouncilRuns(),vault:pubVault});
 }
 if(url.pathname==='/council/decide'&&req.method==='POST'){
  const input=await body(req,4096);
  const current=councilEngine.decideCouncil({runId:input?.runId,action:input?.action,proposalId:input?.proposalId,note:input?.note});
  return json(res,200,{current,runs:councilEngine.listCouncilRuns()});
 }
 if(url.pathname.startsWith('/council/'))return json(res,404,{error:'Không có API hội đồng này.'});
 if(url.pathname==='/attention/state'&&req.method==='GET'){
  const s=await machineState(),signals=readSignals(STORE);
  const sessions=(s.sessions||[]).map(a=>withSignal(a,signals)).map(a=>({key:a.key,sessionId:a.sessionId,platform:a.platform,account:a.account,name:a.name,status:a.status,flag:a.flag,lastText:a.lastText,lastTextAt:a.lastTextAt,lastUserAt:a.lastUserAt,completedAt:a.completedAt,lastActive:a.lastActive,signal:a.signal||null,project:projectName(a.cwd),folder:a.cwd?String(a.cwd).replace(/^\\\\\?\\/,''):'',sub:a.sub||0,subs:a.subs||[],auto:a.auto===true}));
  return json(res,200,{now:s.now,sessions,sessionAsks:s.sessionAsks||[],accounts:s.accounts});
 }
 if(url.pathname==='/attention/session'&&req.method==='GET'){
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
 if(url.pathname==='/workspace/status'){const hist=history();return json(res,200,{active,changing,generation,ready:!!worker,error:lastError,addedProjects:getAddedProjects(),recent:recent(hist),history:hist});}
 if(url.pathname==='/workspace/projects/add'&&req.method==='POST'){
  const input=await body(req,2048);const item=addManagedProject(input?.path);
  return json(res,200,{ok:true,added:item,addedProjects:getAddedProjects()});
 }
 if(url.pathname==='/workspace/projects/remove'&&req.method==='POST'){
  const input=await body(req,2048);const next=removeManagedProject(input?.id||input?.path);
  if(active&&active.mode==='project'&&!next.some(x=>x.id===active.id))await switchProject(null);
  return json(res,200,{ok:true,addedProjects:next});
 }
 if(url.pathname==='/desktop/status'&&req.method==='GET')return json(res,200,{available:programs().available});
 if((url.pathname==='/desktop/open-session'||url.pathname==='/desktop/start-harness')&&req.method==='POST'){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw Object.assign(Error('Yêu cầu cần nội dung JSON.'),{status:415});
  const input=await body(req,12288), project=active, version=generation;
  if(url.pathname==='/desktop/open-session'&&input.scope==='machine'){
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
 if(url.pathname==='/workspace/activate'&&req.method==='POST'){await switchProject(await body(req));return json(res,200,{ok:true,active,generation,addedProjects:getAddedProjects()});}
 if(url.pathname==='/workspace/leave'&&req.method==='POST'){await body(req);await switchProject(null);return json(res,200,{ok:true,generation});}
 if((url.pathname==='/workspace/folders'||url.pathname==='/workspace/browse')&&req.method==='GET'){
  const fallbackRoot=fs.existsSync('C:\\Code')?'C:\\Code':os.homedir();
  const rawPath=url.searchParams.get('path')||fallbackRoot;
  if(typeof rawPath!=='string'||rawPath.length>1000||!path.isAbsolute(rawPath)||rawPath.startsWith('\\\\'))throw Error('Hãy chọn đường dẫn folder cục bộ đầy đủ.');
  let p;try{p=fs.realpathSync(rawPath);if(!fs.statSync(p).isDirectory())throw Error();}catch{throw Error('Không tìm thấy folder hoặc chưa có quyền đọc.');}
  const dirs=fs.readdirSync(p,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&!e.name.startsWith('.')).map(e=>({name:e.name,path:path.join(p,e.name)})).sort((a,b)=>a.name.localeCompare(b.name));
  const up=path.dirname(p);
  const drives=process.platform==='win32'?['C:\\','D:\\','E:\\','F:\\'].filter(d=>{try{return fs.existsSync(d);}catch{return false;}}):['/'];
  return json(res,200,{path:p,parent:up===p?null:up,folders:dirs,drives});
 }
 if(LEGACY_REDIRECTS.has(url.pathname)){res.writeHead(302,{Location:LEGACY_REDIRECTS.get(url.pathname)});return res.end();}
 if(url.pathname.startsWith('/vendor/')){
  let rel='';try{rel=decodeURIComponent(url.pathname.slice('/vendor/'.length));}catch{res.writeHead(400);return res.end();}
  const vendorRoot=path.join(ROOT,'public','vendor'),target=path.normalize(path.join(vendorRoot,rel));
  if(!target.startsWith(vendorRoot+path.sep)){res.writeHead(403);return res.end();}
  return fs.readFile(target,(err,buf)=>{if(err){res.writeHead(404);return res.end('Not found');}res.writeHead(200,{'Content-Type':MIME_STATIC[path.extname(target)]||'application/octet-stream','Cache-Control':'no-store'});res.end(buf);});
 }
 if(assets.has(url.pathname)){
  const [file,type]=assets.get(url.pathname),target=path.join(ROOT,'public',file);
  if(!fs.existsSync(target)){res.writeHead(404);return res.end('Not found');}
  res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});
  const rs=fs.createReadStream(target);rs.on('error',()=>res.destroy());res.on('error',()=>rs.destroy());return rs.pipe(res);
 }
 if(url.pathname.startsWith('/workspace/'))return json(res,404,{error:'Không có chức năng này.'});
 if(changing)return json(res,503,{error:'Đang chuyển dự án.'});
 if(!worker){if(req.headers.accept?.includes('text/html')||url.pathname==='/'){res.writeHead(302,{Location:'/phien.html'});return res.end();}return json(res,409,{error:lastError||'Chưa chọn dự án.'});}
 if(url.pathname==='/'&&req.headers.accept?.includes('text/html')){res.writeHead(302,{Location:'/phien.html'});return res.end();}
 const current=worker;
 const forward={...req.headers,host:'localhost:'+current.port};delete forward.origin;
 const proxy=http.request({hostname:HOST,port:current.port,path:req.url,method:req.method,headers:forward},upstream=>{res.writeHead(upstream.statusCode,upstream.headers);upstream.pipe(res);});
 const stream={request:proxy,response:res};proxied.add(stream);res.on('close',()=>{proxied.delete(stream);proxy.destroy();});proxy.on('error',()=>{if(!res.headersSent)json(res,503,{error:'Văn phòng đang đổi hoặc đã dừng.'});else res.destroy();});req.pipe(proxy);
}
const server=http.createServer((req,res)=>{res.on('error',()=>{});handle(req,res).catch(e=>{if(!res.headersSent)json(res,e.status||400,{error:e.message});else res.destroy();});});
server.listen(PORT,HOST,async()=>{console.log('Văn phòng AI: http://localhost:'+PORT);scheduleMgr.startTicker();if(process.env.VP_LIVE_QUOTA!=='0'){collectFullUsage(true).catch(()=>{});agyModelsLive(true).catch(()=>{});}const selected=read(selectionFile,null);if(selected){try{await switchProject(selected);}catch(e){console.error(e.message);}}});
async function shutdown(){changing=true;realtimeHub.stopAll();scheduleMgr.stopTicker();liveChat.stopAll();terminalMgr.stopAll();await backend.stop("shutdown");await environment.stop();await runner.stop("shutdown");await stopWorker();for(const w of machines.values())w.child.kill();server.close();process.exit(0);}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
