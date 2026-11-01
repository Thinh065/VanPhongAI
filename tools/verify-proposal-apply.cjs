'use strict';
// Fixture-only proof for applying an approved proposal with backup/rollback. Fake agent, no model, no real project.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const {AgentRunner}=require('../lib/agent-runner');const {unified}=require('../lib/change-proposals');const {applyUnified,applyProposal,rollbackProposal}=require('../lib/proposal-apply');
const ROOT=path.resolve(__dirname,'..'),scratch=fs.mkdtempSync(path.join(ROOT,'work/proposal-apply-proof-')),store=path.join(scratch,'store');
const project={id:'c'.repeat(24),mode:'project',name:'Fixture',path:path.join(scratch,'project')},other={id:'d'.repeat(24),mode:'project',name:'Other',path:path.join(scratch,'other')};
fs.mkdirSync(project.path,{recursive:true});fs.mkdirSync(other.path,{recursive:true});
const main=path.join(project.path,'main.js'),notes=path.join(project.path,'notes.md');
const mainBytes=Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from('const value = 1;\r\nconsole.log(value);\r\n')]),notesBytes=Buffer.from('# Notes\nold line\n');
const reset=()=>{for(const f of [main,notes])try{fs.chmodSync(f,0o666);}catch{}fs.writeFileSync(main,mainBytes);fs.writeFileSync(notes,notesBytes);};reset();
let response;
const runner=new AgentRunner(store,{binary:()=>process.execPath,launch:(_b,_a,options)=>spawn(process.execPath,['-e',`process.stdin.resume();process.stdin.on('end',()=>{const emit=e=>console.log(JSON.stringify(e));emit({type:'turn.started'});emit({type:'item.completed',item:{type:'agentMessage',text:${JSON.stringify(JSON.stringify(response))}}});emit({type:'turn.completed'});});`],options)});
let serial=0;
async function approved(files,changes){
 response={summary:'Fixture change',changes};
 const preview=runner.fileInputs.preview(project,files,'g');
 let task=runner.start(project,{projectId:project.id,requestId:'12345678-1234-4234-8234-'+String(++serial).padStart(12,'0'),mode:'propose-changes',question:'Fixture change',previewId:preview.id,confirmFiles:true},{generation:'g'});
 for(let i=0;i<150&&runner.current;i++)await new Promise(r=>setTimeout(r,20));
 task=runner.tasks(project).find(t=>t.id===task.id);assert.equal(task.status,'completed',task.error);
 return runner.review(project,{projectId:project.id,generation:'g',taskId:task.id,proposalHash:task.proposal.hash,decision:'approve',confirmReview:true},{generation:'g'});
}
const req=(task,extra={})=>({projectId:project.id,generation:'g',taskId:task.id,proposalHash:task.proposal.hash,confirmApply:true,...extra});
const undo=(task,extra={})=>({projectId:project.id,generation:'g',taskId:task.id,proposalHash:task.proposal.hash,confirmRollback:true,...extra});
const apply=(task,extra)=>runner.changeFiles('apply',project,req(task,extra),{generation:'g'});
const rollback=(task,extra)=>runner.changeFiles('rollback',project,undo(task,extra),{generation:'g'});
const bytes=f=>fs.readFileSync(f);
const strayTemps=()=>fs.readdirSync(project.path).filter(n=>n.startsWith('.vp-'));
(async()=>{try{
 const long='a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n';
 for(const [before,after] of [['hello\n','world\n'],['hello','hello\n'],['hello\n','hello'],['','new\n'],['old\n',''],['a\nb\n','a\nb\nc'],[long,long.replace('e\n','E\n')],[long,'start\n'+long],[long.replace(/\n$/,''),long.replace('i\nj','I\nj').replace(/\n$/,'')]])
  assert.equal(applyUnified(before,unified('x',before,after).diff),after,JSON.stringify([before,after]));
 assert.throws(()=>applyUnified('other\n',unified('x','hello\n','world\n').diff),/không khớp/);

 const mainChange={path:'main.js',oldText:'const value = 1;',newText:'const value = 2;'};
 response={summary:'Pending',changes:[mainChange]};
 let task=await approved(['main.js'],[mainChange]);
 assert.throws(()=>apply(task,{confirmApply:false}),/xác nhận/);assert.throws(()=>apply(task,{generation:'old'}),/thay đổi/);
 assert.throws(()=>runner.changeFiles('apply',other,{...req(task),projectId:other.id},{generation:'g'}),/không tìm thấy|Không tìm thấy/i);
 assert.throws(()=>apply(task,{extra:true}),/không hợp lệ/);assert.throws(()=>rollback(task),/chưa được áp dụng/);
 assert.deepEqual(bytes(main),mainBytes);

 task=apply(task);assert.equal(task.proposal.apply.status,'applied');
 const written=bytes(main);assert.deepEqual(written.subarray(0,3),Buffer.from([0xef,0xbb,0xbf]),'BOM kept');assert.equal(written.subarray(3).toString(),'const value = 2;\r\nconsole.log(value);\r\n','CRLF kept');
 const backup=path.join(store,project.id,'backups',task.id,task.proposal.apply.id,'0.orig');assert.deepEqual(bytes(backup),mainBytes);
 assert.equal(apply(task).proposal.apply.status,'applied','apply is idempotent');assert.deepEqual(bytes(main),written);
 assert.equal(runner.tasks(project).find(t=>t.id===task.id).proposal.apply.status,'applied','state persisted');
 task=rollback(task);assert.equal(task.proposal.apply.status,'rolled_back');assert.deepEqual(bytes(main),mainBytes,'rollback is byte exact');assert.equal(rollback(task).proposal.apply.status,'rolled_back');

 task=apply(task);assert.equal(task.proposal.apply.status,'applied','re-apply after rollback');
 fs.appendFileSync(main,'// edited later\r\n');const edited=bytes(main);
 assert.throws(()=>rollback(task),/đã bị sửa/);assert.deepEqual(bytes(main),edited,'rollback never overwrites later edits');
 reset();

 const pending=runner.tasks(project).find(t=>t.proposal?.review?.decision==='approved'&&t.id!==task.id);assert.equal(pending,undefined);
 response={summary:'x',changes:[mainChange]};const preview=runner.fileInputs.preview(project,['main.js'],'g');
 let unreviewed=runner.start(project,{projectId:project.id,requestId:'12345678-1234-4234-8234-'+String(++serial).padStart(12,'0'),mode:'propose-changes',question:'Fixture change',previewId:preview.id,confirmFiles:true},{generation:'g'});
 for(let i=0;i<150&&runner.current;i++)await new Promise(r=>setTimeout(r,20));unreviewed=runner.tasks(project).find(t=>t.id===unreviewed.id);
 assert.throws(()=>apply(unreviewed),/đã được duyệt/);assert.deepEqual(bytes(main),mainBytes);

 task=await approved(['main.js'],[mainChange]);fs.writeFileSync(main,Buffer.from('const value = 1;\nconsole.log(value);\n// newer\n'));
 assert.throws(()=>apply(task),/đã khác bản đã duyệt/);assert.equal(fs.readFileSync(main,'utf8'),'const value = 1;\nconsole.log(value);\n// newer\n');reset();

 fs.writeFileSync(notes,'# Notes\r\nold line\n');task=await approved(['notes.md'],[{path:'notes.md',oldText:'old line',newText:'new line'}]);
 assert.throws(()=>apply(task),/lẫn lộn/);assert.equal(fs.readFileSync(notes,'utf8'),'# Notes\r\nold line\n');reset();

 // A file the apply never wrote, edited by the user mid-apply, must not block restoring the files that were written.
 {let t=await approved(['main.js','notes.md'],[mainChange,{path:'notes.md',oldText:'old line',newText:'new line'}]);let calls=0;const userEdit='# Notes\nold line\nedited by user\n';
  const persist=x=>{runner.persist(x);if(++calls===1)fs.writeFileSync(notes,userEdit);};
  assert.throws(()=>applyProposal(store,project,t,persist),/khôi phục bản gốc/);assert.equal(t.proposal.apply.status,'failed');
  assert.deepEqual(bytes(main),mainBytes,'written file restored');assert.equal(fs.readFileSync(notes,'utf8'),userEdit,'user edit kept');
  assert.deepEqual(t.proposal.apply.files.map(f=>f.written),[true,false]);assert.throws(()=>rollbackProposal(store,project,t,x=>runner.persist(x)),/chưa được áp dụng/);reset();}
 task=await approved(['main.js','notes.md'],[mainChange,{path:'notes.md',oldText:'old line',newText:'new line'}]);
 fs.chmodSync(notes,0o444);
 assert.throws(()=>apply(task),/khôi phục bản gốc/);
 task=runner.tasks(project).find(t=>t.id===task.id);assert.equal(task.proposal.apply.status,'failed');
 assert.deepEqual(bytes(main),mainBytes,'first file restored after second write failed');assert.deepEqual(bytes(notes),notesBytes);
 fs.chmodSync(notes,0o666);task=apply(task);assert.equal(task.proposal.apply.status,'applied','retry after failed apply');
 assert.equal(fs.readFileSync(notes,'utf8'),'# Notes\nnew line\n');task=rollback(task);assert.deepEqual(bytes(main),mainBytes);assert.deepEqual(bytes(notes),notesBytes);

 assert.deepEqual(strayTemps(),[],'no temporary files left in project');
 console.log('PASS: approved-only apply with confirm/project/generation guards; base hash recheck; BOM/CRLF preserved; mixed EOL refused; byte-exact backup and idempotent rollback; rollback refuses later edits; partial failure restores written files; no temp files left. Fixture and fake agent only.');
}finally{await runner.stop();try{fs.chmodSync(notes,0o666);}catch{}}})().catch(e=>{console.error(e);process.exitCode=1;});
