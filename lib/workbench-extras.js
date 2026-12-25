'use strict';
// Động cơ mở rộng chuẩn Claude Desktop cục bộ:
// - Thư viện Artifact & Mẫu lệnh (workspaces/_library.json)
// - Khám phá Tiện ích / Skills / MCP thực tế trên máy (chỉ đọc metadata công khai, 0 rò rỉ bí mật/đường dẫn gốc)
// - Bộ lập lịch tự động cục bộ (workspaces/_schedules.json) chạy lệnh dự án hoặc gợi ý phiên định kỳ
// - Thư viện Khám phá (Explore blueprints) & Tìm kiếm toàn cục (Search across sessions, projects, library, plugins)

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { maskSecrets } = require('./agy-council');

const MAX_LIBRARY_ITEMS = 100;
const MAX_LIBRARY_BYTES = 256 * 1024;
const MAX_SCHEDULES = 30;

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Math.random().toString(16).slice(2, 8);
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function clip(s, max = 160) {
  const clean = maskSecrets(String(s || '')).trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

// ---------- 1. THƯ VIỆN ARTIFACT & MẪU LỆNH (YOUR LIBRARY) ----------
class LibraryStore {
  constructor(storeDir) {
    this.file = path.join(storeDir, '_library.json');
  }

  _load() {
    const raw = readJson(this.file, []);
    return Array.isArray(raw) ? raw : [];
  }

  list({ kind = 'all', q = '' } = {}) {
    const query = String(q || '').trim().toLowerCase();
    return this._load()
      .filter((item) => {
        if (kind !== 'all' && item.kind !== kind) return false;
        if (!query) return true;
        return (item.title + ' ' + (item.lang || '') + ' ' + (item.summary || '') + ' ' + (item.content || ''))
          .toLowerCase().includes(query);
      })
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0));
  }

  get(id) {
    const cleanId = String(id || '').trim();
    if (!cleanId) return null;
    return this._load().find((x) => x.id === cleanId) || null;
  }

  save({ id, type, kind = 'artifact', title = '', lang = '', content = '', html = '', summary = '', tags = [] } = {}) {
    const rawKind = String(type || kind || 'artifact').toLowerCase();
    const k = ['artifact', 'prompt', 'note'].includes(rawKind) ? rawKind : 'artifact';
    const resolvedLang = String(lang || (!['artifact', 'prompt', 'note'].includes(String(kind || '').toLowerCase()) ? kind : '') || (k === 'artifact' ? 'html' : 'markdown')).slice(0, 24);
    const cleanTitle = clip(title || (k === 'prompt' ? 'Mẫu lệnh mới' : 'Bản xem trước đã lưu'), 90);
    const body = maskSecrets(String(content || html || ''));
    if (!body.trim()) throw fail('Nội dung lưu vào Thư viện không được để trống.');
    if (Buffer.byteLength(body, 'utf8') > MAX_LIBRARY_BYTES) {
      throw fail('Mục Thư viện vượt quá giới hạn 256 KiB.', 413);
    }

    const items = this._load();
    const now = new Date().toISOString();
    const cleanTags = Array.isArray(tags)
      ? tags.map((t) => clip(t, 28)).filter(Boolean).slice(0, 6)
      : [];

    const existingIdx = id ? items.findIndex((x) => x.id === String(id)) : -1;
    let entry;
    if (existingIdx >= 0) {
      entry = {
        ...items[existingIdx],
        kind: k,
        title: cleanTitle,
        lang: resolvedLang || items[existingIdx].lang || 'text',
        summary: clip(summary || body.replace(/\s+/g, ' '), 160),
        content: body,
        tags: cleanTags.length ? cleanTags : items[existingIdx].tags,
        updatedAt: now,
      };
      items[existingIdx] = entry;
    } else {
      entry = {
        id: 'lib-' + crypto.randomBytes(6).toString('hex'),
        kind: k,
        title: cleanTitle,
        lang: resolvedLang,
        summary: clip(summary || body.replace(/\s+/g, ' '), 160),
        content: body,
        tags: cleanTags,
        createdAt: now,
        updatedAt: now,
      };
      items.unshift(entry);
      if (items.length > MAX_LIBRARY_ITEMS) items.length = MAX_LIBRARY_ITEMS;
    }

    atomicWrite(this.file, items);
    return entry;
  }

  delete(id) {
    const cleanId = String(id || '').trim();
    const items = this._load();
    const next = items.filter((x) => x.id !== cleanId);
    if (next.length === items.length) throw fail('Không tìm thấy mục này trong Thư viện.', 404);
    atomicWrite(this.file, next);
    return { ok: true, deletedId: cleanId };
  }
}

// ---------- 2. KHÁM PHÁ PLUGINS / SKILLS / MCP CỤC BỘ ----------
function parseFrontmatter(md) {
  const text = String(md || '');
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return { name: '', description: '' };
  const body = m[1];
  const cleanVal = (v) => String(v || '').trim().replace(/^['"]|['"]$/g, '');
  const nameM = /^name:\s*(.+)$/m.exec(body);
  let desc = '';
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const dm = /^description:\s*(.*)$/.exec(lines[i]);
    if (!dm) continue;
    const inline = dm[1].trim();
    if (!inline || /^[>|][-+]?$/.test(inline)) {
      const parts = [];
      for (let j = i + 1; j < lines.length; j++) {
        if (/^[ \t]+/.test(lines[j])) parts.push(lines[j].trim());
        else if (!lines[j].trim() && parts.length) break;
        else break;
      }
      desc = parts.join(' ');
    } else {
      desc = inline;
    }
    break;
  }
  return {
    name: cleanVal(nameM ? nameM[1] : ''),
    description: cleanVal(desc),
  };
}

function scanSkillDir(dir, sourceLabel, idPrefix) {
  const found = [];
  if (!dir || !fs.existsSync(dir)) return found;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return found; }
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    const skillMd = path.join(dir, ent.name, 'SKILL.md');
    if (!fs.existsSync(skillMd)) continue;
    try {
      const head = fs.readFileSync(skillMd, 'utf8').slice(0, 2048);
      const fm = parseFrontmatter(head);
      found.push({
        id: idPrefix + ':' + ent.name,
        name: clip(fm.name || ent.name, 64),
        description: clip(fm.description || ('Kỹ năng cục bộ tại ' + sourceLabel), 180),
        category: 'skill',
        source: sourceLabel,
        builtin: false,
      });
    } catch {}
    if (found.length >= 40) break;
  }
  return found;
}

class PluginRegistry {
  constructor(storeDir) {
    this.stateFile = path.join(storeDir, '_plugins.json');
  }

  _readStates() {
    const raw = readJson(this.stateFile, {});
    return raw && typeof raw === 'object' ? raw : {};
  }

  list({ projectPath = '', userHome = os.homedir(), skipHostScan = false } = {}) {
    const states = this._readStates();
    const items = [
      {
        id: 'builtin:browser',
        name: 'Trình duyệt tích hợp & Artifact',
        description: 'Mở web cục bộ, quét cổng dev server và xem trực tiếp mã HTML/SVG trong sandbox an toàn.',
        category: 'builtin',
        source: 'Văn phòng AI',
        builtin: true,
      },
      {
        id: 'builtin:workbench',
        name: 'Công cụ Dự án (Tệp, Git Diff & Terminal)',
        description: 'Duyệt tệp chỉ đọc (tự chặn khóa bí mật), xem Git diff tô màu và chạy lệnh Terminal cục bộ.',
        category: 'builtin',
        source: 'Văn phòng AI',
        builtin: true,
      },
      {
        id: 'builtin:council',
        name: 'Hội đồng Đàn Ong & Cổng HITL',
        description: 'Điều phối nhiều tài khoản AI cục bộ cùng phân tích, bỏ phiếu đồng thuận và chờ chủ duyệt.',
        category: 'builtin',
        source: 'Văn phòng AI',
        builtin: true,
      },
      {
        id: 'builtin:schedules',
        name: 'Lịch tự động Cục bộ (Scheduled)',
        description: 'Tự chạy lệnh kiểm thử hoặc gợi ý phiên định kỳ theo phút/giờ ngay trên máy.',
        category: 'builtin',
        source: 'Văn phòng AI',
        builtin: true,
      },
    ];

    if (projectPath && fs.existsSync(projectPath)) {
      items.push(...scanSkillDir(path.join(projectPath, '.agents', 'skills'), 'Dự án (.agents/skills)', 'proj-skill'));
      items.push(...scanSkillDir(path.join(projectPath, '.claude', 'skills'), 'Dự án (.claude/skills)', 'proj-claude'));
    }

    if (!skipHostScan && userHome) {
      items.push(...scanSkillDir(path.join(userHome, '.claude', 'skills'), 'Claude cục bộ', 'claude-skill'));

      // Quét danh sách plugin cục bộ của Antigravity (chỉ lấy tên thư mục, không mở khóa)
      const agyPluginsDir = path.join(userHome, '.gemini', 'config', 'plugins');
      if (fs.existsSync(agyPluginsDir)) {
        try {
          for (const ent of fs.readdirSync(agyPluginsDir, { withFileTypes: true }).slice(0, 20)) {
            if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
            items.push({
              id: 'agy-plugin:' + ent.name,
              name: clip(ent.name, 64),
              description: 'Plugin cục bộ trong cấu hình Antigravity trên máy.',
              category: 'plugin',
              source: 'Antigravity',
              builtin: false,
            });
          }
        } catch {}
      }

      // Quét tên MCP server trong ~/.claude.json hoặc ~/.claude/settings.json (CHỈ lấy tên khóa, TUYỆT ĐỐI không đọc env/token)
      for (const rel of [path.join(userHome, '.claude.json'), path.join(userHome, '.claude', 'settings.json')]) {
        if (!fs.existsSync(rel)) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(rel, 'utf8'));
          const servers = parsed && parsed.mcpServers && typeof parsed.mcpServers === 'object' ? Object.keys(parsed.mcpServers) : [];
          for (const name of servers.slice(0, 20)) {
            if (items.some((x) => x.id === 'mcp:' + name)) continue;
            items.push({
              id: 'mcp:' + name,
              name: clip(name, 64),
              description: 'Máy chủ MCP đã cấu hình cục bộ cho Claude Code.',
              category: 'mcp',
              source: 'MCP cục bộ',
              builtin: false,
            });
          }
        } catch {}
      }
    }

    return items.map((item) => ({
      ...item,
      enabled: states[item.id] !== undefined ? !!states[item.id] : true,
    }));
  }

  toggle(id, enabled) {
    const cleanId = String(id || '').trim().slice(0, 120);
    if (!cleanId) throw fail('Thiếu mã tiện ích cần bật/tắt.');
    const states = this._readStates();
    states[cleanId] = !!enabled;
    atomicWrite(this.stateFile, states);
    return { ok: true, id: cleanId, enabled: !!enabled };
  }
}

// ---------- 3. LỊCH TỰ ĐỘNG CỤC BỘ (SCHEDULED TASKS) ----------
class ScheduleManager {
  constructor(storeDir, { onRun } = {}) {
    this.file = path.join(storeDir, '_schedules.json');
    this.onRun = typeof onRun === 'function' ? onRun : null;
    this.timer = null;
    this.runningIds = new Set();
  }

  _load() {
    const raw = readJson(this.file, []);
    return Array.isArray(raw) ? raw : [];
  }

  _saveAll(list) {
    atomicWrite(this.file, list);
  }

  list() {
    return this._load().sort((a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0));
  }

  save({ id, name, kind = 'command', target = '', intervalMinutes = 60, projectPath = '', projectName = '', enabled = true } = {}) {
    const cleanName = clip(name || '', 80);
    if (!cleanName) throw fail('Hãy đặt tên cho lịch tự động.');
    const cleanKind = kind === 'prompt' ? 'prompt' : 'command';
    const cleanTarget = maskSecrets(String(target || '')).trim().slice(0, 600);
    if (!cleanTarget) throw fail(cleanKind === 'prompt' ? 'Hãy nhập nội dung nhắc việc cho trợ lý.' : 'Hãy nhập lệnh cần chạy định kỳ.');
    const mins = Math.max(1, Math.min(10080, Math.round(Number(intervalMinutes) || 60)));

    const list = this._load();
    const now = new Date().toISOString();
    const nextRunAt = new Date(Date.now() + mins * 60000).toISOString();
    const idx = id ? list.findIndex((x) => x.id === String(id)) : -1;

    let entry;
    if (idx >= 0) {
      entry = {
        ...list[idx],
        name: cleanName,
        kind: cleanKind,
        target: cleanTarget,
        intervalMinutes: mins,
        projectName: clip(projectName || list[idx].projectName || 'van-phong-ai', 80),
        projectPath: projectPath || list[idx].projectPath || '',
        enabled: !!enabled,
        nextRunAt: enabled ? nextRunAt : null,
        updatedAt: now,
      };
      list[idx] = entry;
    } else {
      if (list.length >= MAX_SCHEDULES) throw fail('Đã đạt tối đa 30 lịch tự động cục bộ.');
      entry = {
        id: 'sch-' + crypto.randomBytes(6).toString('hex'),
        name: cleanName,
        kind: cleanKind,
        target: cleanTarget,
        intervalMinutes: mins,
        projectName: clip(projectName || (projectPath ? path.basename(projectPath) : 'van-phong-ai'), 80),
        projectPath: projectPath || '',
        enabled: !!enabled,
        lastRunAt: null,
        lastStatus: 'idle',
        lastSummary: 'Chưa chạy lần nào',
        nextRunAt: enabled ? nextRunAt : null,
        createdAt: now,
        updatedAt: now,
      };
      list.unshift(entry);
    }

    this._saveAll(list);
    return this._public(entry);
  }

  _public(raw) {
    const { projectPath: _omit, ...pub } = raw;
    return pub;
  }

  listPublic() {
    return this.list().map((x) => this._public(x));
  }

  toggle(id, enabled) {
    const list = this._load();
    const idx = list.findIndex((x) => x.id === String(id || ''));
    if (idx < 0) throw fail('Không tìm thấy lịch tự động này.', 404);
    list[idx].enabled = !!enabled;
    list[idx].nextRunAt = enabled ? new Date(Date.now() + (list[idx].intervalMinutes || 60) * 60000).toISOString() : null;
    list[idx].updatedAt = new Date().toISOString();
    this._saveAll(list);
    return this._public(list[idx]);
  }

  delete(id) {
    const cleanId = String(id || '');
    const list = this._load();
    const next = list.filter((x) => x.id !== cleanId);
    if (next.length === list.length) throw fail('Không tìm thấy lịch tự động này.', 404);
    this._saveAll(next);
    return { ok: true, deletedId: cleanId };
  }

  async runNow(id) {
    const list = this._load();
    const idx = list.findIndex((x) => x.id === String(id || ''));
    if (idx < 0) throw fail('Không tìm thấy lịch tự động này.', 404);
    const item = list[idx];
    if (this.runningIds.has(item.id)) throw fail('Lịch này đang chạy, vui lòng chờ xong lượt hiện tại.', 409);

    this.runningIds.add(item.id);
    const startedAt = new Date().toISOString();
    let ok = true;
    let summary = 'Hoàn tất';
    let sessionId = null;

    try {
      if (this.onRun) {
        const res = await this.onRun(item);
        ok = res?.ok !== false;
        summary = clip(res?.summary || (ok ? 'Chạy thành công' : 'Có lỗi khi chạy'), 220);
        sessionId = res?.sessionId || null;
      }
    } catch (err) {
      ok = false;
      summary = clip(err?.message || 'Lỗi thực thi lịch tự động', 220);
    } finally {
      this.runningIds.delete(item.id);
    }

    const fresh = this._load();
    const fIdx = fresh.findIndex((x) => x.id === item.id);
    if (fIdx >= 0) {
      fresh[fIdx].lastRunAt = startedAt;
      fresh[fIdx].lastStatus = ok ? 'ok' : 'error';
      fresh[fIdx].lastSummary = summary;
      if (sessionId) fresh[fIdx].lastSessionId = sessionId;
      fresh[fIdx].nextRunAt = fresh[fIdx].enabled
        ? new Date(Date.now() + (fresh[fIdx].intervalMinutes || 60) * 60000).toISOString()
        : null;
      fresh[fIdx].updatedAt = new Date().toISOString();
      this._saveAll(fresh);
      return this._public(fresh[fIdx]);
    }
    return this._public(item);
  }

  startTicker() {
    if (this.timer || process.env.VP_LIVE_QUOTA === '0') return;
    this.timer = setInterval(() => {
      const now = Date.now();
      for (const item of this._load()) {
        if (!item.enabled || this.runningIds.has(item.id)) continue;
        const due = item.nextRunAt ? Date.parse(item.nextRunAt) : 0;
        if (due > 0 && due <= now) {
          this.runNow(item.id).catch(() => {});
        }
      }
    }, 30000);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  stopTicker() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

// ---------- 4. KHÁM PHÁ MẪU CÔNG VIỆC (EXPLORE GALLERY) ----------
const EXPLORE_TEMPLATES = [
  {
    id: 'exp-code-review',
    badge: 'Code',
    title: 'Rà soát thay đổi Git & Bảo mật',
    titleEn: 'Git Diff & Security Review',
    desc: 'Kiểm tra nhanh toàn bộ thay đổi chưa commit, phát hiện rò rỉ khóa, lỗi biên và rủi ro hồi quy.',
    descEn: 'Audit uncommitted Git changes for secret leaks, edge cases and regression risks.',
    mode: 'plan',
    action: 'prompt',
    prompt: 'Hãy kiểm tra toàn bộ thay đổi Git hiện tại trong dự án, chỉ ra các lỗi tiềm ẩn, điểm chưa an toàn và đề xuất sửa ngắn gọn theo mức ưu tiên.',
  },
  {
    id: 'exp-ui-prototype',
    badge: 'Artifact',
    title: 'Dựng thử giao diện HTML trực tiếp',
    titleEn: 'Live HTML UI Prototype',
    desc: 'Mở ngay một bản mẫu giao diện sạch trong Trình duyệt tích hợp để kiểm thử responsive Desktop/Tablet/Mobile.',
    descEn: 'Open a clean responsive HTML prototype right inside the Integrated Browser pane.',
    mode: 'ask',
    action: 'artifact',
    artifactTitle: 'Bản mẫu Bảng điều khiển Desktop',
    artifactHtml: '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bản mẫu giao diện</title><style>body{margin:0;padding:28px;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#faf8f4;color:#1b1917}.card{max-width:560px;margin:0 auto;padding:22px;border-radius:16px;background:#fff;border:1px solid rgba(27,25,23,.1);box-shadow:0 8px 24px rgba(27,25,23,.06)}.pill{display:inline-block;padding:4px 10px;border-radius:999px;background:#eef5ee;color:#2f6846;font-size:12px;font-weight:600}h1{margin:12px 0 8px;font-size:22px}p{margin:0 0 16px;color:#5c564e;line-height:1.55}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.stat{padding:12px;border-radius:12px;background:#f5f2eb}.stat b{display:block;font-size:18px;margin-top:4px}</style></head><body><div class="card"><span class="pill">Artifact Sandbox · Cục bộ</span><h1>Bản xem trước trực tiếp</h1><p>Mọi khối mã HTML hoặc SVG do trợ lý tạo ra đều có thể mở trực tiếp ngay bên cạnh khung chat mà không cần đổi cửa sổ.</p><div class="grid"><div class="stat"><small>Độ trễ</small><b>12 ms</b></div><div class="stat"><small>Chế độ</small><b>127.0.0.1</b></div><div class="stat"><small>Cô lập</small><b>Sandbox</b></div></div></div></body></html>',
  },
  {
    id: 'exp-bug-triage',
    badge: 'Debug',
    title: 'Truy vết lỗi & Viết bài test hồi quy',
    titleEn: 'Root-Cause Triage & Regression Test',
    desc: 'Phân tích nguyên nhân gốc rễ, khoanh vùng đúng tệp cần sửa và viết sẵn bài kiểm thử tự động.',
    descEn: 'Trace root cause, narrow down the fix scope and add an automated regression test.',
    mode: 'ask',
    action: 'prompt',
    prompt: 'Hãy tìm nguyên nhân gốc của lỗi gần nhất trong dự án, liệt kê các tệp liên quan và đề xuất bài kiểm thử hồi quy tối giản trước khi sửa mã.',
  },
  {
    id: 'exp-architecture-plan',
    badge: 'Plan',
    title: 'Lập kế hoạch kiến trúc không chạm mã',
    titleEn: 'Read-Only Architecture Plan',
    desc: 'Chạy ở chế độ Chỉ lập kế hoạch (Plan) để thiết kế tính năng mới rõ ràng từng bước trước khi code.',
    descEn: 'Run in Plan mode to map out a new feature step-by-step without touching files.',
    mode: 'plan',
    action: 'prompt',
    prompt: 'Ở chế độ lập kế hoạch (không sửa tệp), hãy khảo sát cấu trúc dự án hiện tại và đề xuất bản thiết kế tối gọn cho tính năng tiếp theo kèm các rủi ro cần tránh.',
  },
  {
    id: 'exp-council-debate',
    badge: 'Hội đồng',
    title: 'Huy động Hội đồng Đàn Ong phản biện',
    titleEn: 'Multi-Account Bee Council',
    desc: 'Cho nhiều tài khoản AI cùng đề xuất phương án song song, chấm điểm chéo và dừng tại Cổng HITL.',
    descEn: 'Let multiple local AI accounts propose solutions in parallel and pause at the HITL gate.',
    mode: 'ask',
    action: 'prompt',
    prompt: '/council Đánh giá tổng thể hiệu năng, bảo mật và trải nghiệm của dự án hiện tại rồi đề xuất 3 phương án nâng cấp.',
  },
  {
    id: 'exp-release-notes',
    badge: 'Docs',
    title: 'Tổng hợp nhật ký thay đổi từ Git Log',
    titleEn: 'Generate Release Notes from Git',
    desc: 'Đọc lịch sử commit gần đây và viết bản tóm tắt phát hành mạch lạc bằng tiếng Việt.',
    descEn: 'Read recent Git commits and draft concise release notes.',
    mode: 'plan',
    action: 'prompt',
    prompt: 'Hãy tổng hợp các thay đổi quan trọng nhất gần đây trong kho mã thành ghi chú phát hành ngắn gọn, chia theo Tính năng mới, Sửa lỗi và Cải thiện.',
  },
];

function searchAll({ q = '', sessions = [], addedProjects = [], libraryItems = [], plugins = [] } = {}) {
  const query = String(q || '').trim().toLowerCase();
  const hit = (s) => !query || String(s || '').toLowerCase().includes(query);

  const matchedSessions = sessions
    .filter((s) => {
      if (hit(s.title) || hit(s.shortId) || hit(s.projectName) || hit(s.modelLabel)) return true;
      return Array.isArray(s.messages) && s.messages.some((m) => hit(m.text));
    })
    .slice(0, 12)
    .map((s) => ({
      id: s.id,
      shortId: s.shortId,
      title: s.title,
      projectName: s.projectName,
      updatedAt: s.updatedAt,
    }));

  const matchedProjects = addedProjects
    .filter((p) => hit(p.name))
    .slice(0, 8)
    .map((p) => ({ id: p.id, name: p.name }));

  const matchedLibrary = libraryItems
    .filter((it) => hit(it.title) || hit(it.summary) || hit(it.lang))
    .slice(0, 10)
    .map((it) => ({ id: it.id, kind: it.kind, title: it.title, lang: it.lang, summary: it.summary }));

  const matchedPlugins = plugins
    .filter((pl) => hit(pl.name) || hit(pl.description) || hit(pl.source))
    .slice(0, 10)
    .map((pl) => ({ id: pl.id, name: pl.name, category: pl.category, source: pl.source, enabled: pl.enabled }));

  return {
    q: query,
    sessions: matchedSessions,
    projects: matchedProjects,
    library: matchedLibrary,
    plugins: matchedPlugins,
  };
}

module.exports = {
  LibraryStore,
  PluginRegistry,
  ScheduleManager,
  EXPLORE_TEMPLATES,
  searchAll,
};
