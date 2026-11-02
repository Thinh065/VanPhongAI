'use strict';
// One source for queue rows and navigation counts. Logs are evidence, not live permission control.
(() => {
  const stamp = a => Math.max(Number(a.completedAt || 0), Number(a.lastTextAt || 0));
  // Phiên trả lời hoặc kết thúc lượt quá 6 giờ mà bạn chưa quay lại thì không còn nằm trong hàng chờ (vẫn ở nhóm Rảnh của thanh phiên).
  const REPLY_MS = 6 * 3600000;
  function currentSignal(a, now) {
    const s = a.signal;
    if (!s || !Number.isFinite(s.t) || s.t > now + 5000 || s.t < Math.max(a.lastUserAt || 0, stamp(a))) return null;
    if (!['permission', 'input', 'completed', 'working'].includes(s.event)) return null;
    return s;
  }
  function items(state, runner, seen = {}, now = Date.now()) {
    const out = [], sessions = state?.sessions || (state?.agents || []).filter(a => !a.harness && a.platform !== 'human');
    const byKey = new Map(sessions.map(a => [a.key, a]));
    const asked = new Set(), signaled = new Map();
    for (const a of sessions) {
      const s = currentSignal(a, now); if (!s) continue;
      signaled.set(a.key, s.t);
      if (s.event === 'working' || (s.event === 'completed' && (a.auto || now - s.t > REPLY_MS))) continue;
      const kind = s.event === 'completed' ? 'reply' : s.event, id = 'signal:' + a.platform + ':' + a.sessionId + ':' + s.event + ':' + s.t;
      if (seen[id] && kind === 'reply') continue;
      const label = { permission: 'Cần duyệt quyền', input: 'Đang chờ bạn', reply: 'Đã kết thúc lượt' }[kind];
      out.push({ id, kind, title: a.name, text: s.message, since: s.t, exact: true, session: a, label });
    }
    for (const ask of state?.sessionAsks || state?.asks || []) {
      if (ask.answered) continue;
      const a = byKey.get(ask.who), key = 'ask:' + (ask.id || ask.who || ask.whoLabel) + ':' + ask.since;
      if (a && signaled.has(a.key) && ask.since <= signaled.get(a.key)) continue;
      if (a) asked.add(a.key);
      if (seen[key] || (!ask.exact && now - ask.since > REPLY_MS)) continue; // câu đoán là đang hỏi: cũng hết hạn sau 6 giờ
      out.push({ id: key, kind: 'question', title: a?.name || ask.whoLabel || 'Yêu cầu trong sổ', text: ask.text, since: ask.since, exact: ask.exact === true, session: a || null, label: ask.exact ? 'Cần trả lời' : 'Có thể đang chờ bạn' });
    }
    for (const a of sessions) {
      const at = stamp(a);
      const completed = !!a.completedAt && a.completedAt >= (a.lastUserAt || 0) && a.completedAt >= (a.lastTextAt || 0);
      if (a.auto || signaled.has(a.key) || asked.has(a.key) || a.status === 'active' || !at || now - at > REPLY_MS) continue;
      if (!completed && !(a.lastUserAt > 0 && a.lastTextAt > a.lastUserAt)) continue;
      const id = 'reply:' + a.sessionId + ':' + at;
      if (!seen[id]) out.push({ id, kind: 'reply', title: a.name, text: a.lastText || 'Mở phiên để xem kết quả và giao bước tiếp.', since: at, exact: completed, session: a, label: completed ? 'Đã kết thúc lượt' : 'Có phản hồi mới' });
    }
    for (const a of state?.agents || []) if (a.harness && !a.archived && a.flag === 'blocked') out.push({ id: 'harness:' + a.key, kind: 'harness', title: a.name, text: a.lastText, since: a.lastActive, exact: true, href: '/harness.html', label: 'Harness cần xem' });
    for (const t of runner?.tasks || []) if (t.proposal?.review?.decision === 'pending') out.push({ id: 'proposal:' + t.id, kind: 'proposal', title: 'Đề xuất sửa mã', text: (t.proposal.files || []).map(f => f.path || f.file || f.name).filter(Boolean).join(', '), since: Date.parse(t.createdAt) || now, exact: true, href: '/agent.html#cho-duyet', label: 'Đề xuất chờ duyệt' });
    const priority = i => i.kind === 'permission' ? 0 : i.kind === 'input' ? 1 : i.kind === 'reply' ? 3 : 2;
    return out.sort((a, b) => priority(a) - priority(b) || (a.since || now) - (b.since || now));
  }
  function readSeen(projectId, storage) { try { const v = JSON.parse(storage.getItem('vp-attention:' + projectId) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
  // Phiên của mọi dự án trên máy (/attention/state), cộng thợ harness và đề xuất của dự án đang chọn nếu có.
  async function gather(getJson) {
    const machine = await getJson('/attention/state');
    const [project, runner] = await Promise.all([getJson('/state').catch(() => null), getJson('/runner/status').catch(() => null)]);
    return { state: { now: machine.now, sessions: machine.sessions || [], sessionAsks: machine.sessionAsks || [], accounts: machine.accounts || [], agents: (project?.agents || []).filter(a => a.harness) }, runner };
  }
  const SEEN_SCOPE = 'all';
  // "Đã xem tất cả": ghi mọi câu hỏi và phản hồi đang hiện vào danh sách đã xem (giữ 1000 mục mới nhất). Thợ harness, đề xuất không bị ẩn.
  function markAllSeen(list, storage, now = Date.now()) {
    const seen = readSeen(SEEN_SCOPE, storage); let n = 0;
    for (const i of list) if (i.kind === 'reply' || i.kind === 'question') { seen[i.id] = now; n++; }
    const keep = Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 1000);
    storage.setItem('vp-attention:' + SEEN_SCOPE, JSON.stringify(Object.fromEntries(keep)));
    return n;
  }
  const api = { items, readSeen, gather, markAllSeen, SEEN_SCOPE, REPLY_MS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.VPAttention = api;
})();
