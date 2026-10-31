'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const {spawn}=require('node:child_process');
const {manifest}=require('../lib/backend-checks');const {discoverPython}=require('../lib/environment-checks');
const ROOT=path.resolve(__dirname,'..'),scratch=fs.mkdtempSync(path.join(ROOT,'work/backend-process-proof-')),folder=path.join(scratch,'Backend'),site=path.join(folder,'.venv/Lib/site-packages');
for(const d of [path.join(folder,'app'),path.join(site,'packaging')])fs.mkdirSync(d,{recursive:true});
for(const name of ['app/main.py','requirements.txt','requirements-lock.txt','.venv/pyvenv.cfg'])fs.writeFileSync(path.join(folder,name),'fixture');
fs.writeFileSync(path.join(site,'packaging/__init__.py'),'');
const marker=path.join(scratch,'pth-ran');fs.writeFileSync(path.join(site,'trap.pth'),`import pathlib; pathlib.Path(${JSON.stringify(marker)}).write_text('bad')`);
const python=discoverPython(scratch);assert.ok(python,'Installed system Python required for wrapper verification');
async function run(code,disconnect=false){
 fs.writeFileSync(path.join(site,'packaging/requirements.py'),code);
 const child=spawn(python.executable,['-I','-B','-S',path.join(ROOT,'lib/backend-process.py')],{cwd:scratch,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR},windowsHide:true,stdio:['pipe','pipe','pipe']});
 let stdout='',stderr='',disconnected=false;const began=Date.now();let timer;
 child.stdin.on('error',()=>{});child.stdout.on('data',chunk=>{stdout+=chunk;if(disconnect&&!disconnected&&stdout.includes('packages')){disconnected=true;child.stdin.end();}});child.stderr.on('data',chunk=>stderr+=chunk);
 const closed=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>resolve(code));timer=setTimeout(()=>{child.kill();reject(Error('Wrapper did not exit'));},5000);});
 child.stdin.write(JSON.stringify({folder,files:manifest(folder)})+'\n');
 let exit;try{exit=await closed;}finally{clearTimeout(timer);child.kill();}
 assert.equal(stderr,'');assert.ok(!stdout.includes('SECRET_MUST_NOT_LEAK'));assert.equal(fs.existsSync(marker),false,'-S must skip .pth');
 if(disconnect){assert.ok(disconnected);assert.equal(exit,3);assert.ok(Date.now()-began<4500);return;}
 assert.equal(exit,0);const result=stdout.trim().split('\n').map(line=>JSON.parse(line)).find(e=>e.event==='result').result;
 assert.equal(result.status,'failed');assert.equal(result.sourceUnchanged,true);assert.equal(result.stopped,true);return result;
}
(async()=>{
 if(process.platform==='win32'){
  const fallback=await run("import platform\nassert platform.system() == 'Windows'\nraise RuntimeError('fallback reached')");
  assert.equal(fallback.errorCode,'internal_error','Windows platform probing must fall back after a denied optional child process');
 }
 let result=await run("print('SECRET_MUST_NOT_LEAK')\nraise RuntimeError('SECRET_MUST_NOT_LEAK')");assert.equal(result.errorCode,'internal_error');
 result=await run("import socket\nsocket.create_connection(('203.0.113.1', 443))");assert.equal(result.errorCode,'external_blocked');assert.equal(result.externalRequests,1);
 result=await run(`open(${JSON.stringify(path.join(folder,'app/main.py'))}, 'w').write('overwrite')`);assert.equal(result.errorCode,'external_blocked');assert.equal(fs.readFileSync(path.join(folder,'app/main.py'),'utf8'),'fixture');
 result=await run("import subprocess\nsubprocess.run(['not-a-real-command'])");assert.equal(result.errorCode,'external_blocked');
 await run('import time\ntime.sleep(20)',true);
 console.log('PASS: real Python wrapper suppresses raw output, skips .pth, blocks external connections/project writes/child processes, and exits on parent pipe EOF during a stuck import.');
})().catch(e=>{console.error(e);process.exitCode=1;});