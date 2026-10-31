'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ROOT=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(ROOT,'public/environment.html'),'utf8');
function element(){return {textContent:'',className:'',hidden:false,disabled:false,checked:false,value:'',children:[],append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}};}
const elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],element()]));
const requests=[],project={id:'a'.repeat(24),mode:'project',name:'TAGZIN',path:'Fixture'},generation='g';let run=null,extraHistory=[];
const context=vm.createContext({document:{getElementById(id){assert.ok(elements.has(id),'Missing HTML id: '+id);return elements.get(id)},createElement:element},Intl,Date,crypto:{randomUUID:()=> '12345678-1234-4234-8234-123456789001'},location:{reload(){}},setInterval(){},fetch:async(route,options={})=>{
 const body=options.body?JSON.parse(options.body):undefined;requests.push({route,body});let data;
 if(route==='/workspace/status')data={active:project,generation};
 else if(route==='/environment/status')data={busy:false,result:null,agentBusy:false,backendStatus:{supported:true,busy:!!run&&run.status==='running',run},backendVerification:null};
 else if(route.startsWith('/environment/history/detail')){const id=new URL(route,'http://fixture').searchParams.get('runId'),old=id==='back';data={entry:{id,projectId:project.id,kind:old?'backend':'metadata',createdAt:'2026-10-31T01:00:00Z',finishedAt:'2026-10-31T01:00:02Z',status:old?'passed':'completed'},available:!old,details:old?null:{kind:'metadata',python:{status:'available',version:'3.10.11',exitCode:0},checks:[{path:'.venv',status:'present',bytes:null}]}};}
 else if(route.startsWith('/environment/history')){const url=new URL(route,'http://fixture'),all=[{id:'meta',kind:'metadata',status:'completed',directory:'Backend',createdAt:'2026-10-31T01:00:00Z',finishedAt:'2026-10-31T01:00:02Z'},{id:'back',kind:'backend',status:'passed',directory:'Backend',createdAt:'2026-10-31T01:01:00Z',finishedAt:'2026-10-31T01:01:05Z',stopped:true},...extraHistory],kind=url.searchParams.get('kind'),state=url.searchParams.get('status'),q=url.searchParams.get('q')||'';const rows=all.filter(r=>(!kind||kind==='all'||kind===r.kind)&&(!state||state==='all'||state===r.status)&&(!q||r.directory.includes(q)));const pages=Math.max(1,Math.ceil(rows.length/50)),page=Math.min(Number(url.searchParams.get('page')||1),pages);data={projectId:project.id,entries:rows.slice((page-1)*50,page*50),total:all.length,matched:rows.length,page,pages,error:null};}
 else if(route.startsWith('/runner/files'))data={entries:[]};
 else if(route==='/backend/plan')data={plan:{id:'approved-plan',expiresAt:Date.now()+300000,note:'Approved fixture scope',command:{executable:'trusted-python',args:['-I','-B','-S','fixed-runner']},steps:['Check packages','Start localhost','Stop']}};
 else if(route==='/backend/start'){run={id:'backend-'+body.requestId,status:'running',phase:'packages'};data={run};}
 else if(route==='/backend/cancel'){run={...run,status:'cancelled',stopped:true};data={ok:true};}
 else throw Error('Unexpected UI request: '+route);
 return{ok:true,json:async()=>data};
}});
vm.runInContext(fs.readFileSync(path.join(ROOT,'public/environment.js'),'utf8'),context);
(async()=>{
 await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
 assert.equal(elements.get('check-history').children.length,2);
 assert.equal(requests.filter(r=>r.route.startsWith('/environment/history/detail')).length,0);
 let disclosure=elements.get('check-history').children[0].children.at(-1);disclosure.open=true;await disclosure.ontoggle();assert.ok(JSON.stringify(disclosure.children).includes('3.10.11'));assert.ok(disclosure.children[1].children.some(child=>child.href?.startsWith('/environment/history/export?projectId='+project.id)));disclosure.open=false;await disclosure.ontoggle();disclosure.open=true;await disclosure.ontoggle();assert.equal(requests.filter(r=>r.route.startsWith('/environment/history/detail')).length,1);assert.equal(requests.filter(r=>r.route==='/backend/start').length,0);
 elements.get('history-kind').value='backend';await elements.get('history-kind').onchange();assert.equal(elements.get('check-history').children.length,1);assert.ok(elements.get('check-history').children[0].children[0].textContent.includes('Thử backend'));disclosure=elements.get('check-history').children[0].children.at(-1);disclosure.open=true;await disclosure.ontoggle();assert.ok(JSON.stringify(disclosure.children).includes('bản tóm tắt'));
 elements.get('history-kind').value='metadata';await elements.get('history-kind').onchange();assert.equal(elements.get('check-history').children.length,1);assert.ok(elements.get('check-history').children[0].children[0].textContent.includes('Kiểm tra metadata'));
 elements.get('history-kind').value='all';await elements.get('history-kind').onchange();
 assert.equal(elements.get('backend-prepare').disabled,false);
 await elements.get('backend-run').onclick();assert.equal(requests.filter(r=>r.route==='/backend/start').length,0);
 await elements.get('backend-prepare').onclick();assert.equal(elements.get('backend-plan').hidden,false);assert.equal(elements.get('backend-run').disabled,true);
 await elements.get('backend-run').onclick();assert.equal(requests.filter(r=>r.route==='/backend/start').length,0);
 elements.get('backend-approve').checked=true;elements.get('backend-approve').onchange();assert.equal(elements.get('backend-run').disabled,false);
 await elements.get('backend-run').onclick();const start=requests.find(r=>r.route==='/backend/start');assert.deepEqual(start.body,{projectId:project.id,generation,planId:'approved-plan',requestId:'12345678-1234-4234-8234-123456789001',confirm:true});
 assert.equal(elements.get('backend-plan').hidden,true);assert.equal(elements.get('backend-cancel').hidden,false);assert.ok(elements.get('backend-run-status').textContent.includes('kiểm tra gói'));
 await elements.get('backend-run').onclick();assert.equal(requests.filter(r=>r.route==='/backend/start').length,1);
 await elements.get('backend-cancel').onclick();assert.equal(elements.get('backend-cancel').hidden,true);assert.ok(elements.get('backend-run-status').textContent.includes('Đã dừng'));
 const cancel=requests.find(r=>r.route==='/backend/cancel');assert.equal(cancel.body.runId,run.id);assert.equal(cancel.body.generation,generation);
 extraHistory=Array.from({length:50},(_,i)=>({id:'older-'+i,kind:'metadata',status:'completed',directory:'Older',createdAt:'2026-10-31T01:00:00Z',finishedAt:'2026-10-31T01:00:02Z'}));
 await elements.get('history-filters').onsubmit({preventDefault(){}});assert.equal(elements.get('check-history').children.length,50);assert.equal(elements.get('history-next').disabled,false);await elements.get('history-next').onclick();assert.equal(elements.get('check-history').children.length,2);assert.ok(elements.get('history-page').textContent.includes('2/2'));
 elements.get('history-search').value='Older';await elements.get('history-filters').onsubmit({preventDefault(){}});assert.equal(elements.get('check-history').children.length,50);assert.ok(elements.get('history-page').textContent.includes('1/1'));
 console.log('PASS: existing HTML/JS approval flow, disabled controls before consent, fixed request payload, progress, no duplicate click and scoped cancel. DOM logic only; no visual browser verification.');
})().catch(e=>{console.error(e);process.exitCode=1;});