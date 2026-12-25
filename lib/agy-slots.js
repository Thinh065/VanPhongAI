'use strict';
// Kho Tài khoản Antigravity, Claude Code & OpenAI Codex Cục bộ (_agy-slots/).
// Khởi tạo TRỐNG 100%, không bịa đơn vị "1000 / 1000", tự động gộp các thư mục CLI trùng cùng một tài khoản (như .codex & .codex-2).
// BẤT BIẾN AN TOÀN:
// - KHÔNG mở/đọc nội dung auth.json, oauth_creds.json, .credentials.json hay bất kỳ file khóa nào (chỉ fs.existsSync).
// - KHÔNG trả đường dẫn tuyệt đối của máy chủ hay email gốc ra JSON API.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { displayEmail } = require('./account-usage');

const EFFORTS = ['Low', 'Medium', 'High', 'XHigh'];

function normalizeEffort(val, fallback = null) {
  const s = String(val || '').trim().toLowerCase();
  if (!s) return fallback;
  if (s === 'xhigh' || s === 'max' || s === 'rất cao' || s === 'rất sâu' || s === 'sâu') return 'XHigh';
  if (s === 'high' || s === 'cao') return 'High';
  if (s === 'medium' || s === 'med' || s === 'vừa') return 'Medium';
  if (s === 'low' || s === 'minimal' || s === 'fast' || s === 'nhanh') return 'Low';
  if (s === 'auto' || s === 'thực tế') return 'Auto';
  return fallback;
}

const MODELS = [
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon', effort: 'High', efforts: ['Low', 'Medium', 'High', 'XHigh'], family: 'antigravity', providers: ['antigravity'], group: 'Gemini', rank: 10 },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', effort: 'High', efforts: ['Low', 'Medium', 'High'], family: 'antigravity', providers: ['antigravity'], group: 'Gemini', rank: 11 },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', effort: 'High', efforts: ['Low', 'Medium', 'High', 'XHigh'], family: 'antigravity', providers: ['antigravity'], group: 'Gemini', rank: 12 },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', effort: 'High', efforts: ['Low', 'Medium', 'High'], family: 'claude', providers: ['antigravity', 'claude'], group: 'Claude', rank: 20 },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', effort: 'High', efforts: ['Low', 'Medium', 'High'], family: 'claude', providers: ['antigravity', 'claude'], group: 'Claude', rank: 21 },
  { id: 'claude-opus-4-6', label: 'Claude Opus 4.6', effort: 'High', efforts: ['Low', 'Medium', 'High', 'XHigh'], family: 'claude', providers: ['claude'], group: 'Claude', rank: 22 },
  { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', effort: 'High', efforts: ['Low', 'Medium', 'High'], family: 'claude', providers: ['claude'], group: 'Claude', rank: 23 },
  { id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', effort: 'High', efforts: ['Low', 'Medium', 'High', 'XHigh'], family: 'codex', providers: ['codex'], group: 'OpenAI', rank: 30 },
];

const MODEL_ALIASES = {
  'gpt-6-1-sol': 'gpt-6.1-sol',
};

function baseModelId(modelId) {
  const raw = String(modelId || '').trim().replace(/-(?:low|medium|high|xhigh|minimal|max)$/i, '');
  return MODEL_ALIASES[raw] || raw;
}

function modelGroupOf(modelId, family) {
  const f = String(family || inferModelFamily(modelId)).toLowerCase();
  if (f === 'claude') return 'Claude';
  if (f === 'codex') return 'OpenAI';
  return 'Gemini';
}

function modelSortRank(m) {
  if (Number.isFinite(m.rank)) return m.rank;
  const g = m.group || modelGroupOf(m.id, m.family);
  const base = g === 'Gemini' ? 19 : (g === 'Claude' ? 29 : 39);
  return base;
}

function inferAccountFamily(slot, model) {
  const mk = String(slot?.hostMarkerKind || '').toLowerCase();
  if (mk.startsWith('codex')) return 'codex';
  if (mk.startsWith('claude')) return 'claude';
  if (mk.startsWith('gemini') || mk.startsWith('antigravity')) return 'antigravity';
  const nm = String(slot?.name || '').toLowerCase();
  if (nm.includes('codex') || nm.includes('openai')) return 'codex';
  if (nm.includes('claude')) return 'claude';
  if (nm.includes('antigravity') || nm.includes('gemini')) return 'antigravity';
  return model?.family || 'antigravity';
}

function inferEffortFromId(modelId) {
  const s = String(modelId || '').toLowerCase();
  if (/(?:^|[-_])(xhigh|max)(?:$|[-_])/.test(s)) return 'XHigh';
  if (/(?:^|[-_])high(?:$|[-_])/.test(s)) return 'High';
  if (/(?:^|[-_])(med|medium)(?:$|[-_])/.test(s)) return 'Medium';
  if (/(?:^|[-_])(low|minimal|fast|flash|mini|haiku)(?:$|[-_])/.test(s)) return 'Low';
  if (s.includes('opus')) return 'XHigh';
  return 'High';
}

function inferModelFamily(modelId) {
  const s = String(modelId || '').toLowerCase();
  if (s.includes('claude')) return 'claude';
  if (s.includes('codex') || s.startsWith('gpt-') || s.startsWith('o1') || s.startsWith('o3') || s.startsWith('o4')) return 'codex';
  if (s.includes('gemini') || s.includes('antigravity')) return 'antigravity';
  return 'antigravity';
}

function prettyModelLabel(modelId) {
  return String(modelId || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .slice(0, 48);
}

function resolveModelEntry(id, dynamicList = []) {
  const clean = String(id || '').trim();
  const base = baseModelId(clean);
  const found = MODELS.find((m) => m.id === clean || m.id === base)
    || dynamicList.find((m) => m.id === clean || m.id === base);
  if (found) return found;
  if (base && /^[a-z0-9._-]{3,56}$/i.test(base)) {
    const fam = inferModelFamily(base);
    return { id: base, label: prettyModelLabel(base), effort: inferEffortFromId(clean), family: fam, group: modelGroupOf(base, fam) };
  }
  return MODELS[0];
}

const ROLES = [
  { id: 'architect', label: 'Kiến trúc sư trưởng' },
  { id: 'security', label: 'Phản biện & Bảo mật' },
  { id: 'verifier', label: 'Kiểm thử Worktree' },
  { id: 'scanner', label: 'Quét lộ khóa & RAM' },
];

const AUTH_MARKERS = [
  ['.gemini', 'oauth_creds.json'],
  ['.gemini', 'google_accounts.json'],
  ['.antigravity', 'oauth_creds.json'],
  ['.codex', 'auth.json'],
  ['auth.json'],
  ['.claude', '.credentials.json'],
  ['.claude', '.claude.json'],
  ['.credentials.json'],
];

function cleanText(s, max = 64) {
  if (typeof s !== 'string') return '';
  return s.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, max);
}

function validSlotId(id) {
  return typeof id === 'string' && /^slot-[a-z0-9_-]{2,20}$/.test(id);
}

function modelById(id) {
  return MODELS.find((m) => m.id === id) || MODELS[0];
}

function roleById(id) {
  return ROLES.find((r) => r.id === id) || ROLES[0];
}

function clampPct(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fallback;
}

function formatResetCountdown(isoStr) {
  if (!isoStr) return null;
  const target = Date.parse(isoStr);
  if (!Number.isFinite(target)) return null;
  const diff = target - Date.now();
  if (diff <= 0) return 'vừa đặt lại';
  const mins = Math.max(1, Math.round(diff / 60000));
  if (mins < 60) return `còn ${mins}p`;
  const hours = Math.floor(mins / 60), remM = mins % 60;
  if (hours < 24) return `còn ${hours}g ${remM}p`;
  const days = Math.floor(hours / 24), remH = hours % 24;
  return `còn ${days}n ${remH}g`;
}

function windowTitle(mins) {
  const m = Number(mins) || 0;
  if (m >= 40000) return 'Hạn mức chu kỳ tháng (30 ngày)';
  if (m >= 9000) return 'Hạn mức chu kỳ tuần (7 ngày)';
  if (m > 0) return `Phiên ${Math.round(m / 60)} giờ`;
  return 'Hạn mức phiên';
}

function atomicWriteJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

function findLocalCli(binaryNames) {
  const pathEnv = process.env.PATH || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const name of binaryNames) {
    for (const d of dirs) {
      for (const ext of exts) {
        const candidate = path.join(d, name + ext);
        try {
          if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
        } catch {}
      }
    }
  }
  return null;
}

function loginCommandForCli(cliPath, { alreadyLoggedIn = false } = {}) {
  const base = path.basename(String(cliPath || '')).toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
  if (base === 'agy') {
    return alreadyLoggedIn
      ? { display: 'agy logout && agy login', cmdWin: 'agy logout & agy login', bin: 'agy', args: ['login'] }
      : { display: 'agy login', cmdWin: 'agy login', bin: 'agy', args: ['login'] };
  }
  if (base === 'claude') {
    return { display: 'claude auth login', cmdWin: 'claude auth login', bin: 'claude', args: ['auth', 'login'] };
  }
  if (base === 'codex') {
    return { display: 'codex login', cmdWin: 'codex login', bin: 'codex', args: ['login'] };
  }
  if (base === 'gemini') {
    return { display: 'gemini', cmdWin: 'gemini', bin: 'gemini', args: [] };
  }
  return { display: base, cmdWin: base, bin: base, args: [] };
}

function cliOrderForFamily(family) {
  if (family === 'claude') return ['claude', 'agy', 'gemini', 'codex'];
  if (family === 'codex') return ['codex', 'agy', 'gemini', 'claude'];
  return ['agy', 'gemini', 'claude', 'codex'];
}

class AgySlotVault {
  constructor(storeDir) {
    this.storeDir = storeDir;
    this.baseDir = path.join(storeDir, '_agy-slots');
    this.stateFile = path.join(this.baseDir, 'slots.json');
    fs.mkdirSync(this.baseDir, { recursive: true });
    this._ensureInitialized();
  }

  _slotHome(slotId) {
    if (!validSlotId(slotId)) throw Object.assign(new Error('Mã ngăn tài khoản không hợp lệ.'), { status: 400 });
    return path.join(this.baseDir, slotId, 'home');
  }

  _hasAuthInDir(dirPath) {
    if (!dirPath) return false;
    return AUTH_MARKERS.some((segments) => {
      try { return fs.existsSync(path.join(dirPath, ...segments)); } catch { return false; }
    });
  }

  _hasAuthFiles(slot) {
    if (slot && typeof slot.hostMarkerKind === 'string') {
      const userHome = os.homedir();
      if (slot.hostMarkerKind === 'gemini') {
        return fs.existsSync(path.join(userHome, '.gemini', 'oauth_creds.json')) ||
          fs.existsSync(path.join(userHome, '.gemini', 'google_accounts.json')) ||
          fs.existsSync(path.join(userHome, '.antigravity', 'oauth_creds.json'));
      }
      if (slot.hostMarkerKind === 'claude') {
        return fs.existsSync(path.join(userHome, '.claude', '.credentials.json')) ||
          fs.existsSync(path.join(userHome, '.claude.json'));
      }
      if (slot.hostMarkerKind === 'codex' || slot.hostMarkerKind.startsWith('codex:')) {
        const sub = slot.hostMarkerKind.includes(':') ? slot.hostMarkerKind.slice('codex:'.length) : '.codex';
        if (/^\.codex[-a-z0-9_]*$/i.test(sub)) {
          return fs.existsSync(path.join(userHome, sub, 'auth.json')) || fs.existsSync(path.join(userHome, '.codex', 'auth.json'));
        }
      }
    }
    return this._hasAuthInDir(this._slotHome(slot.id));
  }

  _ensureInitialized() {
    if (fs.existsSync(this.stateFile)) return;
    atomicWriteJson(this.stateFile, { version: 4, slots: [] });
  }

  _readRaw() {
    this._ensureInitialized();
    try {
      const parsed = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (Array.isArray(parsed?.slots)) return parsed.slots;
    } catch {}
    return [];
  }

  _writeRaw(slots) {
    atomicWriteJson(this.stateFile, { version: 4, slots });
  }

  // Tự động loại bỏ thẻ Codex host bị trùng khi .codex và .codex-2 đăng nhập cùng một email.
  _dedupeHostCodex(rawSlots, usageAccounts) {
    const codexHostSlots = rawSlots.filter((s) => typeof s.hostMarkerKind === 'string' && s.hostMarkerKind.startsWith('codex'));
    if (codexHostSlots.length <= 1) return rawSlots;
    const codexUsage = usageAccounts.filter((a) => a.provider === 'codex');
    if (codexUsage.length === 1) {
      let keptFirst = false;
      const cleaned = rawSlots.filter((s) => {
        if (typeof s.hostMarkerKind === 'string' && s.hostMarkerKind.startsWith('codex')) {
          if (keptFirst) return false;
          keptFirst = true;
          s.hostMarkerKind = 'codex';
          s.name = 'OpenAI Codex';
        }
        return true;
      });
      if (cleaned.length !== rawSlots.length) this._writeRaw(cleaned);
      return cleaned;
    }
    const seenEmails = new Set();
    const cleaned = rawSlots.filter((s) => {
      if (typeof s.hostMarkerKind === 'string' && s.hostMarkerKind.startsWith('codex') && s.maskedAccount && s.maskedAccount.includes('@')) {
        if (seenEmails.has(s.maskedAccount)) return false;
        seenEmails.add(s.maskedAccount);
      }
      return true;
    });
    if (cleaned.length !== rawSlots.length) this._writeRaw(cleaned);
    return cleaned;
  }

  _matchUsageAccount(slot, usageAccounts) {
    if (!usageAccounts.length) return null;
    if (slot.hostMarkerKind === 'gemini') {
      return usageAccounts.find((a) => a.provider === 'antigravity') || null;
    }
    if (slot.hostMarkerKind === 'claude') {
      return usageAccounts.find((a) => a.provider === 'claude') || null;
    }
    if (typeof slot.hostMarkerKind === 'string' && slot.hostMarkerKind.startsWith('codex')) {
      return usageAccounts.find((a) => a.provider === 'codex' && slot.maskedAccount && a.accountLabel === slot.maskedAccount) ||
        usageAccounts.find((a) => a.provider === 'codex') || null;
    }
    if (slot.maskedAccount && slot.maskedAccount.includes('@')) {
      const fam = modelById(slot.modelId).family;
      return usageAccounts.find((a) => a.accountLabel === slot.maskedAccount && (
        (fam === 'claude' && a.provider === 'claude') ||
        (fam === 'codex' && a.provider === 'codex') ||
        ((fam === 'antigravity' || fam === 'gemini') && a.provider === 'antigravity')
      )) || null;
    }
    return null;
  }

  // Không bao giờ trả email gốc hoặc đường dẫn tuyệt đối ra ngoài.
  listPublic({ usage, agyModels = [], codexModels = [] } = {}) {
    const usageAccounts = Array.isArray(usage?.accounts) ? usage.accounts : [];
    const raw = this._dedupeHostCodex(this._readRaw(), usageAccounts);

    // Danh sách model: khi có dữ liệu thật từ `agy models` / `codex models_cache.json`, chỉ dùng đúng model thật được cấp
    const hasLiveAgy = Array.isArray(agyModels) && agyModels.length > 0;
    const hasLiveCodex = Array.isArray(codexModels) && codexModels.length > 0;
    const byId = new Map();
    const putModel = (m) => {
      const b = baseModelId(m.id);
      if (!b) return;
      const prev = byId.get(b);
      if (!prev) {
        byId.set(b, {
          ...m,
          id: b,
          efforts: Array.isArray(m.efforts) && m.efforts.length ? m.efforts.slice() : ['Low', 'Medium', 'High', 'XHigh'],
          providers: Array.isArray(m.providers) && m.providers.length ? m.providers.slice() : [m.family === 'codex' ? 'codex' : (m.family === 'claude' ? 'claude' : 'antigravity')],
          group: m.group || modelGroupOf(b, m.family),
        });
        return;
      }
      for (const p of (m.providers || [])) {
        if (!prev.providers.includes(p)) prev.providers.push(p);
      }
      if ((m.fromAgyModels || m.fromCodexCache) && Array.isArray(m.efforts) && m.efforts.length) {
        prev.efforts = m.efforts.slice();
        prev.observedLive = true;
      }
    };

    for (const m of MODELS) {
      const kept = (m.providers || []).filter((p) => !(hasLiveAgy && p === 'antigravity') && !(hasLiveCodex && p === 'codex'));
      if (kept.length) putModel({ ...m, providers: kept });
    }

    if (hasLiveCodex) {
      codexModels.forEach((m, i) => {
        if (!m || !m.id) return;
        putModel({
          ...m,
          providers: ['codex'],
          group: 'OpenAI',
          rank: 30 + i,
          fromCodexCache: true,
        });
      });
    }

    if (hasLiveAgy) {
      for (const m of agyModels) {
        if (!m || !m.id) continue;
        const b = baseModelId(m.id);
        const low = b.toLowerCase();
        if (!b || low.includes('orchestrator') || low.includes('tiered')) continue;
        const cleanLbl = (m.label || prettyModelLabel(b)).replace(/\s*\([^)]+\)\s*$/, '').trim();
        const fam = m.family || inferModelFamily(b);
        const knownMeta = MODELS.find((x) => x.id === b);
        putModel({
          id: b,
          label: cleanLbl,
          effort: m.effort || inferEffortFromId(m.id),
          efforts: Array.isArray(m.efforts) && m.efforts.length ? m.efforts : ['Low', 'Medium', 'High'],
          family: fam,
          providers: ['antigravity'],
          group: modelGroupOf(b, fam),
          rank: knownMeta ? knownMeta.rank : undefined,
          observedLive: true,
          fromAgyModels: true,
        });
      }
    }

    for (const acc of usageAccounts) {
      const lm = typeof acc?.lastModel === 'string' ? acc.lastModel.trim() : '';
      const b = baseModelId(lm);
      const low = b.toLowerCase();
      if (!b || !/^[a-z0-9._-]{3,56}$/i.test(b) || low.includes('orchestrator') || low.includes('tiered')) continue;
      if (acc.provider === 'antigravity' && hasLiveAgy) continue;
      const prov = acc.provider === 'codex' ? 'codex' : (acc.provider === 'claude' ? 'claude' : 'antigravity');
      const fam = inferModelFamily(b);
      putModel({
        id: b,
        label: prettyModelLabel(b),
        effort: inferEffortFromId(lm),
        efforts: ['Low', 'Medium', 'High', 'XHigh'],
        family: fam,
        providers: [prov],
        group: modelGroupOf(b, fam),
        observedLive: true,
      });
    }

    const liveModels = [...byId.values()];
    liveModels.sort((a, b) => modelSortRank(a) - modelSortRank(b) || a.label.localeCompare(b.label));

    let dirty = false;
    const slots = raw.map((slot, idx) => {
      const model = resolveModelEntry(slot.modelId, liveModels);
      const role = roleById(slot.roleId);
      const matched = this._matchUsageAccount(slot, usageAccounts);
      const authReady = this._hasAuthFiles(slot) && matched?.liveAuthLoggedIn !== false;

      // Cập nhật tên gọn và email đã che thật nếu trước đó chỉ lưu nhãn tạm
      if (slot.hostMarkerKind === 'gemini' && slot.name === 'Gemini / Antigravity CLI') {
        slot.name = 'Antigravity';
        dirty = true;
      }
      if (slot.hostMarkerKind === 'claude' && slot.name === 'Claude Code CLI') {
        slot.name = 'Claude Code';
        dirty = true;
      }
      if (typeof slot.hostMarkerKind === 'string' && slot.hostMarkerKind.startsWith('codex') && slot.name.startsWith('Codex CLI')) {
        slot.name = 'OpenAI Codex';
        dirty = true;
      }
      if (slot.modelId === 'gpt-6-1-sol') {
        slot.modelId = 'gpt-6.1-sol';
        dirty = true;
      }
      if (matched?.accountLabel && matched.accountLabel.includes('@') && slot.maskedAccount !== matched.accountLabel) {
        slot.maskedAccount = matched.accountLabel;
        dirty = true;
      }
      if (matched?.planLabel && slot.planLabel !== matched.planLabel) {
        slot.planLabel = matched.planLabel;
        dirty = true;
      }

      const planLabel = matched?.planLabel || slot.planLabel || null;
      const channels = Array.isArray(matched?.channels) && matched.channels.length
        ? matched.channels.map((c) => c.replace(/^Codex CLI · /, '')).join(' + ')
        : null;

      let explicit5h = clampPct(slot.quota5hPct, null);
      let explicit7d = clampPct(slot.quota7dPct, null);
      let primaryWindowLabel = 'Phiên 5 giờ (5h)';
      let secondaryWindowLabel = 'Hạn mức tuần (7 ngày)';
      let primaryResetText = null;
      let secondaryResetText = null;
      let hasNumericQuota = explicit5h !== null || explicit7d !== null;
      let quotaEstimated = false;

      if (matched?.quota) {
        const q = matched.quota;
        quotaEstimated = !!q.estimated;
        const pWin = Number(q.primaryWindowMin) || 300;
        const pExpired = q.primaryResetsAt && Date.parse(q.primaryResetsAt) <= Date.now();
        if (pWin >= 9000 && q.secondaryPct == null) {
          // Gói chỉ trả cửa sổ dài hạn (tuần/tháng) -> giữ thanh 5h ở 100%, đưa số liệu xuống thanh tuần/chu kỳ
          if (explicit5h === null) explicit5h = 100;
          primaryResetText = 'còn 5g 0p';
          if (Number.isFinite(q.primaryPct)) {
            explicit7d = pExpired ? 100 : clampPct(100 - q.primaryPct, explicit7d);
            secondaryWindowLabel = pWin >= 40000 ? 'Hạn mức tuần / chu kỳ' : 'Hạn mức tuần (7 ngày)';
            secondaryResetText = formatResetCountdown(q.primaryResetsAt);
            hasNumericQuota = true;
          }
        } else {
          if (Number.isFinite(q.primaryPct)) {
            explicit5h = pExpired ? 100 : clampPct(100 - q.primaryPct, explicit5h);
            primaryResetText = formatResetCountdown(q.primaryResetsAt);
            hasNumericQuota = true;
          }
          const sExpired = q.secondaryResetsAt && Date.parse(q.secondaryResetsAt) <= Date.now();
          if (Number.isFinite(q.secondaryPct)) {
            explicit7d = sExpired ? 100 : clampPct(100 - q.secondaryPct, explicit7d);
            secondaryResetText = formatResetCountdown(q.secondaryResetsAt);
            hasNumericQuota = true;
          }
        }
      }

      if (matched?.limitReached && (explicit5h === null || explicit5h > 0)) {
        explicit5h = 0;
        primaryResetText = primaryResetText || 'đang chạm trần 5g';
        hasNumericQuota = true;
      }

      const quotaKnown = hasNumericQuota || authReady;
      const remaining5h = explicit5h !== null ? explicit5h : (authReady ? 100 : 0);
      const remaining7d = explicit7d !== null ? explicit7d : (authReady ? 100 : 0);
      const used5h = Math.max(0, Math.min(100, 100 - remaining5h));
      const used7d = Math.max(0, Math.min(100, 100 - remaining7d));

      const tokToday = matched?.today || { input: 0, cached: 0, output: 0, requests: 0 };
      const tok7d = matched?.last7d || { input: 0, cached: 0, output: 0, requests: 0 };
      const sumToday = tokToday.input + tokToday.cached + tokToday.output;
      const sum7d = tok7d.input + tok7d.cached + tok7d.output;
      const cachePct7d = (tok7d.input + tok7d.cached) > 0
        ? Math.round((tok7d.cached / (tok7d.input + tok7d.cached)) * 100)
        : 0;

      const sourceLabel = slot.hostMarkerKind
        ? (channels ? `CLI trên máy (${channels})` : 'CLI trên máy')
        : ('_agy-slots/' + slot.id);

      const extraQuotas = Array.isArray(matched?.quota?.extraQuotas)
        ? matched.quota.extraQuotas.map((eq) => ({
            group: eq.group,
            remaining5hPct: clampPct(eq.fiveHourRemainingPct, null),
            reset5hText: formatResetCountdown(eq.fiveHourResetsAt) || 'còn 5g 0p',
            remaining7dPct: clampPct(eq.weeklyRemainingPct, null),
            reset7dText: formatResetCountdown(eq.weeklyResetsAt) || 'còn 7n 0g',
          }))
        : [];

      return {
        id: slot.id,
        index: idx + 1,
        name: slot.name || ('Antigravity · Ngăn ' + String(idx + 1).padStart(2, '0')),
        maskedEmail: slot.maskedAccount || 'Chưa khai báo email',
        planLabel,
        slotRef: sourceLabel,
        isHostSlot: !!slot.hostMarkerKind,
        modelId: model.id,
        modelLabel: model.label,
        lastActiveModel: matched?.lastModel || null,
        effort: normalizeEffort(slot.effort) || model.effort,
        family: inferAccountFamily(slot, model),
        modelFamily: model.family,
        roleId: role.id,
        roleLabel: role.label,
        enabled: slot.enabled !== false,
        authReady,
        quotaKnown,
        hasNumericQuota,
        quotaEstimated,
        quotaSource: hasNumericQuota ? (quotaEstimated ? 'estimated_logs' : 'live_cli') : (authReady ? 'auth_only' : 'none'),
        extraQuotas,
        hostLoggedOut: !!slot.hostMarkerKind && !authReady,
        limitReached: !!matched?.limitReached || (hasNumericQuota && remaining5h <= 0),
        primaryWindowLabel,
        secondaryWindowLabel,
        reset5hText: primaryResetText || (authReady ? 'còn 5g 0p' : 'chưa đăng nhập'),
        reset7dText: secondaryResetText || (authReady ? 'còn 7n 0g' : 'chưa đăng nhập'),
        connectionMode: slot.hostMarkerKind ? (authReady ? 'Đang hoạt động trên máy' : 'CLI cần đăng nhập lại') : 'Ngăn OAuth cô lập',
        remaining5hPct: remaining5h,
        remaining7dPct: remaining7d,
        used5hPct: used5h,
        used7dPct: used7d,
        win5hTokens: matched?.quota?.win5h?.total || 0,
        win5hRequests: matched?.quota?.win5h?.requests || 0,
        tokens: {
          hasTokenCounts: sum7d > 0 || sumToday > 0,
          todayTotal: sumToday,
          todayRequests: tokToday.requests || 0,
          weekTotal: sum7d,
          weekCached: tok7d.cached || 0,
          weekCachePct: cachePct7d,
          weekRequests: tok7d.requests || 0,
          lastUsedAt: matched?.lastUsedAt || null,
        },
      };
    });

    if (dirty) this._writeRaw(raw);

    const active = slots.filter((s) => s.enabled);
    const authSlots = slots.filter((s) => s.authReady);

    // Tổng hợp token thực tế 7 ngày trên toàn máy (từ usageAccounts không trùng lặp)
    let tokensToday = 0, tokens7d = 0, cached7d = 0, input7d = 0, requestsToday = 0, requests7d = 0;
    const daily7d = [0, 0, 0, 0, 0, 0, 0];
    for (const acc of usageAccounts) {
      const td = acc.today || {}, w = acc.last7d || {};
      tokensToday += (td.input || 0) + (td.cached || 0) + (td.output || 0);
      tokens7d += (w.input || 0) + (w.cached || 0) + (w.output || 0);
      cached7d += (w.cached || 0);
      input7d += (w.input || 0) + (w.cached || 0);
      requestsToday += (td.requests || 0);
      requests7d += (w.requests || 0);
      if (Array.isArray(acc.daily7d)) {
        acc.daily7d.forEach((v, i) => { if (i < 7) daily7d[i] += (v || 0); });
      }
    }
    const cacheHitPct7d = input7d > 0 ? Math.round((cached7d / input7d) * 1000) / 10 : 0;
    const avgPct = active.length > 0
      ? Math.round((active.reduce((sum, s) => sum + s.remaining5hPct, 0) / active.length) * 10) / 10
      : 0;

    return {
      models: liveModels,
      efforts: EFFORTS,
      roles: ROLES,
      dayKeys: usage?.dayKeys || [],
      syncedAt: new Date().toISOString(),
      summary: {
        totalSlots: slots.length,
        activeSlots: active.length,
        authenticatedSlots: authSlots.length,
        avgRemainingPct: avgPct,
        tokensToday,
        tokens7d,
        cached7d,
        cacheHitPct7d,
        requestsToday,
        requests7d,
        daily7d,
        directLocalOnly: true,
      },
      slots,
    };
  }

  getSlot(slotId, opts) {
    return this.listPublic(opts).slots.find((s) => s.id === slotId) || null;
  }

  upsertSlot(input = {}, opts = {}) {
    if (!input || typeof input !== 'object') throw Object.assign(new Error('Dữ liệu ngăn tài khoản không hợp lệ.'), { status: 400 });
    const slots = this._readRaw();
    let id = cleanText(input.id || '', 24);
    let existing = id ? slots.find((s) => s.id === id) : null;

    if (!existing) {
      if (!id) {
        let nextNum = slots.length + 1;
        while (slots.some((s) => s.id === 'slot-' + String(nextNum).padStart(2, '0'))) nextNum++;
        id = 'slot-' + String(nextNum).padStart(2, '0');
      }
      if (!validSlotId(id)) throw Object.assign(new Error('Mã ngăn tài khoản chỉ gồm chữ thường, số và dấu gạch ngang.'), { status: 400 });
      if (slots.length >= 16) throw Object.assign(new Error('Kho tối đa 16 ngăn tài khoản cục bộ.'), { status: 400 });
      fs.mkdirSync(path.join(this._slotHome(id), '.gemini'), { recursive: true });

      const rawEmail = cleanText(input.email || '', 120);
      if (/sk-[a-z0-9]|AIza[0-9A-Za-z_-]{12,}|Bearer\s/i.test(rawEmail)) {
        throw Object.assign(new Error('Không dán token hoặc API key vào ô định danh tài khoản.'), { status: 400 });
      }
      const masked = rawEmail
        ? (rawEmail.includes('@') ? (displayEmail(rawEmail) || 'acc…@local') : cleanText(rawEmail, 28))
        : 'Chưa khai báo email';

      existing = {
        id,
        name: cleanText(input.name, 42) || ('Antigravity · Ngăn ' + id.replace('slot-', '')),
        maskedAccount: masked,
        agyAccount: cleanText(input.agyAccount || '', 36).replace(/[^a-zA-Z0-9._-]/g, ''),
        hostMarkerKind: null,
        hostRefLabel: null,
        modelId: resolveModelEntry(input.modelId, [...(opts?.agyModels || []), ...(opts?.codexModels || [])]).id,
        effort: normalizeEffort(input.effort, null),
        roleId: roleById(input.roleId).id,
        enabled: input.enabled !== false,
        quota5hPct: clampPct(input.quota5hPct, null),
        quota7dPct: clampPct(input.quota7dPct, null),
        reset5hText: input.quota5hPct != null ? 'Theo chu kỳ 5h' : null,
        reset7dText: input.quota7dPct != null ? 'Theo chu kỳ 7 ngày' : null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      slots.push(existing);
    } else {
      if (input.name !== undefined) existing.name = cleanText(input.name, 42) || existing.name;
      if (input.email !== undefined && cleanText(input.email, 120)) {
        const rawEmail = cleanText(input.email, 120);
        if (/sk-[a-z0-9]|AIza[0-9A-Za-z_-]{12,}|Bearer\s/i.test(rawEmail)) {
          throw Object.assign(new Error('Không dán token hoặc API key vào ô định danh tài khoản.'), { status: 400 });
        }
        existing.maskedAccount = rawEmail.includes('@') ? (displayEmail(rawEmail) || existing.maskedAccount) : cleanText(rawEmail, 28);
      }
      if (input.modelId !== undefined) {
        const nextModel = resolveModelEntry(input.modelId, [...(opts?.agyModels || []), ...(opts?.codexModels || [])]);
        existing.modelId = nextModel.id;
        if (input.effort === undefined && !existing.effort) {
          existing.effort = normalizeEffort(nextModel.effort, 'High');
        }
      }
      if (input.effort !== undefined) {
        const normEff = normalizeEffort(input.effort, null);
        if (normEff) existing.effort = normEff;
      }
      if (input.roleId !== undefined) existing.roleId = roleById(input.roleId).id;
      if (input.planLabel !== undefined) existing.planLabel = cleanText(input.planLabel, 24) || null;
      if (typeof input.enabled === 'boolean') existing.enabled = input.enabled;
      if (input.quota5hPct !== undefined) existing.quota5hPct = clampPct(input.quota5hPct, existing.quota5hPct);
      if (input.quota7dPct !== undefined) existing.quota7dPct = clampPct(input.quota7dPct, existing.quota7dPct);
      existing.updatedAt = new Date().toISOString();
    }

    this._writeRaw(slots);
    return this.getSlot(existing.id, opts);
  }

  // Quét chỉ-đọc các tài khoản CLI đang hoạt động thật trên máy, tự động gộp thư mục Codex trùng tài khoản.
  discoverHostClis({ userHome = os.homedir(), configProfiles = [], usage = null } = {}) {
    const usageAccounts = Array.isArray(usage?.accounts) ? usage.accounts : [];
    const slots = this._dedupeHostCodex(this._readRaw(), usageAccounts);
    const added = [];
    let updatedCount = 0;

    const ensureHostSlot = ({ markerKind, name, maskedAccount, planLabel = null, modelId, roleId, matchPrefix = false }) => {
      const existing = slots.find((s) =>
        s.hostMarkerKind === markerKind ||
        (matchPrefix && typeof s.hostMarkerKind === 'string' && s.hostMarkerKind.startsWith(markerKind))
      );
      if (existing) {
        let changed = false;
        if (maskedAccount && maskedAccount.includes('@') && existing.maskedAccount !== maskedAccount) {
          existing.maskedAccount = maskedAccount;
          changed = true;
        }
        if (planLabel && existing.planLabel !== planLabel) {
          existing.planLabel = planLabel;
          changed = true;
        }
        if (changed) {
          existing.updatedAt = new Date().toISOString();
          updatedCount++;
        }
        return;
      }
      let nextNum = slots.length + 1;
      while (slots.some((s) => s.id === 'slot-' + String(nextNum).padStart(2, '0'))) nextNum++;
      const id = 'slot-' + String(nextNum).padStart(2, '0');
      fs.mkdirSync(path.join(this._slotHome(id), '.gemini'), { recursive: true });
      slots.push({
        id,
        name,
        maskedAccount,
        planLabel,
        agyAccount: '',
        hostMarkerKind: markerKind,
        hostRefLabel: null,
        modelId,
        roleId,
        enabled: true,
        quota5hPct: null,
        quota7dPct: null,
        reset5hText: null,
        reset7dText: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      added.push(id);
    };

    const agyUsage = usageAccounts.find((a) => a.provider === 'antigravity');
    if (
      agyUsage ||
      fs.existsSync(path.join(userHome, '.gemini', 'oauth_creds.json')) ||
      fs.existsSync(path.join(userHome, '.gemini', 'google_accounts.json')) ||
      fs.existsSync(path.join(userHome, '.antigravity', 'oauth_creds.json'))
    ) {
      ensureHostSlot({
        markerKind: 'gemini',
        name: 'Antigravity',
        maskedAccount: agyUsage?.accountLabel || 'Antigravity OAuth',
        modelId: 'gemini-4-carbon',
        roleId: 'architect',
      });
    }

    const claudeUsage = usageAccounts.find((a) => a.provider === 'claude');
    if (claudeUsage || fs.existsSync(path.join(userHome, '.claude', '.credentials.json'))) {
      ensureHostSlot({
        markerKind: 'claude',
        name: 'Claude Code',
        maskedAccount: claudeUsage?.accountLabel || 'Claude Code CLI',
        planLabel: claudeUsage?.planLabel || null,
        modelId: 'claude-opus-5-5',
        roleId: 'security',
      });
    }

    const codexUsages = usageAccounts.filter((a) => a.provider === 'codex');
    if (codexUsages.length > 0) {
      codexUsages.forEach((cu, idx) => {
        // Nếu nhiều thư mục (.codex & .codex-2) đã được account-usage gộp thành 1 thẻ có cùng email -> chỉ tạo 1 thẻ duy nhất!
        if (slots.some((s) => typeof s.hostMarkerKind === 'string' && s.hostMarkerKind.startsWith('codex') && s.maskedAccount === cu.accountLabel)) {
          return;
        }
        ensureHostSlot({
          markerKind: codexUsages.length === 1 ? 'codex' : ('codex:.codex' + (idx ? '-' + (idx + 1) : '')),
          matchPrefix: codexUsages.length === 1,
          name: 'OpenAI Codex',
          maskedAccount: cu.accountLabel || 'OpenAI Codex CLI',
          planLabel: cu.planLabel || null,
          modelId: 'gpt-6.1-sol',
          roleId: idx === 0 ? 'verifier' : 'scanner',
        });
      });
    } else {
      const codexDirs = ['.codex'];
      for (const p of configProfiles || []) {
        if (p && p.provider === 'codex-cli' && typeof p.home === 'string' && path.isAbsolute(p.home)) {
          const b = path.basename(p.home);
          if (/^\.codex[-a-z0-9_]*$/i.test(b) && !codexDirs.includes(b)) codexDirs.push(b);
        }
      }
      if (codexDirs.some((b) => fs.existsSync(path.join(userHome, b, 'auth.json')))) {
        ensureHostSlot({
          markerKind: 'codex',
          matchPrefix: true,
          name: 'OpenAI Codex',
          maskedAccount: 'OpenAI Codex CLI',
          modelId: 'gpt-6.1-sol',
          roleId: 'verifier',
        });
      }
    }

    this._writeRaw(slots);
    const pubVault = this.listPublic({ usage });
    const loggedOutCount = pubVault.slots.filter((s) => s.hostLoggedOut).length;
    return { addedCount: added.length, updatedCount, loggedOutCount, addedIds: added, vault: pubVault };
  }

  deleteSlot(slotId) {
    if (!validSlotId(slotId)) throw Object.assign(new Error('Mã ngăn không hợp lệ.'), { status: 400 });
    const slots = this._readRaw();
    const next = slots.filter((s) => s.id !== slotId);
    if (next.length === slots.length) throw Object.assign(new Error('Không tìm thấy ngăn tài khoản này.'), { status: 404 });
    this._writeRaw(next);
    return { ok: true, deletedId: slotId };
  }

  pickBestFailoverSlot(excludeSlotId, usage) {
    const candidates = this.listPublic({ usage }).slots
      .filter((s) => s.enabled && s.id !== excludeSlotId && s.quotaKnown && s.remaining5hPct > 10)
      .sort((a, b) => (b.hasNumericQuota ? 1 : 0) - (a.hasNumericQuota ? 1 : 0) || b.remaining5hPct - a.remaining5hPct);
    return candidates[0] || null;
  }

  buildSlotEnv(slotId, baseEnv = process.env) {
    const home = this._slotHome(slotId);
    const appData = path.join(home, 'AppData', 'Roaming');
    const localAppData = path.join(home, 'AppData', 'Local');
    fs.mkdirSync(path.join(home, '.gemini'), { recursive: true });
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
    fs.mkdirSync(appData, { recursive: true });
    fs.mkdirSync(localAppData, { recursive: true });
    const raw = this._readRaw().find((s) => s.id === slotId);
    const env = {
      ...baseEnv,
      USERPROFILE: home,
      HOME: home,
      APPDATA: appData,
      LOCALAPPDATA: localAppData,
      GEMINI_CLI_HOME: home,
      ANTIGRAVITY_HOME: home,
      CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
      CODEX_HOME: path.join(home, '.codex'),
      XDG_CONFIG_HOME: path.join(home, '.config'),
    };
    if (raw?.agyAccount) env.AGY_ACCOUNT = raw.agyAccount;
    return env;
  }

  launchLocalOAuth(slotId, { confirm } = {}) {
    if (!confirm) throw Object.assign(new Error('Cần xác nhận mở trình đăng nhập OAuth cục bộ cho ngăn này.'), { status: 400 });
    const raw = this._readRaw().find((s) => s.id === slotId);
    const slot = this.getSlot(slotId);
    if (!slot || !raw) throw Object.assign(new Error('Không tìm thấy ngăn tài khoản.'), { status: 404 });

    const isHost = !!raw.hostMarkerKind;
    const workDir = isHost ? os.homedir() : this._slotHome(slotId);
    if (!isHost) fs.mkdirSync(path.join(workDir, '.gemini'), { recursive: true });

    const cli = findLocalCli(cliOrderForFamily(slot.family));
    const loginSpec = cli ? loginCommandForCli(cli, { alreadyLoggedIn: slot.authReady }) : null;

    if (process.env.VP_NO_BROWSER === '1' || !cli || !loginSpec) {
      return {
        ok: true,
        launched: false,
        slotId,
        slotRef: slot.slotRef,
        isHostSlot: isHost,
        binary: cli ? path.basename(cli) : null,
        command: loginSpec ? loginSpec.display : null,
        message: cli
          ? `Chế độ kiểm thử không mở cửa sổ đăng nhập thật (lệnh: ${loginSpec.display}).`
          : 'Đã chuẩn bị ngăn HOME cô lập. Cài đặt CLI agy/gemini/claude/codex trên PATH để mở trình duyệt OAuth trực tiếp.',
      };
    }

    const env = isHost ? { ...process.env } : this.buildSlotEnv(slotId);
    const safeLabel = String(slot.name || slotId).replace(/[^a-zA-Z0-9 _.-]/g, '').slice(0, 32) || slotId;

    if (process.platform === 'win32') {
      const scopeHint = isHost ? 'CLI tren may' : ('ngan co lap ' + slotId);
      const banner = `title Van phong AI - Dang nhap ${safeLabel} & echo [Van phong AI] Dang mo OAuth (${scopeHint}): ${loginSpec.display} & ${loginSpec.cmdWin}`;
      const child = cp.spawn('cmd.exe', ['/d', '/c', 'start', '""', 'cmd.exe', '/k', banner], {
        cwd: workDir,
        env,
        shell: false,
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.on('error', () => {});
      child.unref();
    } else {
      const child = cp.spawn(cli, loginSpec.args, {
        cwd: workDir,
        env,
        shell: false,
        detached: true,
        stdio: 'ignore',
      });
      child.on('error', () => {});
      child.unref();
    }

    return {
      ok: true,
      launched: true,
      slotId,
      slotRef: slot.slotRef,
      isHostSlot: isHost,
      binary: path.basename(cli),
      command: loginSpec.display,
      message: isHost
        ? `Đã mở cửa sổ Terminal chạy "${loginSpec.display}" cho ${slot.name}. Hoàn tất đăng nhập trên trình duyệt, trang sẽ tự đồng bộ lại.`
        : `Đã mở cửa sổ Terminal chạy "${loginSpec.display}" trong ngăn HOME cô lập (${slot.slotRef}) cho ${slot.name}.`,
    };
  }
}

module.exports = {
  AgySlotVault,
  MODELS,
  ROLES,
  validSlotId,
};
