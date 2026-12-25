'use strict';
// Hạn mức Codex theo thời gian thực: hỏi `codex app-server` (account/read, account/rateLimits/read) với CODEX_HOME của từng tài khoản.
// Văn phòng không mở auth.json: chính Codex CLI đọc đăng nhập của nó và hỏi máy chủ OpenAI. Email chỉ dùng để ghép tài khoản
// trong máy chủ văn phòng (lib/account-usage.js), không được trả nguyên vẹn ra trang.
const { spawn } = require('node:child_process');

const iso = sec => (Number.isFinite(+sec) && +sec > 0 ? new Date(+sec * 1000).toISOString() : null);
const pct = v => (Number.isFinite(+v) ? Math.max(0, Math.min(100, +v)) : null);

// Kết quả app-server → dạng quota mà trang Tài khoản AI và Tổng quan đang dùng.
function shape(account, limits, now) {
  const rl = (limits && limits.rateLimits) || {}, p = rl.primary || null, s = rl.secondary || null;
  const credits = (limits && limits.rateLimitResetCredits) || {};
  return {
    email: account && account.account && typeof account.account.email === 'string' ? account.account.email : null,
    plan: (rl.planType || (account && account.account && account.account.planType) || null),
    quota: p || s ? { primaryPct: p ? pct(p.usedPercent) : null, primaryResetsAt: p ? iso(p.resetsAt) : null, primaryWindowMin: p ? +p.windowDurationMins || null : null, secondaryPct: s ? pct(s.usedPercent) : null, secondaryResetsAt: s ? iso(s.resetsAt) : null, secondaryWindowMin: s ? +s.windowDurationMins || null : null, observedAt: new Date(now).toISOString(), live: true } : null,
    resetCredits: Number.isFinite(+credits.availableCount) ? +credits.availableCount : null,
    limitReached: !!(rl.rateLimitReachedType || (limits && limits.ordinaryUsageAllowed === false)),
  };
}

function ask(binary, home, { timeoutMs, launch, now }) {
  return new Promise(resolve => {
    let child, done = false, buf = '', id = 0; const wait = new Map();
    const finish = v => { if (done) return; done = true; clearTimeout(timer); try { child.kill(); } catch {} resolve(v); };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try { child = launch(binary, ['app-server'], { env: { ...process.env, CODEX_HOME: home }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); }
    catch { return finish(null); }
    if (child.stdin) child.stdin.on('error', () => {});
    if (child.stdout) child.stdout.on('error', () => {});
    child.on('error', () => finish(null)); child.on('exit', () => finish(null));
    const send = (method, params) => new Promise(res => { const i = ++id; wait.set(i, res); try { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i, method, params }) + '\n'); } catch { res(null); } });
    child.stdout.on('data', c => {
      buf += c; if (buf.length > 1 << 20) return finish(null);
      let n; while ((n = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, n); buf = buf.slice(n + 1); let m; try { m = JSON.parse(line); } catch { continue; } if (m && m.id && wait.has(m.id)) { wait.get(m.id)(m.error ? null : m.result); wait.delete(m.id); } }
    });
    (async () => {
      if (!(await send('initialize', { clientInfo: { name: 'van-phong-ai', version: '1.0.0' } }))) return finish(null);
      try { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n'); } catch {}
      const [account, limits] = await Promise.all([send('account/read', {}), send('account/rateLimits/read', null)]);
      finish(account || limits ? shape(account, limits, now()) : null);
    })();
  });
}

const cache = new Map(); // thư mục -> { at, promise }
// null khi chưa cài Codex CLI, thư mục chưa đăng nhập hoặc Codex không trả lời trong thời hạn.
function liveAccount(home, { binary, cacheMs = 90000, timeoutMs = 15000, launch = spawn, now = Date.now } = {}) {
  if (!binary || typeof home !== 'string' || !home) return Promise.resolve(null);
  const hit = cache.get(home);
  if (hit && Date.now() - hit.at < cacheMs) return hit.promise;
  const promise = ask(binary, home, { timeoutMs, launch, now });
  if (!cache.has(home) && cache.size >= 32) {
    const cut = Date.now() - Math.max(cacheMs, 90000);
    for (const [k, v] of cache) if (v.at < cut) cache.delete(k);
    if (cache.size >= 64) cache.delete(cache.keys().next().value);
  }
  cache.set(home, { at: Date.now(), promise });
  promise.then(v => { if (!v && cache.get(home)?.promise === promise) cache.delete(home); });
  return promise;
}

module.exports = { liveAccount, shape };
