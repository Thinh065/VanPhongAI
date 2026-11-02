#!/usr/bin/env node
'use strict';
// Chỉ cấu hình notify của Codex. Không chạy Claude, không đăng nhập, không chạm auth.json.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const BEGIN = '# van-phong-ai: notify begin', END = '# van-phong-ai: notify end';
function block() { return BEGIN + '\nnotify = ' + JSON.stringify([process.execPath, path.join(ROOT, 'tools/hook-signal.cjs'), 'codex']) + '\n' + END + '\n'; }
function planConfig(original, mode) {
  const bom = original.startsWith('\uFEFF') ? '\uFEFF' : '', raw = original.slice(bom.length), nl = raw.includes('\r\n') ? '\r\n' : '\n', text = raw.replace(/\r\n/g, '\n');
  const own = block(), managed = text.startsWith(own);
  if ((text.includes(BEGIN) || text.includes(END)) && !managed) throw Error('Khối notify của văn phòng đã thay đổi; giữ nguyên để bạn kiểm tra.');
  const rest = managed ? text.slice(own.length) : text;
  if (/^\s*(?:notify|"notify"|'notify')\s*=/m.test(rest)) throw Error('Đã có notify khác; không ghi đè hoặc tự nối lệnh.');
  if (mode === 'status') return { enabled: managed, changed: false, text: original };
  const next = (mode === 'enable' ? own : '') + rest;
  const result = bom + next.replace(/\n/g, nl);
  return { enabled: mode === 'enable', changed: result !== original, text: result };
}
function updateHome(home, mode) {
  const file = path.join(home, 'config.toml');
  if (!fs.existsSync(home) || !fs.lstatSync(home).isDirectory() || fs.lstatSync(home).isSymbolicLink()) throw Error('Thư mục Codex chưa có hoặc là liên kết.');
  if (fs.existsSync(file) && (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink() || fs.statSync(file).size > 4 * 1024 * 1024)) throw Error('Không sửa file cấu hình này.');
  const exists = fs.existsSync(file), original = exists ? fs.readFileSync(file, 'utf8') : '', plan = planConfig(original, mode);
  if (!plan.changed) return { home: path.basename(home), enabled: plan.enabled, changed: false };
  const tag = Date.now() + '-' + crypto.randomBytes(3).toString('hex'), temp = file + '.vp-' + tag + '.tmp', backup = exists ? file + '.vp-' + tag + '.bak' : null;
  try {
    if (backup) fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
    fs.writeFileSync(temp, plan.text, { flag: 'wx', mode: 0o600 });
    if (fs.existsSync(file) !== exists || (exists && fs.readFileSync(file, 'utf8') !== original)) throw Error('Cấu hình vừa thay đổi; dừng để tránh ghi đè.');
    fs.renameSync(temp, file);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
  return { home: path.basename(home), enabled: plan.enabled, changed: true, backup: backup && path.basename(backup) };
}
if (require.main === module) {
  const mode = process.argv[2] || 'status';
  if (!['status', 'enable', 'disable'].includes(mode)) { console.error('Dùng: node tools/setup-signals.cjs status|enable|disable [tên thư mục Codex]'); process.exitCode = 2; }
  else {
    let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(process.env.VP_CONFIG_FILE || path.join(ROOT, 'config.json'), 'utf8')); } catch {}
    const homes = [...new Set([path.join(os.homedir(), '.codex'), ...(cfg.modelProfiles || []).filter(p => p.provider === 'codex-cli' && typeof p.home === 'string' && path.isAbsolute(p.home)).map(p => p.home)].map(h => path.resolve(h)))];
    const selected = process.argv[3], targets = selected ? homes.filter(h => path.basename(h) === selected) : homes;
    if (!targets.length) { console.error('Thư mục không có trong các hồ sơ Codex của văn phòng.'); process.exitCode = 1; }
    for (const home of targets) { try { console.log(JSON.stringify(updateHome(home, mode))); } catch (e) { console.error(path.basename(home) + ': ' + e.message); process.exitCode = 1; } }
  }
}
module.exports = { planConfig, updateHome };
