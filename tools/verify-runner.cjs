'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawn, fork } = require('node:child_process');
const { AgentRunner, buildInvocation, snapshot } = require('../lib/agent-runner');
const { state: mailboxState } = require('../lib/hopthu');
const ROOT = path.resolve(__dirname, '..'), scratch = fs.mkdtempSync(path.join(ROOT, 'work', 'runner-proof-'));
const project = { id: 'a'.repeat(24), name: 'Project A', path: path.join(scratch, 'project-a'), mode: 'project' };
const other = { id: 'b'.repeat(24), name: 'Project B', path: path.join(scratch, 'project-b'), mode: 'project' };
for (const p of [project.path, other.path]) fs.mkdirSync(p, { recursive: true });
fs.mkdirSync(path.join(project.path, 'Backend')); fs.writeFileSync(path.join(project.path, 'README.md'), 'content must not be sent');fs.writeFileSync(path.join(project.path, '.env'), 'DUMMY_SECRET');fs.writeFileSync(path.join(project.path, 'private.key'), 'DUMMY_SECRET');
const fake = path.join(scratch, 'fake.cjs');
fs.writeFileSync(fake, `let p='';process.stdin.on('data',c=>p+=c);process.stdin.on('end',()=>{if(p.includes('DUMMY_SECRET')||p.includes('content must not be sent'))process.exit(8);const emit=e=>process.stdout.write(JSON.stringify(e)+'\\n');emit({type:'thread.started',thread_id:'test'});emit({type:'turn.started'});emit({type:'item.started',item:{type:'userMessage',content:[]}});emit({type:'item.completed',item:{type:'error',message:'Under-development features enabled: test warning'}});emit({type:'item.completed',item:{type:'todo_list',items:[]}});if(p.includes('LONG_RUN')){setInterval(()=>{},1000);return;}if(p.includes('FAIL_RUN')){emit({type:'turn.failed',error:{message:'Expected fake failure'}});process.exitCode=1;return;}if(p.includes('TOOL_RUN')){emit({type:'item.started',item:{type:'command_execution'}});setInterval(()=>{},1000);return;}emit({type:'item.completed',item:{type:'agentMessage',text:'Kết quả tiếng Việt: thư mục Backend và README.md.'}});emit({type:'turn.completed',usage:{input_tokens:10,output_tokens:15}});if(p.includes('POST_COMPLETE_EXIT'))process.exitCode=1;});`);
let launched = 0;
const launch = (_binary, args, options) => { launched++; assert.equal(options.shell, false);assert.ok(args.includes('read-only'));assert.ok(args.includes('--ignore-user-config'));assert.ok(args.includes('shell_tool'));assert.ok(args.includes('hooks'));assert.ok(args.includes('gpt-6.1-sol'));assert.ok(args.includes('model_reasoning_effort="high"'));assert.ok(options.cwd.startsWith(scratch));return fork(path.join(ROOT,'lib/runner-process.cjs'),[process.execPath,fake],{...options,execArgv:[],stdio:['pipe','pipe','pipe','ipc']}); };
const runner = new AgentRunner(path.join(scratch,'workspaces'),{binary:()=>process.execPath,launch,timeoutMs:30000});
let serial=0;const input=q=>({projectId:project.id,requestId:'12345678-1234-4234-8234-'+String(++serial).padStart(12,'0'),question:q});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function settle(instance=runner){for(let i=0;i<100;i++){if(!instance.current)return;await wait(20);}throw Error('Task did not stop');}
(async()=>{try{
 assert.equal(runner.status(null).activeTask,null);assert.deepEqual(runner.status(null).tasks,[]);
 const manifest=snapshot(project.path);assert.deepEqual(manifest.entries.map(e=>e.name).sort(),['Backend','README.md']);assert.ok(!JSON.stringify(manifest).includes('DUMMY_SECRET'));
 const invocation=buildInvocation(scratch,{PATH:'safe',OPENAI_API_KEY:'must-not-inherit',TOKEN:'must-not-inherit'});assert.deepEqual(invocation.env,{PATH:'safe'});
 assert.throws(()=>runner.start(null,input('test request')),/Chọn/);assert.throws(()=>runner.start({...project,mode:'demo'},input('test request')),/Chọn/);assert.throws(()=>runner.start(project,{...input('test request'),projectId:other.id}),/thay đổi/);
 const first=input('Summarize structure');const task=runner.start(project,first);assert.equal(runner.start(project,first).id,task.id);assert.equal(launched,1);assert.throws(()=>runner.start(other,{...input('other request'),projectId:other.id}),/Đang có/);await settle();
 const complete=runner.tasks(project)[0];assert.equal(complete.status,'completed');assert.equal(complete.nativeExitCode,0);assert.ok(complete.diagnostics.some(x=>x.includes('test warning')));assert.ok(complete.result.includes('tiếng Việt'));assert.equal(runner.tasks(other).length,0);assert.equal(runner.start(project,first).id,task.id);assert.equal(launched,1);
 const mail=mailboxState(path.join(scratch,'workspaces',project.id,'data/hop-thu')).get(task.id);assert.equal(mail.da_toi,true);assert.ok(mail.xong.ghi_chu.includes('Kết quả'));
 runner.start(project,input('POST_COMPLETE_EXIT please'));await settle();assert.equal(runner.tasks(project)[0].status,'completed_with_warnings');assert.equal(runner.tasks(project)[0].nativeExitCode,1);
 runner.start(project,input('FAIL_RUN please'));await settle();assert.equal(runner.tasks(project)[0].status,'failed');
 runner.start(project,input('LONG_RUN please'));await wait(80);await runner.stop('project-switch');assert.equal(runner.tasks(project)[0].status,'cancelled');
 runner.start(project,input('TOOL_RUN please'));await settle();assert.equal(runner.tasks(project)[0].status,'cancelled');
 const timeoutRunner=new AgentRunner(path.join(scratch,'timeout'),{binary:()=>process.execPath,launch,timeoutMs:100});timeoutRunner.start(project,input('LONG_RUN please'));await settle(timeoutRunner);assert.equal(timeoutRunner.tasks(project)[0].status,'timed_out');
 const abandoned={...complete,id:'run-12345678-1234-4234-8234-000000000099',requestId:'12345678-1234-4234-8234-000000000099',status:'running'};runner.persist(abandoned);const restored=new AgentRunner(path.join(scratch,'workspaces'),{binary:()=>process.execPath,launch});assert.equal(restored.tasks(project).find(t=>t.id===abandoned.id).status,'interrupted');
 // Abrupt parent disconnect must also stop the native process owned by runner-process.
 const pidFile=path.join(scratch,'native.pid'),native=path.join(scratch,'long-native.cjs');fs.writeFileSync(native,`require('fs').writeFileSync(process.argv[2],String(process.pid));setInterval(()=>{},1000);`);
 const host=fork(path.join(ROOT,'lib/runner-process.cjs'),[process.execPath,native,pidFile],{cwd:scratch,stdio:['pipe','ignore','ignore','ipc'],windowsHide:true,execArgv:[]});host.stdin.end();for(let i=0;i<80&&!fs.existsSync(pidFile);i++)await wait(25);assert.ok(fs.existsSync(pidFile));const nativePid=Number(fs.readFileSync(pidFile,'utf8'));const exited=new Promise(r=>host.once('exit',r));host.disconnect();await exited;let alive=true;try{process.kill(nativePid,0);}catch{alive=false;}assert.equal(alive,false);
 console.log('PASS: metadata-only input; clean environment; fixed read-only CLI flags; idempotency; single run; project isolation; completed mailbox/result; failures; switch/user timeout cancellation; blocked tools; interrupted recovery; child exits when office disconnects.');
 }finally{await runner.stop('user');}
})().catch(e=>{console.error(e);process.exitCode=1;});