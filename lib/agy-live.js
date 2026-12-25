'use strict';
// Đọc quota thật & danh sách model thật trực tiếp từ `agy.exe` (Antigravity CLI) trên máy.
// KHÔNG mở file khóa; tôn trọng VP_LIVE_QUOTA=0 trong kiểm thử.

const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

function findAgyBinary() {
  const pathEnv = process.env.PATH || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const d of dirs) {
    for (const ext of exts) {
      const full = path.join(d, 'agy' + ext);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
      } catch {}
    }
  }
  return null;
}

function parseAgyUsageOutput(text) {
  const buckets = new Map();
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.includes('\t')) continue;
    const parts = line.split('\t').map((p) => p.trim());
    if (parts.length < 3) continue;
    const [group, windowName, pctRaw, resetRaw] = parts;
    const pctM = /^(\d{1,3})\s*%$/.exec(pctRaw);
    if (!pctM) continue;
    const remainingPct = Math.max(0, Math.min(100, parseInt(pctM[1], 10)));
    const resetsAt = resetRaw && Number.isFinite(Date.parse(resetRaw)) ? new Date(Date.parse(resetRaw)).toISOString() : null;
    const gKey = /claude|gpt/i.test(group) ? 'claudeGpt' : (/gemini/i.test(group) ? 'gemini' : group.toLowerCase());
    const entry = buckets.get(gKey) || { key: gKey, group };
    if (/five\s*hour|5\s*h/i.test(windowName)) {
      entry.fiveHourRemainingPct = remainingPct;
      entry.fiveHourResetsAt = resetsAt;
    } else if (/week|7\s*d/i.test(windowName)) {
      entry.weeklyRemainingPct = remainingPct;
      entry.weeklyResetsAt = resetsAt;
    }
    buckets.set(gKey, entry);
  }
  if (!buckets.size) return null;
  const gemini = buckets.get('gemini') || buckets.values().next().value;
  const claudeGpt = buckets.get('claudeGpt') || null;
  return {
    observedAt: new Date().toISOString(),
    gemini,
    claudeGpt,
    buckets: [...buckets.values()],
  };
}

function parseAgyModelsOutput(text) {
  const byBase = new Map();
  const seenLabels = new Set();
  const effortMap = { XHigh: 'XHigh', High: 'High', Medium: 'Medium', Low: 'Low', Max: 'Max', Minimal: 'Minimal' };
  const tierRank = { Low: 1, Medium: 2, High: 3, XHigh: 4 };
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.includes('\t')) continue;
    const parts = line.split('\t').map((p) => p.trim());
    if (parts.length < 2) continue;
    const [rawId, rawLabel] = parts;
    if (!/^[a-z0-9][a-z0-9._-]{2,60}$/i.test(rawId)) continue;
    const baseId = rawId.replace(/-(?:low|medium|high|xhigh|minimal|max)$/i, '');
    const low = baseId.toLowerCase();
    // Bỏ qua các alias điều phối/tiered nội bộ gây trùng lặp danh sách chọn model
    if (low.includes('orchestrator') || low.includes('tiered')) continue;
    const family = low.includes('claude') ? 'claude' : 'antigravity';
    const effM = /\(([^)]+)\)\s*$/.exec(rawLabel);
    const tier = effM ? (effortMap[effM[1]] || effM[1]) : 'High';
    const cleanLabel = rawLabel.replace(/\s*\([^)]+\)\s*$/, '').trim() || baseId;
    const labelKey = cleanLabel.toLowerCase();
    const existing = byBase.get(baseId);
    if (existing) {
      if (!existing.efforts.includes(tier)) {
        existing.efforts.push(tier);
        existing.efforts.sort((a, b) => (tierRank[a] || 9) - (tierRank[b] || 9));
      }
      continue;
    }
    if (seenLabels.has(labelKey)) continue;
    seenLabels.add(labelKey);
    byBase.set(baseId, {
      id: baseId,
      label: cleanLabel,
      effort: low.includes('opus') ? 'XHigh' : (low.includes('flash') ? 'Low' : 'High'),
      efforts: [tier],
      family,
      observedLive: true,
    });
  }
  return [...byBase.values()];
}

function runAgySubcommand(args, { timeoutMs = 20000, env = process.env } = {}) {
  if (process.env.VP_LIVE_QUOTA === '0') return Promise.resolve(null);
  const bin = findAgyBinary();
  if (!bin) return Promise.resolve(null);

  return new Promise((resolve) => {
    let out = '';
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(val);
    };

    let child;
    try {
      const isCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin);
      const exe = isCmd ? 'cmd.exe' : bin;
      const spawnArgs = isCmd ? ['/d', '/s', '/c', bin, ...args] : args;
      child = cp.spawn(exe, spawnArgs, {
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch {
      return finish(null);
    }

    const timer = setTimeout(() => {
      try {
        if (process.platform === 'win32' && child.pid) {
          cp.spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 });
        } else {
          child.kill();
        }
      } catch {}
      finish(null);
    }, timeoutMs);

    child.stdout.on('data', (c) => {
      if (out.length < 65536) out += c.toString('utf8');
    });
    child.stderr.on('data', () => {});
    child.on('error', () => finish(null));
    child.on('close', (code) => finish(code === 0 ? out : null));
  });
}

async function queryAgyUsage(opts = {}) {
  const out = await runAgySubcommand(['usage'], opts);
  return out ? parseAgyUsageOutput(out) : null;
}

async function queryAgyModels(opts = {}) {
  const out = await runAgySubcommand(['models'], opts);
  return out ? parseAgyModelsOutput(out) : [];
}

const os = require('node:os');

function readCodexModelsCache(userHome = os.homedir()) {
  if (process.env.VP_LIVE_QUOTA === '0') return [];
  const file = path.join(userHome, '.codex', 'models_cache.json');
  try {
    if (!fs.existsSync(file)) return [];
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = Array.isArray(j?.models) ? j.models : [];
    const effortNorm = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh' };
    const out = [];
    const seen = new Set();
    for (const m of list) {
      if (!m || m.visibility === 'hide') continue;
      const id = String(m.slug || m.id || '').trim();
      if (!id || !/^[a-z0-9][a-z0-9._-]{2,56}$/i.test(id) || seen.has(id)) continue;
      seen.add(id);
      const rawEffs = Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels : [];
      const efforts = [];
      for (const lv of rawEffs) {
        const key = String(typeof lv === 'string' ? lv : (lv?.effort || '')).toLowerCase();
        const mapped = effortNorm[key];
        if (mapped && !efforts.includes(mapped)) efforts.push(mapped);
      }
      out.push({
        id,
        label: String(m.display_name || m.name || id).trim(),
        effort: efforts.includes('High') ? 'High' : (efforts[0] || 'High'),
        efforts: efforts.length ? efforts : ['Low', 'Medium', 'High', 'XHigh'],
        family: 'codex',
        providers: ['codex'],
        group: 'OpenAI',
        observedLive: true,
        fromCodexCache: true,
      });
    }
    return out;
  } catch {
    return [];
  }
}

module.exports = {
  findAgyBinary,
  parseAgyUsageOutput,
  parseAgyModelsOutput,
  queryAgyUsage,
  queryAgyModels,
  readCodexModelsCache,
};
