'use strict';
// Đo chữ chồng lên nhau / tràn ngang trên mọi trang của văn phòng, ở nhiều khổ màn hình.
// Không thêm thư viện: mở Edge/Chrome không giao diện, nói chuyện bằng giao thức DevTools qua WebSocket có sẵn của Node 22.
// CHỈ ĐỌC: chỉ mở trang (GET), không bấm nút nào.
//   node tools/check-overlap.cjs [--base http://localhost:7788] [--pages home,index] [--sizes 1440x900,375x812] [--shots thư-mục] [--out kết-quả.json] [--wait ms] [--crowd N]
// --crowd N: chỉ trong trình duyệt đo, thêm N nhân sự giả (và bỏ lưu trữ nhân sự thật) vào luồng dữ liệu để thử cảnh đông; không ghi gì lên máy chủ.
// Với mỗi (trang, khổ) in: số cặp hộp chữ giao nhau > 4px², phần tử tràn ngang, chữ tràn khỏi khung nền; mục tiêu là 0.
// Hộp chữ = hộp từng dòng của mỗi đoạn chữ, thu 20% trên/dưới (để dòng sát nhau không bị tính nhầm), cắt theo khung cuộn/ẩn của tổ tiên,
// bỏ phần bị phần tử khác che hẳn. "Chữ bị cắt ..." (text-overflow) chỉ liệt kê để tham khảo, không tính lỗi.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const BASE = arg('base', 'http://localhost:7788').replace(/\/$/, '');
const ALL = ['home', 'index', 'board', 'tongquan', 'tinnhan', 'hieusuat', 'taikhoan', 'agent', 'environment', '2d', 'congviec', 'hopthu', 'noiquy', 'projects'];
const PAGES = arg('pages', ALL.join(',')).split(',').filter(Boolean);
const SIZES = arg('sizes', '1440x900,768x1024,375x812').split(',').map(s => s.split('x').map(Number));
const SHOTS = arg('shots', ''), OUT = arg('out', ''), WAIT = Number(arg('wait', 0)), CROWD = Number(arg('crowd', 0));

// Chạy TRONG trang (được chuyển thành chuỗi). Trả về JSON thuần.
function probe() {
  const vw = innerWidth, MIN = 4, out = { pairs: [], overflowX: [], boxOver: [], clipped: [], docW: document.documentElement.scrollWidth, vw, texts: 0 };
  const inter = (a, b) => a && b ? [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])] : null;
  const ok = (r) => r && r[2] - r[0] > 0 && r[3] - r[1] > 0;
  const clipMemo = new Map(), opMemo = new Map();
  const clipOf = (el) => { // phần nhìn thấy tối đa của el sau khi bị các tổ tiên cắt
    if (!el) return [-1e9, -1e9, 1e9, 1e9];
    if (clipMemo.has(el)) return clipMemo.get(el);
    let r = clipOf(el.parentElement); const cs = getComputedStyle(el);
    if (cs.position === 'fixed') r = [-1e9, -1e9, 1e9, 1e9];
    if (/(hidden|auto|scroll|clip)/.test(cs.overflowX + cs.overflowY) && el !== document.documentElement) {
      const b = el.getBoundingClientRect(), bx = /(hidden|auto|scroll|clip)/.test(cs.overflowX), by = /(hidden|auto|scroll|clip)/.test(cs.overflowY);
      r = inter(r, [bx ? b.left : -1e9, by ? b.top : -1e9, bx ? b.right : 1e9, by ? b.bottom : 1e9]);
    }
    clipMemo.set(el, r); return r;
  };
  const shown = (el) => { if (!el) return true; if (opMemo.has(el)) return opMemo.get(el); const cs = getComputedStyle(el); const d = el.parentElement, closed = d && d.tagName === 'DETAILS' && !d.open && el.tagName !== 'SUMMARY'; // nội dung <details> đang đóng không hiển thị
    const v = !closed && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.contentVisibility !== 'hidden' && +cs.opacity > 0.05 && shown(el.parentElement); opMemo.set(el, v); return v; };
  const desc = (el) => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; else if (el.className && typeof el.className === 'string') s += '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.'); return s; };
  const items = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const t = n.nodeValue; if (!/\S/.test(t)) continue;
    const el = n.parentElement; if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|OPTION)$/.test(el.tagName) || !shown(el)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    for (const r of rg.getClientRects()) {
      if (r.width < 3 || r.height < 3) continue;
      const pad = r.height * 0.2, raw = [r.left, r.top, r.right, r.bottom], box = inter([r.left, r.top + pad, r.right, r.bottom - pad], clipOf(el));
      if (!ok(box)) { const cs = getComputedStyle(el); if (cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') out.clipped.push({ el: desc(el), text: t.trim().slice(0, 40) }); continue; }
      items.push({ el, box, raw, text: t.trim().replace(/\s+/g, ' ').slice(0, 28) });
    }
  }
  // chữ bị phần tử khác che hẳn (cửa sổ nổi, lớp phủ) thì không tính
  const live = items.filter((it) => {
    const cx = (it.box[0] + it.box[2]) / 2, cy = (it.box[1] + it.box[3]) / 2;
    if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) return true;
    if (getComputedStyle(it.el).pointerEvents === 'none') return true; const top = document.elementFromPoint(cx, cy); return !top || top === it.el || it.el.contains(top) || top.contains(it.el);
  });
  out.texts = live.length;
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j]; if (a.el === b.el) continue;
    const x = Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]), y = Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]);
    if (x > 0 && y > 0 && x * y > MIN) out.pairs.push({ a: desc(a.el) + ' “' + a.text + '”', b: desc(b.el) + ' “' + b.text + '”', area: Math.round(x * y), at: [Math.round(Math.max(a.box[0], b.box[0])), Math.round(Math.max(a.box[1], b.box[1]))] });
  }
  if (out.docW > vw + 1) out.overflowX.push({ el: 'document', detail: 'rộng ' + out.docW + 'px > khung ' + vw + 'px' });
  const seenO = new Set();
  for (const it of live) {
    if (it.box[2] > vw + 1 && !seenO.has(it.el)) { seenO.add(it.el); out.overflowX.push({ el: desc(it.el), detail: '“' + it.text + '” kéo tới ' + Math.round(it.box[2]) + 'px' }); }
    // chữ tràn ra khỏi khung có nền/viền mà khung không cắt
    let c = it.el; for (; c && c !== document.body && c !== document.documentElement; c = c.parentElement) {
      const cs = getComputedStyle(c), bg = cs.backgroundColor.match(/[\d.]+/g) || [];
      if ((bg.length === 4 && +bg[3] > 0.04) || (bg.length === 3 && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') || cs.backgroundImage !== 'none' || parseFloat(cs.borderLeftWidth) > 0 || parseFloat(cs.borderTopWidth) > 0) break;
    }
    if (c && c !== document.body && c !== document.documentElement && !seenO.has(c)) {
      const cr = c.getBoundingClientRect(), cs = getComputedStyle(c);
      if (cr.width > 20 && !/(hidden|auto|scroll|clip)/.test(cs.overflowX) && Math.abs(it.box[2] - it.raw[2]) < 1.5 && (it.raw[2] > cr.right + 2 || it.raw[0] < cr.left - 2)) { seenO.add(c); out.boxOver.push({ el: desc(c), detail: '“' + it.text + '” vượt khung ' + Math.round(Math.max(it.raw[2] - cr.right, cr.left - it.raw[0])) + 'px' }); }
    }
  }
  for (const el of document.querySelectorAll('*')) { // chữ bị cắt "…" (tham khảo)
    const cs = getComputedStyle(el); if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1 && shown(el) && el.getBoundingClientRect().width > 0) out.clipped.push({ el: desc(el), text: (el.textContent || '').trim().slice(0, 40) });
  }
  out.pairs = out.pairs.sort((a, b) => b.area - a.area);
  return out;
}

// Thay EventSource của trang bằng bản giả: lấy /state thật rồi thêm nhân sự giả. Chỉ sống trong tab đo.
const crowdScript = (n) => '(' + function (N) {
  window.EventSource = function () {
    const o = { onmessage: null, onerror: null, close() { clearInterval(t); } };
    const push = async () => {
      try {
        const s = await (await fetch('state', { cache: 'no-store' })).json(), base = s.agents.find((a) => a.harness) || s.agents[0], extra = [];
        s.agents.forEach((a) => { a.archived = false; });
        for (let i = 0; i < N; i++) {
          const b = JSON.parse(JSON.stringify(base)); b.key = 'x-' + i; b.archived = false; b.status = i % 3 === 1 ? 'idle' : 'active'; b.flag = i % 5 === 2 ? 'waiting' : i % 7 === 3 ? 'blocked' : undefined;
          if (i < 4) { b.name = 'Kỹ sư Codex số ' + i + ' với tên rất dài dòng'; b.role = 'Kỹ sư Codex · gpt-6.1-sol/high'; b.harness = false; b.room = 'codex'; }
          else if (i < 8) { b.name = 'Rà soát ' + String.fromCharCode(65 + i) + ' việc có tên đủ dài'; b.role = 'Rà soát ' + String.fromCharCode(65 + i); b.harness = false; b.room = 'codex'; }
          else { b.name = 'Phiên Claude số ' + i + ' đang làm giao diện'; b.role = 'Claude · phiên'; b.platform = 'claude'; b.harness = false; b.room = 'claude'; }
          b.where = b.room; extra.push(b);
        }
        s.agents = s.agents.concat(extra); o.onmessage && o.onmessage({ data: JSON.stringify(s) });
      } catch (e) {}
    };
    const t = setInterval(push, 1200); push(); return o;
  };
}.toString() + ')(' + n + ')';
// ---------- điều khiển trình duyệt ----------
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function findBrowser() {
  const c = [process.env.CHROME, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  return c.find(p => fs.existsSync(p));
}
async function main() {
  const exe = findBrowser(); if (!exe) { console.error('Không thấy Edge/Chrome (đặt biến CHROME).'); process.exit(2); }
  const port = 9300 + Math.floor(Math.random() * 400), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-overlap-'));
  const proc = cp.spawn(exe, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--force-color-profile=srgb', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
  let results = [], bad = 0;
  try {
    let ver; for (let i = 0; i < 60 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(250); } }
    if (!ver) throw new Error('Trình duyệt không mở được cổng gỡ lỗi');
    const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pend = new Map(), waiters = [];
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); } else if (d.method) waiters.forEach(w => w(d)); };
    const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
    const once = (method, ms) => new Promise(r => { const t = setTimeout(() => r(false), ms), w = (d) => { if (d.method === method) { clearTimeout(t); waiters.splice(waiters.indexOf(w), 1); r(true); } }; waiters.push(w); });
    await send('Page.enable'); await send('Runtime.enable');
    if (CROWD) await send('Page.addScriptToEvaluateOnNewDocument', { source: crowdScript(CROWD) });
    if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
    for (const page of PAGES) for (const [w, h] of SIZES) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
      const loaded = once('Page.loadEventFired', 20000);
      await send('Page.navigate', { url: `${BASE}/${page}.html` }); await loaded;
      await sleep(WAIT || (page === 'index' ? 6000 : 3000));
      const r = await send('Runtime.evaluate', { expression: `(${probe.toString()})()`, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) { console.log(`${page} ${w}x${h}: LỖI ĐO ${r.exceptionDetails.text}`); bad++; continue; }
      const v = r.result.value, n = v.pairs.length + v.overflowX.length + v.boxOver.length; bad += n ? 1 : 0;
      if (SHOTS) { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, `${page}-${w}x${h}.png`), Buffer.from(s.data, 'base64')); }
      results.push({ page, w, h, ...v });
      console.log(`${n ? 'FAIL' : 'ok  '} ${page.padEnd(11)} ${w}x${h}: ${v.pairs.length} cặp chồng · ${v.overflowX.length} tràn ngang · ${v.boxOver.length} chữ vượt khung · ${v.clipped.length} chữ bị cắt "…" (tham khảo) · ${v.texts} đoạn chữ`);
      for (const p of v.pairs.slice(0, 8)) console.log(`      chồng ${p.area}px² @${p.at}: ${p.a}  ×  ${p.b}`);
      for (const p of v.overflowX.slice(0, 5)) console.log(`      tràn ngang: ${p.el} ${p.detail}`);
      for (const p of v.boxOver.slice(0, 5)) console.log(`      vượt khung: ${p.el} ${p.detail}`);
    }
    ws.close();
  } finally { proc.kill(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
  console.log(bad ? `\n${bad} lượt đo còn lỗi.` : '\nPASS: 0 cặp chồng, 0 tràn ngang ở mọi trang/khổ đã đo.');
  process.exit(bad ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
