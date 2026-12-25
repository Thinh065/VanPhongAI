'use strict';
// Fixture-only proof for the harness: fake Codex workers write files in isolated worktrees; no model, no real project.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { spawn, spawnSync } = require('node:child_process');
const { Harness, loadPlan, owned, workerPrompt, codexArgs, codexEnv } = require('../lib/harness');
const ROOT = path.resolve(__dirname, '..'), scratch = fs.mkdtempSync(path.join(ROOT, 'work', 'harness-proof-')), project = path.join(scratch, 'Du an thu'), store = path.join(scratch, 'store');
const git = (args, cwd = project) => { const r = spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }); if (r.status !== 0) throw Error(r.stderr); return r.stdout.trim(); };
fs.mkdirSync(path.join(project, 'test'), { recursive: true });
fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
fs.writeFileSync(path.join(project, 'AGENTS.md'), '# quy tắc\n');
fs.writeFileSync(path.join(project, 'test', 'base.test.js'), "require('node:test')('base',()=>{});\n");
fs.writeFileSync(path.join(project, '.gitignore'), '.harness/\n');
git(['init', '-q', '-b', 'main']); git(['add', '-A']); git(['commit', '-q', '-m', 'base']);
const baseHead = git(['rev-parse', 'HEAD']);

// Fake Codex: follows "@@write <path>" … "@@end" blocks in the prompt (last block per path wins, so review notes can override), "@@sleep <s>", "@@tool".
const fake = `let p='';process.stdin.on('data',c=>p+=c);process.stdin.on('end',async()=>{const fs=require('fs'),path=require('path');const emit=e=>console.log(JSON.stringify(e));emit({type:'thread.started'});emit({type:'turn.started'});
const sleep=p.match(/@@sleep (\\d+)/);if(sleep)await new Promise(r=>setTimeout(r,Number(sleep[1])*1000));
if(p.includes('@@tool'))emit({type:'item.started',item:{type:'mcp_tool_call'}});
const files={};for(const m of p.matchAll(/@@write ([^\\n]+)\\n([\\s\\S]*?)@@end/g))files[m[1].trim()]=m[2];
for(const [f,c] of Object.entries(files)){const full=path.join(process.cwd(),f);fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,c);emit({type:'item.completed',item:{type:'file_change'}});}
emit({type:'item.completed',item:{type:'command_execution',command:'npm test',exit_code:0}});
emit({type:'item.completed',item:{type:'agent_message',text:'Đã ghi '+Object.keys(files).join(', ')}});emit({type:'turn.completed',usage:{input_tokens:100,output_tokens:10}});});`;
const launched = [];
const launch = (binary, args, options) => { launched.push({ args, options }); return spawn(process.execPath, ['-e', fake], options); };
const write = (file, body) => '@@write ' + file + '\n' + body + '@@end';
const testOf = (name, body) => "const test=require('node:test'),assert=require('node:assert/strict');\ntest('" + name + "',()=>{" + body + "});\n";
let planN = 0;
const planFile = plan => { const f = path.join(scratch, 'plan-' + (++planN) + '.json'); fs.writeFileSync(f, JSON.stringify({ project, goal: 'Thử harness', accounts: { x: null, y: null }, ...plan })); return f; };
const task = (id, account, owns, prompt, extra = {}) => ({ id, account, model: 'fake-model', effort: 'low', owns, prompt: 'Đầu việc thử nghiệm ' + id + '.\n' + prompt, ...extra });

(async () => {
  // Plan validation.
  assert.throws(() => loadPlan(planFile({ tasks: [task('a', 'x', ['lib/**'], 'x'.repeat(30)), task('b', 'y', ['lib/b.js'], 'x'.repeat(30))] })), /cùng sở hữu/);
  assert.throws(() => loadPlan(planFile({ tasks: [task('a', 'x', ['a.js'], 'x'.repeat(30), { dependsOn: ['b'] }), task('b', 'y', ['b.js'], 'x'.repeat(30), { dependsOn: ['a'] })] })), /vòng phụ thuộc/);
  assert.throws(() => loadPlan(planFile({ tasks: [task('a', 'z', ['a.js'], 'x'.repeat(30))] })), /tài khoản/);
  assert.throws(() => loadPlan(planFile({ tasks: [task('a', 'x', ['../a.js'], 'x'.repeat(30))] })), /owns/);
  assert.ok(owned('lib/deep/x.js', ['lib/**']) && owned('public/app.js', ['public/*.js']) && !owned('public/sub/app.js', ['public/*.js']) && owned('test/a.test.js', ['**/*.test.js']) && !owned('server.js', ['lib/**']));
  const args = codexArgs('C:/w', { model: 'm', effort: 'high' });
  for (const flag of ['workspace-write', '--ignore-user-config', 'windows.sandbox="elevated"', 'sandbox_workspace_write.network_access=false', 'web_search="disabled"']) assert.ok(args.includes(flag), flag);
  assert.ok(!args.includes('danger-full-access') && !args.some(a => a.includes('bypass')));
  assert.equal(codexEnv('C:/h2', { PATH: 'p', OPENAI_API_KEY: 'leak', CODEX_HOME: 'old' }).CODEX_HOME, 'C:/h2');assert.equal(codexEnv(null, { PATH: 'p', OPENAI_API_KEY: 'leak' }).OPENAI_API_KEY, undefined);

  const h = new Harness({ store, binary: 'fake-codex', launch });
  // Dirty project refused.
  fs.writeFileSync(path.join(project, 'dirty.txt'), 'x'); assert.throws(() => h.start(planFile({ tasks: [task('a', 'x', ['a.js'], 'x'.repeat(30))] })), /chưa commit/); fs.unlinkSync(path.join(project, 'dirty.txt'));

  // 1) Two parallel lanes + a dependent task, all merged; base branch untouched until accept.
  const okPlan = planFile({ tasks: [
    task('lib-a', 'x', ['lib/a.js', 'test/a.test.js'], write('lib/a.js', 'module.exports=()=>1;\n') + '\n' + write('test/a.test.js', testOf('a', "assert.equal(require('../lib/a.js')(),1);"))),
    task('lib-b', 'y', ['lib/b.js', 'test/b.test.js'], write('lib/b.js', 'module.exports=()=>2;\n') + '\n' + write('test/b.test.js', testOf('b', "assert.equal(require('../lib/b.js')(),2);"))),
    task('lib-c', 'x', ['lib/c.js', 'test/c.test.js'], write('lib/c.js', "module.exports=()=>require('./a.js')()+require('./b.js')();\n") + '\n' + write('test/c.test.js', testOf('c', "assert.equal(require('../lib/c.js')(),3);")), { dependsOn: ['lib-a', 'lib-b'] }),
  ] });
  let s = h.start(okPlan); const t0 = Date.now();
  assert.match(s.id, /^plan-\d+$/, 'run named after the plan file'); assert.equal(s.name, s.id);
  s = await h.run(s.id);
  assert.equal(s.status, 'awaiting_review', h.report(s.id));
  for (const id of ['lib-a', 'lib-b', 'lib-c']) assert.equal(s.tasks[id].status, 'merged', id);
  assert.equal(git(['rev-parse', 'main']), baseHead, 'main untouched before accept'); assert.ok(!fs.existsSync(path.join(project, 'lib')), 'project working tree untouched');
  const prompts = launched.map(l => l.options.cwd);assert.ok(prompts.every(c => c.includes(path.join('.harness', 'worktrees', s.id))), 'every worker ran inside its own worktree');
  assert.ok(s.tasks['lib-c'].attempts[0].checks[0].pass >= 4, 'dependent task saw merged code from both lanes');
  const rep = h.report(s.id); assert.match(rep, /lib-a · merged/); assert.match(rep, /pass \d+ \/ fail 0/);
  s = h.accept(s.id); assert.equal(s.status, 'accepted'); assert.equal(fs.readFileSync(path.join(project, 'lib', 'c.js'), 'utf8').includes('a.js'), true);
  assert.equal(spawnSync(process.execPath, ['--test'], { cwd: project, encoding: 'utf8' }).status, 0, 'project tests pass after accept');
  assert.throws(() => h.accept(s.id), /chờ duyệt/); h.cleanup(s.id); assert.ok(!fs.existsSync(path.join(project, '.harness', 'worktrees', s.id, 'lib-a')));
  let head1 = git(['rev-parse', 'main']);

  // Readable names: plan.name wins, duplicates get -2, -3…; Vietnamese marks dropped; a run can be found by a later alias in state.name.
  {const named = planFile({ name: 'Website Video Đẹp 1', tasks: [task('a', 'x', ['n.js'], 'x'.repeat(30))] });
   const r1 = h.start(named), r2 = h.start(named); assert.equal(r1.id, 'website-video-dep-1'); assert.equal(r2.id, 'website-video-dep-2');
   const legacy = h.load(r2.id); legacy.name = 'ten-goi-lai'; h.save(legacy); assert.equal(h.load('ten-goi-lai').id, r2.id);
   assert.throws(() => h.load('../x'), /không hợp lệ|Không tìm thấy/); assert.throws(() => h.runDir('plans'), /không hợp lệ/);
   assert.throws(() => loadPlan(planFile({ name: '!!!', tasks: [task('a', 'x', ['n.js'], 'x'.repeat(30))] })), /Tên kế hoạch/);
   for (const r of [r1, r2]) h.cleanup(r.id);}
  // 2) Out-of-scope write and failing test are held back; the dependent task is blocked; rework with notes fixes it.
  const badPlan = planFile({ tasks: [
    task('scope', 'x', ['lib/d.js'], write('lib/d.js', 'module.exports=4;\n') + '\n' + write('README.md', 'ghi đè\n')),
    task('red', 'y', ['lib/e.js', 'test/e.test.js'], write('lib/e.js', 'module.exports=0;\n') + '\n' + write('test/e.test.js', testOf('e', "assert.equal(require('../lib/e.js'),5);"))),
    task('after', 'x', ['lib/f.js'], write('lib/f.js', 'module.exports=6;\n'), { dependsOn: ['red'] }),
  ] });
  s = h.start(badPlan); s = await h.run(s.id);
  assert.equal(s.status, 'needs_attention'); assert.equal(s.tasks.scope.status, 'needs_review'); assert.deepEqual(s.tasks.scope.attempts[0].outside, ['README.md']);
  assert.equal(s.tasks.red.status, 'needs_review'); assert.notEqual(s.tasks.red.attempts[0].checks[0].exit, 0); assert.equal(s.tasks.after.status, 'blocked');
  assert.match(h.report(s.id), /NGOÀI PHẠM VI: README.md/);
  assert.throws(() => h.accept(s.id), /chờ duyệt/); assert.equal(git(['rev-parse', 'main']), head1);
  s = await h.rework(s.id, 'red', 'Giá trị phải là 5, không phải 0.\n' + write('lib/e.js', 'module.exports=5;\n'));
  assert.equal(s.tasks.red.status, 'merged'); assert.equal(s.tasks.red.attempts.length, 2); assert.match(s.tasks.red.attempts[1].feedback, /phải là 5/);
  assert.ok(launched[launched.length - 1].options.cwd.endsWith(path.join(s.id, 'red')), 'rework continues in the same worktree');
  await assert.rejects(h.rework(s.id, 'red', 'ngắn'), /nhận xét/);
  // recheck: a shared test broken on the base is fixed by the reviewer on the task branch; no worker call, then it merges.
  {const before = launched.length; const bp = planFile({ tasks: [task('base-bug', 'x', ['lib/k.js'], write('lib/k.js', 'module.exports=1;\n'))] });
   fs.writeFileSync(path.join(project, 'test', 'shared.test.js'), testOf('shared', 'assert.equal(1, 2);')); git(['add', '-A']); git(['commit', '-q', '-m', 'shared test broken']);
   let r = h.start(bp); r = await h.run(r.id); assert.equal(r.tasks['base-bug'].status, 'needs_review'); const launchedAfterRun = launched.length;
   assert.throws(() => h.recheck(r.id, 'nope'), /Không có/);
   const wt = path.join(project, '.harness', 'worktrees', r.id, 'base-bug'); fs.writeFileSync(path.join(wt, 'test', 'shared.test.js'), testOf('shared', 'assert.equal(1, 1);')); git(['commit', '-qam', 'fix shared'], wt);
   r = h.recheck(r.id, 'base-bug'); assert.equal(r.tasks['base-bug'].status, 'merged'); assert.equal(r.status, 'awaiting_review'); assert.equal(launched.length, launchedAfterRun, 'recheck never calls the worker'); assert.ok(launchedAfterRun > before);
   assert.equal(r.tasks['base-bug'].attempts[0].rechecks.length, 1); assert.throws(() => h.recheck(r.id, 'base-bug'), /chờ duyệt lại/);
   h.cleanup(r.id); fs.writeFileSync(path.join(project, 'test', 'shared.test.js'), testOf('shared', 'assert.equal(1, 1);')); git(['commit', '-qam', 'shared ok on main']); head1 = git(['rev-parse', 'main']);}
  h.cleanup(s.id);

  // 3) Forbidden tool or timeout stops the worker and nothing is merged.
  s = h.start(planFile({ tasks: [task('tool', 'x', ['lib/g.js'], '@@tool\n' + write('lib/g.js', '1\n')), task('slow', 'y', ['lib/h.js'], '@@sleep 5\n' + write('lib/h.js', '1\n'), { minutes: 0.02 })] }));
  s = await h.run(s.id);
  assert.equal(s.tasks.tool.attempts[0].worker.status, 'failed'); assert.match(s.tasks.tool.attempts[0].worker.errors.join(), /không cho phép/);
  assert.equal(s.tasks.slow.attempts[0].worker.status, 'timed_out'); assert.notEqual(s.tasks.slow.status, 'merged'); assert.notEqual(s.tasks.tool.status, 'merged');
  h.cleanup(s.id); assert.equal(git(['rev-parse', 'main']), head1);
  assert.ok(workerPrompt({ goal: 'G' }, { id: 't', owns: ['a.js'], prompt: 'P' }, 'NOTE').includes('NOTE') && workerPrompt({ goal: 'G' }, { id: 't', owns: ['a.js'], prompt: 'P' }).includes('- a.js'));
  console.log('PASS: plan validation (overlap/cycle/account/paths); workspace-write + elevated sandbox, no network, no bypass; isolated worktrees per task; parallel lanes + dependency waves; out-of-scope and failing work held back; dependent task blocked; rework with notes in same worktree; forbidden tool and timeout stop worker; base branch untouched until accept; project tests pass after accept. Fake Codex only (' + Math.round((Date.now() - t0) / 1000) + 's).');
  try { fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); } catch {}
})().catch(e => { console.error(e); process.exitCode = 1; });
