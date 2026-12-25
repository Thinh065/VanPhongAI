'use strict';
// Bộ theo dõi real-time cục bộ qua fs.watch + SSE cho Repo dự án, nhật ký phiên CLI và Kho tài khoản.
// BẤT BIẾN AN TOÀN & CHỐNG RÒ RỈ:
// - Đếm tham chiếu (ref-count) cho từng thư mục: khi tab cuối đóng, lập tức đóng toàn bộ fs.Watcher & timer.
// - Không quét đệ quy node_modules / .git/objects; tối đa 8 watcher nhẹ mỗi repo để tránh cạn FD trên Windows.
// - Không bao giờ lộ token trong URL Git remote (chỉ trả host + owner/repo sạch).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const MAX_SSE_CLIENTS = 32;
const WATCH_SUBDIRS = ['src', 'lib', 'public', 'app', 'pages', 'components', 'tools', 'server'];
const IGNORED_NAMES = new Set(['node_modules', '.git', 'work', 'workspaces', '.next', 'dist', 'build', '.cache', '__pycache__']);

function normKey(p) {
  return path.resolve(String(p || '')).toLowerCase();
}

function sseSend(res, event, data) {
  if (!res || res.writableEnded || res.destroyed) return false;
  try {
    res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
    return true;
  } catch {
    return false;
  }
}

function sanitizeRemoteUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return { remoteHost: null, remoteRepo: null };
  // SCP-style: git@github.com:owner/repo.git
  const scp = /^[^@\s]+@([^:\s]+):([^\s]+)$/.exec(s);
  if (scp) {
    return {
      remoteHost: scp[1].slice(0, 64),
      remoteRepo: scp[2].replace(/\.git$/i, '').replace(/^\/+/, '').slice(0, 100),
    };
  }
  try {
    const u = new URL(s);
    return {
      remoteHost: u.host.slice(0, 64),
      remoteRepo: u.pathname.replace(/\.git$/i, '').replace(/^\/+/, '').slice(0, 100),
    };
  } catch {
    return { remoteHost: null, remoteRepo: null };
  }
}

function inspectRepoStatus(projectPath) {
  const base = {
    isGit: false,
    projectName: projectPath ? path.basename(projectPath) : '',
    branch: 'local',
    headShort: '',
    remoteName: null,
    remoteHost: null,
    remoteRepo: null,
    dirtyCount: 0,
    ahead: 0,
    behind: 0,
    added: 0,
    removed: 0,
  };
  if (!projectPath || !fs.existsSync(projectPath)) return base;

  const runGit = (args) => cp.spawnSync('git', args, {
    cwd: projectPath,
    encoding: 'utf8',
    timeout: 2500,
    windowsHide: true,
    maxBuffer: 512 * 1024,
  });

  const br = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (br.status !== 0) return base;
  base.isGit = true;
  base.branch = (br.stdout || 'main').trim().slice(0, 64);

  const sha = runGit(['rev-parse', '--short', 'HEAD']);
  if (sha.status === 0) base.headShort = (sha.stdout || '').trim().slice(0, 12);

  const rem = runGit(['remote', 'get-url', 'origin']);
  if (rem.status === 0 && rem.stdout.trim()) {
    const parsed = sanitizeRemoteUrl(rem.stdout.trim());
    base.remoteName = 'origin';
    base.remoteHost = parsed.remoteHost;
    base.remoteRepo = parsed.remoteRepo;
  }

  const st = runGit(['status', '--porcelain=v1']);
  if (st.status === 0 && st.stdout) {
    const lines = st.stdout.split(/\r?\n/).filter((l) => {
      if (!l || l.length < 4) return false;
      const rel = l.slice(3).trim().replace(/^"|"$/g, '').replace(/\\/g, '/');
      return rel && !rel.startsWith('work/') && !rel.startsWith('workspaces/');
    });
    base.dirtyCount = lines.length;
  }

  const ab = runGit(['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
  if (ab.status === 0 && ab.stdout) {
    const parts = ab.stdout.trim().split(/\s+/);
    if (parts.length >= 2) {
      base.ahead = parseInt(parts[0], 10) || 0;
      base.behind = parseInt(parts[1], 10) || 0;
    }
  }

  const numstat = runGit(['diff', '--numstat', 'HEAD']);
  if (numstat.status === 0 && numstat.stdout) {
    for (const line of numstat.stdout.trim().split(/\r?\n/).slice(0, 80)) {
      const parts = line.split('\t');
      if (parts.length >= 3) {
        const rel = parts[2].replace(/\\/g, '/');
        if (rel.startsWith('work/') || rel.startsWith('workspaces/')) continue;
        base.added += parseInt(parts[0], 10) || 0;
        base.removed += parseInt(parts[1], 10) || 0;
      }
    }
  }

  return base;
}

function safeWatch(dir, onEvent) {
  if (!dir || !fs.existsSync(dir)) return null;
  try {
    const w = fs.watch(dir, { persistent: false }, (eventType, filename) => {
      onEvent(eventType, filename ? String(filename) : '');
    });
    w.on('error', () => {});
    return w;
  } catch {
    return null;
  }
}

class RealtimeHub {
  constructor(storeDir, { userHome = os.homedir(), onVaultInvalidate = null } = {}) {
    this.storeDir = storeDir;
    this.userHome = userHome;
    this.onVaultInvalidate = typeof onVaultInvalidate === 'function' ? onVaultInvalidate : null;

    this.repoGroups = new Map(); // normPath -> { projectPath, clients: Set<res>, watchers: [], timer }
    this.sessionClients = new Set();
    this.sessionWatchers = [];
    this.sessionTimer = null;

    this.vaultClients = new Set();
    this.vaultWatchers = [];
    this.vaultTimer = null;

    this.pingTimer = setInterval(() => this._pingAll(), 25000);
    if (typeof this.pingTimer.unref === 'function') this.pingTimer.unref();
  }

  _totalClients() {
    let n = this.vaultClients.size + this.sessionClients.size;
    return n;
  }

  _pingAll() {
    const seen = new Set();
    for (const g of this.repoGroups.values()) {
      for (const res of g.clients) seen.add(res);
    }
    for (const res of this.sessionClients) seen.add(res);
    for (const res of this.vaultClients) seen.add(res);
    for (const res of seen) {
      if (res.writableEnded || res.destroyed) continue;
      try { res.write(': ping\n\n'); } catch {}
    }
  }

  _ensureSessionWatchers() {
    if (this.sessionWatchers.length || process.env.VP_LIVE_QUOTA === '0') return;
    const dirs = [
      path.join(this.storeDir, '_sessions'),
      path.join(this.userHome, '.claude', 'projects'),
      path.join(this.userHome, '.codex', 'sessions'),
    ];
    for (const d of dirs) {
      const w = safeWatch(d, () => this._scheduleSessionNotify('fs'));
      if (w) this.sessionWatchers.push(w);
    }
  }

  _closeSessionWatchersIfIdle() {
    if (this.sessionClients.size > 0) return;
    clearTimeout(this.sessionTimer);
    this.sessionTimer = null;
    for (const w of this.sessionWatchers) { try { w.close(); } catch {} }
    this.sessionWatchers = [];
  }

  _scheduleSessionNotify(reason) {
    if (this.sessionTimer) return;
    this.sessionTimer = setTimeout(() => {
      this.sessionTimer = null;
      const payload = { reason, at: new Date().toISOString() };
      for (const res of [...this.sessionClients]) {
        if (!sseSend(res, 'sessions', payload)) this.sessionClients.delete(res);
      }
      this._closeSessionWatchersIfIdle();
    }, 600);
  }

  notifySessionsChanged(reason = 'mutation') {
    if (!this.sessionClients.size) return;
    this._scheduleSessionNotify(reason);
  }

  _ensureRepoGroup(projectPath) {
    const key = normKey(projectPath);
    let group = this.repoGroups.get(key);
    if (group) return group;

    group = {
      key,
      projectPath,
      clients: new Set(),
      watchers: [],
      timer: null,
      lastReason: 'files',
    };

    const schedule = (reason) => {
      if (reason === 'git') group.lastReason = 'git';
      if (group.timer) return;
      group.timer = setTimeout(() => {
        group.timer = null;
        const r = group.lastReason;
        group.lastReason = 'files';
        const status = inspectRepoStatus(projectPath);
        const payload = { reason: r, status, at: new Date().toISOString() };
        for (const res of [...group.clients]) {
          if (!sseSend(res, 'repo', payload)) group.clients.delete(res);
        }
        this._cleanupRepoGroup(key);
      }, 350);
    };

    const wRoot = safeWatch(projectPath, (_ev, name) => {
      if (name && IGNORED_NAMES.has(name)) return;
      schedule('files');
    });
    if (wRoot) group.watchers.push(wRoot);

    const gitDir = path.join(projectPath, '.git');
    if (fs.existsSync(gitDir)) {
      const wGit = safeWatch(gitDir, (_ev, name) => {
        if (!name || /^(HEAD|index|COMMIT_EDITMSG|FETCH_HEAD|MERGE_HEAD)$/i.test(name)) {
          schedule('git');
        }
      });
      if (wGit) group.watchers.push(wGit);
    }

    let subCount = 0;
    for (const sub of WATCH_SUBDIRS) {
      if (subCount >= 6) break;
      const full = path.join(projectPath, sub);
      if (fs.existsSync(full)) {
        const ws = safeWatch(full, () => schedule('files'));
        if (ws) { group.watchers.push(ws); subCount++; }
      }
    }

    this.repoGroups.set(key, group);
    return group;
  }

  _cleanupRepoGroup(key) {
    const group = this.repoGroups.get(key);
    if (!group || group.clients.size > 0) return;
    clearTimeout(group.timer);
    for (const w of group.watchers) { try { w.close(); } catch {} }
    this.repoGroups.delete(key);
  }

  subscribeWorkbench(res, projectPath) {
    if (this._totalClients() >= MAX_SSE_CLIENTS) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Quá nhiều kết nối theo dõi đồng thời.' }));
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    this.sessionClients.add(res);
    this._ensureSessionWatchers();

    let group = null;
    if (projectPath && fs.existsSync(projectPath)) {
      group = this._ensureRepoGroup(projectPath);
      group.clients.add(res);
    }

    const status = projectPath ? inspectRepoStatus(projectPath) : null;
    sseSend(res, 'ready', {
      watching: !!group,
      status,
      at: new Date().toISOString(),
    });

    res.on('close', () => {
      this.sessionClients.delete(res);
      this._closeSessionWatchersIfIdle();
      if (group) {
        group.clients.delete(res);
        this._cleanupRepoGroup(group.key);
      }
    });
  }

  // ---------- THEO DÕI KHO TÀI KHOẢN & CLI REAL-TIME ----------
  _ensureVaultWatchers() {
    if (this.vaultWatchers.length || process.env.VP_LIVE_QUOTA === '0') return;
    const dirs = [
      path.join(this.storeDir, '_agy-slots'),
      path.join(this.userHome, '.gemini'),
      path.join(this.userHome, '.claude'),
      path.join(this.userHome, '.codex'),
    ];
    for (const d of dirs) {
      const w = safeWatch(d, (_ev, name) => {
        if (name && /\.tmp/i.test(name)) return;
        this._scheduleVaultNotify('cli-fs');
      });
      if (w) this.vaultWatchers.push(w);
    }
  }

  _closeVaultWatchersIfIdle() {
    if (this.vaultClients.size > 0) return;
    clearTimeout(this.vaultTimer);
    this.vaultTimer = null;
    for (const w of this.vaultWatchers) { try { w.close(); } catch {} }
    this.vaultWatchers = [];
  }

  _scheduleVaultNotify(reason) {
    if (this.vaultTimer) return;
    this.vaultTimer = setTimeout(() => {
      this.vaultTimer = null;
      if (this.onVaultInvalidate) {
        try { this.onVaultInvalidate(); } catch {}
      }
      const payload = { reason, at: new Date().toISOString() };
      for (const res of [...this.vaultClients]) {
        if (!sseSend(res, 'vault', payload)) this.vaultClients.delete(res);
      }
      this._closeVaultWatchersIfIdle();
    }, 900);
  }

  notifyVaultChanged(reason = 'mutation') {
    if (!this.vaultClients.size) return;
    this._scheduleVaultNotify(reason);
  }

  subscribeVault(res) {
    if (this._totalClients() >= MAX_SSE_CLIENTS) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Quá nhiều kết nối theo dõi đồng thời.' }));
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    this.vaultClients.add(res);
    this._ensureVaultWatchers();
    sseSend(res, 'ready', { watching: true, at: new Date().toISOString() });

    res.on('close', () => {
      this.vaultClients.delete(res);
      this._closeVaultWatchersIfIdle();
    });
  }

  stats() {
    let repoWatcherCount = 0;
    for (const g of this.repoGroups.values()) repoWatcherCount += g.watchers.length;
    return {
      repoGroups: this.repoGroups.size,
      repoWatchers: repoWatcherCount,
      sessionClients: this.sessionClients.size,
      vaultClients: this.vaultClients.size,
    };
  }

  stopAll() {
    clearInterval(this.pingTimer);
    clearTimeout(this.sessionTimer);
    clearTimeout(this.vaultTimer);
    for (const g of this.repoGroups.values()) {
      clearTimeout(g.timer);
      for (const w of g.watchers) { try { w.close(); } catch {} }
      for (const res of g.clients) { try { res.end(); } catch {} }
    }
    this.repoGroups.clear();
    for (const w of this.sessionWatchers) { try { w.close(); } catch {} }
    this.sessionWatchers = [];
    for (const res of this.sessionClients) { try { res.end(); } catch {} }
    this.sessionClients.clear();
    for (const w of this.vaultWatchers) { try { w.close(); } catch {} }
    this.vaultWatchers = [];
    for (const res of this.vaultClients) { try { res.end(); } catch {} }
    this.vaultClients.clear();
  }
}

module.exports = {
  RealtimeHub,
  inspectRepoStatus,
  sanitizeRemoteUrl,
};
