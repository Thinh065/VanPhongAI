'use strict';
// Lượng token theo từng tài khoản AI. Chỉ đọc, không ghi, không gửi đi đâu.
//  - 9Router: SQLite cục bộ (node:sqlite, chỉ đọc). Chỉ chọn cột đếm token/trạng thái; KHÔNG đọc cột `data` (token đăng nhập) hay `apiKey`.
//  - Codex CLI: nhật ký phiên <home>/sessions/**/*.jsonl (sự kiện token_count + rate_limits). KHÔNG đọc auth.json hay nội dung hội thoại.
//  - Lượt do văn phòng gửi đi (runs/*.json) và harness (state.json): số usage + tài khoản/hồ sơ đã dùng.
// Kết quả chỉ chứa số liệu, tên thư mục cuối và email đã che; không có đường dẫn đầy đủ, token hay nội dung.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { StringDecoder } = require('node:string_decoder');

const DAY = 86400000, SCAN_DAYS = 8, LIMITS = { sessionFiles: 600, sessionBytes: 600 * 1024 * 1024, runFiles: 4000, carry: 8 << 20, seekAbove: 64 << 20, routerRows: 400000 };
const DEFAULT_CACHE_MS = 60000;
const RATE_TEXT = /429|rate.?limit|usage.?limit|too many requests|hạn mức|giới hạn tốc độ/i;

const blank = () => ({ input: 0, cached: 0, output: 0, requests: 0 });
const num = v => (Number.isFinite(+v) && +v > 0 ? Math.round(+v) : 0);
const pad = n => String(n).padStart(2, '0');
const dateKey = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 10);
const normPath = p => { const r = path.resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
const iso = t => (t ? new Date(t).toISOString() : null);

// Tên hiển thị cho một tài khoản đã ghép theo email: giữ 2 ký tự đầu và 4 ký tự cuối phần trước @ ("tr…2004@gmail.com"),
// đủ để chủ máy phân biệt các tài khoản cùng tiền tố mà không hiện nguyên email.
function displayEmail(email) {
  if (typeof email !== 'string') return null;
  const at = email.lastIndexOf('@'); if (at < 1) return null;
  const local = email.slice(0, at), domain = email.slice(at + 1).slice(0, 80);
  return (local.length > 8 ? local.slice(0, 2) + '…' + local.slice(-4) : local.slice(0, 1) + '…') + '@' + domain;
}

// Email che còn đủ để phân biệt: "tr***@gmail.com". Không có email thì trả null.
function maskEmail(email) {
  if (typeof email !== 'string') return null;
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return null;
  const local = email.slice(0, at), domain = email.slice(at + 1).slice(0, 80);
  return local.slice(0, local.length > 2 ? 2 : 1) + '***@' + domain;
}

class Account {
  constructor(id, label, kind, provider, extra = {}) {
    Object.assign(this, { id, label, kind, provider, today: blank(), last7d: blank(), total: blank(), errors7d: 0, rateLimited7d: 0, lastUsedAt: 0, quota: null, sources: new Map(), ...extra });
  }
  source(name) {
    let s = this.sources.get(name);
    if (!s) this.sources.set(name, (s = { name, today: blank(), last7d: blank(), total: blank() }));
    return s;
  }
  // Cộng một ngày (khóa YYYY-MM-DD theo giờ máy) của một nguồn.
  addDay(ctx, name, key, u, lastT, { errors = 0, limited = 0, skipTotal = false } = {}) {
    const s = this.source(name), put = (a, b) => { a.input += b.input; a.cached += b.cached; a.output += b.output; a.requests += b.requests; };
    const parts = [];
    if (!skipTotal) parts.push('total');
    if (key >= ctx.key7) parts.push('last7d');
    if (key === ctx.today) parts.push('today');
    for (const p of parts) { put(this[p], u); put(s[p], u); }
    if (key >= ctx.key7) { this.errors7d += errors; this.rateLimited7d += limited; }
    if (lastT > this.lastUsedAt) this.lastUsedAt = lastT;
  }
  addTotal(name, u, lastT) {
    const s = this.source(name);
    for (const p of [this, s]) { p.total.input += u.input; p.total.cached += u.cached; p.total.output += u.output; p.total.requests += u.requests; }
    if (lastT > this.lastUsedAt) this.lastUsedAt = lastT;
  }
  hasData() { return this.total.requests > 0 || this.last7d.requests > 0 || this.errors7d > 0; }
  pub() {
    const o = { id: this.id, label: this.label, kind: this.kind, provider: this.provider };
    if (this.maskedEmail) o.maskedEmail = this.maskedEmail;
    if (this.overlap) o.overlap = true;
    if (this.channels) o.channels = this.channels;
    if (this.plan) o.plan = this.plan;
    if (this.resetCredits != null) o.resetCredits = this.resetCredits;
    if (this.limitReached) o.limitReached = true;
    Object.assign(o, { today: this.today, last7d: this.last7d, total: this.total, errors7d: this.errors7d, rateLimited7d: this.rateLimited7d, lastUsedAt: iso(this.lastUsedAt) });
    if (this.quota) o.quota = this.quota;
    o.sources = [...this.sources.values()];
    return o;
  }
}

// ---------- 9Router ----------
function readRouter(file, ctx, notes) {
  if (!file || !fs.existsSync(file)) { notes.push('Chưa thấy cơ sở dữ liệu 9Router trên máy này nên chưa có số liệu theo tài khoản 9Router.'); return null; }
  let sqlite;
  try { sqlite = require('node:sqlite'); } catch { notes.push('Bản Node này không có mô-đun SQLite nên chưa đọc được số liệu 9Router.'); return null; }
  let db;
  try {
    db = new sqlite.DatabaseSync(file, { readOnly: true });
    try { db.exec('PRAGMA busy_timeout = 1500'); } catch {}
    // Cột liệt kê tường minh: không có `data` (token đăng nhập), `apiKey`, `meta`.
    const conns = db.prepare('SELECT id, provider, authType, email, priority, isActive FROM providerConnections ORDER BY priority, createdAt').all();
    const cachedExpr = 'CASE WHEN json_valid(tokens) THEN COALESCE(json_extract(tokens, \'$.cached_tokens\'), 0) ELSE 0 END';
    const totals = db.prepare('SELECT connectionId, provider, COUNT(*) AS n, SUM(promptTokens) AS p, SUM(completionTokens) AS o, SUM(' + cachedExpr + ') AS c, MAX(timestamp) AS last FROM usageHistory GROUP BY connectionId, provider').all();
    const recent = db.prepare('SELECT timestamp, connectionId, provider, promptTokens, completionTokens, status, ' + cachedExpr + ' AS cached FROM usageHistory WHERE timestamp >= ? ORDER BY timestamp LIMIT ' + LIMITS.routerRows).all(new Date(ctx.from7Ms - DAY).toISOString());
    const accounts = new Map();
    const get = (connId, provider) => {
      const id = '9router:' + hash(connId || 'none');
      let a = accounts.get(id);
      if (!a) {
        const c = conns.find(x => x.id === connId);
        const masked = c ? maskEmail(c.email) : null;
        const prov = c ? c.provider : provider || '9router';
        a = new Account(id, prov + ' · ' + (masked || (c ? 'tài khoản ' + (conns.indexOf(c) + 1) : 'kết nối đã xóa')), '9router', prov, { maskedEmail: masked, email: c && typeof c.email === 'string' ? c.email : null, order: c ? conns.indexOf(c) : 999 });
        accounts.set(id, a);
      }
      return a;
    };
    for (const c of conns) get(c.id, c.provider);
    const ms = v => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : 0; };
    const cut = (p, c) => { const cc = Math.min(num(c), num(p)); return { input: num(p) - cc, cached: cc }; };
    for (const r of totals) { const a = get(r.connectionId, r.provider), x = cut(r.p, r.c); a.addTotal('9Router · mọi lượt qua cổng', { ...x, output: num(r.o), requests: num(r.n) }, ms(r.last)); }
    for (const r of recent) {
      const a = get(r.connectionId, r.provider), t = ms(r.timestamp), x = cut(r.promptTokens, r.cached), st = String(r.status == null ? '' : r.status).trim().toLowerCase();
      const ok = st === '' || /^(ok|success|succeeded|completed|2\d\d)$/.test(st), limited = !ok && RATE_TEXT.test(st);
      a.addDay(ctx, '9Router · mọi lượt qua cổng', dateKey(t), { ...x, output: num(r.completionTokens), requests: 1 }, t, { errors: ok ? 0 : 1, limited: limited ? 1 : 0, skipTotal: true });
    }
    if (recent.length >= LIMITS.routerRows) notes.push('Số lượt 9Router trong 7 ngày quá lớn nên chỉ tính phần đầu; số 7 ngày có thể thiếu.');
    return [...accounts.values()];
  } catch (error) {
    const busy = /locked|busy/i.test(String(error && error.message));
    notes.push(busy ? 'Cơ sở dữ liệu 9Router đang bận hoặc bị khóa; thử lại sau ít giây.' : 'Không đọc được cơ sở dữ liệu 9Router (định dạng khác dự kiến hoặc thiếu quyền đọc).');
    return null;
  } finally { try { if (db) db.close(); } catch {} }
}

// ---------- Codex CLI: nhật ký phiên ----------
const fileCache = new Map(); // đường dẫn -> { size, mtimeMs, days, quota }
function walkSessions(dir, fromMs, out, depth = 0) {
  let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) { if (depth < 5) walkSessions(p, fromMs, out, depth + 1); continue; }
    if (!e.isFile() || !e.name.endsWith('.jsonl')) continue;
    let st; try { st = fs.statSync(p); } catch { continue; }
    if (st.mtimeMs >= fromMs) out.push({ file: p, size: st.size, mtimeMs: st.mtimeMs });
  }
}
const TS = /"timestamp":"([^"]+)"/;
// Nhật ký ghi theo thứ tự thời gian: tìm nhị phân vị trí gần dòng đầu tiên không cũ hơn mốc fromMs (như lib/perf.js), để khỏi đọc cả file hàng trăm MB.
function seekTime(file, size, fromMs) {
  const fd = fs.openSync(file, 'r'), b = Buffer.alloc(1 << 18);
  try {
    let lo = 0, hi = size;
    while (hi - lo > 1 << 20) {
      const mid = Math.floor((lo + hi) / 2), n = fs.readSync(fd, b, 0, b.length, mid), text = b.subarray(0, n).toString('utf8'), nl = text.indexOf('\n');
      const m = nl >= 0 && TS.exec(text.slice(nl + 1, nl + 1 + 65536)), t = m ? Date.parse(m[1]) : NaN;
      if (!t) { lo = mid; continue; }
      if (t < fromMs) lo = mid; else hi = mid;
    }
    return lo;
  } finally { fs.closeSync(fd); }
}
// Cộng token_count theo ngày: hiệu của tổng dồn giữa hai sự kiện liên tiếp trong cùng phiên (như lib/perf.js).
function scanSession(file, size, fromMs) {
  const days = new Map(); let quota = null, prev = null;
  const fd = fs.openSync(file, 'r'), buf = Buffer.allocUnsafe(1 << 22), dec = new StringDecoder('utf8');
  const start = size > LIMITS.seekAbove ? seekTime(file, size, fromMs) : 0;
  let carry = '', skipping = start > 0, pos = start; // bắt đầu giữa file thì bỏ dòng dở đầu tiên
  const line = text => {
    if (!text.includes('"token_count"')) return;
    let j; try { j = JSON.parse(text); } catch { return; }
    const p = j && j.payload, t = Date.parse((j && j.timestamp) || '');
    if (!p || p.type !== 'token_count' || !t) return;
    const rl = p.rate_limits;
    if (rl && rl.primary && (!quota || t >= quota.observedAt)) {
      const sec = rl.secondary || {}, pr = rl.primary;
      quota = { primaryPct: Number.isFinite(+pr.used_percent) ? +pr.used_percent : null, primaryResetsAt: pr.resets_at ? iso(pr.resets_at * 1000) : null, secondaryPct: Number.isFinite(+sec.used_percent) ? +sec.used_percent : null, secondaryResetsAt: sec.resets_at ? iso(sec.resets_at * 1000) : null, primaryWindowMin: num(pr.window_minutes) || null, secondaryWindowMin: num(sec.window_minutes) || null, observedAt: t };
    }
    const tot = p.info && p.info.total_token_usage; if (!tot) return;
    const before = prev; prev = tot;
    let d;
    if (before && num(tot.total_tokens) >= num(before.total_tokens)) d = { input_tokens: num(tot.input_tokens) - num(before.input_tokens), cached_input_tokens: num(tot.cached_input_tokens) - num(before.cached_input_tokens), output_tokens: num(tot.output_tokens) - num(before.output_tokens) };
    else d = p.info.last_token_usage || null; // phiên mới hoặc bộ đếm đặt lại
    if (!d || !(num(d.input_tokens) + num(d.output_tokens)) || t < fromMs) return;
    const cached = Math.min(num(d.cached_input_tokens), num(d.input_tokens)), key = dateKey(t);
    const b = days.get(key) || { input: 0, cached: 0, output: 0, requests: 0, last: 0 };
    b.input += num(d.input_tokens) - cached; b.cached += cached; b.output += num(d.output_tokens); b.requests += 1; if (t > b.last) b.last = t;
    days.set(key, b);
  };
  try {
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, pos)) > 0; pos += n) {
      const parts = (carry + dec.write(buf.subarray(0, n))).split('\n'); carry = parts.pop();
      for (const l of parts) { if (skipping) { skipping = false; continue; } line(l); }
      if (carry.length > LIMITS.carry) { carry = ''; skipping = true; } // dòng khổng lồ: bỏ qua
    }
    if (!skipping && carry) line(carry);
  } finally { fs.closeSync(fd); }
  return { days, quota };
}
async function scanHome(home, ctx, notes) {
  const files = []; walkSessions(path.join(home, 'sessions'), ctx.scanFromMs, files);
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  let bytes = 0, used = 0, skipped = 0; const days = new Map(); let quota = null;
  for (const f of files) {
    const cost = f.size > LIMITS.seekAbove ? LIMITS.seekAbove : f.size; // file lớn chỉ đọc phần trong cửa sổ 8 ngày
    if (used >= LIMITS.sessionFiles || bytes + cost > LIMITS.sessionBytes) { skipped++; continue; }
    bytes += cost; used++;
    let c = fileCache.get(f.file);
    if (!c || c.size !== f.size || c.mtimeMs !== f.mtimeMs) {
      try { c = { size: f.size, mtimeMs: f.mtimeMs, ...scanSession(f.file, f.size, ctx.scanFromMs) }; fileCache.set(f.file, c); } catch { continue; }
      await new Promise(r => setImmediate(r)); // nhường cho máy chủ trả lời các yêu cầu khác
    }
    for (const [k, b] of c.days) { const x = days.get(k) || { input: 0, cached: 0, output: 0, requests: 0, last: 0 }; x.input += b.input; x.cached += b.cached; x.output += b.output; x.requests += b.requests; x.last = Math.max(x.last, b.last); days.set(k, x); }
    if (c.quota && (!quota || c.quota.observedAt >= quota.observedAt)) quota = c.quota;
  }
  if (skipped) notes.push('Có ' + skipped + ' file nhật ký Codex bị bỏ qua vì vượt giới hạn quét; số Codex có thể thiếu.');
  return { days, quota, files: files.length };
}

// ---------- Lượt do văn phòng gửi đi ----------
const summaries = new Map(); // đường dẫn -> { size, mtimeMs, value }
function cachedJson(file, make) {
  let st; try { st = fs.statSync(file); } catch { return null; }
  const c = summaries.get(file);
  if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.value;
  let raw; try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  const value = make(raw); summaries.set(file, { size: st.size, mtimeMs: st.mtimeMs, value });
  return value;
}
function usageOf(u) {
  if (!u || typeof u !== 'object') return null;
  const inTok = num(u.input_tokens), cached = Math.min(num(u.cached_input_tokens), inTok), out = num(u.output_tokens);
  return inTok + out ? { input: inTok - cached, cached, output: out, requests: 1 } : null;
}
function readRuns(store, notes) {
  const rows = []; let dirs = [];
  try { dirs = fs.readdirSync(store, { withFileTypes: true }).filter(e => e.isDirectory() && e.name !== 'harness'); } catch { return rows; }
  let seen = 0;
  for (const d of dirs) {
    let names; try { names = fs.readdirSync(path.join(store, d.name, 'runs')); } catch { continue; }
    for (const n of names) {
      if (!/^run-[\w-]+\.json$/.test(n)) continue;
      if (++seen > LIMITS.runFiles) { notes.push('Có quá nhiều lượt giao việc đã lưu; chỉ tính ' + LIMITS.runFiles + ' lượt đầu.'); return rows; }
      const v = cachedJson(path.join(store, d.name, 'runs', n), t => {
        const when = Date.parse(t.finishedAt || t.startedAt || t.createdAt || '');
        const text = (typeof t.error === 'string' ? t.error : t.error && t.error.message) || '';
        return { t: Number.isFinite(when) ? when : 0, profile: typeof t.profile === 'string' ? t.profile : null, provider: typeof t.provider === 'string' ? t.provider : 'codex-cli', usage: usageOf(t.usage), failed: t.status === 'failed' || (!!text && t.status !== 'cancelled'), limited: RATE_TEXT.test(String(text)) };
      });
      if (v && v.t) rows.push(v);
    }
  }
  return rows;
}
function readHarness(store) {
  const rows = []; let dirs = [];
  try { dirs = fs.readdirSync(path.join(store, 'harness'), { withFileTypes: true }).filter(e => e.isDirectory() && /^run-/.test(e.name)); } catch { return rows; }
  for (const d of dirs) {
    const list = cachedJson(path.join(store, 'harness', d.name, 'state.json'), s => {
      const plan = (s && s.plan) || {}, accounts = plan.accounts && typeof plan.accounts === 'object' ? plan.accounts : {}, out = [];
      for (const [id, entry] of Object.entries((s && s.tasks) || {})) {
        const task = Array.isArray(plan.tasks) ? plan.tasks.find(x => x && x.id === id) : null, account = (task && task.account) || entry.account;
        for (const a of Array.isArray(entry.attempts) ? entry.attempts : []) {
          const w = a && a.worker; if (!w) continue;
          const when = Date.parse(a.finishedAt || ''), errText = Array.isArray(w.errors) ? w.errors.join(' ') : '';
          out.push({ t: Number.isFinite(when) ? when : 0, home: typeof accounts[account] === 'string' ? accounts[account] : null, usage: usageOf(w.usage), failed: !!w.status && w.status !== 'completed', limited: RATE_TEXT.test(errText) });
        }
      }
      return out;
    });
    if (list) rows.push(...list);
  }
  return rows;
}

// ---------- gộp ----------
let cache = null;
// live(thư mục Codex) ⇒ { email, plan, quota, resetCredits, limitReached } | null (lib/codex-live.js). Có live thì hạn mức là số trực tiếp
// và các nguồn (Codex CLI, 9Router) của cùng một email được gộp thành một thẻ.
async function collect({ store, configProfiles, appData, home, now, cacheMs = DEFAULT_CACHE_MS, live = null } = {}) {
  const t0 = now instanceof Date ? +now : Number.isFinite(+now) && now != null ? +now : Date.now();
  const userHome = home || os.homedir(), data = appData || process.env.APPDATA || path.join(userHome, 'AppData', 'Roaming');
  const profiles = Array.isArray(configProfiles) ? configProfiles.filter(p => p && typeof p === 'object') : [];
  const cacheKey = JSON.stringify([store || '', userHome, data, profiles.map(p => [p.id, p.provider, p.home || '']), !!live]);
  if (cacheMs > 0 && cache && cache.key === cacheKey && Date.now() - cache.at < cacheMs && Math.abs(cache.t0 - t0) < cacheMs) return cache.value;

  const day0 = new Date(t0); day0.setHours(0, 0, 0, 0);
  const d7 = new Date(day0); d7.setDate(d7.getDate() - 6);
  const ctx = { today: dateKey(t0), key7: dateKey(d7), from7Ms: +d7, scanFromMs: t0 - SCAN_DAYS * DAY };
  const notes = [], accounts = [];

  // Danh sách thư mục Codex: mặc định ~/.codex, thư mục khai báo trong hồ sơ, rồi thư mục harness đã dùng.
  const homes = new Map(), names = new Map();
  const addHome = dir => {
    const k = normPath(dir); if (homes.has(k)) return homes.get(k);
    const base = path.basename(dir) || 'codex', n = (names.get(base) || 0) + 1; names.set(base, n);
    const acc = new Account('codex:' + hash(k), 'Codex · ' + base + (n > 1 ? ' (' + n + ')' : ''), 'codex-cli', 'codex', { dir, order: homes.size });
    homes.set(k, acc); return acc;
  };
  const defaultHome = addHome(path.join(userHome, '.codex'));
  const profileHome = new Map(); // id hồ sơ -> tài khoản Codex
  // A home declared in a profile is a known account: show its card even before it has any usage.
  for (const p of profiles) if (p.provider === 'codex-cli') { const acc = p.home && path.isAbsolute(String(p.home)) ? addHome(String(p.home)) : defaultHome; acc.listed = true; profileHome.set(p.id, acc); }
  const runs = store ? readRuns(store, notes) : [], harness = store ? readHarness(store) : [];
  for (const h of harness) if (h.home && path.isAbsolute(h.home)) addHome(h.home);

  const routerAccounts = readRouter(path.join(data, '9router', 'db', 'data.sqlite'), ctx, notes);

  // Nhật ký phiên Codex.
  for (const acc of homes.values()) {
    if (!fs.existsSync(path.join(acc.dir, 'sessions'))) { if (acc.order) notes.push('Thư mục Codex "' + path.basename(acc.dir) + '" chưa có nhật ký phiên nào.'); continue; }
    acc.listed = true;
    const scan = await scanHome(acc.dir, ctx, notes);
    for (const [k, b] of scan.days) acc.addDay(ctx, 'Phiên Codex tương tác', k, b, b.last);
    if (scan.quota) { const q = scan.quota; acc.quota = { primaryPct: q.primaryPct, primaryResetsAt: q.primaryResetsAt, secondaryPct: q.secondaryPct, secondaryResetsAt: q.secondaryResetsAt, primaryWindowMin: q.primaryWindowMin, secondaryWindowMin: q.secondaryWindowMin, observedAt: iso(q.observedAt) }; }
  }
  // Hạn mức trực tiếp và email của từng thư mục Codex (chạy song song; thư mục nào không trả lời thì giữ số từ nhật ký).
  if (live) await Promise.all([...homes.values()].map(async acc => {
    let info = null; try { info = await live(acc.dir); } catch {}
    if (!info) return;
    acc.email = info.email || null; acc.plan = info.plan || null; acc.resetCredits = info.resetCredits; acc.limitReached = !!info.limitReached;
    if (info.quota) acc.quota = info.quota;
    acc.listed = true;
  }));
  // Lượt văn phòng giao việc + harness.
  let routerRuns = null;
  const routerRunAccount = () => routerRuns || (routerRuns = new Account('9router:runs', '9Router · lượt của văn phòng (tổng)', '9router', 'http-router', { overlap: !!routerAccounts, order: 1000 }));
  for (const r of runs) {
    const acc = r.provider === 'http-router' ? routerRunAccount() : r.profile && profileHome.has(r.profile) ? profileHome.get(r.profile) : defaultHome;
    const name = r.provider === 'http-router' ? 'Văn phòng qua router' : 'Văn phòng giao việc';
    acc.addDay(ctx, name, dateKey(r.t), r.usage || blank(), r.t, { errors: r.failed ? 1 : 0, limited: r.limited ? 1 : 0 });
  }
  for (const h of harness) {
    if (!h.t) continue;
    const acc = h.home && path.isAbsolute(h.home) ? addHome(h.home) : defaultHome;
    acc.addDay(ctx, 'Harness', dateKey(h.t), h.usage || blank(), h.t, { errors: h.failed ? 1 : 0, limited: h.limited ? 1 : 0 });
  }
  // Lượt không có usage (lỗi sớm) vẫn tính số lần lỗi nhưng không tính vào số lượt có token.
  for (const acc of homes.values()) if (acc.listed || acc.hasData()) accounts.push(acc);
  if (routerAccounts) accounts.push(...routerAccounts);
  if (routerRuns) {
    accounts.push(routerRuns);
    notes.push(routerAccounts
      ? 'Lượt văn phòng gửi qua 9Router không phân bổ được theo tài khoản con; mục "lượt của văn phòng" chỉ để đối chiếu, các lượt này đã nằm trong số của các tài khoản 9Router phía trên nên không cộng vào tổng.'
      : 'Lượt văn phòng gửi qua 9Router không phân bổ được theo tài khoản con (chưa đọc được cơ sở dữ liệu 9Router).');
  }
  // Gộp theo email: một tài khoản thật dùng qua Codex CLI và qua 9Router là một thẻ, các kênh nằm trong "Chi tiết theo nguồn".
  if (live) {
    const groups = new Map();
    for (const a of accounts) if (a.email && !a.overlap) { const k = a.email.toLowerCase(); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); }
    for (const [k, group] of groups) {
      const channel = a => a.kind === '9router' ? '9Router' : 'Codex CLI · ' + path.basename(a.dir || '');
      const codexSide = group.find(a => a.kind === 'codex-cli');
      const m = new Account('acct:' + hash(k), displayEmail(group[0].email), 'account', codexSide ? 'codex' : group[0].provider, { order: Math.min(...group.map(a => a.order || 0)), channels: group.map(channel), maskedEmail: maskEmail(group[0].email) });
      for (const a of group) {
        for (const p of ['today', 'last7d', 'total']) for (const f of ['input', 'cached', 'output', 'requests']) m[p][f] += a[p][f];
        m.errors7d += a.errors7d; m.rateLimited7d += a.rateLimited7d; m.lastUsedAt = Math.max(m.lastUsedAt, a.lastUsedAt);
        for (const src of a.sources.values()) { const t = m.source(group.length > 1 ? channel(a) + ' · ' + src.name : src.name); for (const p of ['today', 'last7d', 'total']) for (const f of ['input', 'cached', 'output', 'requests']) t[p][f] += src[p][f]; }
        if (a.quota && (!m.quota || a.quota.live)) m.quota = a.quota;
        if (a.plan) m.plan = a.plan; if (a.resetCredits != null) m.resetCredits = a.resetCredits; if (a.limitReached) m.limitReached = true;
      }
      for (const a of group) accounts.splice(accounts.indexOf(a), 1);
      accounts.push(m);
      const dirs = group.filter(a => a.kind === 'codex-cli').map(a => path.basename(a.dir || ''));
      if (dirs.length > 1) notes.push('Các thư mục Codex ' + dirs.join(', ') + ' đang đăng nhập cùng tài khoản ' + m.label + ' nên được gộp vào một thẻ. Muốn dùng tài khoản khác, đăng nhập lại một thư mục bằng tài khoản đó.');
    }
  }
  // Hai tài khoản che ra cùng một nhãn (cùng hai chữ đầu và tên miền) thì đánh số theo thứ tự ưu tiên trong 9Router.
  const seen = new Map(); for (const x of accounts) seen.set(x.label, (seen.get(x.label) || 0) + 1);
  for (const x of accounts) if (seen.get(x.label) > 1) x.label += ' #' + ((x.order || 0) + 1);
  const total = a => a.last7d.input + a.last7d.cached + a.last7d.output;
  const rank = a => a.overlap ? 3 : a.kind === 'account' ? 0 : a.kind === 'codex-cli' ? 1 : 2;
  accounts.sort((a, b) => rank(a) - rank(b) || total(b) - total(a) || (a.order || 0) - (b.order || 0));
  const value = { generatedAt: new Date(t0).toISOString(), accounts: accounts.map(a => a.pub()), notes: [...new Set(notes)] };
  cache = { key: cacheKey, at: Date.now(), t0, value };
  return value;
}

// ---------- Tín hiệu cho hồ sơ "Tự chọn" (chỉ đọc, dùng lại phần quét ở trên) ----------
const quotaCache = new Map(); // thư mục -> { at, value }
// Hạn mức mới nhất ghi trong nhật ký phiên của một thư mục Codex; null nếu chưa có số liệu. Không đọc auth.json.
async function codexQuota(homeDir, { now, cacheMs = 30000 } = {}) {
  if (typeof homeDir !== 'string' || !path.isAbsolute(homeDir)) return null;
  const t0 = now instanceof Date ? +now : Number.isFinite(+now) && now != null ? +now : Date.now(), key = normPath(homeDir), hit = quotaCache.get(key);
  if (cacheMs > 0 && hit && Date.now() - hit.at < cacheMs) return hit.value;
  let value = null;
  if (fs.existsSync(path.join(homeDir, 'sessions'))) {
    const scan = await scanHome(homeDir, { scanFromMs: t0 - SCAN_DAYS * DAY }, []), q = scan.quota;
    if (q) value = { primaryPct: q.primaryPct, primaryResetsAt: q.primaryResetsAt, secondaryPct: q.secondaryPct, secondaryResetsAt: q.secondaryResetsAt, primaryWindowMin: q.primaryWindowMin, secondaryWindowMin: q.secondaryWindowMin, observedAt: iso(q.observedAt) };
  }
  quotaCache.set(key, { at: Date.now(), value });
  return value;
}
// Token văn phòng đã dùng từ mốc sinceMs, cộng theo id hồ sơ (lượt cũ không ghi hồ sơ nằm ở khóa ''). Đếm như collect: input + cached + output.
function officeTokens(store, sinceMs) {
  const out = {};
  for (const r of store ? readRuns(store, []) : []) {
    if (r.t < sinceMs || !r.usage) continue;
    const k = r.profile || ''; out[k] = (out[k] || 0) + r.usage.input + r.usage.cached + r.usage.output;
  }
  return out;
}

module.exports = { collect, maskEmail, displayEmail, codexQuota, officeTokens };
