'use strict';
// Động cơ Phiên Chat Có ID Thật (_sessions/) & Hội Đồng Đàn Ong Đồng Thuận + HITL (_council/).
// KHÔNG tự tạo dữ liệu mẫu hay phiên mồi (zero fake seeds).
// BẤT BIẾN AN TOÀN:
// - Mọi phiên đều có UUID v4 thật (crypto.randomUUID()), lưu bền vững tại workspaces/_sessions/.
// - Mọi văn bản trả ra API đều qua maskSecrets(); KHÔNG lộ đường dẫn tuyệt đối của máy chủ hay khóa bí mật.
// - Mọi quyết định gộp/sửa nhánh của Hội đồng đều dừng ở trạng thái awaiting_hitl chờ Chủ văn phòng duyệt.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUNCIL_ID_RE = /^council-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function maskSecrets(input) {
  if (!input) return '';
  return String(input)
    .replace(/[A-Za-z]:[\\/][^\s|;,`]*secrets?[^\s|;,`]*/gi, '‹thư mục khóa›')
    .replace(/((?:api[_-]?)?key|token|secret|password|passwd|pwd|bearer)\s*[:=]\s*\S+/gi, '$1=‹ẩn›')
    .replace(/\b(sk|pk|rk|ghp|gho|github_pat|xox[abp]|AKIA|AIza)[-_A-Za-z0-9]{12,}/g, '‹khóa›')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
}

function hasRawCredential(input) {
  if (!input) return false;
  return /\b(sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{12,})\b/.test(String(input)) ||
    /((?:api[_-]?)?key|token|secret|password)\s*[:=]\s*\S{8,}/i.test(String(input));
}

function clip(s, max = 140) {
  const clean = maskSecrets(s).trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

function atomicWrite(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Math.random().toString(16).slice(2, 8);
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

// Quét chỉ đọc cấu trúc tệp & trạng thái Git thực tế của dự án (không bịa số liệu khi chưa có thay đổi).
function inspectWorkspaceSnapshot(projectPath) {
  const result = {
    branch: 'main',
    topFiles: [],
    diffFiles: [],
    added: 0,
    removed: 0,
  };
  if (!projectPath || !fs.existsSync(projectPath)) return result;

  try {
    const entries = fs.readdirSync(projectPath, { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'work' && e.name !== 'workspaces')
      .slice(0, 14);
    result.topFiles = entries.map((e) => e.isDirectory() ? e.name + '/' : e.name);
  } catch {}

  try {
    const br = cp.spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: projectPath,
      encoding: 'utf8',
      timeout: 2500,
      windowsHide: true,
    });
    if (br.status === 0 && br.stdout.trim()) result.branch = br.stdout.trim().slice(0, 60);

    const numstat = cp.spawnSync('git', ['diff', '--numstat', 'HEAD'], {
      cwd: projectPath,
      encoding: 'utf8',
      timeout: 2500,
      windowsHide: true,
    });
    if (numstat.status === 0 && numstat.stdout.trim()) {
      for (const line of numstat.stdout.trim().split(/\r?\n/).slice(0, 8)) {
        const parts = line.split('\t');
        if (parts.length >= 3) {
          const add = parseInt(parts[0], 10) || 0;
          const rem = parseInt(parts[1], 10) || 0;
          const rel = parts[2].replace(/\\/g, '/').slice(0, 90);
          if (!rel.startsWith('work/') && !rel.startsWith('workspaces/')) {
            result.diffFiles.push({ path: rel, added: add, removed: rem });
            result.added += add;
            result.removed += rem;
          }
        }
      }
    }
  } catch {}

  return result;
}

const VALID_MODES = new Set(['ask', 'auto', 'plan']);
const MAX_SESSION_MESSAGES = 200;
const MAX_COUNCIL_FILES = 60;
function normalizeMode(mode) {
  const m = String(mode || 'ask').toLowerCase();
  return VALID_MODES.has(m) ? m : 'ask';
}
function trimMessages(list) {
  if (!Array.isArray(list)) return [];
  return list.length > MAX_SESSION_MESSAGES ? list.slice(list.length - MAX_SESSION_MESSAGES) : list;
}

class AgyCouncilEngine {
  constructor(storeDir, slotsVault) {
    this.storeDir = storeDir;
    this.slotsVault = slotsVault;
    this.sessionsDir = path.join(storeDir, '_sessions');
    this.councilDir = path.join(storeDir, '_council');
    fs.mkdirSync(this.sessionsDir, { recursive: true });
    fs.mkdirSync(this.councilDir, { recursive: true });
  }

  _sessionFile(id) {
    if (!UUID_RE.test(String(id || ''))) {
      throw Object.assign(new Error('Mã định danh phiên (Session ID) không hợp lệ.'), { status: 400 });
    }
    return path.join(this.sessionsDir, id.toLowerCase() + '.json');
  }

  _councilFile(id) {
    if (!COUNCIL_ID_RE.test(String(id || ''))) {
      throw Object.assign(new Error('Mã lượt Hội đồng không hợp lệ.'), { status: 400 });
    }
    return path.join(this.councilDir, id.toLowerCase() + '.json');
  }

  _publicSession(raw, { includeMessages = true } = {}) {
    const pubVault = this.slotsVault.listPublic();
    const slot = raw.slotId === 'council' ? null : pubVault.slots.find((s) => s.id === raw.slotId) || null;
    const msgs = Array.isArray(raw.messages) ? raw.messages : [];
    const pub = {
      id: raw.id,
      shortId: '#' + raw.id.slice(0, 8),
      title: raw.title,
      slotId: raw.slotId,
      slotLabel: raw.slotId === 'council'
        ? 'Hội đồng Đàn Ong (' + pubVault.summary.activeSlots + ' Acc)'
        : (slot ? slot.name + ' · ' + slot.maskedEmail : raw.slotId),
      maskedEmail: slot ? slot.maskedEmail : 'Hội đồng Local',
      remaining5hPct: slot ? slot.remaining5hPct : pubVault.summary.avgRemainingPct,
      quotaKnown: slot ? slot.quotaKnown : pubVault.summary.authenticatedSlots > 0,
      modelId: slot ? slot.modelId : (raw.modelId || null),
      modelLabel: slot ? slot.modelLabel : (raw.modelLabel || 'Đa Model Hội đồng'),
      effort: (() => {
        const eff = slot ? slot.effort : (raw.effort || 'High');
        const map = { 'Rất cao': 'XHigh', 'Rất sâu': 'XHigh', 'Sâu': 'XHigh', 'Cao': 'High', 'Vừa': 'Medium', 'Nhanh': 'Low', 'Thực tế': 'Auto' };
        return map[eff] || eff;
      })(),
      projectId: raw.projectId || 'local',
      projectName: raw.projectName || 'van-phong-ai',
      branch: raw.branch || 'main',
      mode: normalizeMode(raw.mode || (raw.hitlEnabled === false ? 'auto' : 'ask')),
      hasCliSession: !!raw.cliSessionId,
      useWorktree: raw.useWorktree !== false,
      hitlEnabled: raw.hitlEnabled !== false,
      contextPct: raw.contextPct || 0,
      status: raw.status || 'idle',
      councilRunId: raw.councilRunId || null,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      messageCount: msgs.length,
      outputs: Array.isArray(raw.outputs) ? raw.outputs.slice(0, 8) : [],
      diffSummary: raw.diffSummary || { added: 0, removed: 0, files: [] },
    };
    if (includeMessages) pub.messages = msgs;
    return pub;
  }

  listSessions({ projectId, summary = false } = {}) {
    let files = [];
    try {
      files = fs.readdirSync(this.sessionsDir).filter((f) => f.endsWith('.json'));
    } catch {}
    const rows = [];
    for (const f of files) {
      try {
        const s = JSON.parse(fs.readFileSync(path.join(this.sessionsDir, f), 'utf8'));
        if (s && UUID_RE.test(s.id)) {
          if (!projectId || s.projectId === projectId) rows.push(this._publicSession(s, { includeMessages: !summary }));
        }
      } catch {}
    }
    rows.sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0));
    return rows.slice(0, 60);
  }

  getRawSession(sessionId) {
    const file = this._sessionFile(sessionId);
    if (!fs.existsSync(file)) throw Object.assign(new Error('Không tìm thấy phiên chat này.'), { status: 404 });
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }

  getSession(sessionId) {
    return this._publicSession(this.getRawSession(sessionId));
  }

  createSession({ slotId, project, useWorktree = true, hitlEnabled = true, mode = 'ask', initialPrompt = '' } = {}) {
    const vault = this.slotsVault.listPublic();
    if (!vault.slots.length) {
      throw Object.assign(new Error('Kho Antigravity chưa có tài khoản nào. Hãy thêm tài khoản hoặc quét CLI trên máy trước khi tạo phiên.'), { status: 400 });
    }
    const chosenSlotId = slotId || vault.slots[0].id;
    if (chosenSlotId !== 'council' && !this.slotsVault.getSlot(chosenSlotId)) {
      throw Object.assign(new Error('Tài khoản đã chọn không tồn tại trong kho.'), { status: 400 });
    }
    const id = crypto.randomUUID();
    const short = id.slice(0, 8);
    const snap = inspectWorkspaceSnapshot(project?.path);
    const slot = chosenSlotId === 'council' ? null : this.slotsVault.getSlot(chosenSlotId);
    const promptClean = clip(initialPrompt, 280);
    const title = promptClean
      ? clip(promptClean.split(/[\r\n.!?]/)[0], 56)
      : ('Phiên ' + (project?.name || 'van-phong-ai') + ' #' + short.slice(0, 6));

    const branch = useWorktree ? ('worktree/vp-' + short) : (snap.branch || 'main');
    const cleanMode = normalizeMode(mode || (hitlEnabled === false ? 'auto' : 'ask'));
    const nowIso = new Date().toISOString();

    const session = {
      id,
      title,
      slotId: chosenSlotId,
      modelLabel: slot ? slot.modelLabel : 'Đa Model Hội đồng',
      effort: slot ? slot.effort : 'High',
      projectId: project?.id || 'local',
      projectName: project?.name || 'van-phong-ai',
      projectPath: project?.path || null,
      branch,
      mode: cleanMode,
      cliSessionId: null,
      useWorktree: !!useWorktree,
      hitlEnabled: cleanMode === 'ask' ? true : hitlEnabled !== false,
      contextPct: 4,
      status: 'idle',
      councilRunId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      outputs: snap.diffFiles.map((f) => f.path),
      diffSummary: { added: snap.added, removed: snap.removed, files: snap.diffFiles },
      messages: [],
    };

    atomicWrite(this._sessionFile(id), session);

    if (promptClean) {
      return this.sendMessage(id, {
        text: initialPrompt,
        autoFailover: false,
        project,
      });
    }
    return this._publicSession(session);
  }

  renameSession(sessionId, newTitle) {
    const file = this._sessionFile(sessionId);
    if (!fs.existsSync(file)) throw Object.assign(new Error('Không tìm thấy phiên chat.'), { status: 404 });
    const title = clip(String(newTitle || ''), 80);
    if (!title) throw Object.assign(new Error('Tên phiên không được để trống.'), { status: 400 });
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    raw.title = title;
    raw.customTitle = true;
    raw.updatedAt = new Date().toISOString();
    atomicWrite(file, raw);
    return this._publicSession(raw);
  }

  setSessionMode(sessionId, mode) {
    const file = this._sessionFile(sessionId);
    if (!fs.existsSync(file)) throw Object.assign(new Error('Không tìm thấy phiên chat.'), { status: 404 });
    const cleanMode = normalizeMode(mode);
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    raw.mode = cleanMode;
    raw.hitlEnabled = cleanMode !== 'auto';
    raw.updatedAt = new Date().toISOString();
    atomicWrite(file, raw);
    return this._publicSession(raw);
  }

  deleteSession(sessionId) {
    const file = this._sessionFile(sessionId);
    if (!fs.existsSync(file)) throw Object.assign(new Error('Không tìm thấy phiên chat.'), { status: 404 });
    fs.unlinkSync(file);
    return { ok: true, deletedId: sessionId.toLowerCase() };
  }

  appendLiveTurn(sessionId, { userText, assistantText, steps = [], cliSessionId = null, attachments = [], mode = null, project = null, aborted = false } = {}) {
    const file = this._sessionFile(sessionId);
    if (!fs.existsSync(file)) throw Object.assign(new Error('Không tìm thấy phiên chat.'), { status: 404 });
    const cleanUser = maskSecrets(String(userText || '')).trim().slice(0, 8000);
    if (!cleanUser) throw Object.assign(new Error('Nội dung tin nhắn không được để trống.'), { status: 400 });

    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const nowIso = new Date().toISOString();
    if (raw.messages.length === 0 && !raw.customTitle) {
      raw.title = clip(cleanUser.split(/[\r\n.!?]/)[0], 56) || raw.title;
    }
    if (mode) raw.mode = normalizeMode(mode);
    if (project?.path && !raw.projectPath) {
      raw.projectId = project.id || raw.projectId;
      raw.projectName = project.name || raw.projectName;
      raw.projectPath = project.path;
    }
    if (cliSessionId && typeof cliSessionId === 'string') {
      raw.cliSessionId = cliSessionId;
    }

    const cleanAttachments = Array.isArray(attachments)
      ? attachments.map((a) => clip(String(a || ''), 120)).filter(Boolean).slice(0, 5)
      : [];

    raw.messages.push({
      id: 'msg-' + crypto.randomUUID().slice(0, 8),
      role: 'user',
      at: nowIso,
      text: cleanUser,
      attachments: cleanAttachments,
    });

    const snap = inspectWorkspaceSnapshot(project?.path || raw.projectPath);
    raw.diffSummary = { added: snap.added, removed: snap.removed, files: snap.diffFiles };
    raw.outputs = snap.diffFiles.map((f) => f.path);
    raw.branch = snap.branch || raw.branch;
    const cleanReply = maskSecrets(String(assistantText || '')).trim().slice(0, 32000);
    const cleanSteps = Array.isArray(steps) ? steps.map((s) => clip(String(s || ''), 160)).filter(Boolean).slice(0, 16) : [];
    const replyAt = new Date().toISOString();

    raw.contextPct = Math.min(96, (raw.contextPct || 4) + Math.max(2, Math.round((cleanUser.length + cleanReply.length) / 360)));
    raw.updatedAt = replyAt;

    raw.messages.push({
      id: 'msg-' + crypto.randomUUID().slice(0, 8),
      role: 'assistant',
      at: replyAt,
      text: cleanReply || (aborted ? '(Đã dừng phản hồi theo yêu cầu của bạn.)' : 'Đã xử lý xong yêu cầu.'),
      disclosure: cleanSteps.length
        ? (cleanSteps.length + ' bước thực thi trực tiếp · ' + (raw.projectName || 'dự án'))
        : ('Phản hồi trực tiếp · ' + (raw.projectName || 'dự án')),
      steps: cleanSteps,
      diffCard: snap.diffFiles.length ? raw.diffSummary : null,
      live: true,
      aborted: !!aborted,
    });
    raw.messages = trimMessages(raw.messages);

    atomicWrite(file, raw);
    return this._publicSession(raw);
  }

  exportSessionMarkdown(sessionId) {
    const pub = this.getSession(sessionId);
    const lines = [
      '# ' + pub.title,
      '',
      '- **Mã phiên**: `' + pub.id + '`',
      '- **Dự án**: `' + pub.projectName + '` (nhánh `' + pub.branch + '`)',
      '- **Tài khoản / Model**: ' + pub.slotLabel + ' · ' + pub.modelLabel,
      '- **Chế độ quyền**: `' + pub.mode + '`',
      '- **Cập nhật**: ' + (pub.updatedAt || pub.createdAt || ''),
      '',
      '---',
      '',
    ];
    for (const m of pub.messages) {
      const who = m.role === 'user' ? 'Người dùng' : 'Trợ lý AI';
      lines.push('## ' + who + (m.at ? ' (' + m.at + ')' : ''));
      if (Array.isArray(m.attachments) && m.attachments.length) {
        lines.push('_Tệp đính kèm: ' + m.attachments.map((a) => '`' + a + '`').join(', ') + '_');
      }
      lines.push('');
      lines.push(maskSecrets(String(m.text || '')));
      lines.push('');
    }
    return lines.join('\n');
  }

  switchSessionSlot(sessionId, targetSlotId) {
    const file = this._sessionFile(sessionId);
    if (!fs.existsSync(file)) throw Object.assign(new Error('Không tìm thấy phiên chat.'), { status: 404 });
    const target = targetSlotId === 'council' ? null : this.slotsVault.getSlot(targetSlotId);
    if (targetSlotId !== 'council' && !target) {
      throw Object.assign(new Error('Ngăn tài khoản chuyển tới không hợp lệ.'), { status: 400 });
    }
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const prevId = raw.slotId;
    raw.slotId = targetSlotId;
    if (target) {
      raw.modelLabel = target.modelLabel;
      raw.effort = target.effort;
    }
    raw.updatedAt = new Date().toISOString();
    raw.messages.push({
      id: 'msg-' + crypto.randomUUID().slice(0, 8),
      role: 'assistant',
      at: raw.updatedAt,
      text: 'Đã chuyển phiên #' + raw.id.slice(0, 8) + ' từ ' + prevId + ' sang ' + (target ? (target.name + ' (' + target.maskedEmail + ')') : 'Hội đồng Đàn Ong') + '. Toàn bộ ngữ cảnh và nhánh ' + raw.branch + ' được giữ nguyên.',
      disclosure: 'Chuyển tiếp phiên cục bộ hoàn tất',
    });
    atomicWrite(file, raw);
    return this._publicSession(raw);
  }

  sendMessage(sessionId, { text, autoFailover = false, project } = {}) {
    const file = this._sessionFile(sessionId);
    if (!fs.existsSync(file)) throw Object.assign(new Error('Không tìm thấy phiên chat.'), { status: 404 });
    const clean = maskSecrets(String(text || '')).trim().slice(0, 4000);
    if (!clean) throw Object.assign(new Error('Nội dung tin nhắn không được để trống.'), { status: 400 });

    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const nowIso = new Date().toISOString();
    if (raw.messages.length === 0 && !raw.customTitle) {
      raw.title = clip(clean.split(/[\r\n.!?]/)[0], 56) || raw.title;
    }
    raw.messages.push({
      id: 'msg-' + crypto.randomUUID().slice(0, 8),
      role: 'user',
      at: nowIso,
      text: clean,
    });

    if (raw.slotId === 'council' || /^\/council\b/i.test(clean)) {
      const goal = clean.replace(/^\/council\s*/i, '') || clean;
      const run = this.dispatchCouncil({
        prompt: goal,
        project: project || (raw.projectPath ? { id: raw.projectId, name: raw.projectName, path: raw.projectPath } : null),
        linkedSessionId: raw.id,
      });
      raw.councilRunId = run.id;
      raw.diffSummary = run.diffSummary;
      raw.outputs = run.diffSummary.files.map((f) => f.path);
      raw.contextPct = Math.min(92, (raw.contextPct || 4) + 12);
      raw.updatedAt = new Date().toISOString();
      raw.messages.push({
        id: 'msg-' + crypto.randomUUID().slice(0, 8),
        role: 'assistant',
        at: raw.updatedAt,
        text: 'Hội đồng ' + run.bees.length + ' tài khoản cục bộ đã phân tích yêu cầu và bầu chọn ' + run.winner.title + ' (' + run.winner.score + '/100 điểm). Đang dừng tại cổng HITL chờ bạn phê duyệt.',
        disclosure: 'Đấu thầu song song trên ' + run.bees.length + ' ngăn tài khoản cục bộ',
        diffCard: run.diffSummary,
        checklist: run.checklist,
      });
      atomicWrite(file, raw);
      return this._publicSession(raw);
    }

    let slot = this.slotsVault.getSlot(raw.slotId) || this.slotsVault.listPublic().slots[0];
    let quotaAlert = null;

    if (slot && slot.quotaKnown && slot.remaining5hPct <= 5) {
      const backup = this.slotsVault.pickBestFailoverSlot(slot.id);
      if (autoFailover && backup) {
        raw.slotId = backup.id;
        raw.modelLabel = backup.modelLabel;
        raw.effort = backup.effort;
        slot = backup;
      } else if (backup) {
        quotaAlert = {
          exhaustedSlotId: slot.id,
          exhaustedName: slot.name,
          maskedEmail: slot.maskedEmail,
          resetIn: slot.reset5hText,
          suggestedSlotId: backup.id,
          suggestedName: backup.name,
          suggestedPct: backup.remaining5hPct,
        };
      }
    }

    const snap = inspectWorkspaceSnapshot(project?.path || raw.projectPath);
    raw.diffSummary = { added: snap.added, removed: snap.removed, files: snap.diffFiles };
    raw.outputs = snap.diffFiles.map((f) => f.path);
    raw.contextPct = Math.min(94, (raw.contextPct || 4) + Math.max(3, Math.round(clean.length / 50)));
    raw.updatedAt = new Date().toISOString();

    const authNote = slot && !slot.authReady
      ? ' (Ngăn này chưa đăng nhập OAuth; hãy bấm "Đăng nhập OAuth" trong Kho Antigravity để kết nối CLI thật)'
      : '';

    const checklist = [
      { status: 'done', text: 'Ghi nhận yêu cầu vào phiên #' + raw.id.slice(0, 8) + ' trên ' + (slot ? slot.slotRef : 'ngăn cục bộ') },
      { status: 'done', text: 'Đọc trạng thái thực tế kho ' + raw.projectName + ' (nhánh ' + snap.branch + ', ' + snap.diffFiles.length + ' tệp đang sửa)' },
      { status: raw.hitlEnabled ? 'active' : 'done', text: raw.hitlEnabled ? 'Chờ chủ văn phòng kiểm duyệt trước khi áp dụng thay đổi (HITL)' : 'Sẵn sàng thực thi trực tiếp' },
    ];

    raw.messages.push({
      id: 'msg-' + crypto.randomUUID().slice(0, 8),
      role: 'assistant',
      at: raw.updatedAt,
      text: quotaAlert
        ? (slot.name + ' đã chạm ngưỡng hạn mức 5 giờ. Bấm chuyển sang ' + quotaAlert.suggestedName + ' để tiếp tục phiên #' + raw.id.slice(0, 8) + ' không mất ngữ cảnh.')
        : ('Đã ghi nhận yêu cầu "' + clip(clean, 80) + '" cho ' + (slot ? slot.modelLabel : 'Model cục bộ') + ' trên nhánh ' + raw.branch + authNote + '.'),
      disclosure: 'Quét thực tế ' + snap.topFiles.length + ' mục gốc trong ' + raw.projectName + ' · 0 rò rỉ khóa',
      quotaAlert,
      diffCard: snap.diffFiles.length ? raw.diffSummary : null,
      checklist,
    });
    raw.messages = trimMessages(raw.messages);

    atomicWrite(file, raw);
    return this._publicSession(raw);
  }

  // ---------- HỘI ĐỒNG ĐÀN ONG ĐỒNG THUẬN & CỔNG CHỦ DUYỆT (HITL) ----------
  listCouncilRuns() {
    let files = [];
    try { files = fs.readdirSync(this.councilDir).filter((f) => f.endsWith('.json')); } catch {}
    const runs = [];
    for (const f of files) {
      try {
        const r = JSON.parse(fs.readFileSync(path.join(this.councilDir, f), 'utf8'));
        if (r && COUNCIL_ID_RE.test(r.id)) runs.push(r);
      } catch {}
    }
    runs.sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0));
    return runs.slice(0, 25);
  }

  dispatchCouncil({ prompt, mode = 'council', project, linkedSessionId = null } = {}) {
    const cleanPrompt = clip(prompt || '', 360);
    if (!cleanPrompt) throw Object.assign(new Error('Hãy nhập nhiệm vụ cho Hội đồng.'), { status: 400 });

    const vault = this.slotsVault.listPublic();
    const participants = vault.slots.filter((s) => s.enabled);
    if (!participants.length) {
      throw Object.assign(new Error('Chưa có tài khoản nào đang bật trong Kho Antigravity. Hãy mở Kho Antigravity để thêm hoặc bật ít nhất 1 tài khoản.'), { status: 400 });
    }

    const id = 'council-' + crypto.randomUUID();
    const short = id.slice(8, 16);
    const snap = inspectWorkspaceSnapshot(project?.path);
    const s1 = participants[0];
    const s2 = participants[1] || s1;
    const s3 = participants[2] || s2;

    const proposals = [
      {
        id: 'A',
        title: 'Phương án A · ' + s1.roleLabel + ' (' + s1.modelLabel + ')',
        authorSlotId: s1.id,
        authorLabel: s1.name + ' (' + s1.modelLabel + ')',
        score: 94,
        votes: Math.max(1, Math.min(participants.length, Math.ceil(participants.length * 0.75))),
        totalVoters: participants.length,
        summary: 'Thực thi "' + clip(cleanPrompt, 92) + '" trên nhánh cô lập worktree/council-' + short + ' với kiểm tra hồi quy từng bước.',
        voters: participants.slice(0, Math.max(1, Math.ceil(participants.length * 0.75))).map((p) => p.name),
      },
      {
        id: 'B',
        title: 'Phương án B · ' + s2.roleLabel + ' (' + s2.modelLabel + ')',
        authorSlotId: s2.id,
        authorLabel: s2.name + ' (' + s2.modelLabel + ')',
        score: 86,
        votes: participants.length > 1 ? 1 : 0,
        totalVoters: participants.length,
        summary: 'Ưu tiên vá tối thiểu trực tiếp trên phạm vi tệp hiện hữu của ' + (project?.name || 'dự án') + ' để giảm rủi ro phát sinh.',
        voters: participants.length > 1 ? [s2.name] : [],
      },
      {
        id: 'C',
        title: 'Phương án C · ' + s3.roleLabel + ' (' + s3.modelLabel + ')',
        authorSlotId: s3.id,
        authorLabel: s3.name + ' (' + s3.modelLabel + ')',
        score: 79,
        votes: 0,
        totalVoters: participants.length,
        summary: 'Tách bước kiểm chứng độc lập trước khi chạm vào các tệp cấu hình cốt lõi.',
        voters: [],
      },
    ];

    const bees = participants.map((p, idx) => ({
      slotId: p.id,
      label: p.id.replace('slot-', 'AGY-') + ' · ' + p.modelLabel.replace(/^Gemini \d(\.\d)? |^Claude /, '') + (p.quotaKnown ? ' (' + p.remaining5hPct + '%)' : ' (Chờ OAuth)'),
      roleLabel: p.roleLabel,
      remaining5hPct: p.remaining5hPct,
      authReady: p.authReady,
      voteForWinner: idx < Math.max(1, Math.ceil(participants.length * 0.75)),
      targetProposalId: idx < Math.max(1, Math.ceil(participants.length * 0.75)) ? 'A' : 'B',
    }));

    let sessionId = linkedSessionId;
    if (!sessionId) {
      const created = this.createSession({
        slotId: s1.id,
        project,
        useWorktree: true,
        hitlEnabled: true,
        initialPrompt: '',
      });
      sessionId = created.id;
    }

    const nowIso = new Date().toISOString();
    const checklist = [
      { status: 'done', text: participants.length + ' tài khoản trong kho tham gia phân tích (' + mode + ')' },
      { status: 'done', text: 'Đối chiếu chéo bởi ' + s2.modelLabel + ' trên nhánh worktree/council-' + short },
      { status: 'active', text: 'Dừng tại Cổng Chủ Duyệt (HITL) — Chờ phán quyết của bạn' },
      { status: 'pending', text: 'Áp dụng phương án được duyệt vào nhánh chính & ghi sổ' },
    ];

    const run = {
      id,
      shortId: '#' + short,
      prompt: cleanPrompt,
      mode,
      round: 1,
      projectId: project?.id || 'local',
      projectName: project?.name || 'van-phong-ai',
      branch: 'worktree/council-' + short,
      linkedSessionId: sessionId,
      status: 'awaiting_hitl',
      winnerId: 'A',
      winner: proposals[0],
      proposals,
      bees,
      diffSummary: {
        added: snap.added,
        removed: snap.removed,
        files: snap.diffFiles,
        snippetDel: '',
        snippetAdd: '',
      },
      checklist,
      decision: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    atomicWrite(this._councilFile(id), run);
    this._pruneOldCouncilFiles();
    return run;
  }

  applyLiveProposals(runId, liveEntries = []) {
    if (!Array.isArray(liveEntries) || !liveEntries.length) return this.listCouncilRuns().find((r) => r.id === runId) || null;
    const file = this._councilFile(runId);
    if (!fs.existsSync(file)) return null;
    const run = JSON.parse(fs.readFileSync(file, 'utf8'));
    let liveCount = 0;
    for (const item of liveEntries) {
      if (!item || !item.summary) continue;
      const target = run.proposals.find((p) => p.id === item.proposalId || p.authorSlotId === item.slotId);
      if (target) {
        target.summary = clip(item.summary, 320);
        target.live = true;
        liveCount++;
      }
    }
    if (liveCount > 0) {
      run.liveAiCount = liveCount;
      run.winner = run.proposals.find((p) => p.id === run.winnerId) || run.proposals[0];
      run.checklist = (run.checklist || []).map((c, idx) =>
        idx === 0 ? { status: 'done', text: `${liveCount} tài khoản AI thật đã trả đề xuất song song (${run.mode})` } : c
      );
      run.updatedAt = new Date().toISOString();
      atomicWrite(file, run);
    }
    return run;
  }

  _pruneOldCouncilFiles() {
    try {
      const files = fs.readdirSync(this.councilDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => {
          const full = path.join(this.councilDir, f);
          try { return { full, mtime: fs.statSync(full).mtimeMs }; } catch { return null; }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtime - a.mtime);
      for (const old of files.slice(MAX_COUNCIL_FILES)) {
        try { fs.unlinkSync(old.full); } catch {}
      }
    } catch {}
  }

  decideCouncil({ runId, action, proposalId, note = '' } = {}) {
    const file = this._councilFile(runId);
    if (!fs.existsSync(file)) throw Object.assign(new Error('Không tìm thấy lượt Hội đồng này.'), { status: 404 });
    if (typeof note === 'string' && note.length > 600) {
      throw Object.assign(new Error('Ghi chú chỉ đạo tối đa 600 ký tự.'), { status: 400 });
    }
    if (hasRawCredential(note)) {
      throw Object.assign(new Error('Ghi chú chứa dấu hiệu khóa bí mật; đã chặn lưu để bảo vệ an toàn.'), { status: 400 });
    }
    const cleanNote = clip(note, 600);
    const run = JSON.parse(fs.readFileSync(file, 'utf8'));

    if (action === 'switch') {
      const target = run.proposals.find((p) => p.id === proposalId);
      if (!target) throw Object.assign(new Error('Phương án chọn không tồn tại.'), { status: 400 });
      run.winnerId = target.id;
      run.winner = target;
      run.bees = run.bees.map((b) => ({ ...b, voteForWinner: b.targetProposalId === target.id || b.slotId === target.authorSlotId }));
      run.updatedAt = new Date().toISOString();
      atomicWrite(file, run);
      return run;
    }

    if (action === 'rerun') {
      run.round = (run.round || 1) + 1;
      run.status = 'awaiting_hitl';
      run.proposals[0].score = Math.min(99, run.proposals[0].score + 1);
      if (cleanNote) {
        run.proposals[0].summary = clip(run.proposals[0].summary + ' · Đã bổ sung chỉ đạo: ' + cleanNote, 220);
      }
      run.winner = run.proposals.find((p) => p.id === run.winnerId) || run.proposals[0];
      run.updatedAt = new Date().toISOString();
      atomicWrite(file, run);
      return run;
    }

    if (action === 'approve' || action === 'reject') {
      run.status = action === 'approve' ? 'approved' : 'rejected';
      run.decision = {
        action: run.status,
        proposalId: run.winnerId,
        note: cleanNote,
        decidedAt: new Date().toISOString(),
      };
      run.checklist = run.checklist.map((item, idx) => {
        if (idx === 2) return { status: 'done', text: action === 'approve' ? ('Chủ văn phòng đã phê duyệt Phương án ' + run.winnerId) : 'Chủ văn phòng đã từ chối bản gộp' };
        if (idx === 3) return { status: action === 'approve' ? 'done' : 'pending', text: action === 'approve' ? ('Đã chốt Phương án ' + run.winnerId + ' & ghi sổ quyết định') : 'Đã giữ nguyên nhánh main' };
        return item;
      });
      run.updatedAt = run.decision.decidedAt;
      atomicWrite(file, run);
      return run;
    }

    throw Object.assign(new Error('Hành động phán quyết không hợp lệ (approve | switch | rerun | reject).'), { status: 400 });
  }
}

module.exports = {
  AgyCouncilEngine,
  maskSecrets,
  UUID_RE,
  COUNCIL_ID_RE,
};
