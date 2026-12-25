// ==========================================================================
// BẢNG CHỈ HUY: mọi phiên AI trên máy gom về một màn hình.
// Chỉ đọc số liệu thật: /attention/state, /council/state, /docs, /plugins/list, /schedules/list, /browser/ports, /workspace/status.
// ==========================================================================
(() => {
  'use strict';
  const GIO = 3600000, HAN = 6 * GIO;
  const NEN_TANG = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', gemini: 'Antigravity' };
  const nenTang = (p) => NEN_TANG[p] || p || 'Phiên';
  const xongLuc = (a) => Math.max(Number(a.completedAt || 0), Number(a.lastTextAt || 0));
  function lau(ms) {
    const g = Math.max(0, Math.round(ms / 1000)); if (g < 60) return g + ' giây';
    const p = Math.floor(g / 60); if (p < 60) return p + ' phút';
    const h = Math.floor(p / 60); return h < 24 ? h + ' giờ' + (p % 60 ? ' ' + (p % 60) + ' phút' : '') : Math.floor(h / 24) + ' ngày';
  }
  const luc = (t) => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const lienKet = (a) => '/phien.html#' + encodeURIComponent(a.platform + ':' + a.sessionId);
  const tenDuAn = (a) => nenTang(a.platform) + (a.project ? ' · ' + a.project : '');
  const soLe = (n) => (Number.isFinite(n) ? n.toLocaleString('vi-VN') : '…');

  // Gom số liệu thô thành từng bảng. Hàm thuần, bài kiểm tools/verify-chi-huy.cjs gọi thẳng.
  function gop(d, seen, attention) {
    const now = d.now || Date.now(), phien = d.state?.sessions || [];
    const theoLuc = (a, b) => (a.lastUserAt || 0) - (b.lastUserAt || 0);
    const chay = phien.filter((a) => a.status === 'active' && !a.auto).sort(theoLuc);
    const can = (attention ? attention.items(d.state || {}, d.runner, seen || {}, now) : []).filter((i) => i.kind !== 'reply')
      .map((i) => ({ id: i.id, ten: i.title, phu: i.text || i.label, luc: i.since, href: i.href || (i.session ? lienKet(i.session) : '/phien.html'), phien: i.session || null }));
    for (const r of d.council?.runs || []) if (r.status === 'awaiting_hitl') can.push({ id: 'hd:' + r.id, ten: 'Hội đồng chờ duyệt', phu: r.prompt || '', luc: Date.parse(r.updatedAt || '') || now, href: '/hoi-dong.html' });
    for (const c of d.docs?.canAnh || []) if (c.mo) can.push({ id: 'so:' + c.ma, ten: c.viec, phu: [c.ai, c.luaChon].filter(Boolean).join(' · '), luc: 0, href: null });
    const dangCho = new Set((attention ? attention.items(d.state || {}, d.runner, {}, now) : []).filter((i) => i.kind !== 'reply' && i.session).map((i) => i.session.key));
    const nghi = phien.filter((a) => a.status !== 'active' && !a.auto && !dangCho.has(a.key));
    const dut = nghi.filter((a) => a.lastUserAt > xongLuc(a) && now - a.lastUserAt < HAN).sort((a, b) => b.lastUserAt - a.lastUserAt);
    const xong = nghi.filter((a) => xongLuc(a) >= (a.lastUserAt || 0) && xongLuc(a) && now - xongLuc(a) < HAN).sort((a, b) => xongLuc(b) - xongLuc(a));
    const ngam = [];
    for (const a of phien) {
      if (a.status === 'active' && a.auto) ngam.push({ ten: a.name, phu: nenTang(a.platform) + ' · phiên tự động', luc: a.lastUserAt || a.lastActive, href: lienKet(a) });
      if (a.sub > 0) for (const s of (a.subs || []).slice(0, a.sub)) ngam.push({ ten: s.description || s.desc || s.name || 'Thợ phụ', phu: 'Thợ phụ của ' + a.name, luc: s.at, href: lienKet(a) });
    }
    for (const r of d.council?.runs || []) if (['dispatching', 'running', 'debating'].includes(r.status)) ngam.push({ ten: r.prompt || 'Lượt Hội đồng', phu: 'Hội đồng đang bàn', luc: Date.parse(r.updatedAt || '') || now, href: '/hoi-dong.html' });
    const muc = (d.docs?.goi || []).flatMap((g) => (g.items || []).map((v) => ({ ...v, goi: g.ten2 || g.ten })));
    const cho = (d.docs?.canAnh || []).filter((c) => c.mo).length, dat = muc.filter((v) => v.dat).length;
    const kn = d.plugins?.plugins, tho = d.council?.vault?.slots;
    return {
      now, chay, dut, can, xong, ngam,
      viec: { co: !!d.docs, tong: muc.length + cho, dat, cho, con: muc.length - dat, muc },
      he: { tho: tho ? tho.length : NaN, kyNang: kn ? kn.filter((x) => x.enabled !== false).length : NaN, luat: d.docs?.noiQuy ? d.docs.noiQuy.sections.filter((s) => s.title).length : NaN, cong: d.ports?.ports ? d.ports.ports.length : NaN },
      tinhTrang: can.length || dut.length ? 'cho' : chay.length || ngam.length ? 'chay' : 'ranh', muc: Math.min(1, 0.35 + (chay.length + ngam.length * 0.4) * 0.09),
    };
  }
  // Xếp phiên vào chỗ: phiên cần bạn trước, rồi phiên dừng giữa chừng, đang chạy, vừa xong. Phiên đang hiện thì giữ nguyên thứ tự để mắt không phải tìm lại.
  function xepGhe(cu, o, n) {
    const ds = [], co = new Set(), them = (a, kieu, luc) => { if (a && !co.has(a.key)) { co.add(a.key); ds.push({ khoa: a.key, kieu, luc, nen: a.platform, phu: a.sub || 0, phien: a }); } };
    for (const c of o.can) them(c.phien, 'cho', c.luc); for (const a of o.dut) them(a, 'dut', a.lastUserAt); for (const a of o.chay) them(a, 'chay', a.lastUserAt || a.lastActive);
    const du = ds.slice(n); for (const a of o.xong) if (ds.length < n && o.now - xongLuc(a) < 2 * GIO) them(a, 'xong', xongLuc(a));
    const chon = ds.slice(0, n), ghe = new Array(n).fill(null), cho = []; for (const m of chon) { const i = (cu || []).findIndex((g) => g && g.khoa === m.khoa); if (i >= 0 && i < n && !ghe[i]) ghe[i] = m; else cho.push(m); }
    const giua = (n - 1) / 2, trong0 = ghe.map((g, i) => (g ? -1 : i)).filter((i) => i >= 0); if (cho.length === chon.length) trong0.splice(0, Math.floor((n - cho.length) / 2)); else trong0.sort((a, b) => Math.abs(a - giua) - Math.abs(b - giua)); for (const m of cho) ghe[trong0.shift()] = m;
    return { ghe, du };
  }
  if (typeof module === 'object' && module.exports) { module.exports = { gop, lau, xepGhe }; return; }

  const $ = (id) => document.getElementById(id), than = document.body, it = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function mk(the, lop, chu) { const n = document.createElement(the); if (lop) n.className = lop; if (chu !== undefined) n.textContent = String(chu); return n; }
  const nut = (lop, chu) => { const b = mk('button', lop, chu); b.type = 'button'; return b; };
  function svg(the, tt, ...con) { const n = document.createElementNS(document.querySelector('svg').namespaceURI, the); for (const k in tt) n.setAttribute(k, tt[k]); n.append(...con); return n; }
  const docJson = async (u, cho = 25000) => { const r = await fetch(u, { signal: AbortSignal.timeout(cho) }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
  let o = null, d = {}, nh = null, viTri = null, ghe = [], cheDo = null, mo = null, moTo = false, soCan = -1, coAm = false, phienGl = ''; try { coAm = localStorage.getItem('vp-am-bao') === '1'; } catch {}
  const hep = () => !nh || innerWidth < 900 || innerHeight < 620;
  const VANH = [['tat', 'Tất cả'], ['ngam', 'Chạy ngầm'], ['chay', 'Đang chạy'], ['can', 'Cần bạn'], ['xong', 'Vừa xong'], ['viec', 'Bảng việc'], ['so', 'Hệ thống']], TREN_SAO = { can: ['cho', 'dut'], chay: ['chay'], xong: ['xong'] }; // nhóm nào ứng với loại sao nào

  // ---------- chỗ đứng trên ngân hà: [nhánh, bán kính]; chỗ ở giữa danh sách được dùng trước ----------
  const CHO = [[2, .50], [1, .74], [0, .49], [1, .40], [2, .90], [2, .30], [0, .73], [1, .57], [2, .68], [1, .90], [0, .26], [0, .93], [0, .61], [1, .25]];
  const phuDe = (g) => { const t = lau(o.now - (g.luc || o.now)); return g.kieu === 'cho' ? 'Chờ bạn ' + t : g.kieu === 'dut' ? 'Dừng giữa chừng' : g.kieu === 'xong' ? 'Xong lúc ' + luc(g.luc) : nenTang(g.nen) + ' · ' + t + (g.phu ? ' · ' + g.phu + ' thợ phụ' : ''); };
  function veSao(g) {
    const a = nut('sao ' + g.kieu); a.dataset.k = 'sao' + g.khoa; a.dataset.khoa = g.khoa; const R = 17, C = 2 * Math.PI * R, phan = g.kieu === 'cho' ? 1 : Math.max(.03, Math.min(1, (o.now - (g.luc || o.now)) / GIO)), v = svg('svg', { viewBox: '-23 -23 46 46', 'aria-hidden': 'true' }, svg('circle', { r: 23, class: 'vung' }));
    if (g.kieu !== 'xong') v.append(svg('circle', { r: R, class: 'nen' }), svg('circle', { r: R, class: 'cung', transform: 'rotate(-90)', 'stroke-dasharray': (C * phan).toFixed(1) + ' ' + C.toFixed(1) }));
    if (g.kieu === 'chay') for (let i = 0; i < Math.min(6, g.phu); i++) { const q = -.9 + i * .62; v.append(svg('circle', { r: 3.4, cx: (Math.cos(q) * R).toFixed(1), cy: (Math.sin(q) * R).toFixed(1), class: 'con' })); }
    const c = mk('span', 'chu'); c.append(mk('b', '', g.ten || g.phien.name), mk('small', '', phuDe(g))); a.append(v, c); a.setAttribute('aria-expanded', 'false'); return a;
  }
  // Đặt tên cạnh sao: thử tám phía, chọn phía ít đè lên tên khác, sao khác, lõi sáng và cột chữ nhất.
  const PHIA = [['p', 27, -.5], ['t', -27, -.5], ['p', 21, .10], ['t', -21, .10], ['p', 21, -1.10], ['t', -21, -1.10], ['d', 0, 0], ['n', 0, -1]];
  function datTen() {
    const goi = $('goi'), S = [...$('dan').children]; goi.hidden = hep() || !mo || moTo; if (hep() || !S.length) return; const W = innerWidth, K = khungNganHa(), day = $('vanh').getBoundingClientRect().top + 8, cam = [[0, 0, W, 60, 40], [0, day, W, day + 400, 40], [K.cx - K.R * .15, K.cy - K.R * .09, K.cx + K.R * .15, K.cy + K.R * .09, 6]], ds = S.map((n) => { const c = n.lastElementChild; return { n, c, p: nh.chieu(viTri(n.vtri)), w: c.offsetWidth, h: c.offsetHeight }; });
    const de = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])), dat = [];
    const chon = goi.hidden ? null : ds.find((s) => s.n.dataset.khoa === mo); if (chon) { const w = goi.offsetWidth, h = goi.offsetHeight; let tot = null; for (const x of [chon.p.x + 34, chon.p.x - 34 - w]) for (const f of [.18, .5, .82]) { const y = Math.max(66, Math.min(day - h - 10, chon.p.y - h * f)), r = [x, y, x + w, y + h]; let gia = r[0] < 14 || r[2] > W - 14 ? 1e6 : f === .5 ? 0 : 900; for (const q of ds) if (q !== chon) gia += de(r, [q.p.x - 24, q.p.y - 24, q.p.x + 24, q.p.y + 24]) * 9; if (!tot || gia < tot.gia) tot = { gia, r }; } goi.style.left = tot.r[0] + 'px'; goi.style.top = tot.r[1] + 'px'; dat.push(tot.r); }
    const uu = { cho: 0, dut: 1, chay: 2, xong: 3 }; for (const s of ds.filter((q) => q !== chon).sort((a, b) => a.n.classList.contains('khuat') - b.n.classList.contains('khuat') || uu[a.n.dataset.kieu] - uu[b.n.dataset.kieu])) {
      let tot = null; PHIA.forEach(([b, dx, dy], i) => { const x = b === 'p' ? s.p.x + dx : b === 't' ? s.p.x + dx - s.w : s.p.x - s.w / 2, y = b === 'd' ? s.p.y + 23 : b === 'n' ? s.p.y - 23 - s.h : s.p.y + dy * s.h, r = [x, y, x + s.w, y + s.h]; let gia = i * 26 + (r[0] < 12 || r[2] > W - 14 || r[3] > day ? 1e5 : 0); for (const c of cam) gia += de(r, c) * c[4]; for (const c of dat) gia += de(r, c) * 12; for (const q of ds) if (q !== s) gia += de(r, [q.p.x - 20, q.p.y - 20, q.p.x + 20, q.p.y + 20]) * 8; if (!tot || gia < tot.gia) tot = { gia, r, b }; });
      s.n.dataset.b = tot.b; s.c.style.left = (tot.r[0] - s.p.x).toFixed(1) + 'px'; s.c.style.top = (tot.r[1] - s.p.y).toFixed(1) + 'px'; s.n.classList.toggle('an', tot.gia > 9000); if (tot.gia <= 9000 && !s.n.classList.contains('khuat')) dat.push(tot.r);
    }
  }
  const theoSao = () => { for (const n of $('dan').children) { const p = nh.chieu(viTri(n.vtri)); n.style.transform = 'translate(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px)'; } };
  function khungNganHa() { const C = $('canh'), W = C.clientWidth, H = C.clientHeight; return hep() ? { W, H, cx: W * .52, cy: H * .52, R: Math.min(W * .50, H * .92) } : { W, H, cx: W * .505, cy: H * .455, R: Math.min(W * .455, H * .79) }; }
  function xepTroi() { than.classList.toggle('hep', hep()); if (!nh) return; nh.do(khungNganHa()); theoSao(); datTen(); xoay(); }
  import('/ngan-ha.js').then((m) => { viTri = m.viTri; nh = m.moNganHa($('troi'), { dungYen: it, khiVe: theoSao }); than.classList.add('co3d'); xepTroi(); phienGl = ''; hien(); nh.chay(); }).catch((e) => { console.warn('Không mở được ngân hà, dùng bản danh sách:', e?.message || e); nh = null; than.classList.add('khong3d', 'hep'); hien(); xoay(); });

  // ---------- chữ và danh sách ----------
  const chu = {}; // chữ đang hiện của từng phần: chỉ vẽ lại khi đổi, để không mất chỗ đang chọn
  function thay(id, khoa, dung) {
    const k = JSON.stringify(khoa); if (chu[id] === k) return false; chu[id] = k; const n = $(id), f = n.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    n.replaceChildren(...dung()); if (f) for (const c of n.querySelectorAll('[data-k]')) if (c.dataset.k === f) { c.focus({ preventScroll: true }); break; } return true;
  }
  const trong = (t) => mk('p', 'ch-trong', t);
  function dong({ href, k, ten, phu, phai, cam }) { const a = mk(href ? 'a' : 'div', 'ch-dong' + (cam ? ' cam' : '')); if (href) a.href = href; a.dataset.k = k || href || ten; const g = mk('span'); g.append(mk('b', '', ten)); if (phu) g.append(mk('small', '', phu)); a.append(g); if (phai) a.append(mk('span', '', phai)); return a; }
  const ds = (muc) => { const u = mk('ul'); for (const m of muc) { const l = mk('li'); l.append(dong(m)); u.append(l); } return u; };
  const mChay = () => o.chay.map((a) => ({ href: lienKet(a), ten: a.name, phu: tenDuAn(a) + (a.sub ? ' · ' + a.sub + ' thợ phụ' : ''), phai: lau(o.now - (a.lastUserAt || a.lastActive || o.now)) }));
  const mCan = () => o.can.map((c) => ({ href: c.href, k: c.id, ten: c.ten, phu: c.phu, phai: c.luc ? luc(c.luc) : '', cam: true }));
  const mXong = () => o.xong.map((a) => ({ href: lienKet(a), ten: a.name, phu: tenDuAn(a), phai: luc(xongLuc(a)) }));
  const mNgam = () => o.ngam.map((n, i) => ({ href: n.href, k: 'n' + i + n.ten, ten: n.ten, phu: n.phu, phai: n.luc ? lau(o.now - n.luc) : '' }));
  const mDut = () => o.dut.map((a) => ({ href: lienKet(a), ten: a.name, phu: tenDuAn(a) + ' · bạn nhắn lúc ' + luc(a.lastUserAt) }));

  // Nội dung của từng nhóm, dùng chung cho tấm danh sách trên máy tính và phần dưới ngân hà trên điện thoại.
  function noiDung(m) {
    const nhom = (ten, muc, rong0) => { const n = mk('div', 'ch-nhom'); if (ten) n.append(mk('h3', '', ten)); n.append(muc.length ? ds(muc) : trong(rong0)); return n; }, L = d.docs;
    if (m === 'can') return [nhom('Chờ bạn trả lời', mCan(), 'Không có việc nào chờ bạn.'), ...(o.dut.length ? [nhom('Dừng giữa chừng', mDut())] : [])];
    if (m === 'chay') return [nhom('', mChay(), 'Không có phiên nào đang chạy.')];
    if (m === 'xong') return [nhom('', mXong(), '6 giờ qua chưa có phiên nào xong lượt.')];
    if (m === 'ngam') return [nhom('', mNgam(), 'Không có việc chạy ngầm.')];
    if (m === 'tat') return [nhom('Cần bạn', [...mCan(), ...mDut()], 'Không có việc nào chờ bạn.'), nhom('Đang chạy', mChay(), 'Không có phiên nào đang chạy.'), nhom('Vừa xong', mXong(), '6 giờ qua chưa có phiên nào xong lượt.')];
    if (m === 'viec') return [...((L?.canAnh || []).some((c) => c.mo) ? [nhom('Chờ quyết', L.canAnh.filter((c) => c.mo).map((c) => ({ ten: c.viec, phu: [c.ai, c.luaChon].filter(Boolean).join(' · ') })), '')] : []), nhom('Đang làm', o.viec.muc.filter((v) => !v.dat).map((v) => ({ ten: v.yeuCau || v.id, phu: v.goi, phai: v.lanSua ? 'sửa ' + v.lanSua + ' lần' : '' })), 'Không còn mục nào đang làm.'), nhom('Đã đạt', o.viec.muc.filter((v) => v.dat).map((v) => ({ ten: v.yeuCau || v.id, phu: v.goi })), 'Chưa có mục nào đạt.')];
    return [nhom('Thợ AI', (d.council?.vault?.slots || []).map((s) => ({ ten: s.name || s.id, phu: [s.roleLabel, s.modelLabel || s.modelId].filter(Boolean).join(' · '), phai: s.enabled === false ? 'Tắt' : s.authReady === false ? 'Chưa đăng nhập' : 'Sẵn sàng' })), 'Kho chưa có tài khoản nào.'), nhom('Lịch tự động', (d.lich?.schedules || []).map((s) => ({ ten: s.name || s.id, phu: s.enabled && s.nextRunAt ? 'Lượt tới ' + luc(Date.parse(s.nextRunAt)) : 'Đang tắt' })), 'Chưa đặt lịch nào.'), nhom('Cổng đang mở', (d.ports?.ports || []).map((p) => ({ ten: 'Cổng ' + p.port, phu: p.label })), 'Không có cổng nào đang mở.'), nhom('Luật gác', (L?.noiQuy?.sections || []).filter((s) => s.title).map((s) => ({ ten: s.title })), 'Chưa có nội quy.'), nhom('Kỹ năng', (d.plugins?.plugins || []).filter((p) => p.enabled !== false).map((p) => ({ ten: p.name || p.id, phu: p.description || '' })), 'Chưa nhận diện được kỹ năng nào.')];
  }

  // Các ngôi sao đang hiện: phiên theo chỗ ngồi, cộng việc chờ không thuộc phiên nào (Hội đồng, sổ việc) nằm ở lõi.
  function dsSao() {
    const ra = ghe.map((g, i) => g && { ...g, vt: CHO[i], ten: g.phien.name, phu2: tenDuAn(g.phien), href: lienKet(g.phien) }).filter(Boolean), le = o.can.filter((c) => !c.phien);
    for (const g of ra) { const c = g.kieu === 'cho' && o.can.find((x) => x.phien?.key === g.khoa); g.loi = c ? c.phu : g.kieu === 'dut' ? 'Phiên dừng khi chưa trả lời bạn, lúc ' + luc(g.luc) + '.' : g.kieu === 'xong' ? 'Đã trả lời xong lượt gần nhất lúc ' + luc(g.luc) + '.' : ''; }
    if (le.length) { const c = le[0]; ra.push({ khoa: c.id, kieu: 'cho', luc: c.luc || o.now, nen: '', phu: 0, phien: null, vt: [0, 0], ten: c.ten, loi: [c.phu, ...(le.length > 1 ? ['Còn ' + (le.length - 1) + ' việc khác trong danh sách.'] : [])].join(' '), phu2: '', href: c.href }); } return ra;
  }
  // Ô chi tiết mở ngay cạnh ngôi sao đang chọn.
  function veGoi(S) {
    const g = S.find((x) => x.khoa === mo); if (!g) { mo = null; thay('goi', null, () => []); return; } const nhomSao = S.filter((x) => (TREN_SAO[cheDo] || [g.kieu]).includes(x.kieu)), sau = nhomSao.length > 1 ? nhomSao[(nhomSao.findIndex((x) => x.khoa === mo) + 1) % nhomSao.length].khoa : null, tho = g.kieu === 'chay' ? (g.phien.subs || []).slice(0, g.phu) : [];
    thay('goi', [g.khoa, g.kieu, g.ten, g.loi, g.phu2, phuDe(g), tho.map((s) => s.id), sau], () => {
      const ra = [mk('h2', '', g.ten), mk('p', 'phu', [phuDe(g).replace(/^[^·]*· (?=\d)/, 'Chạy '), g.phu2].filter(Boolean).join(' · '))]; if (g.loi) ra.push(mk('p', 'loi', g.loi)); if (tho.length) { const u = mk('ul'); for (const s of tho) u.append(mk('li', '', (s.description || s.desc || s.name || 'Thợ phụ') + (s.at ? ', ' + lau(o.now - s.at) : ''))); ra.push(u); }
      const h = mk('div', 'hang'); if (g.href) { const a = mk('a', 'btn-primary', g.kieu === 'cho' ? 'Trả lời' : 'Mở phiên'); a.href = g.href; a.dataset.k = 'mo'; h.append(a); } if (sau) { const b = nut('chu-nut', 'Xem tiếp'); b.dataset.sao = sau; b.dataset.k = 'tiep'; h.append(b); } const x = nut('chu-nut', 'Đóng'); x.dataset.sao = ''; x.dataset.k = 'dong'; h.append(x); ra.push(h); return ra; });
    $('goi').className = 'ch-goi rb-spotlight ' + g.kieu;
  }

  // ---------- vành cung ở đáy: mục đang chọn luôn xoay về giữa ----------
  const dia = $('dia'), mucVanh = VANH.map(([m, ten], i) => { const b = nut('ch-muc'); b.setAttribute('role', 'tab'); b.dataset.che = m; b.append(mk('strong'), mk('span', '', ten)); return b; }), vach = svg('svg', { class: 'ch-vach', 'aria-hidden': 'true' }); dia.append(vach, ...mucVanh);
  let gocCu = '', q = 0; const N = VANH.length;
  function xoay() { // cung càng rộng màn hình thì càng thoải; khoảng cách giữa hai mục tính bằng độ dài trên cung
    const W = innerWidth, R = Math.max(1050, W * 2.5), cach = Math.max(116, Math.min(176, W / 8.2)), goc = cach / R * 180 / Math.PI, k = [R, goc].join(); const s = $('vanh').style; s.setProperty('--r', R + 'px'); s.setProperty('--goc', goc + 'deg'); q += ((Math.max(0, VANH.findIndex(([m]) => m === cheDo)) - q) % N + N + 3) % N - 3; s.setProperty('--q', String(-q)); mucVanh.forEach((b, i) => { const vt = String(i + N * Math.round((q - i) / N)); if (b.dataset.vt !== vt) { b.dataset.vt = vt; b.style.setProperty('--i', vt); b.classList.remove('vao'); void b.offsetWidth; b.classList.add('vao'); } }); // vành nối vòng: mục ra khỏi mép này thì vào lại từ mép kia
    if (k !== gocCu) { gocCu = k; vach.setAttribute('viewBox', [-R, -R, 2 * R, 2 * R].join(' ')); const ra = []; for (let i = -480; i <= 480; i++) { const a = i * goc / 8 * Math.PI / 180, l = i % 8 ? 6 : 13; ra.push('M' + (Math.sin(a) * (R - 1)).toFixed(1) + ' ' + (-Math.cos(a) * (R - 1)).toFixed(1) + 'L' + (Math.sin(a) * (R - l)).toFixed(1) + ' ' + (-Math.cos(a) * (R - l)).toFixed(1)); } vach.replaceChildren(svg('path', { d: ra.join('') })); }
  }
  function doiCheDo(m, focus) { if (!m) return; cheDo = m; moTo = !hep() && !TREN_SAO[m] && m !== 'tat'; const S = dsSao(), hop = TREN_SAO[m]; mo = hop ? (S.find((x) => x.khoa === mo && hop.includes(x.kieu)) || S.find((x) => hop.includes(x.kieu)))?.khoa || null : null; hien(true); xoay(); if (hep() && scrollY > 0) scrollTo(0, 0); if (focus) mucVanh[VANH.findIndex(([x]) => x === m)].focus({ preventScroll: true }); }
  const lech = (n) => doiCheDo(VANH[(VANH.findIndex(([m]) => m === cheDo) + n + N) % N][0], dia.contains(document.activeElement));

  function hien(ep) {
    if (!o) return; $('doc-dau').hidden = true; const H = hep(); ghe = xepGhe(ghe, o, CHO.length).ghe; than.classList.toggle('hep', H); if (!cheDo) { doiCheDo(o.can.length || o.dut.length ? 'can' : 'tat'); return; } if (H) moTo = false;
    const S = dsSao(), hop = TREN_SAO[cheDo], mo0 = (k) => !hop || hop.includes(k), so = { tat: o.can.length + o.dut.length + o.chay.length + o.xong.length, ngam: o.ngam.length, chay: o.chay.length, can: o.can.length + o.dut.length, xong: o.xong.length, viec: o.viec.co ? o.viec.con : 0, so: 0 }; veGoi(S);
    mucVanh.forEach((b, i) => { const m = VANH[i][0], ch = m === cheDo; b.setAttribute('aria-selected', String(ch)); b.tabIndex = ch ? 0 : -1; b.firstChild.textContent = so[m] || ''; b.classList.toggle('cam', m === 'can' && so.can > 0); }); $('xem-ds').hidden = H || !!TREN_SAO[cheDo] === false && cheDo !== 'tat'; $('xem-ds').textContent = moTo ? 'Ẩn danh sách' : 'Xem danh sách'; $('xem-ds').setAttribute('aria-expanded', String(moTo));
    const to = $('to'), hienTo = H || moTo; to.hidden = !hienTo; than.classList.toggle('mo-to', moTo); if (hienTo) { $('to-ten').textContent = VANH.find(([m]) => m === cheDo)[1]; if (thay('to-nd', [cheDo, cheDo === 'viec' ? [d.docs?.canAnh, o.viec.muc] : cheDo === 'so' ? [d.council?.vault, d.lich, d.ports, d.docs?.noiQuy, d.plugins] : [mCan(), mDut(), mChay(), mXong(), mNgam()]], () => noiDung(cheDo)) && ep) $('to-nd').scrollTop = 0; }
    const doi = thay('dan', [H, S.map((g) => [g.khoa, g.vt, g.kieu, g.ten, g.phu, phuDe(g)])], () => S.map((g) => { const n = veSao(g); n.vtri = g.vt; n.dataset.kieu = g.kieu; if (H) { n.tabIndex = -1; n.setAttribute('aria-hidden', 'true'); } return n; }));
    for (const n of $('dan').children) { n.classList.toggle('khuat', !mo0(n.dataset.kieu)); const c = !H && !moTo && n.dataset.khoa === mo; n.classList.toggle('mo', c); n.setAttribute('aria-expanded', String(c)); } const kg = JSON.stringify([cheDo, S.map((g) => [g.khoa, g.vt, g.kieu])]);
    if (nh) { if (kg !== phienGl) { phienGl = kg; nh.dat(S.map((g) => ({ khoa: g.khoa, vt: viTri(g.vt), kieu: g.kieu, khuat: !mo0(g.kieu) }))); } nh.nhin(H ? null : mo); if (doi || ep) theoSao(); datTen(); }
    $('kho').textContent = d.ws?.active?.name || ''; if (soCan >= 0 && o.can.length > soCan && coAm) keu(); soCan = o.can.length; document.title = (so.can ? '(' + so.can + ') ' : '') + 'Bảng chỉ huy · Văn phòng AI';
  }

  // ---------- bấm, phím, lăn, vuốt ----------
  document.addEventListener('click', (e) => { const c = e.target.closest('[data-che]'); if (c) { if (!keo.co) doiCheDo(c.dataset.che); return; } const s = e.target.closest('[data-sao], .sao'); if (s) { const k = s.dataset.sao ?? s.dataset.khoa, x = dsSao().find((g) => g.khoa === k); mo = !x || k === mo && s.classList.contains('sao') ? null : k; if (x && TREN_SAO[cheDo] && !TREN_SAO[cheDo].includes(x.kieu)) cheDo = 'tat'; hien(true); xoay(); if (!mo && s.dataset.sao === '') for (const n of $('dan').children) if (n.classList.contains('mo')) n.focus(); } });
  $('xem-ds').addEventListener('click', () => { moTo = !moTo; hien(true); }); $('to-dong').addEventListener('click', () => dongTo());
  function dongTo() { moTo = false; if (!TREN_SAO[cheDo]) cheDo = 'tat'; hien(true); xoay(); }
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { if (moTo) dongTo(); else if (mo) { mo = null; hien(true); } } if (dia.contains(e.target) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); lech(e.key === 'ArrowRight' ? 1 : -1); } });
  let lanLuc = 0; $('vanh').addEventListener('wheel', (e) => { e.preventDefault(); if (e.timeStamp - lanLuc < 260 || Math.abs(e.deltaY) + Math.abs(e.deltaX) < 8) return; lanLuc = e.timeStamp; lech(e.deltaY + e.deltaX > 0 ? 1 : -1); }, { passive: false });
  const keo = { x: null, co: false }; $('vanh').addEventListener('pointerdown', (e) => { keo.x = e.clientX; keo.co = false; }); addEventListener('pointermove', (e) => { if (keo.x === null) return; const x = e.clientX - keo.x; if (Math.abs(x) > 56) { keo.co = true; keo.x = e.clientX; lech(x < 0 ? 1 : -1); } }); for (const s of ['pointerup', 'pointercancel']) addEventListener(s, () => { keo.x = null; setTimeout(() => { keo.co = false; }, 0); });
  // Rê vào một ngôi sao thì nó sáng lên.
  for (const [s, b] of [['pointerover', true], ['pointerout', false], ['focusin', true], ['focusout', false]]) document.addEventListener(s, (e) => { const n = e.target.closest?.('.sao'); if (n) nh?.nhin(b ? n.dataset.khoa : hep() ? null : mo); });

  // ---------- nút bật tắt ----------
  let tieng = null;
  function keu() { // chuông báo: hai nốt trong, nốt sau cao hơn, tắt dần
    try { tieng = tieng || new AudioContext(); const t = tieng.currentTime; [[0, 659.3], [.13, 987.8]].forEach(([tre, f]) => [[1, .16], [2, .04], [3.01, .015]].forEach(([k, luong]) => { const a = tieng.createOscillator(), g = tieng.createGain(); a.frequency.value = f * k; g.gain.setValueAtTime(0, t + tre); g.gain.linearRampToValueAtTime(luong, t + tre + .012); g.gain.exponentialRampToValueAtTime(.0005, t + tre + .9 / k); a.connect(g).connect(tieng.destination); a.start(t + tre); a.stop(t + tre + 1); })); } catch {}
  }
  const nutAm = () => { $('am').textContent = coAm ? 'Tắt âm báo' : 'Bật âm báo'; $('am').setAttribute('aria-pressed', String(coAm)); }; nutAm();
  $('am').addEventListener('click', () => { coAm = !coAm; try { localStorage.setItem('vp-am-bao', coAm ? '1' : '0'); } catch {} nutAm(); if (coAm) keu(); });
  $('rong').addEventListener('click', () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); });
  document.addEventListener('fullscreenchange', () => { const f = !!document.fullscreenElement; $('rong').setAttribute('aria-pressed', String(f)); $('rong').textContent = f ? 'Thu nhỏ' : 'Toàn màn hình'; });
  const dongHo = () => { $('gio').textContent = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }); }; dongHo(); setInterval(dongHo, 1000);

  // ---------- đọc số liệu ----------
  const A = window.VPAttention; let dangDoc = false, dangCham = false;
  const noi = (lop, t) => { $('noi').className = 'ch-noi ' + lop; $('noi').lastElementChild.textContent = t; };
  const tinh = () => { if (d.state) { o = gop(d, A.readSeen(A.SEEN_SCOPE, localStorage), A); hien(); } };
  async function nhanh() {
    if (dangDoc || document.hidden) return; dangDoc = true;
    try { const g = await A.gather((u) => docJson(u)); d.state = g.state; d.runner = g.runner; d.now = g.state.now; tinh(); noi('tot', 'Trực tuyến'); }
    catch (e) { noi(e.name === 'TimeoutError' ? '' : 'mat', e.name === 'TimeoutError' ? 'Máy chủ đang bận quét' : 'Mất kết nối, đang thử lại'); } finally { dangDoc = false; }
  }
  // Nguồn phụ đọc lần lượt, nguồn nặng để sau: máy chủ quét nhật ký và kỹ năng rất lâu, gọi cùng lúc sẽ làm chậm danh sách phiên.
  const PHU = [['ws', '/workspace/status', 30], ['docs', '/docs', 30], ['ports', '/browser/ports', 30], ['lich', '/schedules/list', 30], ['council', '/council/state', 30], ['plugins', '/plugins/list', 600]], lan = {};
  async function cham() {
    if (dangCham || document.hidden) return; dangCham = true;
    for (const [k, u, giay] of PHU) { if (lan[k] && Date.now() - lan[k] < giay * 1000 - 500) continue; try { d[k] = await docJson(u, 90000); lan[k] = Date.now(); } catch { if (k === 'docs' || k === 'ports') d[k] = null; } tinh(); }
    dangCham = false;
  }
  nhanh().then(cham); setInterval(nhanh, 4000); setInterval(cham, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { nhanh(); cham(); } });
  let hen = 0; const lai = () => { cancelAnimationFrame(hen); hen = requestAnimationFrame(() => { hien(true); xepTroi(); }); }; addEventListener('resize', lai); if (document.fonts) document.fonts.ready.then(lai);
})();
