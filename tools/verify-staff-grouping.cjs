'use strict';
// Gộp nhân sự theo tiêu đề phiên + chặn transcript lên dòng trạng thái. Dùng người dùng giả, dự án giả, cổng tự chọn; dừng khi xong.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {fork}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const ROOT=path.resolve(__dirname,'..'),fixture=fs.mkdtempSync(path.join(ROOT,'work','staff-group-proof-')),home=path.join(fixture,'home');
const a=path.join(fixture,'Du an A'),b=path.join(fixture,'Du an B');
for(const p of [home,a,b])fs.mkdirSync(p,{recursive:true});
const codex=path.join(home,'.codex'),claude=path.join(home,'.claude');fs.mkdirSync(path.join(codex,'sessions'),{recursive:true});
const MARK='TRANSCRIPT_MUST_NOT_SHOW',H=3600000,MIN=60000,NOW=Date.now();
// Chuẩn hóa tiêu đề chỉ gộp khoảng trắng và hoa/thường; chữ cái phải giữ nguyên (lỗi cũ /s+/ từng xóa chữ "s").
{const {normTitle}=require('../lib/project-sources');assert.equal(normTitle('  Guardian \t  REVIEW '),'guardian review');assert.notEqual(normTitle('test'),normTitle('tet'));assert.equal(normTitle('Phân tích sâu'),'phân tích sâu');}
const db=new DatabaseSync(path.join(codex,'state_5.sqlite'));db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY,cwd TEXT,rollout_path TEXT,title TEXT)');const insert=db.prepare('INSERT INTO threads VALUES(?,?,?,?)');
const iso=ms=>new Date(ms).toISOString(),line=(ms,type,payload)=>JSON.stringify({timestamp:iso(ms),type,payload});
let serial=0;const id=prefix=>prefix+String(++serial).padStart(4,'0')+'-0000-4000-8000-000000000001';
// Một phiên Codex: ageMs = lần ghi cuối cách đây bao lâu; items = dòng thêm vào (user/assistant/working).
function session(project,title,ageMs,items=[],prefix='aaaa'){
 const sid=id(prefix),file=path.join(codex,'sessions',sid+'.jsonl'),t=NOW-ageMs;
 const rows=[line(t-1000,'session_meta',{id:sid,cwd:project,timestamp:iso(t-1000)}),line(t-900,'event_msg',{type:'token_count',info:{total_token_usage:{input_tokens:1000,cached_input_tokens:0,output_tokens:100,total_tokens:1100},last_token_usage:{input_tokens:1000,cached_input_tokens:0,output_tokens:100,total_tokens:1100}}})];
 for(const [kind,text] of items){
  if(kind==='working')rows.push(line(t-500,'event_msg',{type:'task_started'}));
  else rows.push(line(t-400,'response_item',{type:'message',role:kind,content:[{type:kind==='user'?'input_text':'output_text',text}]}));
 }
 fs.writeFileSync(file,rows.join('\n')+'\n');fs.utimesSync(file,new Date(t),new Date(t));insert.run(sid,project,file,title);return sid;
}
const longUser='Hãy rà soát toàn bộ kho mã, đọc từng tệp cấu hình và báo cáo mọi điểm lệch so với nội quy. '+MARK+' đây là nội dung hội thoại dài, không được hiện lên bảng điều hành.';
const guardianItem='[92] assistant: Agent message from /root/verify_repos: GUARDIAN_ITEM_MUST_NOT_SHOW Message Type: FINAL_ANSWER';
const guardianHistory='The following is the Codex agent history added since your last approval assessment: '+MARK+' secret transcript line one\nline two';
const richAssistant='**Kết quả:** đã kiểm tra xong toàn bộ danh sách việc và cập nhật tiến độ cho từng gói công việc trong tuần này\n\n```json\n{"a":1}\n```';
// Dự án A: 5 phiên "Guardian review" (2 gần, 3 rảnh > 6 giờ), 1 phiên khác, 2 phiên không tiêu đề, 3 phiên cũ cùng tên "Old batch".
const guardian=[
 session(a,'Guardian review',MIN,[['working'],['user',guardianHistory]]),
 session(a,'guardian   REVIEW',30*MIN,[['user',guardianItem],['assistant','xong']]),
 session(a,'Guardian review ',8*H),session(a,'GUARDIAN review',10*H),session(a,'Guardian   review',20*H)];
const other=session(a,'Soát nội quy',MIN,[['working'],['user',longUser]]);
const untitled=[session(a,'',20*MIN,[['assistant',richAssistant]]),session(a,'',25*MIN,[['assistant','{"risk":"low","reason":"x"}']])];
const old=[session(a,'Old batch',7*H),session(a,'old  batch',9*H),session(a,'Old batch',12*H)];
const sameTitleOtherPlatform=session(a,'Claude duo',20*MIN);
const onlyOld=[session(b,'Chi cu',8*H),session(b,'chi cu',11*H)];
// Hai phiên Claude cùng tiêu đề "Claude duo" (gộp riêng, không lẫn với phiên Codex cùng tên).
const claudeDir=path.join(claude,'projects',a.replace(/[^a-zA-Z0-9]/g,'-').toLowerCase());fs.mkdirSync(claudeDir,{recursive:true});
const claudeIds=['ffff0001-0000-4000-8000-000000000001','ffff0002-0000-4000-8000-000000000002'];
for(const [i,cid] of claudeIds.entries()){const f=path.join(claudeDir,cid+'.jsonl');fs.writeFileSync(f,[{type:'custom-title',customTitle:'Claude duo'},{cwd:a,type:'assistant',timestamp:iso(NOW-(i+1)*20*MIN),message:{content:[{type:'text',text:'Claude xong'}]}}].map(x=>JSON.stringify(x)).join('\n')+'\n');fs.utimesSync(f,new Date(NOW-(i+1)*20*MIN),new Date(NOW-(i+1)*20*MIN));}
db.close();

const cfg=path.join(fixture,'config.json'),delay=ms=>new Promise(r=>setTimeout(r,ms));
let gateway,output='';
async function freePort(){const probe=net.createServer();await new Promise((r,j)=>probe.once('error',j).listen(0,'127.0.0.1',r));const p=probe.address().port;await new Promise(r=>probe.close(r));return p;}
(async()=>{try{
 const port=await freePort();
 fs.writeFileSync(cfg,JSON.stringify({port,host:'127.0.0.1',projects:[a],claudeDir:claude,codexDir:codex,dataDir:path.join(fixture,'demo-data'),rulesFile:path.join(fixture,'no-rules.md'),ownerName:'Test owner'}));fs.mkdirSync(path.join(fixture,'demo-data'),{recursive:true});
 const env={...process.env,USERPROFILE:home,VP_CONFIG_FILE:cfg,PORT:String(port)};
 gateway=fork(path.join(ROOT,'server.js'),[],{env,execArgv:[],windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});gateway.stdout.on('data',c=>output+=c);gateway.stderr.on('data',c=>output+=c);
 async function api(route,body){const r=await fetch('http://127.0.0.1:'+port+route,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});return{status:r.status,data:await r.json()};}
 for(let i=0;i<80;i++){try{if((await api('/workspace/status')).status===200)break;}catch{}await delay(100);}
 assert.equal((await api('/workspace/activate',{path:a})).status,200);
 // Chờ nhật ký được đọc xong (phiên đang làm hiện "active").
 let state;for(let i=0;i<60;i++){state=(await api('/state')).data;const g=state.agents.find(x=>x.name==='Guardian review');if(g&&g.status==='active'&&state.agents.some(x=>x.lastText==='Claude xong'))break;await delay(200);}
 const staff=state.agents.filter(x=>x.platform!=='human');

 // 1. Gộp: một thẻ Guardian review, count 5, trạng thái mạnh nhất, không archived.
 const cards=state.agents.filter(x=>x.name==='Guardian review');assert.equal(cards.length,1);const g=cards[0];
 assert.equal(g.count,5);assert.equal(g.members.length,5);assert.equal(g.status,'active');assert.equal(g.archived,false);assert.equal(g.platform,'codex');
 assert.deepEqual(Object.keys(g.members[0]).sort(),['host','lastActiveAt','session','sessionId','status']);
 assert.ok(g.members.every((m,i)=>m.session===m.sessionId.slice(0,13)&&(i===0||g.members[i-1].lastActiveAt>=m.lastActiveAt)));
 assert.deepEqual(g.members.map(m=>m.status),['active','idle','away','away','away']);assert.equal(g.lastActive,g.members[0].lastActiveAt);
 assert.equal(g.sessionId,guardian[0]);assert.ok('room' in g&&'where' in g&&'hist' in g&&'lastText' in g&&'hasJournal' in g&&'sub' in g&&'queuePos' in g);
 // 2. Phiên không tiêu đề không gộp; cùng tên khác nền tảng không gộp; hai phiên Claude cùng tiêu đề gộp.
 const un=staff.filter(x=>/^Codex /.test(x.name));assert.equal(un.length,2);assert.ok(un.every(x=>x.count===1&&x.members.length===1&&x.members[0].sessionId===x.sessionId));
 const duo=state.agents.filter(x=>x.name==='Claude duo');assert.equal(duo.length,2);assert.deepEqual(duo.map(x=>x.platform+':'+x.count).sort(),['claude:2','codex:1']);
 // 3. Phiên cũ: archived, không tính vào số đếm.
 const oldCard=state.agents.find(x=>x.name==='Old batch');assert.equal(oldCard.count,3);assert.equal(oldCard.archived,true);assert.ok(oldCard.members.every(m=>m.status==='away'));
 assert.deepEqual(state.staffCounts,{cards:7,sessions:14,active:2,waiting:0,idle:4,archived:1});
 assert.equal(staff.filter(x=>!x.archived&&x.status==='active').length,state.staffCounts.active);
 // 4. Dòng trạng thái: không lộ transcript, tối đa 80 ký tự, một dòng.
 const ceoRow=state.agents.find(x=>x.platform==='human');assert.ok(['Có mặt','Vắng'].includes(ceoRow.lastText),ceoRow.lastText);
 const body=JSON.stringify({...state,events:undefined});assert.ok(!body.includes(MARK),'transcript marker reached state API');assert.ok(!body.includes('Codex agent history'));
 const all=JSON.stringify(state);assert.ok(!all.includes('GUARDIAN_ITEM_MUST_NOT_SHOW'),'automated Guardian items must not reach events/ticker as owner messages');
 for(const x of state.agents){assert.ok(x.lastText.length<=80,x.name);assert.ok(!/[\r\n]/.test(x.lastText));assert.ok(!/[*`]/.test(x.lastText));}
 assert.equal(state.agents.find(x=>x.sessionId===other).lastText,'Đang xử lý yêu cầu');
 const rich=state.agents.find(x=>x.sessionId===untitled[0]);assert.ok(rich.lastText.startsWith('Kết quả: đã kiểm tra'));assert.ok(rich.lastText.endsWith('…'));assert.ok(!rich.lastText.includes('{'));
 assert.ok(!state.agents.find(x=>x.sessionId===untitled[1]).lastText.startsWith('{'));
 assert.ok(!state.events.some(e=>/Codex agent history/.test(e.body+e.title)),'automatic guardian prompt must not become an owner message');
 // 5. Token và tin nhắn của nhóm cộng dồn; chip chỉ còn một thẻ.
 let perf;for(let i=0;i<60;i++){perf=(await api('/perf')).data;const r=perf.rows.find(x=>x.key===g.key),o=perf.rows.find(x=>x.name==='Old batch');if(r&&o&&r.t7.t===5500&&o.t7.t===3300)break;await delay(200);}
 const gp=perf.rows.filter(x=>x.name==='Guardian review');assert.equal(gp.length,1);assert.equal(gp[0].key,g.key);assert.equal(gp[0].count,5);assert.equal(gp[0].t7.t,5500);assert.equal(gp[0].archived,false);
 const op=perf.rows.find(x=>x.name==='Old batch');assert.equal(op.t7.t,3300);assert.equal(op.archived,true);assert.equal(perf.rows.length,7);
 const newest=g.members[0].sessionId,oldest=g.members[4].sessionId;
 for(const sid of [newest,oldest,guardian[2]])assert.equal((await api('/chat/send',{to:'x-'+sid,text:'Tin tới '+sid.slice(0,8)})).status,200);
 const outbox=(await api('/chat/status')).data.outbox;assert.equal(outbox.length,3);assert.ok(outbox.every(m=>m.to===g.key),'outbox chips must use the grouped key');
 state=(await api('/state')).data;const keys=new Set(state.agents.map(x=>x.key));
 assert.equal(state.events.filter(e=>e.to===g.key).length,3);assert.ok(state.events.every(e=>keys.has(e.from)&&keys.has(e.to)),'events must reference merged cards');
 const tq=(await api('/tongquan')).data;assert.equal(tq.bots.filter(x=>x.name==='Guardian review').length,1);assert.ok(!tq.bots.some(x=>x.name==='Old batch'),'archived card hidden from overview');
 const gb=tq.bots.find(x=>x.name==='Guardian review');assert.equal(gb.count,5);assert.equal(gb.key,g.key);
 // 6. Dự án chỉ có phiên cũ: mọi thẻ archived, số đếm bằng 0.
 assert.equal((await api('/workspace/activate',{path:b})).status,200);
 for(let i=0;i<40;i++){state=(await api('/state')).data;if(state.agents.some(x=>x.name==='Chi cu'))break;await delay(200);}
 const cc=state.agents.find(x=>x.name==='Chi cu');assert.equal(cc.count,2);assert.equal(cc.archived,true);assert.deepEqual(state.staffCounts,{cards:1,sessions:2,active:0,waiting:0,idle:0,archived:1});
 console.log('PASS: same-title sessions merge per platform into one card (count/members/archived), strongest status, untitled/default titles stay separate, 6-hour archive excluded from counts, tokens/messages/overview use merged cards, owner status never shows transcript, agent status <= 80 chars.');
}finally{
 if(gateway){const child=gateway;gateway=null;await new Promise(resolve=>{child.once('exit',resolve);child.kill();});}
 try{fs.rmSync(fixture,{recursive:true,force:true});}catch{}
}})().catch(e=>{console.error(e);console.error(output.slice(-2000));process.exitCode=1;});
