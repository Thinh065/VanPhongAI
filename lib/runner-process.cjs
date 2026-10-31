'use strict';
// A child tied to the office by IPC owns the native CLI, so abrupt office exit stops the run.
const { spawn, spawnSync } = require('node:child_process');
const [binary, ...args] = process.argv.slice(2);
const child = spawn(binary, args, { cwd: process.cwd(), env: process.env, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
let ended = false;
function terminate() {
  if (ended) return;
  if (child.pid) {
    if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000, stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
  process.exit(1);
}
process.on('disconnect', terminate);
process.on('SIGTERM', terminate);
process.on('SIGINT', terminate);
child.once('error', () => { process.stderr.write('Không khởi động được Codex CLI.'); process.exitCode = 1; });
process.stdin.pipe(child.stdin); child.stdin.on('error', () => {});
child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr);
child.once('close', code => { ended = true; process.exitCode = code === 0 ? 0 : 1; if (process.connected) process.disconnect(); });