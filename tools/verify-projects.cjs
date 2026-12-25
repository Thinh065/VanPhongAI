'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fork,spawnSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {codexEntries,claudeProjectMatches}=require('../lib/project-sources');
const extended=p=>path.toNamespacedPath(p);
const ROOT=path.resolve(__dirname,'..'),fixture=fs.mkdtempSync(path.join(ROOT,'work','project-proof-')),home=path.join(fixture,'home');
const a=path.join(fixture,'Du an A'),b=path.join(fixture,'Du an B'),c=path.join(fixture,'Du an A-khac'),sub=path.join(a,'sub');
for(const p of [home,a,b,c,sub])fs.mkdirSync(p,{recursive:true});
const codex=path.join(home,'.codex'),claude=path.join(home,'.claude');fs.mkdirSync(path.join(codex,'sessions'),{recursive:true});
const db=new DatabaseSync(path.join(codex,'state_5.sqlite'));db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY,cwd TEXT,rollout_path TEXT,title TEXT)');const insert=db.prepare('INSERT INTO threads VALUES(?,?,?,?)');
function rollout(id,cwd,title,dbCwd=cwd,outside=false){const file=path.join(outside?fixture:path.join(codex,'sessions'),id+'.jsonl');const timestamp=new Date().toISOString();fs.writeFileSync(file,[{timestamp,type:'session_meta',payload:{id,cwd,timestamp}},{timestamp,type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:title}]}}].map(JSON.stringify).join('\n')+'\n');insert.run(id,dbCwd,file,title);return file;}
rollout('aaaa0001-0000-4000-8000-000000000001',extended(a),'Codex A');rollout('aaaa0002-0000-4000-8000-000000000002',sub,'Codex sub A');rollout('bbbb0001-0000-4000-8000-000000000001',b,'Codex B');rollout('cccc0001-0000-4000-8000-000000000001',c,'Must exclude sibling prefix');rollout('dddd0001-0000-4000-8000-000000000001',b,'Must reject mismatched header',a);rollout('eeee0001-0000-4000-8000-000000000001',a,'Must exclude outside log root',a,true);rollout('aaaa0001-1111-4000-8000-000000000002',a,'Codex A separate session');db.close();
const ca=path.join(claude,'projects',a.replace(/[^a-zA-Z0-9]/g,'-').toLowerCase());fs.mkdirSync(ca,{recursive:true});fs.writeFileSync(path.join(ca,'ffff0001-0000-4000-8000-000000000001.jsonl'),JSON.stringify({type:'queue-operation',operation:'enqueue'})+'\n'+JSON.stringify({type:'custom-title',customTitle:'Claude A'})+'\n'+JSON.stringify({cwd:a,type:'assistant',timestamp:new Date().toISOString(),message:{content:[{type:'text',text:'Claude A'}]}})+'\n');

const wrongClaude=path.join(ca,'wrong-project.jsonl');
fs.writeFileSync(wrongClaude,JSON.stringify({type:'queue-operation'})+'\n'+JSON.stringify({cwd:b,type:'user'})+'\n');
assert.equal(claudeProjectMatches(wrongClaude,[a],ca),false);
const missingClaude=path.join(ca,'missing-project.jsonl');fs.writeFileSync(missingClaude,JSON.stringify({type:'custom-title',customTitle:'No cwd'})+'\n');
assert.equal(claudeProjectMatches(missingClaude,[a],ca),false);
const oversizedClaude=path.join(ca,'oversized-prefix.jsonl');fs.writeFileSync(oversizedClaude,JSON.stringify({type:'control',padding:'x'.repeat(1024*1024)})+'\n'+JSON.stringify({cwd:a})+'\n');
assert.equal(claudeProjectMatches(oversizedClaude,[a],ca),false);
const scoped=codexEntries({codexDir:codex},[a]);assert.equal(scoped.notes.length,0);assert.equal(scoped.entries.length,4);assert.ok(!scoped.entries.some(e=>/[bce]{4}/.test(e.id)));
const cfg=path.join(fixture,'config.json');fs.writeFileSync(cfg,JSON.stringify({port:7799,host:'127.0.0.1',projects:[a],claudeDir:claude,codexDir:codex,dataDir:path.join(fixture,'demo-data'),rulesFile:path.join(fixture,'no-rules.md'),ownerName:'Test owner'}));fs.mkdirSync(path.join(fixture,'demo-data'),{recursive:true});
const env={...process.env,USERPROFILE:home,VP_CONFIG_FILE:cfg,PORT:'7799',VP_LIVE_QUOTA:'0'};const probe=spawnSync(process.execPath,['-e','process.stdout.write(require("os").homedir())'],{env,encoding:'utf8'});assert.equal(probe.stdout,home,'Fixture must isolate home');
let gateway,output='';function launch(){gateway=fork(path.join(ROOT,'server.js'),[],{env,execArgv:[],windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});gateway.stdout.on('data',c=>output+=c);gateway.stderr.on('data',c=>output+=c);}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function api(route,body,extra={}){const r=await fetch('http://127.0.0.1:7799'+route,{...extra,method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...extra.headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});return {status:r.status,data:await r.json()};}
async function ready(){for(let i=0;i<50;i++){try{const r=await api('/workspace/status');if(r.status===200&&!r.data.changing)return r.data;}catch{}await delay(100);}throw Error('Gateway did not start: '+output);}
async function stop(){if(!gateway)return;const child=gateway;gateway=null;await new Promise(resolve=>{child.once('exit',resolve);child.kill();});}
(async()=>{try{
 launch();await ready();assert.equal((await api('/state')).status,409);
 assert.equal((await fetch('http://127.0.0.1:7799/workspace/status',{headers:{Origin:'https://outside.invalid'}})).status,403);
 assert.equal((await api('/workspace/activate',{path:a})).status,200);
 let state=(await api('/state')).data;assert.equal(state.agents.length,5);assert.ok(state.agents.some(x=>x.lastText==='Claude A'));assert.equal(new Set(state.agents.map(x=>x.key)).size,5);assert.ok(state.agents.every(x=>x.count===1&&Array.isArray(x.members)&&x.archived===false));assert.ok(state.agents.some(x=>x.lastText==='Codex A separate session'));assert.ok(!state.agents.some(x=>x.name.includes(' B')||x.name.includes('sibling')||x.name.includes('mismatched')));
 const sent=await api('/chat/send',{to:'x-aaaa0001-0000-4000-8000-000000000001',text:'PROJECT A ONLY'});assert.equal(sent.status,200);
 assert.equal((await api('/workspace/activate',{path:path.join(fixture,'not-there')})).status,400);assert.equal((await api('/workspace/status')).data.active.path,a);
 const stream=await fetch('http://127.0.0.1:7799/events');const reader=stream.body.getReader();await reader.read();
 assert.equal((await api('/workspace/activate',{path:b})).status,200);
 await Promise.race([reader.read().catch(()=>({done:true})),delay(2500).then(()=>{throw Error('Old stream stayed open');})]);
 state=(await api('/state')).data;assert.equal(state.agents.length,2);assert.ok(state.agents.some(x=>x.name==='Codex B'));assert.equal((await api('/chat/status')).data.outbox.length,0);
 assert.equal((await api('/workspace/activate',{path:a})).status,200);assert.ok((await api('/chat/status')).data.outbox.some(x=>x.text==='PROJECT A ONLY'));
 const parallel=await Promise.all([api('/workspace/activate',{path:b}),api('/workspace/activate',{path:a})]);assert.ok(parallel.some(x=>x.status===409));
 await api('/workspace/activate',{path:a});await stop();launch();await ready();assert.equal((await api('/workspace/status')).data.active.path,a);assert.ok((await api('/chat/status')).data.outbox.some(x=>x.text==='PROJECT A ONLY'));
 assert.equal((await api('/workspace/leave',{})).status,200);assert.equal((await api('/workspace/status')).data.active,null);assert.equal((await api('/state')).status,409);const history=(await api('/workspace/status')).data.history;assert.ok(history.some(x=>x.action==='enter'));assert.ok(history.some(x=>x.action==='leave'&&x.durationMs>=0));
 console.log('PASS: selected-project SQL boundaries, prefix/outside/header rejection, A/B worker switching, mailbox isolation and persistence, stale stream closed, concurrent switch blocked, restart and leave history.');
 }finally{await stop();await delay(150);try{fs.rmSync(fixture,{recursive:true,force:true});}catch{}}
})().catch(e=>{console.error(e);console.error(output);process.exitCode=1;});