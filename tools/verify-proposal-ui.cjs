'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ROOT=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(ROOT,'public/agent.html'),'utf8');
function el(){return{textContent:'',value:'',hidden:false,disabled:false,checked:false,children:[],attributes:{},append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},setAttribute(k,v){this.attributes[k]=v},addEventListener(){}};}
const nodes=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],el()])),modes=['structure-only','selected-files','propose-changes'].map(value=>({...el(),value,checked:value==='structure-only'})),requests=[];
const project={id:'a'.repeat(24),mode:'project',name:'Fixture',path:'Fixture'};let task={id:'run-12345678-1234-4234-8234-123456789001',projectId:project.id,question:'Propose change',status:'completed',mode:'propose-changes',model:'gpt-6.1-sol',effort:'high',createdAt:'2026-10-31T00:00:00Z',result:'Summary',sources:[],proposal:{hash:'proposal-hash',summary:'Summary',files:[{path:'main.js',added:1,removed:1,diff:'-before\n+after\n'}],review:{decision:'pending'}}};
const document={getElementById(id){assert.ok(nodes.has(id),'Missing UI element '+id);return nodes.get(id)},createElement:el,querySelector(selector){if(selector==='.result-panel')return el();return modes.find(m=>m.checked)},querySelectorAll(){return modes}};
const context=vm.createContext({document,Intl,Date,location:{reload(){}},setInterval(){},crypto:{randomUUID(){return 'request'}},fetch:async(route,options={})=>{
 const body=options.body?JSON.parse(options.body):undefined;requests.push({route,body});let data;
 if(route==='/workspace/status')data={active:project,generation:'g'};
 else if(route==='/runner/status')data={tasks:[task],available:true,busy:false};
 else if(route.startsWith('/runner/files'))data={directory:'',parent:null,entries:[],omitted:0};
 else if(route==='/runner/review'){task={...task,proposal:{...task.proposal,review:{decision:body.decision==='approve'?'approved':'rejected',note:body.note}}};data={task};}
 else if(route==='/runner/apply'||route==='/runner/rollback'){task={...task,proposal:{...task.proposal,apply:{status:route==='/runner/apply'?'applied':'rolled_back'}}};data={task};}
 else throw Error('Unexpected UI request '+route);
 return{ok:true,json:async()=>data};
}});
vm.runInContext(fs.readFileSync(path.join(ROOT,'public/agent.js'),'utf8'),context);
(async()=>{
 await new Promise(r=>setImmediate(r));
 assert.equal(nodes.get('proposal-panel').hidden,false);assert.equal(nodes.get('approve-proposal').disabled,true);assert.equal(nodes.get('proposal-note').disabled,false);assert.equal(nodes.get('apply-area').hidden,true,'apply hidden until approved');
 const diff=nodes.get('proposal-files').children[0];diff.open=true;await vm.runInContext('refresh()',context);assert.equal(nodes.get('proposal-files').children[0],diff,'Polling must preserve an open diff');
 await nodes.get('approve-proposal').onclick();assert.equal(requests.filter(r=>r.route==='/runner/review').length,0);
 nodes.get('proposal-note').value='Đã xem đoạn thay đổi.';await vm.runInContext('refresh()',context);assert.equal(nodes.get('proposal-note').value,'Đã xem đoạn thay đổi.');assert.ok(nodes.get('download-proposal').href.includes('/runner/proposal/export?projectId='+project.id));
 nodes.get('confirm-proposal').checked=true;nodes.get('confirm-proposal').onchange();assert.equal(nodes.get('approve-proposal').disabled,false);
 await nodes.get('approve-proposal').onclick();let reviewed=requests.find(r=>r.route==='/runner/review');assert.deepEqual(reviewed.body,{projectId:project.id,generation:'g',taskId:task.id,proposalHash:'proposal-hash',decision:'approve',confirmReview:true,note:'Đã xem đoạn thay đổi.'});assert.ok(nodes.get('proposal-state').textContent.includes('chưa áp dụng'));assert.equal(nodes.get('proposal-note').value,'Đã xem đoạn thay đổi.');assert.equal(nodes.get('proposal-note').disabled,true);assert.equal(nodes.get('approve-proposal').disabled,true);
 assert.equal(nodes.get('apply-area').hidden,false);assert.equal(nodes.get('apply-proposal').disabled,true);await nodes.get('apply-proposal').onclick();assert.equal(requests.filter(r=>r.route==='/runner/apply').length,0,'apply needs its own consent');
 nodes.get('confirm-apply').checked=true;nodes.get('confirm-apply').onchange();assert.equal(nodes.get('apply-proposal').disabled,false);
 await nodes.get('apply-proposal').onclick();assert.deepEqual(requests.find(r=>r.route==='/runner/apply').body,{projectId:project.id,generation:'g',taskId:task.id,proposalHash:'proposal-hash',confirmApply:true});
 assert.equal(nodes.get('apply-proposal').hidden,true);assert.equal(nodes.get('rollback-proposal').hidden,false);assert.equal(nodes.get('confirm-apply').checked,false);assert.equal(nodes.get('rollback-proposal').disabled,true);assert.ok(nodes.get('apply-state').textContent.includes('Đã áp dụng'));
 nodes.get('confirm-apply').checked=true;nodes.get('confirm-apply').onchange();await nodes.get('rollback-proposal').onclick();assert.deepEqual(requests.find(r=>r.route==='/runner/rollback').body,{projectId:project.id,generation:'g',taskId:task.id,proposalHash:'proposal-hash',confirmRollback:true});assert.ok(nodes.get('apply-state').textContent.includes('khôi phục'));assert.equal(nodes.get('apply-proposal').hidden,false);
 task={...task,id:'run-12345678-1234-4234-8234-123456789002',proposal:{...task.proposal,review:{decision:'pending'}}};await vm.runInContext('refresh()',context);await nodes.get('reject-proposal').onclick();assert.ok(nodes.get('proposal-state').textContent.includes('từ chối'));
 for(const mode of modes)mode.checked=mode.value==='propose-changes';modes[2].onchange();await new Promise(r=>setImmediate(r));assert.equal(nodes.get('file-picker').hidden,false);assert.equal(nodes.get('send').disabled,true);
 await nodes.get('request-form').onsubmit({preventDefault(){}});assert.equal(requests.filter(r=>r.route==='/runner/start').length,0);
 console.log('PASS: proposal mode requires preview consent; diff stays open during polling; review requires checkbox and exact hash; rejection works; apply/rollback only after approval and a separate consent, bound to task/hash; browsing/review never starts a model. DOM logic only.');
})().catch(error=>{console.error(error);process.exitCode=1;});