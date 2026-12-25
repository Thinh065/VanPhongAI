'use strict';
// Lượng token và trạng thái tài khoản AI cục bộ trên máy (Antigravity/Gemini, Claude Code, OpenAI Codex).
// Chỉ đọc, không ghi, không gửi đi đâu, không dùng 9Router.
// BẤT BIẾN AN TOÀN:
// - KHÔNG mở/đọc auth.json, oauth_creds.json hay .credentials.json.
// - Kết quả chỉ chứa số liệu, gói (Business/Pro...), tên thư mục cuối và email đã che; không có đường dẫn đầy đủ, token hay nội dung hội thoại.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { StringDecoder } = require('node:string_decoder');

const DAY = 86400000, SCAN_DAYS = 8;
const LIMITS = { sessionFiles: 600, sessionBytes: 600 * 1024 * 1024, claudeBytes: 220 * 1024 * 1024, claudeSeekAbove: 12 << 20, runFiles: 4000, carry: 8 << 20, seekAbove: 64 << 20, claudeIds: 15000, brainDirs: 90 };
const DEFAULT_CACHE_MS = 60000;
const RATE_TEXT = /429|rate.?limit|usage.?limit|5-hour limit|too many requests|hạn mức|giới hạn tốc độ/i;

const PROVIDER_NAMES = {
  antigravity: 'Antigravity',
  claude: 'Claude Code',
  codex: 'OpenAI Codex',
  'gemini-cli': 'Gemini CLI',
};

function providerTitle(provider) {
  const k = String(provider || '').trim().toLowerCase();
  if (!k) return 'AI';
  return PROVIDER_NAMES[k] || k.slice(0, 32).replace(/(^|[-_])([a-z])/g, (_, sep, ch) => (sep ? ' ' : '') + ch.toUpperCase());
}

function normalizePlanLabel(plan) {
  const k = String(plan || '').trim().toLowerCase().replace(/^claude_/, '');
  if (!k || k === 'unknown') return null;
  if (k === 'team' || k === 'business' || k === 'enterprise') return 'Business';
  if (k === 'max' || k.startsWith('max_')) return 'Max';
  if (k === 'pro') return 'Pro';
  if (k === 'plus') return 'Plus';
  if (k === 'free') return 'Free';
  return k.slice(0, 20).replace(/^\w/, c => c.toUpperCase());
}

function planPriority(plan) {
  const lbl = normalizePlanLabel(plan);
  if (lbl === 'Business') return 5;
  if (lbl === 'Max') return 4;
  if (lbl === 'Pro') return 3;
  if (lbl === 'Plus') return 2;
  if (lbl === 'Free') return 1;
  return 0;
}

function nextWeeklyResetMs(nowMs, anchorMs = 0) {
  const W = 7 * DAY;
  if (anchorMs > 0 && anchorMs < nowMs) {
    const steps = Math.max(1, Math.ceil((nowMs - anchorMs) / W));
    const next = anchorMs + steps * W;
    return next <= nowMs ? next + W : next;
  }
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  const dow = d.getDay(); // 0=CN, 1=Thứ 2
  const daysUntilMon = dow === 1 ? 7 : ((8 - dow) % 7 || 7);
  d.setDate(d.getDate() + daysUntilMon);
  return +d;
}

function buildRollingQuota({ provider, plan, win5h, win7d, hitLimitAt = 0, cycleAnchorMs = 0, nowMs }) {
  const lbl = normalizePlanLabel(plan);
  const weight = w => (w.input || 0) + Math.round((w.cached || 0) * 0.08) + (w.output || 0) * 5;
  let cap5h = 25000000, cap7d = 250000000;
  if (provider === 'claude') {
    if (lbl === 'Business' || lbl === 'Max') { cap5h = 45000000; cap7d = 450000000; }
    else { cap5h = 18000000; cap7d = 175000000; }
  } else if (provider === 'antigravity') {
    if (lbl === 'Business' || lbl === 'Max') { cap5h = 50000000; cap7d = 480000000; }
    else { cap5h = 32000000; cap7d = 300000000; }
  }
  const hit5h = hitLimitAt > 0 && (nowMs - hitLimitAt) < 5 * 3600000;
  const w5 = weight(win5h), w7 = weight(win7d);
  const used5h = hit5h ? 100 : (win5h.requests > 0 ? Math.min(99, Math.max(1, Math.round((w5 / cap5h) * 100))) : 0);
  const used7d = win7d.requests > 0 ? Math.min(99, Math.max(1, Math.round((w7 / cap7d) * 100))) : 0;
  const reset5hMs = hit5h ? (hitLimitAt + 5 * 3600000) : (win5h.oldestAt > 0 ? (win5h.oldestAt + 5 * 3600000) : (nowMs + 5 * 3600000));
  const reset7dMs = nextWeeklyResetMs(nowMs, cycleAnchorMs);
  return {
    primaryPct: used5h,
    primaryResetsAt: iso(reset5hMs),
    primaryWindowMin: 300,
    secondaryPct: used7d,
    secondaryResetsAt: iso(reset7dMs),
    secondaryWindowMin: 10080,
    observedAt: iso(nowMs),
    estimated: true,
    win5h: { total: (win5h.input || 0) + (win5h.cached || 0) + (win5h.output || 0), requests: win5h.requests || 0 },
    win7d: { total: (win7d.input || 0) + (win7d.cached || 0) + (win7d.output || 0), requests: win7d.requests || 0 },
  };
}

const blank = () => ({ input: 0, cached: 0, output: 0, requests: 0 });
const num = v => (Number.isFinite(+v) && +v > 0 ? Math.round(+v) : 0);
const pad = n => String(n).padStart(2, '0');
const dateKey = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 10);
const normPath = p => { const r = path.resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
const iso = t => (t ? new Date(t).toISOString() : null);

function displayEmail(email) {
  if (typeof email !== 'string') return null;
  const at = email.lastIndexOf('@'); if (at < 1) return null;
  const local = email.slice(0, at), domain = email.slice(at + 1).slice(0, 80);
  return (local.length > 8 ? local.slice(0, 2) + '…' + local.slice(-4) : local.slice(0, 1) + '…') + '@' + domain;
}

function maskEmail(email) {
  if (typeof email !== 'string') return null;
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return null;
  const local = email.slice(0, at), domain = email.slice(at + 1).slice(0, 80);
  return local.slice(0, local.length > 2 ? 2 : 1) + '***@' + domain;
}

class Account {
  constructor(id, label, kind, provider, extra = {}) {
    Object.assign(this, {
      id,
      label,
      kind,
      provider,
      today: blank(),
      last7d: blank(),
      total: blank(),
      dailyMap: new Map(),
      errors7d: 0,
      rateLimited7d: 0,
      lastUsedAt: 0,
      quota: null,
      lastModel: null,
      sources: new Map(),
      ...extra,
    });
  }
  source(name) {
    let s = this.sources.get(name);
    if (!s) this.sources.set(name, (s = { name, today: blank(), last7d: blank(), total: blank() }));
    return s;
  }
  addDay(ctx, name, key, u, lastT, { errors = 0, limited = 0, skipTotal = false } = {}) {
    const s = this.source(name), put = (a, b) => { a.input += b.input; a.cached += b.cached; a.output += b.output; a.requests += b.requests; };
    const parts = [];
    if (!skipTotal) parts.push('total');
    if (key >= ctx.key7) {
      parts.push('last7d');
      const prevDay = this.dailyMap.get(key) || 0;
      this.dailyMap.set(key, prevDay + u.input + u.cached + u.output);
    }
    if (key === ctx.today) parts.push('today');
    for (const p of parts) { put(this[p], u); put(s[p], u); }
    if (key >= ctx.key7) { this.errors7d += errors; this.rateLimited7d += limited; }
    if (lastT > this.lastUsedAt) this.lastUsedAt = lastT;
  }
  hasData() { return this.total.requests > 0 || this.last7d.requests > 0 || this.errors7d > 0; }
  pub(dayKeys = []) {
    const planLabel = normalizePlanLabel(this.plan);
    const o = { id: this.id, label: this.label, kind: this.kind, provider: this.provider, providerLabel: providerTitle(this.provider) };
    if (this.accountLabel) o.accountLabel = this.accountLabel;
    if (this.maskedEmail) o.maskedEmail = this.maskedEmail;
    if (this.active === false) o.active = false;
    if (this.channels) o.channels = this.channels;
    if (this.plan) o.plan = this.plan;
    if (planLabel) o.planLabel = planLabel;
    if (this.lastModel) o.lastModel = this.lastModel;
    if (typeof this.liveAuthLoggedIn === 'boolean') o.liveAuthLoggedIn = this.liveAuthLoggedIn;
    if (this.resetCredits != null) o.resetCredits = this.resetCredits;
    if (this.limitReached) o.limitReached = true;
    Object.assign(o, {
      today: this.today,
      last7d: this.last7d,
      total: this.total,
      daily7d: dayKeys.map(k => this.dailyMap.get(k) || 0),
      errors7d: this.errors7d,
      rateLimited7d: this.rateLimited7d,
      lastUsedAt: iso(this.lastUsedAt),
    });
    if (this.quota) o.quota = this.quota;
    o.sources = [...this.sources.values()];
    return o;
  }
}

// ---------- Codex CLI: nhật ký phiên ----------
const fileCache = new Map();
function walkJsonlFiles(dir, fromMs, out, depth = 0) {
  let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) { if (depth < 5) walkJsonlFiles(p, fromMs, out, depth + 1); continue; }
    if (!e.isFile() || !e.name.endsWith('.jsonl')) continue;
    let st; try { st = fs.statSync(p); } catch { continue; }
    if (st.mtimeMs >= fromMs) out.push({ file: p, size: st.size, mtimeMs: st.mtimeMs });
  }
}
const TS = /"timestamp":"([^"]+)"/;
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
function scanCodexSession(file, size, fromMs) {
  const days = new Map(); let quota = null, prev = null;
  const fd = fs.openSync(file, 'r'), buf = Buffer.allocUnsafe(1 << 22), dec = new StringDecoder('utf8');
  const start = size > LIMITS.seekAbove ? seekTime(file, size, fromMs) : 0;
  let carry = '', skipping = start > 0, pos = start;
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
    else d = p.info.last_token_usage || null;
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
      if (carry.length > LIMITS.carry) { carry = ''; skipping = true; }
    }
    if (!skipping && carry) line(carry);
  } finally { fs.closeSync(fd); }
  return { days, quota };
}
async function scanCodexHome(home, ctx, notes) {
  const files = []; walkJsonlFiles(path.join(home, 'sessions'), ctx.scanFromMs, files);
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  let bytes = 0, used = 0, skipped = 0; const days = new Map(); let quota = null;
  for (const f of files) {
    const cost = f.size > LIMITS.seekAbove ? LIMITS.seekAbove : f.size;
    if (used >= LIMITS.sessionFiles || bytes + cost > LIMITS.sessionBytes) { skipped++; continue; }
    bytes += cost; used++;
    let c = fileCache.get(f.file);
    if (!c || c.size !== f.size || c.mtimeMs !== f.mtimeMs) {
      try {
        if (!fileCache.has(f.file) && fileCache.size >= 1200) fileCache.delete(fileCache.keys().next().value);
        c = { size: f.size, mtimeMs: f.mtimeMs, ...scanCodexSession(f.file, f.size, ctx.scanFromMs) };
        fileCache.set(f.file, c);
      } catch { continue; }
      await new Promise(r => setImmediate(r));
    }
    for (const [k, b] of c.days) { const x = days.get(k) || { input: 0, cached: 0, output: 0, requests: 0, last: 0 }; x.input += b.input; x.cached += b.cached; x.output += b.output; x.requests += b.requests; x.last = Math.max(x.last, b.last); days.set(k, x); }
    if (c.quota && (!quota || c.quota.observedAt >= quota.observedAt)) quota = c.quota;
  }
  if (skipped) notes.push('Có ' + skipped + ' file nhật ký Codex bị bỏ qua vì vượt giới hạn quét; số Codex có thể thiếu.');
  return { days, quota, files: files.length };
}

// ---------- Claude Code CLI: nhật ký ~/.claude/projects/**/*.jsonl ----------
const claudeCache = new Map();
function scanClaudeFile(file, size, fromMs) {
  const days = new Map(), seenIds = new Set(), turns = [];
  let lastModel = null, lastModelAt = 0, hitLimitAt = 0;
  const fd = fs.openSync(file, 'r'), buf = Buffer.allocUnsafe(1 << 21), dec = new StringDecoder('utf8');
  const start = size > LIMITS.claudeSeekAbove ? seekTime(file, size, fromMs) : 0;
  let carry = '', skipping = start > 0, pos = start;
  const line = text => {
    if (text.includes('5-hour limit')) {
      const m = TS.exec(text), t = m ? Date.parse(m[1]) : 0;
      if (t > hitLimitAt) hitLimitAt = t;
    }
    if (!text.includes('"usage"') || !text.includes('"assistant"')) return;
    let j; try { j = JSON.parse(text); } catch { return; }
    if (j.type !== 'assistant') return;
    const m = j.message || {}, us = m.usage, t = Date.parse(j.timestamp || '');
    if (!us || !t || t < fromMs) return;
    const id = m.id || j.uuid;
    if (id) {
      if (seenIds.has(id)) return;
      if (seenIds.size < LIMITS.claudeIds) seenIds.add(id);
    }
    const inTok = num(us.input_tokens) + num(us.cache_creation_input_tokens);
    const cachedTok = num(us.cache_read_input_tokens);
    const outTok = num(us.output_tokens);
    if (!(inTok + cachedTok + outTok)) return;
    if (typeof m.model === 'string' && !m.model.startsWith('<') && t >= lastModelAt) {
      lastModel = m.model.slice(0, 48);
      lastModelAt = t;
    }
    if (turns.length < 10000) turns.push([t, inTok, cachedTok, outTok]);
    const key = dateKey(t);
    const b = days.get(key) || { input: 0, cached: 0, output: 0, requests: 0, last: 0, limited: 0 };
    b.input += inTok; b.cached += cachedTok; b.output += outTok; b.requests += 1;
    if (t > b.last) b.last = t;
    days.set(key, b);
  };
  try {
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, pos)) > 0; pos += n) {
      const parts = (carry + dec.write(buf.subarray(0, n))).split('\n'); carry = parts.pop();
      for (const l of parts) { if (skipping) { skipping = false; continue; } line(l); }
      if (carry.length > LIMITS.carry) { carry = ''; skipping = true; }
    }
    if (!skipping && carry) line(carry);
  } finally { fs.closeSync(fd); }
  return { days, turns, lastModel, lastModelAt, hitLimitAt };
}

async function scanClaudeProjects(claudeHome, ctx) {
  const projDir = path.join(claudeHome, 'projects');
  const files = []; walkJsonlFiles(projDir, ctx.scanFromMs, files);
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  let bytes = 0, used = 0, lastModel = null, lastModelAt = 0, hitLimitAt = 0;
  const days = new Map();
  const win5h = { input: 0, cached: 0, output: 0, requests: 0, oldestAt: 0 };
  const win7d = { input: 0, cached: 0, output: 0, requests: 0, oldestAt: 0 };
  for (const f of files) {
    const cost = Math.min(f.size, LIMITS.claudeSeekAbove);
    if (used >= LIMITS.sessionFiles || bytes + cost > LIMITS.claudeBytes) continue;
    bytes += cost; used++;
    let c = claudeCache.get(f.file);
    if (!c || c.size !== f.size || c.mtimeMs !== f.mtimeMs) {
      try {
        if (!claudeCache.has(f.file) && claudeCache.size >= 800) claudeCache.delete(claudeCache.keys().next().value);
        c = { size: f.size, mtimeMs: f.mtimeMs, ...scanClaudeFile(f.file, f.size, ctx.scanFromMs) };
        claudeCache.set(f.file, c);
      } catch { continue; }
      await new Promise(r => setImmediate(r));
    }
    for (const [k, b] of c.days) {
      const x = days.get(k) || { input: 0, cached: 0, output: 0, requests: 0, last: 0 };
      x.input += b.input; x.cached += b.cached; x.output += b.output; x.requests += b.requests; x.last = Math.max(x.last, b.last);
      days.set(k, x);
    }
    for (const [t, inT, caT, ouT] of c.turns || []) {
      if (t >= ctx.from7dMs && t <= ctx.t0 + 60000) {
        win7d.input += inT; win7d.cached += caT; win7d.output += ouT; win7d.requests += 1;
        if (!win7d.oldestAt || t < win7d.oldestAt) win7d.oldestAt = t;
      }
      if (t >= ctx.from5hMs && t <= ctx.t0 + 60000) {
        win5h.input += inT; win5h.cached += caT; win5h.output += ouT; win5h.requests += 1;
        if (!win5h.oldestAt || t < win5h.oldestAt) win5h.oldestAt = t;
      }
    }
    if (c.lastModel && c.lastModelAt >= lastModelAt) { lastModel = c.lastModel; lastModelAt = c.lastModelAt; }
    if (c.hitLimitAt > hitLimitAt) hitLimitAt = c.hitLimitAt;
  }
  return { days, files: files.length, lastModel, hitLimitAt, win5h, win7d };
}

// ---------- Antigravity / Gemini: nhật ký brain transcript.jsonl ----------
const brainCache = new Map();
function scanAntigravityTranscripts(userHome, ctx) {
  const brainDir = path.join(userHome, '.gemini', 'antigravity', 'brain');
  let dirs = [];
  try {
    dirs = fs.readdirSync(brainDir, { withFileTypes: true })
      .filter(e => e.isDirectory() && !e.isSymbolicLink())
      .map(e => {
        const tf = path.join(brainDir, e.name, '.system_generated', 'logs', 'transcript.jsonl');
        try { const st = fs.statSync(tf); return st.mtimeMs >= ctx.scanFromMs ? { file: tf, size: st.size, mtimeMs: st.mtimeMs } : null; }
        catch { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, LIMITS.brainDirs);
  } catch { return { days: new Map(), files: 0 }; }

  const days = new Map();
  const win5h = { input: 0, cached: 0, output: 0, requests: 0, oldestAt: 0 };
  const win7d = { input: 0, cached: 0, output: 0, requests: 0, oldestAt: 0 };
  let lastModel = null, lastModelAt = 0;
  const CREATED_RE = /"created_at"\s*:\s*"([^"]+)"/;
  const MODEL_RE = /"model"\s*:\s*"([^"]+)"/;
  const IN_TOK_RE = /"input_tokens"\s*:\s*(\d+)/;
  const CACHE_TOK_RE = /"cache_read_tokens"\s*:\s*(\d+)/;
  const OUT_TOK_RE = /"output_tokens"\s*:\s*(\d+)/;
  for (const f of dirs) {
    let c = brainCache.get(f.file);
    if (!c || c.size !== f.size || c.mtimeMs !== f.mtimeMs) {
      const fDays = new Map(), turns = [];
      let fModel = null, fModelAt = 0;
      try {
        const text = fs.readFileSync(f.file, 'utf8');
        for (const l of text.split('\n')) {
          if (!l.includes('"PLANNER_RESPONSE"')) continue;
          const head = l.slice(0, 420);
          const m = CREATED_RE.exec(head);
          const t = m ? Date.parse(m[1]) : f.mtimeMs;
          if (!t || t < ctx.scanFromMs) continue;
          const inM = IN_TOK_RE.exec(head);
          const caM = CACHE_TOK_RE.exec(head);
          const ouM = OUT_TOK_RE.exec(head);
          const moM = MODEL_RE.exec(head);
          if (moM && t >= fModelAt) { fModel = moM[1].slice(0, 48); fModelAt = t; }
          const inT = inM ? num(inM[1]) : 0;
          const caT = caM ? num(caM[1]) : 0;
          const ouT = ouM ? num(ouM[1]) : 0;
          if (turns.length < 10000) turns.push([t, inT, caT, ouT]);
          const key = dateKey(t);
          const b = fDays.get(key) || { input: 0, cached: 0, output: 0, requests: 0, last: 0 };
          b.input += inT; b.cached += caT; b.output += ouT; b.requests += 1;
          if (t > b.last) b.last = t;
          fDays.set(key, b);
        }
      } catch { continue; }
      if (!brainCache.has(f.file) && brainCache.size >= 200) brainCache.delete(brainCache.keys().next().value);
      c = { size: f.size, mtimeMs: f.mtimeMs, days: fDays, turns, lastModel: fModel, lastModelAt: fModelAt };
      brainCache.set(f.file, c);
    }
    for (const [k, b] of c.days) {
      const x = days.get(k) || { input: 0, cached: 0, output: 0, requests: 0, last: 0 };
      x.input += b.input; x.cached += b.cached; x.output += b.output; x.requests += b.requests; x.last = Math.max(x.last, b.last);
      days.set(k, x);
    }
    for (const [t, inT, caT, ouT] of c.turns || []) {
      if (t >= ctx.from7dMs && t <= ctx.t0 + 60000) {
        win7d.input += inT; win7d.cached += caT; win7d.output += ouT; win7d.requests += 1;
        if (!win7d.oldestAt || t < win7d.oldestAt) win7d.oldestAt = t;
      }
      if (t >= ctx.from5hMs && t <= ctx.t0 + 60000) {
        win5h.input += inT; win5h.cached += caT; win5h.output += ouT; win5h.requests += 1;
        if (!win5h.oldestAt || t < win5h.oldestAt) win5h.oldestAt = t;
      }
    }
    if (c.lastModel && c.lastModelAt >= lastModelAt) { lastModel = c.lastModel; lastModelAt = c.lastModelAt; }
  }
  return { days, files: dirs.length, lastModel, win5h, win7d };
}

// ---------- Lượt do văn phòng gửi đi ----------
const summaries = new Map();
function cachedJson(file, make) {
  let st; try { st = fs.statSync(file); } catch { return null; }
  const c = summaries.get(file);
  if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.value;
  let raw; try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  const value = make(raw);
  if (!summaries.has(file) && summaries.size >= 4000) summaries.delete(summaries.keys().next().value);
  summaries.set(file, { size: st.size, mtimeMs: st.mtimeMs, value });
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

// ---------- gộp cục bộ ----------
let cache = null;
async function collect({ store, configProfiles, home, now, cacheMs = DEFAULT_CACHE_MS, live = null, claudeLive = null, geminiLive = null, agyLive = null, includeAllClis = false } = {}) {
  const t0 = now instanceof Date ? +now : Number.isFinite(+now) && now != null ? +now : Date.now();
  const userHome = home || os.homedir();
  const profiles = Array.isArray(configProfiles) ? configProfiles.filter(p => p && typeof p === 'object' && p.provider === 'codex-cli') : [];
  const cacheKey = JSON.stringify([store || '', userHome, profiles.map(p => [p.id, p.home || '']), !!live, !!claudeLive, !!geminiLive, !!agyLive, !!includeAllClis]);
  if (cacheMs > 0 && cache && cache.key === cacheKey && Date.now() - cache.at < cacheMs && Math.abs(cache.t0 - t0) < cacheMs) return cache.value;

  const day0 = new Date(t0); day0.setHours(0, 0, 0, 0);
  const dayKeys = Array.from({ length: 7 }, (_, i) => { const d = new Date(day0); d.setDate(d.getDate() - (6 - i)); return dateKey(d); });
  const ctx = { t0, today: dayKeys[6], key7: dayKeys[0], from7Ms: +day0 - 6 * DAY, from7dMs: t0 - 7 * DAY, from5hMs: t0 - 5 * 3600000, scanFromMs: t0 - SCAN_DAYS * DAY };
  const notes = [], accounts = [];

  // 1. OpenAI Codex (gộp các thư mục cùng tài khoản như .codex & .codex-2)
  const homes = new Map(), names = new Map();
  const addHome = dir => {
    const k = normPath(dir); if (homes.has(k)) return homes.get(k);
    const base = path.basename(dir) || 'codex', n = (names.get(base) || 0) + 1; names.set(base, n);
    const shortDir = base + (n > 1 ? ' (' + n + ')' : '');
    const acc = new Account('codex:' + hash(k), 'Codex · ' + shortDir, 'codex-cli', 'codex', { dir, accountLabel: shortDir, order: homes.size });
    homes.set(k, acc); return acc;
  };
  const defaultHome = addHome(path.join(userHome, '.codex'));
  const profileHome = new Map();
  for (const p of profiles) {
    const acc = p.home && path.isAbsolute(String(p.home)) ? addHome(String(p.home)) : defaultHome;
    acc.listed = true;
    profileHome.set(p.id, acc);
  }
  const runs = store ? readRuns(store, notes) : [], harness = store ? readHarness(store) : [];
  for (const h of harness) if (h.home && path.isAbsolute(h.home)) addHome(h.home);

  for (const acc of homes.values()) {
    if (!fs.existsSync(path.join(acc.dir, 'sessions'))) {
      if (acc.order) notes.push('Thư mục Codex "' + path.basename(acc.dir) + '" chưa có nhật ký phiên nào.');
      continue;
    }
    acc.listed = true;
    const scan = await scanCodexHome(acc.dir, ctx, notes);
    for (const [k, b] of scan.days) acc.addDay(ctx, 'Phiên Codex tương tác', k, b, b.last);
    if (scan.quota) {
      const q = scan.quota;
      acc.quota = { primaryPct: q.primaryPct, primaryResetsAt: q.primaryResetsAt, secondaryPct: q.secondaryPct, secondaryResetsAt: q.secondaryResetsAt, primaryWindowMin: q.primaryWindowMin, secondaryWindowMin: q.secondaryWindowMin, observedAt: iso(q.observedAt) };
    }
  }
  for (const [fp, entry] of fileCache) if (entry.mtimeMs < ctx.scanFromMs) fileCache.delete(fp);

  if (live) {
    await Promise.all([...homes.values()].map(async acc => {
      let info = null; try { info = await live(acc.dir); } catch {}
      if (!info) return;
      acc.email = info.email || null; acc.plan = info.plan || null; acc.resetCredits = info.resetCredits; acc.limitReached = !!info.limitReached;
      if (acc.email) acc.accountLabel = displayEmail(acc.email);
      if (info.quota) acc.quota = info.quota;
      acc.listed = true;
    }));
  }

  for (const r of runs) {
    if (r.provider !== 'codex-cli') continue;
    const acc = r.profile && profileHome.has(r.profile) ? profileHome.get(r.profile) : defaultHome;
    acc.addDay(ctx, 'Văn phòng giao việc', dateKey(r.t), r.usage || blank(), r.t, { errors: r.failed ? 1 : 0, limited: r.limited ? 1 : 0 });
  }
  for (const h of harness) {
    if (!h.t) continue;
    const acc = h.home && path.isAbsolute(h.home) ? addHome(h.home) : defaultHome;
    acc.addDay(ctx, 'Harness', dateKey(h.t), h.usage || blank(), h.t, { errors: h.failed ? 1 : 0, limited: h.limited ? 1 : 0 });
  }

  const codexList = [];
  for (const acc of homes.values()) if (acc.listed || acc.hasData()) codexList.push(acc);

  if (live) {
    const groups = new Map();
    for (const a of codexList) {
      if (a.email) {
        const k = 'codex:' + a.email.toLowerCase();
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(a);
      }
    }
    for (const [k, group] of groups) {
      const channel = a => 'Codex CLI · ' + path.basename(a.dir || '');
      const disp = displayEmail(group[0].email);
      const m = new Account('acct:' + hash(k), disp, 'account', 'codex', {
        order: Math.min(...group.map(a => a.order || 0)),
        channels: [...new Set(group.map(channel))],
        maskedEmail: maskEmail(group[0].email),
        accountLabel: disp,
        active: true,
      });
      let bestQuotaScore = -1, bestPlanRank = -1;
      for (const a of group) {
        for (const p of ['today', 'last7d', 'total']) for (const f of ['input', 'cached', 'output', 'requests']) m[p][f] += a[p][f];
        for (const [dk, dv] of a.dailyMap) m.dailyMap.set(dk, (m.dailyMap.get(dk) || 0) + dv);
        m.errors7d += a.errors7d; m.rateLimited7d += a.rateLimited7d; m.lastUsedAt = Math.max(m.lastUsedAt, a.lastUsedAt);
        for (const src of a.sources.values()) { const t = m.source(group.length > 1 ? channel(a) + ' · ' + src.name : src.name); for (const p of ['today', 'last7d', 'total']) for (const f of ['input', 'cached', 'output', 'requests']) t[p][f] += src[p][f]; }
        const pRank = planPriority(a.plan);
        if (a.plan && pRank > bestPlanRank) { m.plan = a.plan; bestPlanRank = pRank; }
        if (a.quota) {
          const qScore = (a.quota.live ? 100 : 0) + pRank * 15 + (a.quota.secondaryPct != null ? 8 : 0) + (a.quota.primaryWindowMin === 300 ? 4 : 0);
          if (qScore > bestQuotaScore) { m.quota = a.quota; bestQuotaScore = qScore; }
        }
        if (a.resetCredits != null && m.resetCredits == null) m.resetCredits = a.resetCredits;
        if (a.limitReached) m.limitReached = true;
      }
      for (const a of group) codexList.splice(codexList.indexOf(a), 1);
      codexList.push(m);
      const dirs = group.map(a => path.basename(a.dir || ''));
      if (dirs.length > 1) notes.push('Các thư mục Codex ' + dirs.join(', ') + ' đang đăng nhập cùng tài khoản ' + m.label + ' nên được gộp vào một thẻ. Muốn dùng tài khoản khác, đăng nhập lại một thư mục bằng tài khoản đó.');
    }
  }
  accounts.push(...codexList);

  // 2. Claude Code CLI & Antigravity IDE/CLI (chỉ quét khi máy chủ yêu cầu hợp nhất toàn bộ CLI trên máy)
  if (includeAllClis || claudeLive || geminiLive || agyLive) {
    const claudeHome = path.join(userHome, '.claude');
    const hasClaudeCreds = fs.existsSync(path.join(claudeHome, '.credentials.json'));
    // Lấy định danh & quota trực tiếp từ CLI trước khi quét hàng trăm MB nhật ký để không nghẽn vòng lặp sự kiện
    const [claudeInfo, geminiInfo, agyUsageInfo] = await Promise.all([
      claudeLive ? Promise.resolve(claudeLive()).catch(() => null) : Promise.resolve(null),
      geminiLive ? Promise.resolve(geminiLive()).catch(() => null) : Promise.resolve(null),
      agyLive ? Promise.resolve(agyLive()).catch(() => null) : Promise.resolve(null),
    ]);
    const claudeScan = await scanClaudeProjects(claudeHome, ctx);

    if (hasClaudeCreds || (claudeInfo && claudeInfo.loggedIn) || claudeScan.files > 0) {
      const disp = claudeInfo?.maskedEmail || null;
      const clPlan = claudeInfo?.plan || null;
      const clAcc = new Account('claude:local', disp ? ('Claude Code · ' + disp) : 'Claude Code', 'account', 'claude', {
        order: -2,
        accountLabel: disp || 'Claude Code CLI',
        maskedEmail: claudeInfo?.shortMask || null,
        plan: clPlan,
        lastModel: claudeScan.lastModel || null,
        channels: ['Claude Code CLI'],
        active: claudeInfo?.loggedIn !== false,
        liveAuthLoggedIn: typeof claudeInfo?.loggedIn === 'boolean' ? claudeInfo.loggedIn : null,
        limitReached: claudeScan.hitLimitAt > 0 && (t0 - claudeScan.hitLimitAt) < 5 * 3600000,
        quota: buildRollingQuota({
          provider: 'claude',
          plan: clPlan,
          win5h: claudeScan.win5h || blank(),
          win7d: claudeScan.win7d || blank(),
          hitLimitAt: claudeScan.hitLimitAt || 0,
          cycleAnchorMs: claudeInfo?.cycleAnchorMs || 0,
          nowMs: t0,
        }),
      });
      for (const [k, b] of claudeScan.days) clAcc.addDay(ctx, 'Phiên Claude Code', k, b, b.last);
      accounts.push(clAcc);
    }

    const hasGeminiAuth = fs.existsSync(path.join(userHome, '.gemini', 'oauth_creds.json')) ||
      fs.existsSync(path.join(userHome, '.gemini', 'google_accounts.json')) ||
      fs.existsSync(path.join(userHome, '.antigravity', 'oauth_creds.json'));
    const agyScan = scanAntigravityTranscripts(userHome, ctx);
    if (hasGeminiAuth || geminiInfo?.maskedEmail || agyUsageInfo || agyScan.files > 0) {
      const disp = geminiInfo?.maskedEmail || null;
      const agPlan = geminiInfo?.plan || null;
      const agWin5 = agyScan.win5h || blank();
      const agWin7 = agyScan.win7d || blank();
      let agQuota = null;
      if (agyUsageInfo?.gemini) {
        const gm = agyUsageInfo.gemini;
        const cg = agyUsageInfo.claudeGpt;
        agQuota = {
          primaryPct: Number.isFinite(gm.fiveHourRemainingPct) ? Math.max(0, Math.min(100, 100 - gm.fiveHourRemainingPct)) : null,
          primaryResetsAt: gm.fiveHourResetsAt || null,
          primaryWindowMin: 300,
          secondaryPct: Number.isFinite(gm.weeklyRemainingPct) ? Math.max(0, Math.min(100, 100 - gm.weeklyRemainingPct)) : null,
          secondaryResetsAt: gm.weeklyResetsAt || null,
          secondaryWindowMin: 10080,
          observedAt: agyUsageInfo.observedAt || iso(t0),
          live: true,
          estimated: false,
          win5h: { total: (agWin5.input || 0) + (agWin5.cached || 0) + (agWin5.output || 0), requests: agWin5.requests || 0 },
          win7d: { total: (agWin7.input || 0) + (agWin7.cached || 0) + (agWin7.output || 0), requests: agWin7.requests || 0 },
          extraQuotas: cg ? [{
            group: 'Claude & GPT',
            fiveHourRemainingPct: cg.fiveHourRemainingPct,
            fiveHourResetsAt: cg.fiveHourResetsAt,
            weeklyRemainingPct: cg.weeklyRemainingPct,
            weeklyResetsAt: cg.weeklyResetsAt,
          }] : [],
        };
      } else {
        agQuota = buildRollingQuota({
          provider: 'antigravity',
          plan: agPlan,
          win5h: agWin5,
          win7d: agWin7,
          hitLimitAt: 0,
          nowMs: t0,
        });
      }
      const agAcc = new Account('antigravity:local', disp ? ('Antigravity · ' + disp) : 'Antigravity', 'account', 'antigravity', {
        order: -3,
        accountLabel: disp || 'Antigravity OAuth',
        maskedEmail: geminiInfo?.shortMask || null,
        plan: agPlan,
        lastModel: agyScan.lastModel || null,
        channels: ['Antigravity IDE & agy CLI'],
        active: true,
        quota: agQuota,
      });
      for (const [k, b] of agyScan.days) agAcc.addDay(ctx, 'Phiên Antigravity', k, b, b.last);
      accounts.push(agAcc);
    }
  }

  const seen = new Map(); for (const x of accounts) seen.set(x.label, (seen.get(x.label) || 0) + 1);
  for (const x of accounts) if (seen.get(x.label) > 1) x.label += ' #' + ((x.order || 0) + 1);
  const total = a => a.last7d.input + a.last7d.cached + a.last7d.output;
  const rank = a => a.provider === 'antigravity' ? -2 : a.provider === 'claude' ? -1 : a.kind === 'account' ? 0 : 1;
  accounts.sort((a, b) => rank(a) - rank(b) || total(b) - total(a) || (a.order || 0) - (b.order || 0));
  const value = { generatedAt: new Date(t0).toISOString(), dayKeys, accounts: accounts.map(a => a.pub(dayKeys)), notes: [...new Set(notes)] };
  cache = { key: cacheKey, at: Date.now(), t0, value };
  return value;
}

const quotaCache = new Map();
function clearCache() { cache = null; quotaCache.clear(); }

async function codexQuota(homeDir, { now, cacheMs = 30000 } = {}) {
  if (typeof homeDir !== 'string' || !path.isAbsolute(homeDir)) return null;
  const t0 = now instanceof Date ? +now : Number.isFinite(+now) && now != null ? +now : Date.now(), key = normPath(homeDir), hit = quotaCache.get(key);
  if (cacheMs > 0 && hit && Date.now() - hit.at < cacheMs) return hit.value;
  let value = null;
  if (fs.existsSync(path.join(homeDir, 'sessions'))) {
    const scan = await scanCodexHome(homeDir, { scanFromMs: t0 - SCAN_DAYS * DAY }, []), q = scan.quota;
    if (q) value = { primaryPct: q.primaryPct, primaryResetsAt: q.primaryResetsAt, secondaryPct: q.secondaryPct, secondaryResetsAt: q.secondaryResetsAt, primaryWindowMin: q.primaryWindowMin, secondaryWindowMin: q.secondaryWindowMin, observedAt: iso(q.observedAt) };
  }
  if (!quotaCache.has(key) && quotaCache.size >= 32) quotaCache.delete(quotaCache.keys().next().value);
  quotaCache.set(key, { at: Date.now(), value });
  return value;
}

function officeTokens(store, sinceMs) {
  const out = {};
  for (const r of store ? readRuns(store, []) : []) {
    if (r.t < sinceMs || !r.usage) continue;
    const k = r.profile || ''; out[k] = (out[k] || 0) + r.usage.input + r.usage.cached + r.usage.output;
  }
  return out;
}

module.exports = { collect, clearCache, maskEmail, displayEmail, normalizePlanLabel, codexQuota, officeTokens };
