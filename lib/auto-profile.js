'use strict';
// Hồ sơ ảo "Tự chọn": chọn tài khoản Codex còn nhiều hạn mức nhất. Hàm thuần, không đọc đĩa, không gọi mạng.
// Tín hiệu do bên gọi gom (xem AgentRunner.autoSignals):
//   cliAvailable: Codex CLI có trên máy; hasAuth[id]: có file đăng nhập (chỉ biết tồn tại, không đọc nội dung);
//   quota[id]: { primaryPct, primaryResetsAt, secondaryPct, secondaryResetsAt, primaryWindowMin, secondaryWindowMin } hoặc null;
//   tokens[id]: token văn phòng đã dùng 24 giờ qua; router[id]: { ok } (chỉ cần khi mọi tài khoản Codex bị loại).
const LIMIT_PCT = 90, LOW_PCT = 50;
const pad = n => String(n).padStart(2, '0');
const at = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' ' + pad(d.getDate()) + '/' + pad(d.getMonth() + 1); };
const toMs = v => { const t = typeof v === 'number' ? v : Date.parse(v || ''); return Number.isFinite(t) ? t : null; };
const winName = (min, fallback) => !(min > 0) ? fallback : min >= 1440 ? Math.round(min / 1440) + ' ngày' : Math.round(min / 60) + ' giờ';
// Tên ngắn để đọc trong lý do: bỏ phần model và mức suy luận khỏi nhãn.
function shortName(profile) {
  let text = String(profile.label || profile.id);
  for (const part of [profile.model, profile.effort]) if (part) text = text.split(' · ' + part).join('');
  return text.trim() || profile.id;
}
// Phần trăm đã dùng còn hiệu lực: cửa sổ đã qua giờ đặt lại coi là 0; lấy cửa sổ cao nhất. Không có số liệu ⇒ null.
function usedPct(quota, now) {
  if (!quota || typeof quota !== 'object') return null;
  let best = null;
  for (const [key, fallback] of [['primary', '5 giờ'], ['secondary', '7 ngày']]) {
    const raw = quota[key + 'Pct'];
    if (raw === null || raw === undefined || !Number.isFinite(+raw)) continue;
    const resets = toMs(quota[key + 'ResetsAt']), reset = resets !== null && resets <= now;
    const entry = { pct: reset ? 0 : Math.max(0, +raw), resetsAt: reset ? null : resets, window: winName(quota[key + 'WindowMin'], fallback), reset };
    if (!best || entry.pct > best.pct) best = entry;
  }
  return best;
}
const describe = used => Math.round(used.pct) + '% hạn mức ' + used.window + (used.resetsAt && used.pct > 0 ? ' (đặt lại ' + at(used.resetsAt) + ')' : used.reset ? ' (kỳ trước đã đặt lại)' : '');
function chooseProfile(profiles, signals = {}, now = Date.now()) {
  const t = toMs(now) ?? Date.now(), list = Array.isArray(profiles) ? profiles : [];
  const sig = { hasAuth: {}, quota: {}, tokens: {}, router: {}, ...signals };
  const codex = list.filter(p => p && p.provider === 'codex-cli');
  const info = codex.map((profile, order) => ({ profile, order, used: usedPct(sig.quota[profile.id], t), tokens: Number(sig.tokens[profile.id]) || 0, usable: sig.cliAvailable !== false && !!sig.hasAuth[profile.id] }));
  const usable = info.filter(x => x.usable), kept = usable.filter(x => !x.used || x.used.pct < LIMIT_PCT), dropped = usable.filter(x => x.used && x.used.pct >= LIMIT_PCT);
  const group = x => !x.used ? 1 : x.used.pct < LOW_PCT ? 0 : 2;
  const rank = (a, b) => group(a) - group(b) || (a.used && b.used ? Math.round(a.used.pct) - Math.round(b.used.pct) : 0) || a.tokens - b.tokens || a.order - b.order;
  const others = (chosen, items) => items.filter(x => x !== chosen);
  if (kept.length) {
    const sorted = [...kept].sort(rank), chosen = sorted[0], next = sorted[1], rest = others(chosen, info);
    const parts = [];
    if (dropped.length) parts.push((usable.length === 2 && dropped.length === 1 ? 'tài khoản kia' : dropped.map(x => shortName(x.profile)).join(', ')) + ' đã dùng ' + dropped.map(x => describe(x.used)).join('; '));
    parts.push(chosen.used ? 'tài khoản này đã dùng ' + describe(chosen.used) : 'tài khoản này chưa có số liệu hạn mức');
    if (next && group(next) === group(chosen) && (!chosen.used || Math.round(next.used.pct) === Math.round(chosen.used.pct))) parts.push(chosen.tokens < next.tokens ? 'hạn mức ngang nhau, tài khoản này dùng ít token hơn trong 24 giờ qua' : 'hạn mức ngang nhau, chọn theo thứ tự khai báo');
    else if (!next && !dropped.length && rest.length) parts.push('các hồ sơ Codex khác chưa đăng nhập hoặc không dùng được');
    return { profileId: chosen.profile.id, reason: 'Chọn ' + shortName(chosen.profile) + ': ' + parts.join('; ') };
  }
  const router = list.find(p => p && p.provider === 'http-router' && sig.router[p.id] && sig.router[p.id].ok);
  const why = dropped.length ? 'mọi tài khoản Codex đều gần hết hạn mức' : 'chưa có tài khoản Codex dùng được (thiếu đăng nhập hoặc Codex CLI)';
  if (router) return { profileId: router.id, reason: 'Chọn ' + shortName(router) + ': ' + why + ', router đang trả lời' };
  const hasRouter = list.some(p => p && p.provider === 'http-router');
  if (dropped.length) { const low = [...dropped].sort(rank)[0]; return { profileId: low.profile.id, reason: 'Chọn ' + shortName(low.profile) + ': mọi tài khoản đều gần hết hạn mức; đây là tài khoản thấp nhất (' + describe(low.used) + ')', needsRouter: hasRouter || undefined }; }
  const first = codex[0] || list[0];
  return { profileId: first ? first.id : null, reason: 'Chưa thấy tài khoản Codex đã đăng nhập; dùng hồ sơ mặc định ' + (first ? shortName(first) : ''), needsRouter: hasRouter || undefined };
}
module.exports = { chooseProfile, usedPct, shortName, LIMIT_PCT, LOW_PCT };
