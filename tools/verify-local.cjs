'use strict';
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),PORT=Number(process.env.VP_VERIFY_PORT||7788);
function request(route,headers={},body){return new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port:PORT,path:route,method:body===undefined?'GET':'POST',headers:{Host:'localhost:'+PORT,...headers}},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text}));});req.on('error',reject);req.setTimeout(3000,()=>req.destroy(new Error('timeout')));if(body!==undefined)req.write(body);req.end();});}
(async()=>{
 const cfg=JSON.parse(fs.readFileSync(root+'/config.json','utf8'));
 assert.equal(cfg.host,'127.0.0.1');for(const k of ['claudeDir','codexDir'])assert.ok(cfg[k].startsWith('C:/Code/van-phong-ai/demo/'));
 const s=await request('/state');assert.equal(s.status,200);const state=JSON.parse(s.text);
 assert.equal(state.agents.length,4);assert.ok(state.agents.filter(a=>!a.ceo&&a.platform!=='human').every(a=>a.name.includes('MẪU')));assert.equal(state.asks.length,1);assert.equal(state.tasks.length,1);
 assert.ok(s.headers['content-security-policy'].includes("connect-src 'self'"));
 for(const route of ['/','/board.html','/congviec.html','/noiquy.html','/tongquan.html','/hopthu.html','/hieusuat.html','/tinnhan.html','/2d.html','/perf','/docs','/hopthu','/tongquan','/vendor/three/build/three.module.js'])assert.equal((await request(route)).status,200,route);
 for(const headers of [{Host:'evil.example:7788'},{Origin:'https://evil.example'},{'Sec-Fetch-Site':'cross-site'}])assert.equal((await request('/state',headers)).status,403);
 assert.equal((await request('/chat/send',{'Content-Type':'text/plain'},'{}')).status,415);
 for(const body of [{to:'__proto__',text:'must reject'},{to:'ceo',text:'must reject'},{to:'x-de000001-0000-4000-8000-000000000001',text:''},{to:'x-de000001-0000-4000-8000-000000000001',text:'x'.repeat(4001)}])assert.equal((await request('/chat/send',{'Content-Type':'application/json'},JSON.stringify(body))).status,400);
 assert.equal((await request('/chat/send',{'Content-Type':'application/json'},'{invalid')).status,400);
 const out=JSON.parse((await request('/chat/status')).text).outbox;assert.ok(out.some(m=>m.text.startsWith('KIỂM THỬ MẪU:')&&m.status==='đã xong'));
 const events=await new Promise((resolve,reject)=>{const r=http.get('http://127.0.0.1:'+PORT+'/events',res=>{res.once('data',chunk=>{resolve(chunk.toString());res.destroy();});});r.setTimeout(3000,()=>r.destroy(new Error('SSE timeout')));r.on('error',reject);});assert.ok(events.startsWith('data: '));
 console.log('PASS: isolated roots; 14 routes; local-only headers; invalid input; completed mailbox round trip; live event stream.');
})().catch(e=>{console.error(e);process.exitCode=1;});