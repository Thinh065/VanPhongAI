'use strict';
// Công cụ bàn làm việc cục bộ cho Khung Chat (Tệp dự án, Git Diff, Trình duyệt tích hợp, Artifact & Terminal).
// BẤT BIẾN AN TOÀN:
// - Chỉ chạy cục bộ 127.0.0.1; không gọi mạng ngoài.
// - Tái sử dụng ProjectFiles & readSelected (lib/project-files.js) để chặn symlink, .env, khóa bí mật và đường dẫn ngoài dự án.
// - Mọi văn bản trả ra API đều qua maskSecrets().

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const { ProjectFiles, readSelected } = require('./project-files');
const { maskSecrets } = require('./agy-council');

const DEV_PORTS = [
  { port: 3000, label: 'Web / Next.js (:3000)' },
  { port: 3001, label: 'API / App (:3001)' },
  { port: 4173, label: 'Vite Preview (:4173)' },
  { port: 4321, label: 'Astro (:4321)' },
  { port: 5173, label: 'Vite Dev (:5173)' },
  { port: 5174, label: 'Vite Dev 2 (:5174)' },
  { port: 7788, label: 'Văn phòng AI (:7788)' },
  { port: 8000, label: 'Python / FastAPI (:8000)' },
  { port: 8080, label: 'HTTP Local (:8080)' },
  { port: 8081, label: 'HTTP Local (:8081)' },
  { port: 8888, label: 'Local Server (:8888)' },
];

const ARTIFACT_MAX_ITEMS = 40;
const ARTIFACT_MAX_BYTES = 256 * 1024;
const DIFF_MAX_BYTES = 48 * 1024;
const TERM_MAX_BYTES = 128 * 1024;
const TERM_TIMEOUT_MS = 120000;

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function probeLocalPort(port, timeoutMs = 130) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let settled = false;
    const done = (open) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch {}
      resolve(open);
    };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => done(true));
    sock.once('timeout', () => done(false));
    sock.once('error', () => done(false));
    try {
      sock.connect(port, '127.0.0.1');
    } catch {
      done(false);
    }
  });
}

async function scanLocalPorts(extraPorts = []) {
  const seen = new Set();
  const list = [];
  for (const item of DEV_PORTS) {
    if (!seen.has(item.port)) { seen.add(item.port); list.push(item); }
  }
  for (const p of extraPorts) {
    const n = Number(p);
    if (Number.isInteger(n) && n >= 1024 && n <= 65535 && !seen.has(n)) {
      seen.add(n);
      list.push({ port: n, label: 'Local (:' + n + ')' });
    }
  }
  const results = await Promise.all(list.map(async (item) => {
    const open = await probeLocalPort(item.port);
    return open ? { port: item.port, url: 'http://localhost:' + item.port, label: item.label } : null;
  }));
  return { ports: results.filter(Boolean), scannedAt: new Date().toISOString() };
}

// ---------- SANDBOXED ARTIFACT STORE (HTML / SVG PREVIEW) ----------
class ArtifactStore {
  constructor() {
    this.items = new Map();
  }

  create({ html = '', title = 'Bản xem trước', kind = 'html' } = {}) {
    const raw = String(html || '');
    if (!raw.trim()) throw fail('Nội dung xem trước không được để trống.');
    if (Buffer.byteLength(raw, 'utf8') > ARTIFACT_MAX_BYTES) {
      throw fail('Nội dung Artifact vượt giới hạn 256 KiB.', 413);
    }
    const id = crypto.randomBytes(12).toString('hex');
    const cleanTitle = maskSecrets(String(title || 'Bản xem trước')).slice(0, 80);
    const k = String(kind || 'html').toLowerCase();
    let doc = raw;
    const trimmed = raw.trim();
    const hasDocTag = /<!doctype\s+html|<html[\s>]/i.test(trimmed);
    if (!hasDocTag) {
      const safeTitle = cleanTitle.replace(/[<>&"]/g, '');
      const bodyMarkup = k === 'svg' || /^<svg[\s>]/i.test(trimmed)
        ? `<div style="min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;">${trimmed}</div>`
        : trimmed;
      doc = [
        '<!doctype html>',
        '<html lang="vi">',
        '<head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        `<title>${safeTitle}</title>`,
        '<style>body{margin:0;padding:16px;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#faf8f4;color:#1b1917;}</style>',
        '</head>',
        '<body>',
        bodyMarkup,
        '</body>',
        '</html>',
      ].join('\n');
    }

    while (this.items.size >= ARTIFACT_MAX_ITEMS) {
      this.items.delete(this.items.keys().next().value);
    }
    const entry = {
      id,
      title: cleanTitle,
      kind: k,
      html: doc,
      url: '/browser/artifact/' + id,
      createdAt: new Date().toISOString(),
    };
    this.items.set(id, entry);
    return { id: entry.id, title: entry.title, kind: entry.kind, url: entry.url, createdAt: entry.createdAt };
  }

  get(id) {
    if (!/^[a-f0-9]{24}$/.test(String(id || ''))) return null;
    return this.items.get(id) || null;
  }
}

// ---------- SAFE PROJECT TREE, FILE VIEWER & GIT DIFF ----------
const projectFiles = new ProjectFiles();

function makeProjectObj(projectPath) {
  if (!projectPath || typeof projectPath !== 'string' || !path.isAbsolute(projectPath) || projectPath.startsWith('\\\\')) {
    throw fail('Đường dẫn dự án không hợp lệ.');
  }
  let resolved;
  try {
    resolved = fs.realpathSync(projectPath);
    if (!fs.statSync(resolved).isDirectory()) throw Error();
  } catch {
    throw fail('Không tìm thấy thư mục dự án trên máy.', 404);
  }
  if (path.dirname(resolved) === resolved) throw fail('Hãy chọn thư mục dự án cụ thể.');
  return {
    id: crypto.createHash('sha256').update(resolved.replace(/\\/g, '/').toLowerCase()).digest('hex').slice(0, 24),
    name: path.basename(resolved),
    path: resolved,
    mode: 'project',
  };
}

function listProjectTree(projectPath, relDir = '', { flat = false } = {}) {
  const proj = makeProjectObj(projectPath);
  if (!flat) {
    return projectFiles.list(proj, relDir || '');
  }
  // Quét phẳng tối đa 2 cấp (160 tệp an toàn) phục vụ tìm nhanh @file
  const out = [];
  const walk = (dir, depth) => {
    if (out.length >= 160 || depth > 2) return;
    let res;
    try { res = projectFiles.list(proj, dir); } catch { return; }
    for (const item of res.entries) {
      if (out.length >= 160) break;
      if (item.type === 'file') {
        out.push(item);
      } else if (item.type === 'folder' && depth < 2) {
        walk(item.path, depth + 1);
      }
    }
  };
  walk(relDir || '', 0);
  return { directory: relDir || '', parent: null, entries: out, omitted: 0 };
}

function readProjectFile(projectPath, relFile) {
  const proj = makeProjectObj(projectPath);
  const f = readSelected(proj, relFile);
  return {
    path: f.path,
    bytes: f.bytes,
    lines: f.lines,
    text: maskSecrets(f.text),
  };
}

function readProjectGitDiff(projectPath) {
  const proj = makeProjectObj(projectPath);
  const runGit = (args) => cp.spawnSync('git', args, {
    cwd: proj.path,
    encoding: 'utf8',
    timeout: 4000,
    windowsHide: true,
    maxBuffer: 2 * 1024 * 1024,
  });

  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
  const isGit = branchRes.status === 0;
  if (!isGit) {
    return {
      isGit: false,
      projectName: proj.name,
      branch: 'local',
      files: [],
      added: 0,
      removed: 0,
      diffText: '',
      note: 'Thư mục này chưa khởi tạo kho Git.',
    };
  }

  const branch = (branchRes.stdout || 'main').trim().slice(0, 64);
  const statusRes = runGit(['status', '--porcelain=v1', '-uall']);
  const numstatRes = runGit(['diff', '--numstat', 'HEAD']);
  const diffRes = runGit(['diff', '--no-color', 'HEAD']);

  const counts = new Map();
  if (numstatRes.status === 0 && numstatRes.stdout) {
    for (const line of numstatRes.stdout.trim().split(/\r?\n/)) {
      const parts = line.split('\t');
      if (parts.length >= 3) {
        const rel = parts[2].replace(/\\/g, '/');
        counts.set(rel, { added: parseInt(parts[0], 10) || 0, removed: parseInt(parts[1], 10) || 0 });
      }
    }
  }

  const files = [];
  let totalAdd = 0, totalRem = 0;
  if (statusRes.status === 0 && statusRes.stdout) {
    for (const line of statusRes.stdout.split(/\r?\n/)) {
      if (!line || line.length < 4) continue;
      const code = line.slice(0, 2).trim() || 'M';
      const rel = line.slice(3).trim().replace(/^"|"$/g, '').replace(/\\/g, '/');
      if (!rel || rel.startsWith('work/') || rel.startsWith('workspaces/')) continue;
      const c = counts.get(rel) || { added: 0, removed: 0 };
      totalAdd += c.added;
      totalRem += c.removed;
      files.push({ path: rel.slice(0, 140), status: code, added: c.added, removed: c.removed });
      if (files.length >= 60) break;
    }
  }

  let diffText = maskSecrets(diffRes.status === 0 ? (diffRes.stdout || '') : '');
  let truncated = false;
  if (Buffer.byteLength(diffText, 'utf8') > DIFF_MAX_BYTES) {
    diffText = diffText.slice(0, DIFF_MAX_BYTES) + '\n... (đã rút gọn ở mức 48 KiB)';
    truncated = true;
  }

  return {
    isGit: true,
    projectName: proj.name,
    branch,
    files,
    added: totalAdd,
    removed: totalRem,
    diffText,
    truncated,
  };
}

// ---------- SAFE PROJECT TERMINAL RUNNER ----------
const BLOCKED_CMD_RE = /(?:^|\s)(?:format\s+[a-z]:|diskpart|bcdedit|shutdown\b|reg\s+delete|rd\s+\/s\s+\/q\s+[a-z]:\\|rm\s+-rf\s+\/(?:\s|$))/i;

class TerminalManager {
  constructor() {
    this.active = new Map();
  }

  run(projectPath, rawCommand, { onChunk, onDone } = {}) {
    const proj = makeProjectObj(projectPath);
    const command = String(rawCommand || '').trim();
    if (!command || command.length > 600) {
      throw fail('Lệnh không hợp lệ (1–600 ký tự).');
    }
    if (BLOCKED_CMD_RE.test(command)) {
      throw fail('Lệnh mang tính phá hủy hệ thống đã bị chặn vì an toàn.', 403);
    }
    if (this.active.size >= 4) {
      throw fail('Đang có tối đa 4 lệnh chạy song song; hãy dừng bớt trước khi chạy lệnh mới.', 429);
    }

    const runId = 'term-' + crypto.randomBytes(6).toString('hex');
    const isWin = process.platform === 'win32';
    const exe = isWin ? 'cmd.exe' : '/bin/sh';
    const args = isWin ? ['/d', '/s', '/c', '"' + command + '"'] : ['-lc', command];

    const child = cp.spawn(exe, args, {
      cwd: proj.path,
      env: { ...process.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      ...(isWin ? { windowsVerbatimArguments: true } : {}),
    });
    if (child.stdin) {
      child.stdin.on('error', () => {});
      child.stdin.end();
    }

    let totalBytes = 0;
    let output = '';
    let settled = false;
    const urls = new Set();
    const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1):\d{2,5}(?:\/[^\s"'<>)]*)?/gi;

    const handleChunk = (buf, streamName) => {
      const text = maskSecrets(buf.toString('utf8'));
      for (const m of text.matchAll(URL_RE)) {
        if (urls.size < 6) urls.add(m[0].replace(/[.,;]+$/, ''));
      }
      if (totalBytes < TERM_MAX_BYTES) {
        const left = TERM_MAX_BYTES - totalBytes;
        const part = text.length > left ? text.slice(0, left) : text;
        totalBytes += Buffer.byteLength(part, 'utf8');
        output += part;
        if (onChunk) onChunk({ runId, stream: streamName, text: part, urls: [...urls] });
      }
    };

    const finish = (code, timedOut = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      this.active.delete(runId);
      if (onDone) onDone({ runId, exitCode: code, timedOut, output, urls: [...urls] });
    };

    const timer = setTimeout(() => {
      this.stop(runId);
      finish(-1, true);
    }, TERM_TIMEOUT_MS);

    child.stdout.on('data', (b) => handleChunk(b, 'stdout'));
    child.stderr.on('data', (b) => handleChunk(b, 'stderr'));
    child.on('error', (err) => {
      handleChunk(Buffer.from('\nLỗi khởi chạy lệnh: ' + err.message + '\n'), 'stderr');
      finish(1, false);
    });
    child.on('close', (code) => finish(Number.isInteger(code) ? code : 0, false));

    this.active.set(runId, { child, timer, projectPath: proj.path, command });
    return { runId, projectName: proj.name };
  }

  stop(runId) {
    const entry = this.active.get(runId);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.active.delete(runId);
    try {
      if (process.platform === 'win32' && entry.child.pid) {
        cp.spawnSync('taskkill', ['/PID', String(entry.child.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 });
      } else {
        entry.child.kill('SIGTERM');
      }
    } catch {
      try { entry.child.kill(); } catch {}
    }
    return true;
  }

  stopAll() {
    for (const id of [...this.active.keys()]) this.stop(id);
  }
}

module.exports = {
  scanLocalPorts,
  ArtifactStore,
  listProjectTree,
  readProjectFile,
  readProjectGitDiff,
  TerminalManager,
};
