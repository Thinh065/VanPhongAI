// Văn phòng ảo 3D cho đội AI (Claude Code + Codex).
// Máy chủ CHỈ ĐỌC: nhật ký phiên có sẵn trên máy (~/.claude, ~/.codex) và sổ điều phối của đội trong thư mục data/
// (việc ưu tiên, gói việc, hòm thư, lượt DEV, cần anh, nội quy…; ghi bằng công cụ tools/vp.js). Mỗi giây đẩy trạng thái lên trình duyệt.
// Không gửi dữ liệu ra ngoài, không sửa file nào của Claude/Codex, che mọi chuỗi giống khóa trước khi hiện.
"use strict";
const http = require("http");
const { Readable } = require("stream");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { execFile } = require("child_process");
const perf = require("./lib/perf");
const chat = require("./lib/chat");
const docs = require("./lib/docs");
const hopthu = require("./lib/hopthu");
const tongquan = require("./lib/tongquan");
const { loadConfig } = require("./lib/config");

const ROOT = __dirname;
const CFG = loadConfig(ROOT);
if (!CFG) { console.error("Chưa có config.json. Chạy trước: npm run setup"); process.exit(1); }
const DATA = CFG.dataDir;
chat.configure(DATA);
const projectSources = require("./lib/project-sources");
const harnessStaff = require("./lib/harness-staff");
let scopedCodex = [], sourceNotes = [];
let PORT = Number(process.env.PORT || CFG.port);
const KEEP = CFG.keepHours * 3600000;
const FIRST_READ = 8_000_000; // lần đầu chỉ đọc 8 MB cuối mỗi nhật ký
const MAX_READ = 16_000_000;

// ---------- tiện ích ----------
const now = () => Date.now();
function mask(s) {
  if (!s) return "";
  const pin = chat.currentPin(); if (pin && /^\d{6}$/.test(pin)) s = String(s).split(pin).join("‹PIN›"); // không lộ mã PIN nhắn tin
  return String(s)
    .replace(/[A-Za-z]:[\\/][^\s|;,]*secrets?[^\s|;,]*/gi, "‹thư mục khóa›")
    .replace(/((?:api[_-]?)?key|token|secret|password|passwd|pwd|bearer)\s*[:=]\s*\S+/gi, "$1=‹ẩn›")
    .replace(/\b(sk|pk|rk|ghp|gho|github_pat|xox[abp]|AKIA|AIza)[-_A-Za-z0-9]{12,}/g, "‹khóa›")
    .replace(/[A-Za-z0-9_\-+/=]{48,}/g, "…")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
// Che khóa trong sổ sách mà vẫn giữ xuống dòng và định dạng Markdown (nội quy, bài học…).
function maskDoc(s) {
  if (!s) return "";
  const pin = chat.currentPin(); if (pin && /^\d{6}$/.test(pin)) s = String(s).split(pin).join("‹PIN›");
  return String(s)
    .replace(/[A-Za-z]:[\\/][^\s|;,`]*secrets?[^\s|;,`]*/gi, "‹thư mục khóa›")
    .replace(/((?:api[_-]?)?key|token|secret|password|passwd|pwd)\s*[:=]\s*[^\s`|]+/gi, "$1=‹ẩn›")
    .replace(/\b(sk|pk|rk|ghp|gho|github_pat|xox[abp]|AKIA|AIza)[-_A-Za-z0-9]{12,}/g, "‹khóa›")
    .replace(/\b(?=[A-Za-z0-9+/=]*[A-Z])(?=[A-Za-z0-9+/=]*[a-z])(?=[A-Za-z0-9+/=]*\d)[A-Za-z0-9+/=]{40,}\b/g, "…");
}
const clip = (s, n = 180) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
function safeStat(p) { try { return fs.statSync(p); } catch { return null; } }
function readRange(p, start, end) {
  const fd = fs.openSync(p, "r");
  try { const buf = Buffer.alloc(Math.max(0, end - start)); fs.readSync(fd, buf, 0, buf.length, start); return buf; } finally { fs.closeSync(fd); }
}
function firstLine(f) {
  const fd = fs.openSync(f, "r");
  try { const b = Buffer.alloc(1 << 20); const n = fs.readSync(fd, b, 0, b.length, 0); const nl = b.subarray(0, n).indexOf(10); return b.subarray(0, nl < 0 ? n : nl).toString("utf8"); } finally { fs.closeSync(fd); }
}
// Chỉ đọc tối đa 1 MiB đầu nhật ký; không suy chế độ chạy từ nội dung người dùng/lệnh công cụ.
function journalPrefix(file) {
  const st = safeStat(file); if (!st) return [];
  const buf = readRange(file, 0, Math.min(st.size, 1048576));
  const text = buf.toString('utf8'), end = st.size > buf.length ? text.lastIndexOf('\n') : text.length;
  const rows = [];
  for (const line of text.slice(0, Math.max(0, end)).split('\n')) { try { rows.push(JSON.parse(line)); } catch {} }
  return rows;
}
function claudeAuto(rows) {
  return rows.slice(0, 32).some(r => {
    const meta = [r, r.metadata].filter(x => x && typeof x === 'object');
    return meta.some(m => ['sdk-cli', 'sdk-ts', 'sdk-py'].includes(m.entrypoint) || m.isInteractive === false || m.isNonInteractive === true || m.print === true || m.printMode === true ||
      [m.argv, m.args].some(args => Array.isArray(args) && args.some(v => v === '-p' || v === '--print' || (typeof v === 'string' && v.startsWith('--print=')))));
  });
}
function codexPromptTitle(rows) {
  for (const r of rows) {
    const p = r.payload;
    if (r.type !== 'response_item' || p?.type !== 'message' || p.role !== 'user') continue;
    let text = textOfContent(p.content).trim();
    // Các tin chèn tự động đứng riêng (AGENTS.md, lịch sử duyệt...) không phải tên việc.
    if (/^#\s*AGENTS\.md\b/i.test(text)) continue;
    text = text.replace(/<(environment_context|instructions|system_reminder|system-reminder|developer_instructions|user_instructions)\b[^>]*>[\s\S]*?<\/\1>/gi, '').trim();
    if (!text || NOT_HUMAN.test(text)) continue;
    const clean = mask(text), sentence = clean.match(/^.*?[.!?。！？](?=\s|$)/u)?.[0] || clean;
    return clip(sentence, 60);
  }
  return null;
}
const boDau = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();

// ---------- phiên nào thuộc dự án của bạn ----------
const normP = (p) => projectSources.norm(String(p || ""));
const PROJECTS = (CFG.projects || []).filter(Boolean);
const inProject = (cwd) => !PROJECTS.length || PROJECTS.some((p) => { const a = normP(cwd), b = normP(p); return a === b || a.startsWith(b + "/"); });
// Claude Code đặt tên thư mục nhật ký theo đường dẫn dự án: mọi ký tự không phải chữ/số thành "-".
const encDir = (p) => path.resolve(p).replace(/[^a-zA-Z0-9]/g, "-").toLowerCase();
const claudeDirOk = (d) => !PROJECTS.length || PROJECTS.some((p) => { const e = encDir(p), x = d.toLowerCase(); return x === e || x.startsWith(e + "-"); });
const hidden = new Set(CFG.hide || []);

// ---------- nhân viên ----------
// Phòng (mã nội bộ → tên hiện): ceo = Giám đốc (bạn), manager = Quản lý, coord = Điều phối, g1 = Kiểm tra & duyệt, claude, codex, dev.
const agents = [];
const byKey = {};
function mark(a, t) { a.mins.add(Math.floor(t / 60000)); if (a.mins.size > 12000) { const cut = Math.floor((now() - 8 * 86400000) / 60000); for (const m of a.mins) if (m < cut) a.mins.delete(m); } }
function blank(a) { return { ...a, file: null, size: 0, offset: 0, mtime: 0, lastText: "", lastTail: "", lastTextAt: 0, working: false, subActive: 0, mins: new Set(), done: [], tools: [], talk: [], lastUserAt: 0, ceoLastAt: 0, ceoLastText: "" }; }
const ceo = blank({ key: "ceo", name: CFG.ownerName, role: "Chủ văn phòng", platform: "human", room: "ceo", journal: "none:ceo", ceo: true, aliases: [CFG.ownerName, "CEO", "Giám đốc"] });
agents.push(ceo); byKey.ceo = ceo;
function override(name, id) { return (CFG.staff || []).find((s) => s.match && (String(name).toLowerCase().includes(String(s.match).toLowerCase()) || String(id).startsWith(s.match))); }
function roomOf(name, platform, o) {
  if (o && o.room) return o.room;
  if (/quản lý|quan ly|manager|\blead\b|trưởng|truong nhom|giám sát|\bpm\b/i.test(name)) return "manager";
  if (/điều phối|dieu phoi|coordinat|trợ lý|tro ly|assistant|dispatch/i.test(name)) return "coord";
  if (/review|duyệt|duyet|kiểm tra|kiem tra|\btest|\bqa\b|\bg1\b/i.test(name)) return "g1";
  return platform;
}
function addAgent(platform, id, file, name, createdAt) {
  const key = (platform === "codex" ? "x-" : "c-") + id;
  if (byKey[key]) return byKey[key];
  const o = override(name, id), nm = clip(mask((o && o.name) || name), platform === 'codex' ? 60 : 40);
  const a = blank({ key, id, platform, journal: platform + ":" + id, autoName: !(o && o.name), name: nm, title: mask((o && o.name) || name), aliases: [nm],
    role: (o && o.role) || (platform === "codex" ? "Kỹ sư Codex" : "Kỹ sư Claude Code"), room: roomOf((o && o.name) || name, platform, o), auto: false, createdAt: createdAt || now() });
  a.file = file;
  // The original working folder is needed to resume Claude sessions in subfolders, and names the project in machine mode.
  try {
    const rows = journalPrefix(file), meta = rows[0]?.type === 'session_meta' ? rows[0].payload : null;
    // Codex: chạy bằng `codex exec`, hoặc phiên con do Codex tự tạo (source.subagent, ví dụ Guardian review duyệt quyền).
    a.auto = platform === 'codex' ? meta?.originator === 'codex_exec' || meta?.source === 'exec' || !!(meta?.source && typeof meta.source === 'object' && meta.source.subagent) : claudeAuto(rows);
    if (platform === 'codex' && projectSources.isDefaultTitle(name, platform, id)) setName(a, codexPromptTitle(rows));
    for (const r of rows) { const cwd = r.cwd || r.payload?.cwd; if (typeof cwd === 'string' && inProject(cwd)) { a.cwd = cwd; break; } }
  } catch {}
  agents.push(a); byKey[key] = a; return a;
}
function setName(a, name) {
  if (!a.autoName || !name) return;
  a.title = mask(name);
  const n = clip(mask(name), a.platform === 'codex' ? 60 : 40); if (n === a.name) return;
  a.name = n; a.aliases = [n]; a.room = roomOf(n, a.platform, override(n, a.id));
}

// Sổ đăng ký phiên Claude đang mở (~/.claude/sessions/<pid>.json): phiên nào đang chạy/rảnh, tên phiên, mã giao diện local_….
// Chỉ đọc file .json; không bao giờ đọc file khóa trong thư mục này.
let live = new Map(), hostToJournal = new Map();
function readLive() {
  if (CFG.sourceMode === "project") { live = new Map(); hostToJournal = new Map(); return; }
  const dir = path.join(CFG.claudeDir, "sessions"), m = new Map(), hm = new Map();
  let files = []; try { files = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)); } catch {}
  for (const f of files) {
    let d; try { d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { continue; }
    try { process.kill(d.pid, 0); } catch { continue; } // tiến trình đã tắt
    if (!d.sessionId || !inProject(d.cwd || "")) continue;
    m.set(d.sessionId, { name: d.name || null, busy: d.status === "busy", host: String(d.hostSessionId || "").replace(/^local_/, "") || null });
    const host = String(d.hostSessionId || "").replace(/^local_/, ""); if (host) hm.set(host, d.sessionId);
  }
  live = m; hostToJournal = hm;
}
const toJournal = (s) => { s = String(s || "").replace(/^local_/, ""); for (const [h, j] of hostToJournal) if (s.length >= 8 && h.startsWith(s.slice(0, 8))) return j; return s; };

function claudeTitle(f) {
  const st = safeStat(f); if (!st) return null;
  const tail = readRange(f, Math.max(0, st.size - 2_000_000), st.size).toString("utf8");
  const all = [...tail.matchAll(/"(?:customTitle|agentName)":"((?:[^"\\]|\\.){1,80})"/g)];
  if (all.length) { try { return JSON.parse(`"${all[all.length - 1][1]}"`); } catch {} }
  return null;
}
function codexNames() {
  if (CFG.sourceMode === "project") return Object.fromEntries(scopedCodex.filter(e => !projectSources.isDefaultTitle(e.name, 'codex', e.id)).map(e => [e.id, e.name]));
  const m = {};
  try { for (const l of fs.readFileSync(path.join(CFG.codexDir, "session_index.jsonl"), "utf8").split("\n")) { try { const j = JSON.parse(l); if (j.id && j.thread_name) m[j.id] = j.thread_name; } catch {} } } catch {}
  let db;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(path.join(CFG.codexDir, 'state_5.sqlite'), { readOnly: true });
    for (const r of db.prepare("SELECT id,title FROM threads WHERE title IS NOT NULL AND trim(title) <> ''").all()) m[r.id] = r.title;
  } catch {} finally { db?.close(); }
  for (const [id, title] of Object.entries(m)) if (projectSources.isDefaultTitle(title, 'codex', id)) delete m[id];
  return m;
}
function walk(dir, out) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else if (e.name.endsWith(".jsonl")) out.push(p); }
}
const notStaff = new Set();
function discover() {
  const t = now();
  if (notStaff.size > 5000) notStaff.clear();
  if (CFG.sourceMode === "project") { const found = projectSources.codexEntries(CFG, PROJECTS); scopedCodex = found.entries; sourceNotes = found.notes; }
  // Claude Code: ~/.claude/projects/<thư mục dự án>/<mã phiên>.jsonl
  const pdir = path.join(CFG.claudeDir, "projects");
  let dirs = [];
  if (CFG.sourceMode === "project") dirs = PROJECTS.map(encDir);
  else { try { dirs = fs.readdirSync(pdir).filter(claudeDirOk); } catch {} }
  for (const d of dirs) {
    let files = []; try { files = fs.readdirSync(path.join(pdir, d)).filter((x) => x.endsWith(".jsonl")); } catch {}
    for (const x of files) {
      const id = x.slice(0, -6), f = path.join(pdir, d, x);
      if (hidden.has(id) || byKey["c-" + id]) continue;
      const st = safeStat(f); if (!st || (t - st.mtimeMs > KEEP && !live.has(id))) continue;
      if (CFG.sourceMode === "project") {
        if (!projectSources.claudeProjectMatches(f, PROJECTS, pdir)) {
          const note = "Một số nhật ký Claude không xác minh được folder trong phần đầu nên được bỏ qua để tránh đọc nhầm dự án.";
          if (!sourceNotes.includes(note)) sourceNotes.push(note);
          continue;
        }
      }
      const L = live.get(id);
      addAgent("claude", id, f, (L && L.name) || claudeTitle(f) || `Claude ${id.slice(0, 8)}`, st.birthtimeMs);
    }
  }
  // Codex: ~/.codex/sessions/YYYY/MM/DD/*.jsonl, dòng đầu ghi thư mục làm việc (cwd).
  // Phiên chạy nhiều ngày vẫn ghi vào thư mục của ngày tạo, nên quét cả cây rồi lọc theo giờ sửa file.
  const files = CFG.sourceMode === "project" ? scopedCodex.map(e => e.file) : [];
  if (CFG.sourceMode !== "project") walk(path.join(CFG.codexDir, "sessions"), files);
  let names = null;
  for (const f of files) {
    if (notStaff.has(f)) continue;
    const st = safeStat(f); if (!st || t - st.mtimeMs > KEEP) continue;
    let meta; try { meta = JSON.parse(firstLine(f)).payload || {}; } catch { notStaff.add(f); continue; }
    if (!meta.id || hidden.has(meta.id) || !inProject(meta.cwd || "")) { notStaff.add(f); continue; }
    const ex = byKey["x-" + meta.id];
    if (ex) {
      if (ex.file !== f && st.mtimeMs > (safeStat(ex.file) || { mtimeMs: 0 }).mtimeMs) { ex.file = f; ex.offset = 0; ex.size = 0; }
      if (projectSources.isDefaultTitle(ex.title, 'codex', ex.id) && ex.titleScanSize !== st.size) {
        try { setName(ex, codexPromptTitle(journalPrefix(ex.file))); ex.titleScanSize = st.size; } catch {}
      }
      continue;
    }
    names = names || codexNames();
    addAgent("codex", meta.id, f, names[meta.id] || `Codex ${meta.id.slice(0, 13)}`, Date.parse(meta.timestamp || "") || st.birthtimeMs);
  }
  // cập nhật tên (phiên đổi tên giữa chừng) và cho nghỉ người im quá lâu
  for (const a of agents) {
    if (a.ceo) continue;
    if (a.platform === "claude") { const L = live.get(a.id); setName(a, (L && L.name) || claudeTitle(a.file)); }
    else { names = names || codexNames(); setName(a, names[a.id]); }
  }
  for (let i = agents.length - 1; i >= 0; i--) { const a = agents[i]; if (!a.ceo && a.mtime && t - a.mtime > KEEP && !live.has(a.id)) { agents.splice(i, 1); delete byKey[a.key]; } }
}
// Tìm người theo mã phiên (đầy đủ hoặc 8 ký tự đầu, cả mã giao diện local_…) hoặc theo tên.
function agentFromId(id) {
  if (!id) return null;
  const s = toJournal(id).toLowerCase();
  if (s.length < 8) return null;
  const exact = agents.find(a => !a.ceo && a.id.toLowerCase() === s);
  if (exact) return exact.key;
  const matches = agents.filter(a => !a.ceo && a.id.toLowerCase().startsWith(s));
  return matches.length === 1 ? matches[0].key : null;
}
function agentFromLabel(label) {
  if (!label) return null;
  const s = String(label).toLowerCase().trim();
  const hex = (s.match(/\b[0-9a-f]{8}(?:-[0-9a-f]{4})?/) || [])[0];
  if (hex) { const k = agentFromId(hex); if (k) return k; }
  const b = boDau(s);
  for (const a of agents) { if (a.ceo) continue; if ((a.aliases || [a.name]).some((x) => x && (s.includes(x.toLowerCase()) || b.includes(boDau(x))))) return a.key; }
  if (/\b(ceo|giám đốc|giam doc)\b/i.test(s) || s.includes(String(CFG.ownerName).toLowerCase())) return "ceo";
  return null;
}

// ---------- tin nhắn ----------
const events = [];
const seenEvt = new Set();
function pushEvent(e) {
  if (!e.body) e.body = e.title;
  const key = `${e.kind}|${e.from}|${e.to}|${e.title.slice(0, 60)}`, b = Math.floor(e.t / 60000);
  if (seenEvt.has(key + b) || seenEvt.has(key + (b - 1))) return;
  seenEvt.add(key + b); if (seenEvt.size > 20000) seenEvt.clear();
  events.push(e); events.sort((x, y) => x.t - y.t);
  if (events.length > 500) events.splice(0, events.length - 500);
}
function titleOf(text) { const first = mask(String(text).split("\n").find((l) => l.trim()) || ""); return clip(first.replace(/^<[^>]+>\s*/, ""), 120); }
function textOfContent(c) {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.filter((x) => x && /^(text|output_text|input_text)$/.test(x.type)).map((x) => x.text || "").join("\n");
  return "";
}
// "The following is the Codex agent history…" và các mục "[92] assistant: …"/"[80] tool exec call: …" là bản ghi tự động mà phiên Guardian review nhận, không phải người gõ.
const NOT_HUMAN = /^(<|# AGENTS\.md|This session is being continued|\[Request interrupted|Caveat:|Another Claude session|The following is the Codex agent history|\[\d+\] (?:assistant|user|tool|system|developer)\b)/;
// Bạn gõ việc cho một phiên: Giám đốc "nói" với phiên đó. Chỉ nhớ LÚC nào; nội dung không bao giờ lên dòng trạng thái.
function ownerSays(a, t, txt) {
  if (t > ceo.ceoLastAt) ceo.ceoLastAt = t;
  a.lastUserText = clip(txt, 400);
  remember(a, t, true, txt);
  mark(ceo, t);
  pushEvent({ t, kind: "ceo", from: "ceo", to: a.key, title: clip(mask(txt), 110), body: clip(mask(txt), 700) });
}
// Trao đổi gần nhất của một phiên cho trang Phiên: tin bạn gửi và tin phiên trả, đã che khóa, tối đa 24 dòng × 700 ký tự.
function remember(a, t, mine, txt) { if (!a.talk) return; a.talk.push({ t, mine, text: clip(mask(txt), 700) }); if (a.talk.length > 24) a.talk.splice(0, a.talk.length - 24); }
function keep7(arr) { const cut = now() - 7 * 86400000; while (arr.length && arr[0].t < cut) arr.shift(); }
function keepTools(arr) { const cut = now() - 25 * 3600000; while (arr.length && arr[0].t < cut) arr.shift(); if (arr.length > 4000) arr.splice(0, arr.length - 4000); }

// ---------- đọc nhật ký Claude Code ----------
function parseClaude(a, line) {
  let j; try { j = JSON.parse(line); } catch { return; }
  if (!a.cwd && typeof j.cwd === "string" && inProject(j.cwd)) a.cwd = j.cwd; // phần đầu nhật ký có thể chỉ là một dòng tóm tắt rất dài
  const t = Date.parse(j.timestamp || "") || now();
  const msg = j.message || {};
  if (j.type === "assistant") {
    mark(a, t);
    if (msg.stop_reason === "end_turn") { a.done.push({ t }); keep7(a.done); }
    for (const c of Array.isArray(msg.content) ? msg.content : []) {
      if (c.type === "text" && c.text && c.text.trim()) { a.lastText = clip(mask(c.text), 600); a.lastTail = mask(c.text).slice(-500); a.lastTextAt = t; remember(a, t, false, c.text); }
      if (c.type === "tool_use") {
        const inp = c.input || {}, n = c.name || "";
        if (/SendMessage|send_message/.test(n)) {
          const to = agentFromId(inp.session_id || inp.to) || agentFromLabel(inp.to);
          const body = inp.message || "";
          if (to && to !== a.key && body) pushEvent({ t, kind: "msg", from: a.key, to, title: titleOf(body), body: clip(mask(body), 700) });
        }
        if (n === "AskUserQuestion" || n === "ExitPlanMode") {
          const q = n === "ExitPlanMode" ? "Duyệt kế hoạch trước khi làm" : ((inp.questions || []).map((x) => `${x.question} ${(x.options || []).map((o, i) => `(${String.fromCharCode(97 + i)}) ${o.label}`).join("; ")}`).join(" · ") || "Câu hỏi cho bạn");
          a.pendingAsk = { id: c.id, t, text: clip(mask(q), 300) };
        }
      }
    }
  }
  if (j.type === "user") {
    const content = msg.content;
    if (Array.isArray(content)) for (const x of content) if (x && x.type === "tool_result") {
      a.tools.push({ t, err: !!x.is_error }); keepTools(a.tools);
      if (a.pendingAsk && x.tool_use_id === a.pendingAsk.id) a.pendingAsk = null; // bạn đã trả lời hộp hỏi
    }
    const txt = textOfContent(content);
    if (!txt) return;
    const m = txt.match(/<cross-session-message from="([^"]+)"(?: from-session="([^"]+)")?(?: from-name="([^"]+)")?[^>]*>\s*([\s\S]*)/);
    if (m) {
      const from = agentFromId(m[2]) || agentFromId(m[1]) || agentFromLabel(m[3]);
      const raw = m[4].replace(/<\/cross-session-message>[\s\S]*$/, "");
      if (from && from !== a.key) pushEvent({ t, kind: "msg", from, to: a.key, title: titleOf(raw), body: clip(mask(raw), 700) });
      return;
    }
    const typed = typeof content === "string" || (Array.isArray(content) && !content.some((x) => x.type === "tool_result"));
    const s = txt.trim();
    if (typed && !j.isMeta && s && !NOT_HUMAN.test(s)) { a.lastUserAt = t; ownerSays(a, t, s); }
  }
}
// ---------- đọc nhật ký Codex ----------
function parseCodex(a, line) {
  if (line.length > 200000) return;
  let j; try { j = JSON.parse(line); } catch { return; }
  const t = Date.parse(j.timestamp || "") || now();
  const p = j.payload || {};
  if (!a.cwd && typeof p.cwd === "string" && inProject(p.cwd)) a.cwd = p.cwd;
  if (j.type === "response_item" || j.type === "event_msg") mark(a, t);
  if (j.type === "response_item" && p.type === "message") {
    const txt = textOfContent(p.content);
    if (p.role === "assistant" && txt.trim()) { a.lastText = clip(mask(txt), 600); a.lastTail = mask(txt).slice(-500); a.lastTextAt = t; remember(a, t, false, txt); }
    if (p.role === "user" && txt.trim()) {
      const peer = txt.match(/\[PEER MESSAGE[^\]]*\]\s*([^\n(]+)/);
      const body = peer ? txt.slice(txt.indexOf(peer[0]) + peer[0].length) : txt;
      const tag = body.match(/\[(VIỆC|GẤP|BÁO|CHẶN|REVIEW|CẦN ANH)[^\n]*/);
      if (peer || tag) {
        const from = agentFromLabel(peer ? peer[1] : (body.match(/—\s*([^\n→]+)→/) || [])[1] || body);
        if (from && from !== a.key) pushEvent({ t, kind: "msg", from, to: a.key, title: titleOf(tag ? tag[0] : body), body: clip(mask(body), 700) });
      } else if (!NOT_HUMAN.test(txt.trim())) { a.lastUserAt = t; ownerSays(a, t, txt.trim()); }
    }
  }
  if (j.type === "response_item" && p.type === "function_call_output") {
    const out = typeof p.output === "string" ? p.output : JSON.stringify(p.output || "");
    a.tools.push({ t, err: /exit code:?\s*[1-9]|"exit_code":\s*[1-9]/i.test(out.slice(0, 400)) }); keepTools(a.tools);
  }
  if (j.type === "event_msg") {
    if (p.type === "task_started") a.working = true;
    if (p.type === "task_complete") { a.working = false; a.done.push({ t }); keep7(a.done); }
  }
}
function pollAgent(a) {
  if (!a.file) return;
  const st = safeStat(a.file); if (!st) return;
  a.mtime = st.mtimeMs;
  if (st.size === a.size) return;
  if (st.size < a.offset) a.offset = 0;
  let start = a.offset || Math.max(0, st.size - FIRST_READ);
  if (st.size - start > MAX_READ) start = st.size - MAX_READ;
  const jumped = start !== a.offset;
  const buf = readRange(a.file, start, st.size);
  const skip = jumped && start > 0 ? buf.indexOf(10) + 1 : 0;
  const lastNl = buf.lastIndexOf(10);
  if (lastNl < skip) return;
  a.offset = start + lastNl + 1; a.size = st.size;
  const parse = a.platform === "codex" ? parseCodex : parseClaude;
  for (const line of buf.slice(skip, lastNl).toString("utf8").split("\n")) if (line) parse(a, line);
  if (a.platform === "claude") { // phiên con (subagent): đếm cái đang chạy, giữ 20 cái gần nhất kèm mô tả từ file .meta.json
    const sub = path.join(path.dirname(a.file), path.basename(a.file, ".jsonl"), "subagents");
    let n = 0; const list = [];
    try { for (const f of fs.readdirSync(sub)) { if (!/^agent-[\w-]+\.jsonl$/.test(f)) continue; const s = safeStat(path.join(sub, f)); if (!s) continue; const live = now() - s.mtimeMs < 120000; if (live) n++; list.push({ id: f.slice(6, -6), at: s.mtimeMs, live }); } } catch {}
    a.subActive = n;
    a.subs = list.sort((x, y) => y.at - x.at).slice(0, 20).map(x => ({ ...x, ...subMeta(path.join(sub, "agent-" + x.id + ".meta.json")) }));
  }
}

// Mô tả phiên con do Claude Code ghi (agentType, description, model, finished); đọc lại chỉ khi file đổi.
const subMetaCache = new Map();
function subMeta(file) {
  const st = safeStat(file); if (!st) return { title: "", type: "", model: "", finished: false };
  const hit = subMetaCache.get(file); if (hit && hit.mtime === st.mtimeMs) return hit.data;
  let d = {}; try { d = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  const data = { title: clip(mask(String(d.description || "")), 80), type: clip(String(d.agentType || ""), 40), model: clip(String(d.model || ""), 40), finished: d.finished === true };
  if (subMetaCache.size > 4000) subMetaCache.clear(); subMetaCache.set(file, { mtime: st.mtimeMs, data }); return data;
}

// ---------- lượt DEV (môi trường thử chung của đội) ----------
// data/DEV.lock: người đang giữ lượt {owner, package, started, loai_luot}. data/DEV-LUOT.jsonl: sự kiện cho / huy_cho / lay / nha (ghi bằng tools/vp.js luot …).
let dev = { holder: null, holderLabel: null, holderSince: null, package: null, lastRows: [], weekRows: [], idleSince: null, queue: [], lastRowAt: null };
let luotSig = "";
function readDev() {
  let lock = null;
  try { const raw = fs.readFileSync(path.join(DATA, "DEV.lock"), "utf8").trim(); if (raw) lock = JSON.parse(raw); } catch {}
  dev.holder = null; dev.package = null; dev.holderSince = null; dev.holderLabel = null;
  if (lock) {
    dev.holderLabel = clip(mask(lock.owner || ""), 60);
    dev.holder = agentFromId((String(lock.owner || "").match(/[0-9a-f]{8}(?:-[0-9a-f]{4})?/) || [])[0]) || agentFromLabel(lock.owner);
    dev.package = clip(mask(lock.package || ""), 80);
    dev.holderSince = Date.parse(lock.started || "") || null;
  }
  const f = path.join(DATA, "DEV-LUOT.jsonl"), st = safeStat(f);
  const sig = st ? st.mtimeMs + ":" + st.size : "-";
  if (sig !== luotSig) {
    luotSig = sig;
    const ev = []; if (st) for (const l of fs.readFileSync(f, "utf8").replace(/^﻿/, "").split("\n")) { try { if (l.trim()) ev.push(JSON.parse(l)); } catch {} }
    const who = (e) => agentFromId((String(e.phien || "").match(/[0-9a-f]{8}(?:-[0-9a-f]{4})?/) || [])[0]) || agentFromLabel(e.vai || e.phien);
    const same = (a, b) => (a.phien && a.phien === b.phien) || (a.vai && b.vai && boDau(a.vai) === boDau(b.vai));
    // hàng chờ: "cho" chưa có "lay"/"huy_cho" sau đó của cùng người
    const open = ev.filter((e, i) => e.su_kien === "cho" && !ev.slice(i + 1).some((x) => (x.su_kien === "lay" || x.su_kien === "huy_cho") && same(e, x)));
    dev.queue = open.map((e, i) => ({ n: String(i + 1), what: clip(mask(`${e.goi || "?"}${e.sha ? " · " + String(e.sha).slice(0, 8) : ""}`), 70), who: clip(mask(e.vai || e.phien || ""), 60), since: Date.parse(e.luc || "") || null, agent: who(e) }));
    // lượt: mỗi "lay" ghép với "nha" kế tiếp của cùng người
    const rows = [];
    ev.forEach((e, i) => {
      if (e.su_kien !== "lay") return;
      const end = ev.slice(i + 1).find((x) => x.su_kien === "nha" && same(e, x));
      const t0 = Date.parse(e.luc || "") || 0, t1 = end ? Date.parse(end.luc || "") || t0 : null;
      const fail = !!(end && /hỏng|hong|fail|chưa đạt|chua dat|quay về|rollback/i.test(String(end.ket_qua || "")));
      rows.push({ start: t0, end: t1, t: t1 || t0, agent: who(e), who: clip(mask(e.vai || e.phien || ""), 60), pkg: clip(mask(e.goi || "?"), 60),
        state: end ? clip(mask(`NHẢ · ${end.ket_qua || ""}`), 140) : "ĐANG GIỮ", result: end ? clip(mask(end.ghi_chu || ""), 260) : "", released: !!end, fail,
        usd: end && end.usd != null && !isNaN(+end.usd) ? +end.usd : null, raw: clip(mask(JSON.stringify(e)), 300), loai: e.loai || "" });
    });
    dev.lastRows = rows.slice(-40);
    dev.weekRows = rows.filter((r) => r.start >= now() - 7 * 86400000);
  }
  dev.lastRowAt = dev.lastRows.length ? Math.max(...dev.lastRows.map((r) => r.t)) : null;
  dev.idleSince = dev.holder || dev.holderLabel ? null : dev.lastRowAt;
}

// ---------- việc ưu tiên + gói việc ----------
// data/UU-TIEN.json: thứ tự việc (dang_lam / tam_dung), mỗi việc trỏ tới mục trong data/goi/<gói>/viec.json ("gói:MÃ").
let uu = { sig: "", data: null, err: null };
function readUuTien() {
  const f = path.join(DATA, "UU-TIEN.json"), st = safeStat(f), sig = st ? st.mtimeMs + ":" + st.size : "-";
  if (sig === uu.sig) return uu;
  try { uu = { sig, data: JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")), err: null }; }
  catch (e) { uu = { sig, data: null, err: st ? "UU-TIEN.json đọc lỗi: " + clip(String(e.message || e), 120) : "chưa có data/UU-TIEN.json" }; }
  return uu;
}
let tasks = [], tasksSig = "";
const SEEN_FILE = path.join(DATA, ".task-seen.json"); // văn phòng tự ghi: lúc từng mục đổi trạng thái
const itemSeen = new Map(Object.entries((() => { try { return JSON.parse(fs.readFileSync(SEEN_FILE, "utf8")); } catch { return {}; } })()));
function readTasks() {
  const d = readUuTien().data;
  const defs = d && Array.isArray(d.dang_lam) ? d.dang_lam.map((v) => ({ n: v.thu_tu, name: v.viec, items: v.muc || [] })) : [];
  const pkgs = [...new Set(defs.flatMap((t) => t.items.map((x) => x.split(":")[0])))];
  const sig = uu.sig + "|" + pkgs.map((p) => { const st = safeStat(path.join(DATA, "goi", p, "viec.json")); return st ? st.mtimeMs + ":" + st.size : "-"; }).join("|") + "|" + luotSig;
  if (sig === tasksSig) return;
  tasksSig = sig;
  const cache = {};
  const item = (pkg, id) => {
    if (!cache[pkg]) { try { cache[pkg] = JSON.parse(fs.readFileSync(path.join(DATA, "goi", pkg, "viec.json"), "utf8").replace(/^﻿/, "")); } catch { cache[pkg] = { viec: [] }; } }
    return (cache[pkg].viec || []).find((v) => v.id === id);
  };
  const mtimeOf = (t) => { let m = 0; for (const x of t.items) { const st = safeStat(path.join(DATA, "goi", x.split(":")[0], "viec.json")); if (st) m = Math.max(m, st.mtimeMs); } return m || now(); };
  let seenDirty = false;
  const activeItemKeys = new Set();
  tasks = defs.map((t) => {
    const its = t.items.map((x) => { const [p, id] = x.split(":"); return { id, pkg: p, v: item(p, id) }; });
    let state = "todo", lanSua = 0;
    if (its.length) {
      const done = its.filter((x) => x.v && x.v.dat).length;
      state = done === its.length ? "done" : done > 0 || its.some((x) => x.v && (x.v.sha || x.v.lan_sua || x.v.bang_chung)) ? "doing" : "todo";
      lanSua = Math.max(0, ...its.map((x) => (x.v && x.v.lan_sua) || 0));
    }
    const open = its.find((x) => x.v && !x.v.dat) || its[0];
    const gc = String((open && open.v && open.v.ghi_chu) || "");
    let changedAt = 0;
    for (const x of its) {
      const k = t.n + ":" + x.pkg + ":" + x.id, sg = JSON.stringify(x.v || null), old = itemSeen.get(k);
      activeItemKeys.add(k);
      if (!old) { itemSeen.set(k, { sg, at: mtimeOf(t) }); seenDirty = true; }
      else if (old.sg !== sg) { itemSeen.set(k, { sg, at: now() }); seenDirty = true; }
      changedAt = Math.max(changedAt, itemSeen.get(k).at);
    }
    const holder = agentFromLabel((d.dang_lam.find((v) => v.thu_tu === t.n) || {}).chu);
    return { n: t.n, name: t.name, pkgs: [...new Set(its.map((x) => x.pkg))], state, lanSua, parts: its.map((x) => ({ id: x.id, dat: !!(x.v && x.v.dat) })),
      evidence: clip(mask(String((its.find((x) => x.v && x.v.bang_chung) || {}).v?.bang_chung || "")), 160), openId: open ? open.id : null, holderKey: holder, note: clip(mask(gc.split(" | ").pop()), 240), changedAt };
  });
  if (itemSeen.size > 500) {
    for (const k of itemSeen.keys()) { if (!activeItemKeys.has(k)) { itemSeen.delete(k); seenDirty = true; if (itemSeen.size <= 400) break; } }
  }
  if (seenDirty) { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(SEEN_FILE, JSON.stringify(Object.fromEntries(itemSeen))); } catch {} }
}

// ---------- máy: ổ đĩa + dịch vụ Docker (tùy chọn) ----------
const badSince = {};
const RETIRED = new Set(CFG.dockerRetired || []);
let sys = { cFreeGB: null, diskLabel: path.parse(os.homedir()).root, containers: [], checkedAt: 0 };
function readSys() {
  try { const s = fs.statfsSync(path.parse(os.homedir()).root); sys.cFreeGB = +(s.bavail * s.bsize / 1e9).toFixed(1); } catch {}
  if (!CFG.dockerFilter) return;
  execFile("docker", ["ps", "-a", "--filter", CFG.dockerFilter, "--format", "{{.Names}}|{{.State}}|{{.Status}}"], { timeout: 8000, windowsHide: true }, (err, out) => {
    if (err) return;
    sys.containers = out.trim().split("\n").filter(Boolean).map((l) => { const [n, s, st] = l.split("|"); const pre = String(CFG.dockerStrip || ""), name = pre && n.startsWith(pre) ? n.slice(pre.length) : n; return { name, state: s, status: st, retired: RETIRED.has(name) && s !== "running" }; });
    sys.checkedAt = now();
  });
}

// ---------- cần anh làm ----------
// (1) sổ data/CAN-ANH.md; (2) phiên đang mở hộp hỏi bạn; (3) tin gắn thẻ [CẦN ANH]; (4) phiên có vẻ dừng chờ bạn (đoán, xếp sau).
let canAnh = [], canAnhSig = "";
function readCanAnh() {
  const f = path.join(DATA, "CAN-ANH.md"), st = safeStat(f); if (!st) { canAnh = []; return; }
  const sig = st.mtimeMs + ":" + st.size; if (sig === canAnhSig) return; canAnhSig = sig;
  const rows = [];
  for (const l of fs.readFileSync(f, "utf8").split("\n")) {
    if (!/^\|\s*CA-/.test(l)) continue;
    const c = l.split("|").map((x) => x.trim());
    const at = Date.parse((c[2] || "").replace(" ", "T")) || st.mtimeMs;
    const who = agentFromId((c[3].match(/\b([0-9a-f]{8})\b/) || [])[1]) || agentFromLabel(c[3]);
    rows.push({ id: c[1], since: at, whoLabel: clip(mask(c[3]), 60), who, text: clip(mask(c[4]), 300), options: clip(mask(c[5] || ""), 300), open: /^CHỜ/i.test(c[6] || "") });
  }
  canAnh = rows;
}
const ASK_REPLY = /\?|anh (duyệt|chọn|quyết|cho phép|xác nhận|có muốn)|nói "?làm đi|anh trả lời|(chờ|đợi) anh (duyệt|quyết|trả lời|chọn|xác nhận)/i;
const ASK_EXPLICIT = /(chờ|cần|xin|hỏi|đợi)\s+(CEO|anh|chị|sếp)\s+(quyết|duyệt|xác nhận|trả lời|cho phép|chọn|bấm|làm|đăng nhập|cấp|mở)|CEO (cần|phải) (quyết|duyệt|xác nhận)|\b(cần|chờ) (CEO|sếp)\b/i;
const NOT_ASK = /không (cần|chờ|phải chờ) (CEO|anh|sếp)|không chờ CEO/i;
function askLine(text, re) {
  const parts = String(text).split(/(?<=[.?!])\s+|\n+/).map((x) => x.trim()).filter((x) => x && (x.match(/\|/g) || []).length < 2);
  for (let i = parts.length - 1; i >= 0; i--) if (re.test(parts[i])) return clip(parts[i], 240);
  return clip(parts[parts.length - 1] || "", 240);
}
function ceoAsks(out, t, limit = 14) {
  const items = [], seen = new Set();
  for (const r of canAnh) if (r.open) { items.push({ kind: "so", exact: true, who: r.who, whoLabel: r.whoLabel, since: r.since, text: r.text + (r.options ? " — " + r.options : ""), id: r.id, answered: !!(r.who && byKey[r.who] && byKey[r.who].lastUserAt > r.since) }); if (r.who) seen.add(r.who); }
  for (const s of out) { const a = byKey[s.key]; if (a && a.pendingAsk && t - a.pendingAsk.t < 24 * 3600000) { items.push({ kind: "hoi", exact: true, who: s.key, since: a.pendingAsk.t, text: a.pendingAsk.text }); seen.add(s.key); } }
  for (const e of events) if (t - e.t < 24 * 3600000 && /^\s*\[CẦN ANH/.test(e.body || e.title) && !seen.has(e.from)) { items.push({ kind: "tag", exact: true, who: e.from, to: e.to, since: e.t, text: clip(e.body || e.title, 300) }); seen.add(e.from); }
  for (const s of out) {
    const a = byKey[s.key]; if (!a || a.ceo || !a.lastTail || s.status === "active" || seen.has(s.key)) continue;
    const tail = a.lastTail.split(/(?<=[.?!])\s+/).filter((x) => (x.match(/\|/g) || []).length < 2).join(" ");
    if (a.lastUserAt && a.lastTextAt > a.lastUserAt && t - a.lastTextAt < 24 * 3600000 && /\b(anh|chị|sếp|CEO)\b/i.test(tail) && ASK_REPLY.test(tail.slice(-300)) && !NOT_ASK.test(tail)) {
      items.push({ kind: "reply", guess: true, who: s.key, since: a.lastTextAt, text: askLine(tail, /\?|anh (duyệt|chọn|quyết|cho phép|xác nhận|muốn|nói)|làm đi/i) }); seen.add(s.key);
    } else if (t - a.lastTextAt < 12 * 3600000 && ASK_EXPLICIT.test(tail) && !NOT_ASK.test(tail)) {
      items.push({ kind: "stop", guess: true, who: s.key, since: a.lastTextAt, text: askLine(tail, ASK_EXPLICIT) }); seen.add(s.key);
    }
  }
  return items.sort((x, y) => (!!x.guess - !!y.guess) || x.since - y.since).slice(0, limit);
}

// ---------- tiền AI theo ngày ----------
// Ước tính từ token đếm được trong nhật ký × bảng giá API trong config.json (gói thuê bao tháng thì không tốn thêm theo số này),
// cộng với số tiền các lượt DEV tự khai khi nhả lượt (vp luot nha --usd …) cho phần gọi AI ngoài Claude/Codex.
function moneyOf(week, t) {
  const day0 = new Date(t); day0.setHours(0, 0, 0, 0);
  const est = perf.costDays(CFG.prices, 7);
  const days = Array.from({ length: 7 }, (_, i) => ({ t: +day0 - (6 - i) * 86400000, usd: est[i] || 0, est: est[i] || 0, turns: 0, unknown: 0, calls: 0 }));
  const today = [];
  for (const r of week) {
    if (!r.end) continue;
    const d = days.find((x) => r.end >= x.t && r.end < x.t + 86400000); if (!d) continue;
    if (r.usd == null) d.unknown++; else { d.usd += r.usd; d.turns++; }
    if (d === days[6]) today.push({ t: r.end, who: r.agent, pkg: r.pkg, usd: r.usd });
  }
  return { cap: CFG.aiCapUsd, days, today: today.reverse(), source: "uoc-tinh", note: "ước tính theo giá API trong config.json + tiền lượt DEV tự khai" };
}

// ---------- ảnh chụp trạng thái ----------
function statusOf(a, t) {
  if (a.ceo) return a.ceoLastAt && t - a.ceoLastAt < 15 * 60000 ? "active" : "away";
  const quiet = a.mtime ? t - a.mtime : Infinity;
  let st = quiet < 90000 || (a.working && quiet < 10 * 60000) ? "active" : quiet < 6 * 3600000 ? "idle" : "away";
  if (a.platform === "claude") { const L = live.get(a.id); if (L) st = L.busy ? "active" : "idle"; else if (live.size && quiet > 90000) st = "away"; }
  return st;
}
// ---------- gộp nhân sự theo tiêu đề phiên ----------
// Phiên cùng nền tảng + cùng tiêu đề (đã chuẩn hóa) gộp thành MỘT thẻ "Tên ×N"; phiên không tiêu đề hoặc tiêu đề mặc định ("Codex <mã>") không gộp.
const ARCHIVE_AFTER = 6 * 3600000; // thẻ mà mọi phiên đều rảnh quá 6 giờ thì archived (trang hiện ở mục Lịch sử, không tính vào số đếm)
const STATUS_MAX = 80;             // dòng trạng thái: tối đa 80 ký tự, một dòng
const BUSY_TEXT = "Đang xử lý yêu cầu";
// Mã phiên → mã thẻ. Thẻ gộp lấy mã của phiên tạo sớm nhất (ổn định khi có phiên mới), nên vẫn là mã một phiên thật: nhắn tin, hòm thư dùng được ngay.
function groupKeys() {
  const by = new Map();
  for (const a of agents) {
    if (a.ceo || projectSources.isDefaultTitle(a.title, a.platform, a.id)) continue;
    const k = a.platform + "|" + projectSources.normTitle(a.title).slice(0, 200);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(a);
  }
  const m = new Map();
  for (const list of by.values()) {
    if (list.length < 2) continue;
    const rep = list.reduce((p, q) => (q.createdAt < p.createdAt || (q.createdAt === p.createdAt && q.key < p.key) ? q : p));
    for (const a of list) m.set(a.key, rep.key);
  }
  return m;
}
// Dòng trạng thái của nhân sự AI: một dòng, ≤ 80 ký tự, bỏ Markdown/JSON/xuống dòng, cắt có "…".
function statusLine(text, fallback = "") {
  let s = String(text || "").replace(/```[\s\S]*?(```|$)/g, " ").trim();
  if (/^[{\[]/.test(s)) return fallback;
  s = mask(s).replace(/[{\[][^{}\[\]]*"\s*:[^{}\[\]]*[}\]]/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^[\s#>*+•-]+/, "").replace(/[*~|]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return fallback;
  return s.length > STATUS_MAX ? s.slice(0, STATUS_MAX - 1).trimEnd() + "…" : s;
}
function agentStatusText(a, status) {
  const fallback = status === "active" ? "Đang làm việc" : "";
  if (status === "active" && a.lastUserAt && a.lastUserAt > (a.lastTextAt || 0)) { // việc đang làm là yêu cầu của người dùng
    const u = String(a.lastUserText || "").trim();
    return u.length > STATUS_MAX || /\n/.test(u) ? BUSY_TEXT : statusLine(u, BUSY_TEXT);
  }
  return statusLine(a.lastText, fallback);
}
// ---------- thợ harness ----------
// Thợ Codex của harness chạy --ephemeral nên không có nhật ký phiên; đọc thẳng <STORE>/harness/<lượt>/state.json (lib/harness-staff.js).
// Mỗi đầu việc là một thẻ "Thợ · <việc>" ở khu kỹ sư Codex, count 1; không nhận tin nhắn.
const HARNESS_DIR = path.join(DATA, "..", "..", "harness");
const harnessSeen = new Map();
function harnessRows(t) {
  if (CFG.sourceMode !== "project" || !PROJECTS.length) return [];
  let list = []; try { list = harnessStaff.readHarnessStaff({ harnessDir: HARNESS_DIR, projectPath: PROJECTS[0] }); } catch {}
  const live = new Set();
  const rows = list.map((h) => {
    live.add(h.key);
    const prev = harnessSeen.get(h.key);
    // Đổi trạng thái → một dòng ngắn trong dòng thời gian (lần đầu thấy: chỉ khi vừa xảy ra, tránh tràn lịch sử lúc mở văn phòng).
    if (prev !== h.taskStatus && ["running", "checked", "needs_review", "merged", "conflict", "integration_failed"].includes(h.taskStatus) && (prev !== undefined || t - h.lastActive < 10 * 60000)) {
      const title = clip(mask(`${h.name}: ${h.lastText}`), 110);
      pushEvent({ t: h.taskStatus === "running" ? t : Math.min(t, h.lastActive), kind: "harness", from: h.key, to: "ceo", title, body: clip(mask(`${title} (lượt ${h.run})`), 300) });
    }
    harnessSeen.set(h.key, h.taskStatus);
    const hist = Array.from({ length: 60 }, (_, i) => (h.status === "active" ? (i >= 55 ? 1 : 0) : (i === 59 - Math.floor((t - h.lastActive) / 60000) ? 1 : 0)));
    const name = clip(mask(h.name), 40), member = { sessionId: h.key, session: h.taskId.slice(0, 13), status: h.status, lastActiveAt: h.lastActive, host: null };
    return { key: h.key, name, role: clip(mask(h.role), 80), platform: "codex", room: "codex", where: "codex", status: h.status, flag: h.flag, session: member.session, sessionId: h.key, host: null,
      lastText: h.lastText, lastTextAt: h.lastActive, queuePos: null, lastActive: h.lastActive, sub: 0, hasJournal: true, isNew: t - h.createdAt < 3600000, createdAt: h.createdAt, hist,
      count: 1, members: [member], archived: h.archived, harness: true, run: clip(mask(h.run), 40), runId: h.runId, runStatus: h.runStatus, usage: h.usage };
  });
  for (const k of harnessSeen.keys()) if (!live.has(k)) harnessSeen.delete(k);
  return rows;
}
const STRENGTH = { active: 3, idle: 2, away: 1 };
const memberOf = (r) => ({ sessionId: r.sessionId, session: r.session, status: r.status, lastActiveAt: r.lastActive || 0, host: r.host });
const sleepy = (r, t) => r.status !== "active" && !r.flag && t - (r.lastActive || r.createdAt || t) > ARCHIVE_AFTER;
// rows: một dòng mỗi phiên (đã tính trạng thái từng phiên); trả về danh sách thẻ, giữ thứ tự xuất hiện đầu tiên.
function groupRows(rows, gmap, t) {
  const slots = new Map(), out = [];
  for (const r of rows) {
    if (r.platform === "human") { out.push({ ...r, count: 1, members: [], archived: false }); continue; }
    const gk = gmap.get(r.key) || r.key;
    if (!slots.has(gk)) { const s = { gk, list: [] }; slots.set(gk, s); out.push(s); }
    slots.get(gk).list.push(r);
  }
  return out.map((s) => {
    if (!s.list) return s;
    const sorted = s.list.slice().sort((x, y) => (y.lastActive || 0) - (x.lastActive || 0) || (y.createdAt || 0) - (x.createdAt || 0)), rep = sorted[0];
    const archived = sorted.every((r) => sleepy(r, t));
    if (sorted.length === 1) return { ...rep, count: 1, members: [memberOf(rep)], archived };
    const status = sorted.reduce((b, r) => (STRENGTH[r.status] > STRENGTH[b] ? r.status : b), "away");
    const flag = status === "active" ? null : sorted.some((r) => r.flag === "blocked") ? "blocked" : sorted.some((r) => r.flag === "waiting") ? "waiting" : null;
    const qs = sorted.map((r) => r.queuePos).filter((x) => x != null);
    return { ...rep, key: s.gk, status, flag, where: sorted.some((r) => r.where === "dev") ? "dev" : rep.where, queuePos: qs.length ? Math.min(...qs) : null,
      lastActive: Math.max(...sorted.map((r) => r.lastActive || 0)), sub: sorted.reduce((n, r) => n + r.sub, 0), isNew: sorted.some((r) => r.isNew),
      hist: rep.hist.map((v, i) => (sorted.some((r) => r.hist[i]) ? 1 : 0)), count: sorted.length, members: sorted.map(memberOf), archived };
  });
}

function snapshot() {
  const t = now(), nowMin = Math.floor(t / 60000);
  const gmap = groupKeys(), R = (k) => (k && gmap.get(k)) || k;
  const rows = agents.map((a) => {
    let status = statusOf(a, t), where = a.room, flag = null;
    if (dev.holder === a.key) { where = "dev"; status = "active"; }
    const qi = (dev.queue || []).findIndex((q) => q.agent === a.key);
    if (!a.ceo && /\[CHẶN\]|bị chặn|đang chặn|\bblocked\b/i.test(a.lastText) && status !== "active" && status !== "away" && t - a.lastTextAt < 3 * 3600000) flag = "blocked";
    else if (qi >= 0 && where !== "dev") { flag = "waiting"; where = "g1q"; }
    const L = !a.ceo && live.get(a.id);
    // Chủ văn phòng không bao giờ hiện nội dung phiên: chỉ "Có mặt"/"Vắng" theo hoạt động.
    const lt = a.ceo ? (status === "active" ? "Có mặt" : "Vắng") : agentStatusText(a, status);
    return { key: a.key, name: a.name, role: a.role, platform: a.platform, auto: a.auto === true, room: a.room, where, status, flag, session: a.ceo ? null : a.id.slice(0, 13), sessionId: a.ceo ? null : a.id, host: L && L.host ? L.host.slice(0, 8) : null,
      lastText: lt, lastTextAt: a.ceo ? a.ceoLastAt : a.lastTextAt, lastUserAt: a.ceo ? 0 : a.lastUserAt, cwd: a.ceo ? null : a.cwd || PROJECTS[0] || null, queuePos: qi >= 0 ? qi + 1 : null, lastActive: a.ceo ? a.ceoLastAt : a.mtime, sub: a.subActive || 0, subs: a.ceo ? [] : a.subs || [],
      hasJournal: !!(a.file || a.ceo), isNew: !a.ceo && t - a.createdAt < 3600000, createdAt: a.ceo ? null : a.createdAt, hist: Array.from({ length: 60 }, (_, i) => (a.mins.has(nowMin - 59 + i) ? 1 : 0)) };
  });
  const hrows = harnessRows(t), out = groupRows(rows, gmap, t).concat(hrows);
  const staff = out.filter((a) => a.platform !== "human"), liveStaff = staff.filter((a) => !a.archived);
  const staffCounts = { cards: staff.length, sessions: rows.filter((r) => r.platform !== "human").length + hrows.length, active: liveStaff.filter((a) => a.status === "active").length,
    waiting: liveStaff.filter((a) => a.status !== "active" && a.flag).length, idle: liveStaff.filter((a) => a.status !== "active" && !a.flag).length, archived: staff.length - liveStaff.length };
  const recent = events.filter((e) => t - e.t < 24 * 3600000).map((e) => (R(e.from) === e.from && R(e.to) === e.to ? e : { ...e, from: R(e.from), to: R(e.to) }));
  const alerts = [];
  if (dev.idleSince && t - dev.idleSince > 15 * 60000 && dev.queue.length) alerts.push({ level: "warn", text: `DEV trống ${Math.round((t - dev.idleSince) / 60000)} phút, hàng chờ còn ${dev.queue.length} gói` });
  if (dev.holderSince && t - dev.holderSince > 60 * 60000) alerts.push({ level: "warn", text: `Lượt DEV đã giữ ${Math.round((t - dev.holderSince) / 60000)} phút (${dev.holderLabel || "?"})` });
  for (const a of out) if (a.flag === "blocked" && !a.archived) alerts.push({ level: "bad", text: a.harness ? `${a.name} cần người duyệt lại` : `${a.name} đang bị chặn` });
  if (sys.cFreeGB != null && sys.cFreeGB < 15) alerts.push({ level: "bad", text: `Ổ ${sys.diskLabel} chỉ còn ${sys.cFreeGB} GB` });
  const bad = sys.containers.filter((c) => !c.retired && (c.state !== "running" || /unhealthy|Restarting/i.test(c.status)));
  const badNames = new Set(bad.map((c) => c.name)); for (const c of bad) badSince[c.name] = badSince[c.name] || t; for (const k of Object.keys(badSince)) if (!badNames.has(k)) delete badSince[k];
  const longBad = bad.filter((c) => t - badSince[c.name] >= 180000);
  if (longBad.length) alerts.push({ level: "bad", text: `DEV: ${longBad.map((c) => c.name).join(", ")} không khỏe hơn 3 phút` });
  const team = Array.from({ length: 180 }, (_, i) => { const m = nowMin - 179 + i; let c = 0, cx = 0, cl = 0; const seenG = new Set(); for (const a of agents) if (!a.ceo && a.mins.has(m) && !seenG.has(R(a.key))) { seenG.add(R(a.key)); c++; if (a.platform === "codex") cx++; else cl++; } return { t: m * 60000, n: c, codex: cx, claude: cl }; });
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const turns = dev.lastRows.filter((r) => r.end && r.end >= +day0).map((r) => ({ start: r.start, end: r.end, agent: R(r.agent), who: r.who, pkg: r.pkg, fail: r.fail, state: r.state }));
  if (dev.holderSince) turns.push({ start: dev.holderSince, end: t, agent: R(dev.holder), who: dev.holderLabel, pkg: dev.package, fail: false, live: true, state: "đang giữ lượt" });
  const week = dev.weekRows || [];
  const unclosed = week.filter((r) => !r.end && !(dev.holderLabel && r === week[week.length - 1]));
  const match = { total: week.length, ok: week.length - unclosed.length, pct: week.length ? Math.floor(((week.length - unclosed.length) / week.length) * 100) : 100, bad: unclosed.slice(-20).map((r) => ({ t: r.start, pkg: r.pkg, why: "lấy lượt mà chưa nhả", line: r.raw })) };
  const st = Object.fromEntries(out.map((a) => [a.key, a]));
  const taskView = tasks.map((tk) => {
    const rows = week.filter((r) => tk.pkgs.some((p) => r.pkg === p || r.pkg.startsWith(p)));
    const lt = rows[rows.length - 1] || null;
    const holder = R(tk.holderKey || (lt && lt.agent) || null);
    const since = Math.max(tk.changedAt || 0, lt ? lt.t : 0);
    const stale = tk.state !== "done" && since && t - since > 3600000 && !(holder && st[holder] && st[holder].status === "active");
    const liveT = !!(lt && !lt.end && (dev.holder || dev.holderLabel) && lt === week[week.length - 1]);
    return { ...tk, holderKey: R(tk.holderKey), holder, since, stale, last: lt && { t: lt.t, live: liveT, unread: !lt.end && !liveT, fail: lt.fail, pkg: lt.pkg, state: lt.state, result: lt.result, usd: lt.usd, raw: !lt.end && !liveT ? lt.raw : null } };
  });
  const ht = hopthuNow();
  if (ht.tong && ht.tong.nhac2) alerts.push({ level: "bad", text: `Hòm thư: ${ht.tong.nhac2} tin đã đọc lại ≥ 2 lần mà chưa xong` });
  const { weekRows, ...devOut } = dev;
  const devView = { ...devOut, holder: R(dev.holder), queue: dev.queue.map((q) => ({ ...q, agent: R(q.agent) })), lastRows: dev.lastRows.slice(-25).map((r) => ({ ...r, agent: R(r.agent) })) };
  const money = moneyOf(week, t); money.today = money.today.map((x) => ({ ...x, who: R(x.who) }));
  const asks = ceoAsks(rows, t).map((x) => ({ ...x, who: R(x.who), ...(x.to ? { to: R(x.to) } : {}) }));
  return { now: t, sourceNotes, title: CFG.title, subtitle: CFG.subtitle, ownerName: CFG.ownerName, tinKet: { at: t, items: [] }, agents: out, staffCounts, dev: { ...devView, match },
    sessions: rows.filter(r => r.platform !== 'human').map(r => ({...r, completedAt: byKey[r.key]?.done.at(-1)?.t || null})), sessionAsks: ceoAsks(rows, t, Infinity), turns, team, tasks: taskView, sys, events: recent.slice(-300), alerts, asks, money };
}

// ---------- vòng lặp ----------
readLive(); discover();
setInterval(() => { try { readLive(); } catch {} }, 3000);
setInterval(() => { try { discover(); } catch (e) { console.error("discover:", e.message); } }, 5000);
function tick() { for (const a of agents) { try { pollAgent(a); } catch {} } if (CFG.sourceMode !== "machine") { try { readDev(); } catch {} } }
tick();
setInterval(tick, 1000);
if (CFG.sourceMode !== "machine") {
  readTasks(); readSys(); readCanAnh();
  setInterval(() => { try { readTasks(); } catch {} try { readCanAnh(); } catch {} }, 1000);
  setInterval(readSys, 15000);
  perf.scanAll(agents.filter((a) => !a.ceo)); setInterval(() => perf.scanAll(agents.filter((a) => !a.ceo)), 3000);
}

// hòm thư, tổng quan, sổ sách: tính lại vài giây/lần, file chỉ đọc lại khi đổi
let hopthuCache = { at: 0, data: null };
function hopthuNow() {
  if (!hopthuCache.data || now() - hopthuCache.at >= 10000) { try { hopthuCache = { at: now(), data: hopthu.build(DATA, mask, agents) }; } catch (e) { hopthuCache = { at: now(), data: { error: String(e.message || e), roles: [], tong: {}, pending: { n: 0, ds: [] } } }; } }
  return hopthuCache.data;
}
let tqCache = { at: 0, json: null };
function tongquanNow() {
  if (tqCache.json && now() - tqCache.at < 3000) return tqCache.json;
  let json;
  try { const u = readUuTien(); json = JSON.stringify(tongquan.build({ uu: u.data, uuErr: u.err, snap: snapshot(), ht: hopthuNow(), dataDir: DATA, mask, clip })); }
  catch (e) { json = JSON.stringify({ error: clip(mask(String(e.message || e)), 200), rows: [], bots: [] }); }
  tqCache = { at: now(), json }; return json;
}
let docsCache = { at: 0, json: null };
function docsNow() {
  if (docsCache.json && now() - docsCache.at < 1500) return docsCache.json;
  const s = snapshot();
  const d = docs.build(CFG, DATA, mask, maskDoc, { tasks: s.tasks, asks: s.asks, dev: { holder: s.dev.holder, holderLabel: s.dev.holderLabel, package: s.dev.package, holderSince: s.dev.holderSince, idleSince: s.dev.idleSince, queue: s.dev.queue },
    agents: s.agents.map((a) => ({ key: a.key, name: a.name, session: a.session, host: a.host, status: a.status, room: a.room, platform: a.platform, role: a.role, count: a.count, archived: a.archived })) });
  docsCache = { at: now(), json: JSON.stringify(d) }; return docsCache.json;
}

// ---------- máy chủ web ----------
const clients = new Set(), perfClients = new Set();
let perfCache = null;
const perfNow = () => { if (!perfCache || now() - perfCache.at > 1500) perfCache = { at: now(), data: perf.compute(agents.filter((a) => !a.ceo), snapshot().agents, events, dev.weekRows || []) }; return perfCache.data; };
setInterval(() => { if (!clients.size) return; const d = "data: " + JSON.stringify(snapshot()) + "\n\n"; for (const r of clients) r.write(d); }, 1000);
setInterval(() => { if (!perfClients.size) return; const d = "data: " + JSON.stringify(perfNow()) + "\n\n"; for (const r of perfClients) r.write(d); }, 2000);

// Khóa xem (tùy chọn): đặt "accessKey" trong config.json thì phải nhập khóa một lần mới xem được (nên bật khi mở ra Internet).
const KEY = String(CFG.accessKey || "");
const keyHash = KEY ? crypto.createHash("sha256").update(KEY).digest("hex").slice(0, 32) : "";
const sameKey = (x) => { const a = Buffer.from(String(x || "")), b = Buffer.from(KEY); return a.length === b.length && crypto.timingSafeEqual(a, b); };
function authed(req, url) {
  if (!KEY) return true;
  const ck = (req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith("vpk="));
  return (ck && ck.slice(4) === keyHash) || sameKey(url.searchParams.get("key"));
}
const LOGIN = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Văn phòng AI</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#05070a;color:#eee;font-family:system-ui,sans-serif">
<form method="get" style="display:grid;gap:10px;width:min(320px,90vw)"><b style="font-size:18px">Nhập khóa xem văn phòng</b>
<input name="key" type="password" autofocus style="padding:12px;border-radius:10px;border:1px solid #333;background:#111;color:#eee;font-size:16px">
<button style="padding:12px;border-radius:10px;border:0;background:#ecc970;font-weight:700;font-size:15px">Vào xem</button></form></body>`;
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };
const json = (res, body) => { res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" }); res.end(typeof body === "string" ? body : JSON.stringify(body)); };
function sse(req, res, set, first) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.write("data: " + JSON.stringify(first) + "\n\n"); set.add(res); req.on("close", () => set.delete(res));
}
// Một phiên cho khung chi tiết của trang Phiên (chỉ đọc): trao đổi gần nhất, tin nhắn với phiên khác, các lần kết thúc lượt, số lệnh 1 giờ qua.
// Nội dung đã che khóa; tổng chữ hội thoại tối đa 16 000 ký tự, mới nhất được giữ trước.
function talkOf(id, platform, limit) {
  const a = agents.find((x) => !x.ceo && x.id === id && x.platform === platform);
  if (!a) return { found: false };
  const n = Math.min(Math.max(parseInt(limit, 10) || 12, 1), 24), t = now(), rows = [];
  let size = 0;
  for (const r of (a.talk || []).slice(-n).reverse()) { size += r.text.length; if (size > 16000) break; rows.unshift(r); }
  const msgs = events.filter((e) => e.kind === "msg" && (e.from === a.key || e.to === a.key) && t - e.t < 24 * 3600000).slice(-10)
    .map((e) => ({ t: e.t, out: e.from === a.key, peer: e.from === a.key ? e.to : e.from, text: clip(String(e.title || ""), 160) }));
  const hour = a.tools.filter((x) => t - x.t < 3600000);
  return { found: true, talk: rows, msgs, done: a.done.slice(-10).map((d) => d.t), tools: { hour: hour.length, errors: hour.filter((x) => x.err).length, lastAt: a.tools.length ? a.tools[a.tools.length - 1].t : 0 } };
}
function routeChat(req, res, url) {
  chat.handle(req, res, url, { CFG, DATA, agentByKey: (k) => Object.hasOwn(byKey, k) ? byKey[k] : null, onEvent: pushEvent, ht: hopthuNow, groupKey: (k) => groupKeys().get(k) || k }).then((r) => { if (r === false) { res.writeHead(404); res.end(); } }).catch(() => { if (!res.headersSent) { res.writeHead(500); res.end(); } });
}
const officeServer = http.createServer((req, res) => {
  // This instance accepts only requests addressed to the local office.
  const hosts = new Set(['localhost:' + PORT, '127.0.0.1:' + PORT]);
  const host = String(req.headers.host || '').toLowerCase();
  if (!hosts.has(host) || req.headers['sec-fetch-site'] === 'cross-site' ||
      (req.headers.origin && ![...hosts].some(h => req.headers.origin === 'http://' + h))) {
    res.writeHead(403); return res.end('Local office only');
  }
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'");
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'POST' && !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
    res.writeHead(415); return res.end('JSON required');
  }
  let url;
  try { url = new URL(req.url, 'http://' + host); }
  catch { res.writeHead(400); return res.end('Bad URL'); }
  if (!authed(req, url)) { res.writeHead(401, { "Content-Type": "text/html; charset=utf-8" }); return res.end(LOGIN); }
  if (KEY && url.searchParams.has("key")) { res.writeHead(302, { "Set-Cookie": `vpk=${keyHash}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`, Location: url.pathname }); return res.end(); }
  if (url.pathname === "/events") return sse(req, res, clients, snapshot());
  if (url.pathname === "/state") return json(res, snapshot());
  if (url.pathname === "/perf-events") return sse(req, res, perfClients, perfNow());
  if (url.pathname === "/perf") return json(res, perfNow());
  if (url.pathname === "/hopthu") return json(res, hopthuNow());
  if (url.pathname === "/talk") return json(res, talkOf(url.searchParams.get("sessionId"), url.searchParams.get("platform"), url.searchParams.get("limit")));
  if (url.pathname === "/tongquan") return json(res, tongquanNow());
  if (url.pathname === "/docs") return json(res, docsNow());
  if (url.pathname === "/chat/send" && req.method === "POST") { // thợ harness không có hòm thư: báo rõ thay vì lỗi chung
    const chunks = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size <= 30000) chunks.push(c); });
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      let to = ""; try { to = String(JSON.parse(raw.toString("utf8") || "{}").to || ""); } catch {}
      if (/^h-/.test(to)) { res.writeHead(400, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); return res.end(JSON.stringify({ error: "Thợ harness làm theo kế hoạch của lượt, không nhận tin nhắn. Muốn đổi việc, nhắn cho phiên Claude lập kế hoạch." })); }
      const replay = Readable.from(size ? [raw] : []); replay.headers = req.headers; replay.socket = req.socket; replay.method = req.method; replay.url = req.url;
      routeChat(replay, res, url);
    });
    return;
  }
  if (url.pathname.startsWith("/chat/")) {
    return routeChat(req, res, url);
  }
  const file = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
  const p = path.join(ROOT, "public", path.normalize(file).replace(/^(\.\.[\\/])+/, ""));
  if (!p.startsWith(path.join(ROOT, "public"))) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("không có"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream", "Cache-Control": "no-cache" }); res.end(buf);
  });
}).listen(PORT, CFG.host, () => {
  PORT = officeServer.address().port;
  if (process.send) process.send({ type: "ready", port: PORT });
  console.log(`\n  ${CFG.title} đang chạy`);
  console.log(`  Mở trên máy này:  http://localhost:${PORT}`);
  console.log(`  Dự án theo dõi:   ${PROJECTS.length ? PROJECTS.join(", ") : "mọi dự án trên máy"}`);
  console.log(`  Sổ điều phối:     ${DATA}`);
  console.log(`  Khóa xem:         ${KEY ? "đang bật" : "tắt (chỉ máy này xem được nếu host = 127.0.0.1)"}\n`);
});

if (process.send) process.on("disconnect", () => process.exit(0));
