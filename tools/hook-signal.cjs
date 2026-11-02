#!/usr/bin/env node
'use strict';
// Hook chỉ ghi tín hiệu trong văn phòng. Không mạng, không trả quyết định allow/deny, luôn thoát 0.
const fs = require('node:fs');
const path = require('node:path');
const { signalFrom } = require('../lib/session-signals');
const MAX_INPUT = 128 * 1024;

function writeSignal(store, tool, payload, now = Date.now()) {
  const row = signalFrom(tool, payload, now); if (!row) return false;
  const dir = path.join(store, '_signals'), file = path.join(dir, tool + '.jsonl');
  fs.mkdirSync(dir, { recursive: true });
  if (fs.lstatSync(dir).isSymbolicLink()) return false;
  if (fs.existsSync(file)) { const stat = fs.lstatSync(file); if (!stat.isFile() || stat.isSymbolicLink()) return false; }
  fs.appendFileSync(file, JSON.stringify(row) + '\n', { encoding: 'utf8', mode: 0o600 });
  return true;
}

function main() {
  const tool = process.argv[2], store = path.join(process.env.VP_CONFIG_FILE ? path.dirname(path.resolve(process.env.VP_CONFIG_FILE)) : path.resolve(__dirname, '..'), 'workspaces');
  const accept = text => { try { if (Buffer.byteLength(text) <= MAX_INPUT) writeSignal(store, tool, JSON.parse(text)); } catch {} };
  if (tool === 'codex') { accept(process.argv.at(-1) || ''); return; }
  if (tool !== 'claude') return;
  let text = '';
  const timer = setTimeout(() => process.exit(0), 150);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { text += chunk; if (Buffer.byteLength(text) > MAX_INPUT) process.exit(0); });
  process.stdin.on('end', () => { clearTimeout(timer); accept(text); });
  process.stdin.on('error', () => { clearTimeout(timer); process.exit(0); });
}
if (require.main === module) { try { main(); } catch {} }
module.exports = { writeSignal };
