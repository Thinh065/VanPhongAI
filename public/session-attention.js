'use strict';
// One source for queue rows and navigation counts. Logs are evidence, not live permission control.
(() => {
  const stamp = a => Math.max(Number(a.completedAt || 0), Number(a.lastTextAt || 0));
  function items(state, runner, seen = {}, now = Date.now()) {
    const out = [], sessions = state?.sessions || (state?.agents || []).filter(a => !a.harness && a.platform !== 'human');
    const byKey = new Map(sessions.map(a => [a.key, a]));
    const asked = new Set();
    for (const ask of state?.sessionAsks || state?.asks || []) {
      if (ask.answered) continue;
      const a = byKey.get(ask.who), key = 'ask:' + (ask.id || ask.who || ask.whoLabel) + ':' + ask.since;
      if (a) asked.add(a.key);
      if (seen[key]) continue;
      out.push({ id: key, kind: 'question', title: a?.name || ask.whoLabel || 'Yêu cầu trong sổ', text: ask.text, since: ask.since, exact: ask.exact === true, session: a || null, label: ask.exact ? 'Cần trả lời' : 'Có thể đang chờ bạn' });
    }
    for (const a of sessions) {
      const at = stamp(a);
      const completed = !!a.completedAt && a.completedAt >= (a.lastUserAt || 0) && a.completedAt >= (a.lastTextAt || 0);
      if (asked.has(a.key) || a.status === 'active' || !at || now - at > 24 * 3600000) continue;
      if (!completed && !(a.lastUserAt > 0 && a.lastTextAt > a.lastUserAt)) continue;
      const id = 'reply:' + a.sessionId + ':' + at;
      if (!seen[id]) out.push({ id, kind: 'reply', title: a.name, text: a.lastText || 'Mở phiên để xem kết quả và giao bước tiếp.', since: at, exact: completed, session: a, label: completed ? 'Đã kết thúc lượt' : 'Có phản hồi mới' });
    }
    for (const a of state?.agents || []) if (a.harness && !a.archived && a.flag === 'blocked') out.push({ id: 'harness:' + a.key, kind: 'harness', title: a.name, text: a.lastText, since: a.lastActive, exact: true, href: '/harness.html', label: 'Harness cần xem' });
    for (const t of runner?.tasks || []) if (t.proposal?.review?.decision === 'pending') out.push({ id: 'proposal:' + t.id, kind: 'proposal', title: 'Đề xuất sửa mã', text: (t.proposal.files || []).map(f => f.path || f.file || f.name).filter(Boolean).join(', '), since: Date.parse(t.createdAt) || now, exact: true, href: '/agent.html#cho-duyet', label: 'Đề xuất chờ duyệt' });
    return out.sort((a, b) => (a.kind === 'reply') - (b.kind === 'reply') || (a.since || now) - (b.since || now));
  }
  function readSeen(projectId, storage) { try { const v = JSON.parse(storage.getItem('vp-attention:' + projectId) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
  // Phiên của mọi dự án trên máy (/attention/state), cộng thợ harness và đề xuất của dự án đang chọn nếu có.
  async function gather(getJson) {
    const machine = await getJson('/attention/state');
    const [project, runner] = await Promise.all([getJson('/state').catch(() => null), getJson('/runner/status').catch(() => null)]);
    return { state: { now: machine.now, sessions: machine.sessions || [], sessionAsks: machine.sessionAsks || [], accounts: machine.accounts || [], agents: (project?.agents || []).filter(a => a.harness) }, runner };
  }
  const SEEN_SCOPE = 'all';
  const api = { items, readSeen, gather, SEEN_SCOPE };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.VPAttention = api;
})();
