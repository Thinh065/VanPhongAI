'use strict';
// Fixture-only proof for model profiles: a fake OpenAI-compatible router on loopback, no real model, no real project.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {spawn}=require('node:child_process');
const {AgentRunner,buildInvocation}=require('../lib/agent-runner');const {profilesFrom,publicProfiles,unwrapJson}=require('../lib/model-providers');
const ROOT=path.resolve(__dirname,'..'),scratch=fs.mkdtempSync(path.join(ROOT,'work/model-router-proof-')),store=path.join(scratch,'store');
const project={id:'e'.repeat(24),mode:'project',name:'Fixture',path:path.join(scratch,'project')};fs.mkdirSync(project.path,{recursive:true});
const main=path.join(project.path,'main.js'),base='const value = 1;\n';fs.writeFileSync(main,base);fs.writeFileSync(path.join(project.path,'other.txt'),'UNSELECTED_CONTENT_MUST_NOT_SEND');
const keyFile=path.join(scratch,'router.key'),KEY='test-key-ROUTER_KEY_MARKER';fs.writeFileSync(keyFile,KEY+'\n');
let behavior='text',hits=0,last=null,hanging=null;
const reply=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
const server=http.createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{res.on('error',()=>{});
 if(req.method==='GET')return reply(res,req.headers.authorization==='Bearer '+KEY?200:401,req.headers.authorization==='Bearer '+KEY?{data:[{id:'cx/a'},{id:'cx/b'}]}:{error:{message:'Missing API key'}});
 hits++;last={url:req.url,headers:req.headers,body:JSON.parse(body)};
 const ok=text=>reply(res,200,{model:'claude-x-served',choices:[{message:{role:'assistant',content:text},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5}});
 if(behavior==='text')return ok('Kết luận có căn cứ [main.js:L1-L1].');
 if(behavior==='parts')return reply(res,200,{choices:[{message:{content:[{type:'text',text:'Phần một [main.js:L1]'},{type:'text',text:' phần hai.'}]}}]});
 if(behavior==='fenced')return ok('```json\n'+JSON.stringify({summary:'Đổi giá trị.',changes:[{path:'main.js',oldText:'const value = 1;',newText:'const value = 2;'}]})+'\n```');
 if(behavior==='bad')return ok('Tôi nghĩ nên sửa như sau: const value = 2;');
 if(behavior==='error401')return reply(res,401,{error:{message:'invalid token ROUTER_BODY_ECHO_MARKER',type:'auth',details:'BODY_SECRET_MARKER'}});
 if(behavior==='hang'){hanging=res;return;}
 if(behavior==='huge'){res.writeHead(200,{'Content-Type':'application/json'});const chunk=Buffer.alloc(65536,'a');let sent=0;const push=()=>{while(sent<2_200_000){sent+=chunk.length;if(!res.write(chunk)){res.once('drain',push);return;}}res.end();};return push();}
 reply(res,500,{});});});
const unlisten=(s)=>new Promise(r=>s.close(r));
let serial=0;const request=(profile,mode,files)=>{const input={projectId:project.id,requestId:'12345678-1234-4234-8234-'+String(++serial).padStart(12,'0'),mode,question:'Kiểm tra giá trị mặc định',profile};if(files){input.previewId=runner.fileInputs.preview(project,files,'g').id;input.confirmFiles=true;}return input;};
let runner;
async function settle(){for(let i=0;i<400&&runner.current;i++)await new Promise(r=>setTimeout(r,20));assert.equal(runner.current,null,'task still running');}
async function run(profile,mode,files){const input=request(profile,mode,files);let task=runner.start(project,input,{generation:'g'});await settle();return runner.tasks(project).find(t=>t.id===task.id);}
(async()=>{let closedPort;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port,baseUrl='http://127.0.0.1:'+port;
 const probe=http.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));closedPort=probe.address().port;await unlisten(probe);
 // Profile validation: loopback only, absolute key/home paths, unique ids.
 for(const bad of [{id:'x',provider:'http-router',model:'m',baseUrl:'http://example.com'},{id:'x',provider:'http-router',model:'m',baseUrl:'https://127.0.0.1:1'},{id:'x',provider:'http-router',model:'m',baseUrl:'http://127.0.0.1:1/?k=v'},{id:'codex-sol-high',provider:'codex-cli',model:'m'},{id:'x',provider:'ftp',model:'m'},{id:'x',provider:'http-router',model:'m',baseUrl,apiKeyFile:'relative.key'},{id:'x',provider:'codex-cli',model:'m',home:'relative'},{id:'Bad Id',provider:'codex-cli',model:'m'}])assert.throws(()=>profilesFrom([bad]),JSON.stringify(bad));
 assert.throws(()=>profilesFrom([{id:'a',provider:'codex-cli',model:'m'},{id:'a',provider:'codex-cli',model:'m'}]));
 assert.equal(unwrapJson('```json\n{"a":1}\n```'),'{"a":1}');assert.equal(unwrapJson('{"a":1}'),'{"a":1}');assert.equal(unwrapJson('x ```json\n{}\n```'),'x ```json\n{}\n```');
 const home2=path.join(scratch,'codex-home-2');
 const profiles=[{id:'router-claude',label:'Claude qua router',provider:'http-router',model:'claude-x',baseUrl:baseUrl+'/',apiKeyFile:keyFile},{id:'router-nokey',provider:'http-router',model:'gemini-free',baseUrl},{id:'router-missing-key',provider:'http-router',model:'m',baseUrl,apiKeyFile:path.join(scratch,'missing.key')},{id:'router-down',provider:'http-router',model:'m',baseUrl:'http://127.0.0.1:'+closedPort},{id:'codex-second',provider:'codex-cli',model:'gpt-6.1-sol',effort:'medium',home:home2}];
 const pub=publicProfiles(profilesFrom(profiles));assert.equal(pub[0].id,'codex-sol-high');assert.equal(pub.length,6);assert.ok(!JSON.stringify(pub).includes('router.key'));assert.ok(!JSON.stringify(pub).includes('codex-home-2'));assert.ok(!JSON.stringify(pub).includes('baseUrl'));
 runner=new AgentRunner(store,{profiles,timeoutMs:1500,binary:()=>{throw Object.assign(Error('Chưa tìm thấy Codex CLI đã cài trên máy.'),{status:503});}});
 const status=runner.status(project);assert.equal(status.available,false);assert.equal(status.profiles.length,7);assert.equal(status.profiles[0].id,'auto');// 'auto' (Tự chọn) luôn đứng đầu, thêm trước 6 hồ sơ thật
 assert.throws(()=>runner.start(project,request('codex-sol-high','structure-only'),{generation:'g'}),/Codex CLI/);assert.throws(()=>runner.start(project,request('nope','structure-only'),{generation:'g'}),/Hồ sơ/);assert.equal(runner.current,null);
 // Health probe: GET /v1/models only, key from file, no model call; codex profile reports CLI availability.
 assert.deepEqual(await runner.health('router-claude'),{profile:'router-claude',provider:'http-router',ok:true,status:200,models:2});
 assert.equal((await runner.health('router-nokey')).ok,false);assert.match((await runner.health('router-nokey')).detail,/API key/);
 assert.match((await runner.health('router-down')).detail,/Router đã chạy chưa/);assert.match((await runner.health('router-missing-key')).detail,/file khóa/);
 assert.equal((await runner.health('codex-sol-high')).ok,false);assert.equal((await runner.health('codex-sol-high')).provider,'codex-cli');assert.ok((await runner.health()).autoChoice,'health() mặc định là Tự chọn');await assert.rejects(runner.health('nope'),/Hồ sơ/);assert.equal(hits,0,'health never calls chat completions');
 // Selected files through the router: only chosen content, bearer key from file, nothing secret persisted.
 behavior='text';let task=await run('router-claude','selected-files',['main.js']);
 assert.equal(task.status,'completed',task.error);assert.equal(task.provider,'http-router');assert.equal(task.profile,'router-claude');assert.equal(task.model,'claude-x');assert.equal(task.routerModel,'claude-x-served');assert.equal(task.effort,null);
 assert.equal(last.url,'/v1/chat/completions');assert.equal(last.headers.authorization,'Bearer '+KEY);assert.equal(last.body.model,'claude-x');assert.equal(last.body.stream,false);assert.ok(last.body.messages[0].content.includes('const value = 1;'));assert.ok(!last.body.messages[0].content.includes('UNSELECTED_CONTENT_MUST_NOT_SEND'));
 assert.equal(task.citations.length,1);assert.deepEqual(task.usage,{input_tokens:10,output_tokens:5});
 const persisted=fs.readFileSync(path.join(store,project.id,'runs',task.id+'.json'),'utf8');assert.ok(!persisted.includes('ROUTER_KEY_MARKER'));assert.ok(!persisted.includes('router.key'));assert.ok(!JSON.stringify(runner.status(project)).includes('ROUTER_KEY_MARKER'));
 // Idempotent on the same request; a different profile with the same id is refused.
 const same=request('router-claude','structure-only');const first=runner.start(project,same,{generation:'g'});assert.equal(runner.start(project,same,{generation:'g'}).id,first.id);await settle();assert.throws(()=>runner.start(project,{...same,profile:'router-nokey'},{generation:'g'}),/đã được dùng/);
 behavior='parts';task=await run('router-nokey','selected-files',['main.js']);assert.equal(task.status,'completed',task.error);assert.equal(last.headers.authorization,undefined);assert.ok(task.result.includes('phần hai'));
 // Proposals: one outer fence is unwrapped; prose is refused; the project is never written.
 behavior='fenced';task=await run('router-claude','propose-changes',['main.js']);assert.equal(task.status,'completed',task.error);assert.ok(task.proposal.files[0].diff.includes('+const value = 2;'));assert.equal(task.proposal.review.decision,'pending');assert.equal(fs.readFileSync(main,'utf8'),base);
 behavior='bad';task=await run('router-claude','propose-changes',['main.js']);assert.equal(task.status,'failed');assert.equal(task.proposal,undefined);assert.match(task.error,/JSON/);
 // Router errors: status surfaced, body never stored; missing key file stops before any request; router down reported.
 behavior='error401';task=await run('router-claude','structure-only');assert.equal(task.status,'failed');assert.match(task.error,/HTTP 401/);assert.ok(!JSON.stringify(task).includes('BODY_SECRET_MARKER'));assert.ok(!JSON.stringify(task).includes('ROUTER_BODY_ECHO_MARKER'),'router error message must not be echoed');assert.match(task.error,/API key/);
 const before=hits;task=await run('router-missing-key','structure-only');assert.equal(task.status,'failed');assert.match(task.error,/file khóa/);assert.equal(hits,before);
 task=await run('router-down','structure-only');assert.equal(task.status,'failed');assert.match(task.error,/Router đã chạy chưa/);
 // Cancellation, project switch and timeout abort the HTTP call; oversized output is cut off.
 behavior='hang';let pending=runner.start(project,request('router-claude','structure-only'),{generation:'g'});for(let i=0;i<100&&!hanging;i++)await new Promise(r=>setTimeout(r,10));assert.ok(hanging);
 await runner.stop('user');task=runner.tasks(project).find(t=>t.id===pending.id);assert.equal(task.status,'cancelled');assert.match(task.error,/theo yêu cầu/);hanging=null;
 pending=runner.start(project,request('router-claude','structure-only'),{generation:'g'});for(let i=0;i<100&&!hanging;i++)await new Promise(r=>setTimeout(r,10));await runner.stop('project-switch');task=runner.tasks(project).find(t=>t.id===pending.id);assert.equal(task.status,'cancelled');assert.match(task.error,/rời dự án/);hanging=null;
 pending=runner.start(project,request('router-claude','structure-only'),{generation:'g'});await settle();task=runner.tasks(project).find(t=>t.id===pending.id);assert.equal(task.status,'timed_out');hanging=null;
 behavior='huge';task=await run('router-claude','structure-only');assert.equal(task.status,'cancelled');assert.match(task.error,/vượt giới hạn/);
 // Codex profiles: model/effort/home reach the CLI invocation; a second CODEX_HOME means a second ChatGPT login.
 const inv=buildInvocation('C:/ctx',{PATH:'p',CODEX_HOME:'ignored',OPENAI_API_KEY:'leak'},'gpt-6.1-sol','medium','C:/home-two');assert.equal(inv.env.CODEX_HOME,'C:/home-two');assert.equal(inv.env.OPENAI_API_KEY,undefined);assert.ok(inv.args.includes('model_reasoning_effort="medium"'));
 assert.equal(buildInvocation('C:/ctx',{PATH:'p',CODEX_HOME:'ignored'}).env.CODEX_HOME,undefined,'default profile keeps the user default home');
 let launched=null;const runner2=new AgentRunner(path.join(scratch,'store2'),{profiles,binary:()=>process.execPath,launch:(_b,args,options)=>{launched={args,options};return spawn(process.execPath,['-e',"process.stdin.resume();process.stdin.on('end',()=>{const emit=e=>console.log(JSON.stringify(e));emit({type:'turn.started'});emit({type:'item.completed',item:{type:'agentMessage',text:'ok'}});emit({type:'turn.completed'});});"],options);}});
 const second=runner2.start(project,{projectId:project.id,requestId:'12345678-1234-4234-8234-999999999999',mode:'structure-only',question:'Kiểm tra',profile:'codex-second'},{generation:'g'});
 for(let i=0;i<300&&runner2.current;i++)await new Promise(r=>setTimeout(r,20));const done=runner2.tasks(project).find(t=>t.id===second.id);assert.equal(done.status,'completed',done.error);assert.equal(done.profile,'codex-second');assert.equal(done.effort,'medium');assert.equal(launched.options.env.CODEX_HOME,home2);assert.ok(launched.args.includes('model_reasoning_effort="medium"'));
 console.log('PASS: loopback-only router profiles; key file read per request and never persisted or shown; only selected content sent; fenced JSON proposal accepted, prose refused; HTTP error status without body; missing key/router down reported; cancel, switch, timeout and output limit abort the call; codex profiles pass model/effort/CODEX_HOME. Fake router only, no model called.');
}finally{if(hanging)try{hanging.end();}catch{}try{await runner?.stop();}catch{}await unlisten(server);}})().catch(e=>{console.error(e);process.exitCode=1;});
