#!/usr/bin/env node
'use strict';
// Dòng lệnh cho harness: Claude lập kế hoạch (JSON) → thợ Codex làm trong worktree riêng → kiểm tra → duyệt → gộp.
//   node tools/harness.cjs start <plan.json>          tạo lượt, in mã lượt
//   node tools/harness.cjs run <run-id>               chạy các đầu việc còn chờ (theo đợt phụ thuộc)
//   node tools/harness.cjs report <run-id>            báo cáo cho người duyệt
//   node tools/harness.cjs rework <run-id> <task> <file-nhan-xet>   gửi lại một đầu việc kèm nhận xét
//   node tools/harness.cjs recheck <run-id> <task>   chạy lại kiểm tra trên nhánh đầu việc (không gọi thợ), đạt thì gộp
//   node tools/harness.cjs accept <run-id>            gộp nhánh tích hợp vào nhánh gốc (chỉ sau khi duyệt)
//   node tools/harness.cjs cleanup <run-id>           gỡ các worktree của lượt
const fs = require('node:fs');
const path = require('node:path');
const { Harness } = require('../lib/harness');
const { executable } = require('../lib/agent-runner');

const store = path.join(__dirname, '..', 'workspaces', 'harness');
fs.mkdirSync(store, { recursive: true });
const [cmd, a, b, c] = process.argv.slice(2);
const h = new Harness({ store, binary: process.env.HARNESS_CODEX_BINARY || (cmd === 'run' || cmd === 'rework' ? executable() : null) });
(async () => {
  if (cmd === 'start') { const s = h.start(path.resolve(a)); console.log(s.id); return; }
  if (cmd === 'run') { const s = await h.run(a); console.log(h.report(s.id)); return; }
  if (cmd === 'report') { console.log(h.report(a)); return; }
  if (cmd === 'rework') { const s = await h.rework(a, b, fs.readFileSync(path.resolve(c), 'utf8')); console.log(h.report(s.id)); return; }
  if (cmd === 'recheck') { const s = h.recheck(a, b); console.log(b + ': ' + s.tasks[b].status); return; }
  if (cmd === 'accept') { const s = h.accept(a); console.log('Đã gộp vào ' + s.baseBranch + ': ' + s.acceptedCommit); return; }
  if (cmd === 'cleanup') { h.cleanup(a); console.log('Đã gỡ worktree của ' + a); return; }
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 9).join('\n'));
  process.exitCode = 2;
})().catch(e => { console.error(e.message); process.exitCode = 1; });
