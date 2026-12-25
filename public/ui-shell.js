// ==========================================================================
// VĂN PHÒNG AI — SHARED UI SHELL & MÈO CÀ VẠT PIXEL ENGINE
// Thuần DOM API (createElement / textContent / replaceChildren), 0 tài nguyên ngoài.
// ==========================================================================
(() => {
  'use strict';

  const VALID = ['folvra', 'claude-dark'];
  const PAGES = [
    { href: '/index.html', title: 'Không gian Văn phòng 3D', sub: 'Sa bàn kiến trúc & Dock' },
    { href: '/chi-huy.html', title: 'Bảng chỉ huy', sub: 'Mọi phiên AI trên máy, việc chờ bạn, việc chạy ngầm' },
    { href: '/hoi-dong.html', title: 'Hội đồng Đàn Ong Pixel', sub: 'Đấu thầu 4 Acc & Cổng HITL' },
    { href: '/taikhoan.html', title: 'Kho Antigravity Cục bộ', sub: 'Ngăn OAuth _agy-slots & Model' },
    { href: '/phien-moi.html', title: 'Tạo phiên mới', sub: 'Chọn tài khoản & Thư mục chạy phiên thật' },
    { href: '/phien.html', title: 'Khung Chat & Phiên thật', sub: 'Hội thoại 3 cột, Diff, Checklist & chọn thư mục' },
  ];

  // ---------- LINH VẬT ĐỘC QUYỀN: MÈO CÀ VẠT (HIGH-DPI VECTOR ENGINE + PIXEL MATRIX) ----------
  const CAT_FULL = [
    '...OO............OO.........',
    '..OFFO..........OFFO........',
    '..OFPFO........OFPFO........',
    '..OFPFFOOOOOOOOFFPFO........',
    '..OFFFFSFFSSFFSFFFFO........',
    '.OFFFFFFFFFFFFFFFFFFO.......',
    '.OFFFEHFFFFFFFFEHFFFO...OO..',
    'MOFFFEEFFFFFFFFEEFFFOM.OFFO.',
    '.OFFBFFFFFPPFFFFFBFFO..OFFO.',
    'MOFFFFFFWWWWWWFFFFFFOM.OFFO.',
    '..OOOOOOWWWWWWOOOOOO...OFFO.',
    '...OFFCWWWKKWWWCFFO...OFFO..',
    '..OFFFWCCWRRWCCWFFFO..OFFO..',
    '..OFFFWWWWRRWWWWFFFO.OFFO...',
    '..OFSFWWWRRRRWWWFSFOOOFFO...',
    '..OFFFWWWWRRWWWWFFFOFFOO....',
    '..OFFFFWWWWWWWWFFFFOOO......',
    '...OWWWWOOOOOOWWWWO.........',
    '...OWWCWO....OWCWWO.........',
    '....OOOO......OOOO..........',
  ];

  const CAT_MINI = [
    '..OO........OO..',
    '.OFFO......OFFO.',
    '.OFPFOOOOOOFPFO.',
    '.OFFFFSFFSFFFFO.',
    'OFFEHFFFFFFEHFFO',
    'OFFEEFFFFFFEEFFO',
    'OFFBFFFPPFFFBFFO',
    '.OFFFFWWWWFFFFO.',
    '..OOOWWKKWWOOO..',
    '..OFFWWRRWWFFO..',
    '..OFFWRRRRWWFO..',
    '..OFFWWRRWWFFO..',
  ];

  function isReducedMotion() {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function catColors(dark) {
    return {
      ink: dark ? '#2d1c12' : '#3d2618',
      furTop: '#f8be68',
      furMid: '#e99238',
      furLow: '#c96b1f',
      stripe: 'rgba(176, 86, 22, 0.72)',
      earInnerTop: '#f8b5a7',
      earInnerLow: '#e48779',
      creamTop: '#fffaf1',
      creamLow: '#f2e0c6',
      blush: 'rgba(236, 118, 102, 0.38)',
      eye: '#211713',
      eyeGlow: 'rgba(188, 114, 46, 0.46)',
      nose: '#df7166',
      whisker: dark ? 'rgba(220, 200, 178, 0.72)' : 'rgba(92, 62, 40, 0.62)',
      collar: '#ffffff',
      collarShade: '#ddd0bd',
      tieKnot: '#9e2b18',
      tieTop: '#dd4a2f',
      tieLow: '#ad2e19',
      tieSheen: 'rgba(255, 243, 228, 0.34)',
      bgA: dark ? '#352b23' : '#fff8ec',
      bgB: dark ? '#221c18' : '#efe0c6',
      shadow: dark ? 'rgba(0, 0, 0, 0.42)' : 'rgba(34, 22, 12, 0.14)',
    };
  }

  // Vẽ đầu Mèo Cà Vạt với hệ tọa độ gốc tâm (0, 0), bề ngang chuẩn ~45 đơn vị
  function paintCatHead(g, c, blink, happy, earTwitch) {
    // Tai trái & tai phải
    const drawEar = (side) => {
      g.save();
      g.scale(side, 1);
      if (side === 1 && earTwitch) g.rotate(earTwitch);
      g.beginPath();
      g.moveTo(-19.2, -3.5);
      g.bezierCurveTo(-22.2, -13.5, -21.8, -22.2, -18.5, -24.0);
      g.bezierCurveTo(-15.0, -25.6, -8.5, -19.2, -6.2, -15.6);
      g.closePath();
      const eg = g.createLinearGradient(-20, -24, -10, -4);
      eg.addColorStop(0, c.furTop);
      eg.addColorStop(1, c.furMid);
      g.fillStyle = eg;
      g.fill();
      g.lineWidth = 2.2;
      g.lineJoin = 'round';
      g.strokeStyle = c.ink;
      g.stroke();

      // Tai trong hồng đào
      g.beginPath();
      g.moveTo(-16.6, -7.2);
      g.bezierCurveTo(-18.6, -13.5, -18.4, -19.0, -16.8, -20.2);
      g.bezierCurveTo(-14.6, -21.2, -10.5, -16.8, -9.2, -14.0);
      g.closePath();
      const ig = g.createLinearGradient(-17, -20, -11, -7);
      ig.addColorStop(0, c.earInnerTop);
      ig.addColorStop(1, c.earInnerLow);
      g.fillStyle = ig;
      g.fill();
      g.restore();
    };
    drawEar(1);
    drawEar(-1);

    // Khối đầu bầu bĩnh mềm mại
    const headPath = () => {
      g.beginPath();
      g.moveTo(-11.0, -17.2);
      g.bezierCurveTo(-4.0, -19.2, 4.0, -19.2, 11.0, -17.2);
      g.bezierCurveTo(21.0, -14.2, 23.6, -4.5, 22.8, 3.8);
      g.bezierCurveTo(22.0, 12.6, 13.8, 17.8, 0.0, 17.8);
      g.bezierCurveTo(-13.8, 17.8, -22.0, 12.6, -22.8, 3.8);
      g.bezierCurveTo(-23.6, -4.5, -21.0, -14.2, -11.0, -17.2);
      g.closePath();
    };

    headPath();
    const hg = g.createRadialGradient(-5, -10, 3, 0, 2, 27);
    hg.addColorStop(0, c.furTop);
    hg.addColorStop(0.58, c.furMid);
    hg.addColorStop(1, c.furLow);
    g.fillStyle = hg;
    g.fill();

    // Lớp mảng màu bên trong đầu (clip sạch theo viền đầu)
    g.save();
    headPath();
    g.clip();

    // Ánh sáng đỉnh đầu
    g.beginPath();
    g.ellipse(-4, -14, 12, 4.5, -0.15, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255, 248, 228, 0.36)';
    g.fill();

    // Mảng mõm & má kem mềm
    const mg = g.createLinearGradient(0, 1, 0, 18);
    mg.addColorStop(0, c.creamTop);
    mg.addColorStop(1, c.creamLow);
    g.fillStyle = mg;
    g.beginPath();
    g.ellipse(0, 10.6, 15.8, 9.6, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(-6.2, 8.6, 7.2, 5.8, -0.15, 0, Math.PI * 2);
    g.ellipse(6.2, 8.6, 7.2, 5.8, 0.15, 0, Math.PI * 2);
    g.fill();

    // 3 vằn trán mèo mướp vàng đặc trưng
    g.fillStyle = c.stripe;
    const drawPill = (x, y, rx, ry, rot) => {
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    };
    drawPill(0, -14.8, 2.0, 4.4, 0);
    drawPill(-5.6, -13.8, 1.7, 3.8, -0.22);
    drawPill(5.6, -13.8, 1.7, 3.8, 0.22);

    // 2 vằn má nhỏ hai bên
    drawPill(-20.2, 0.4, 3.8, 1.3, 0.14);
    drawPill(-19.8, 4.4, 3.2, 1.2, -0.06);
    drawPill(20.2, 0.4, 3.8, 1.3, -0.14);
    drawPill(19.8, 4.4, 3.2, 1.2, 0.06);

    // Má hồng ấm
    g.fillStyle = c.blush;
    g.beginPath();
    g.ellipse(-13.8, 6.2, 4.2, 2.5, 0.08, 0, Math.PI * 2);
    g.ellipse(13.8, 6.2, 4.2, 2.5, -0.08, 0, Math.PI * 2);
    g.fill();

    g.restore();

    // Viền đầu espresso mịn
    headPath();
    g.lineWidth = 2.2;
    g.lineJoin = 'round';
    g.strokeStyle = c.ink;
    g.stroke();

    // Đôi mắt long lanh có 2 đốm sáng + chớp mắt mượt
    const drawEye = (ex) => {
      const ey = 0.6;
      if (happy || blink > 0.62) {
        g.beginPath();
        g.moveTo(ex - 3.6, ey + 0.8);
        g.quadraticCurveTo(ex, ey - (happy ? 3.4 : 2.1), ex + 3.6, ey + 0.8);
        g.lineWidth = 2.1;
        g.lineCap = 'round';
        g.strokeStyle = c.ink;
        g.stroke();
        return;
      }
      const openScale = Math.max(0.18, 1 - blink * 1.15);
      g.save();
      g.translate(ex, ey);
      g.scale(1, openScale);

      g.beginPath();
      g.ellipse(0, 0, 3.65, 4.35, 0, 0, Math.PI * 2);
      g.fillStyle = c.eye;
      g.fill();

      // Ánh hổ phách nhẹ phía dưới tròng mắt
      g.beginPath();
      g.ellipse(0, 1.8, 2.3, 1.35, 0, 0, Math.PI * 2);
      g.fillStyle = c.eyeGlow;
      g.fill();

      // Đốm sáng chính & phụ
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(-1.25, -1.55, 1.48, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(1.25, 1.45, 0.68, 0, Math.PI * 2);
      g.fill();
      g.restore();
    };
    drawEye(-9.1);
    drawEye(9.1);

    // Mũi tam giác hồng san hô + bóng nhỏ
    g.beginPath();
    g.moveTo(-2.4, 4.5);
    g.quadraticCurveTo(0, 3.7, 2.4, 4.5);
    g.quadraticCurveTo(2.2, 6.2, 0, 7.2);
    g.quadraticCurveTo(-2.2, 6.2, -2.4, 4.5);
    g.closePath();
    g.fillStyle = c.nose;
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.45)';
    g.beginPath();
    g.ellipse(-0.6, 5.0, 0.85, 0.45, -0.2, 0, Math.PI * 2);
    g.fill();

    // Miệng mèo :3 thanh mảnh
    g.beginPath();
    g.moveTo(0, 7.2);
    g.lineTo(0, 8.9);
    g.moveTo(0, 8.9);
    g.quadraticCurveTo(-2.5, 11.4, -5.2, 9.2);
    g.moveTo(0, 8.9);
    g.quadraticCurveTo(2.5, 11.4, 5.2, 9.2);
    g.lineWidth = 1.55;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = c.ink;
    g.stroke();

    // Râu mèo thanh thoát
    g.lineWidth = 1.2;
    g.lineCap = 'round';
    g.strokeStyle = c.whisker;
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(side * 16.5, 5.2);
      g.quadraticCurveTo(side * 22.0, 4.0, side * 26.5, 3.8);
      g.moveTo(side * 16.2, 8.2);
      g.quadraticCurveTo(side * 21.8, 8.4, side * 26.2, 9.4);
      g.stroke();
    }
  }

  // Vẽ cổ áo sơ mi trắng + cà vạt lụa đỏ đất nung
  function paintCollarAndTie(g, c, x, y, tieScale, swayX) {
    g.save();
    g.translate(x, y);
    g.scale(tieScale, tieScale);

    // Cổ áo sơ mi V trái & phải
    const drawFlap = (side) => {
      g.beginPath();
      g.moveTo(side * 1.2, 1.0);
      g.lineTo(side * 10.2, -3.4);
      g.lineTo(side * 12.2, 2.2);
      g.lineTo(side * 5.8, 6.2);
      g.closePath();
      g.fillStyle = c.collar;
      g.fill();
      g.lineWidth = 1.4;
      g.lineJoin = 'round';
      g.strokeStyle = c.collarShade;
      g.stroke();
    };
    drawFlap(-1);
    drawFlap(1);

    // Thân cà vạt lụa hình thoi thon gọn
    const sx = swayX || 0;
    g.beginPath();
    g.moveTo(-2.4, 3.6);
    g.lineTo(2.4, 3.6);
    g.lineTo(4.6 + sx, 14.2);
    g.lineTo(sx, 18.8);
    g.lineTo(-4.6 + sx, 14.2);
    g.closePath();
    const tg = g.createLinearGradient(-4, 4, 4, 18);
    tg.addColorStop(0, c.tieTop);
    tg.addColorStop(1, c.tieLow);
    g.fillStyle = tg;
    g.fill();

    // Đường ánh lụa chéo tinh tế trên cà vạt
    g.save();
    g.clip();
    g.strokeStyle = c.tieSheen;
    g.lineWidth = 1.7;
    g.beginPath();
    g.moveTo(-5, 9.5);
    g.lineTo(5, 5.8);
    g.moveTo(-5, 14.6);
    g.lineTo(5, 10.9);
    g.stroke();
    g.restore();

    g.lineWidth = 1.4;
    g.lineJoin = 'round';
    g.strokeStyle = c.ink;
    g.stroke();

    // Nút thắt cà vạt
    g.beginPath();
    g.moveTo(-3.4, 0.2);
    g.quadraticCurveTo(0, -0.7, 3.4, 0.2);
    g.lineTo(2.4, 4.4);
    g.lineTo(-2.4, 4.4);
    g.closePath();
    g.fillStyle = c.tieKnot;
    g.fill();
    g.lineWidth = 1.4;
    g.strokeStyle = c.ink;
    g.stroke();

    g.restore();
  }

  function mountPerchedCat(canvas) {
    if (!canvas) return () => {};
    if (canvas._vpCatCleanup) {
      try { canvas._vpCatCleanup(); } catch {}
    }

    const LOG_W = 112;
    const LOG_H = 84;
    const g = canvas.getContext('2d');
    if (!g) return () => {};

    let hover = false;
    let raf = 0;
    let startTs = performance.now();
    const reduced = isReducedMotion();

    const syncBacking = () => {
      const dpr = Math.min(3, Math.max(1.5, window.devicePixelRatio || 2));
      const bw = Math.round(LOG_W * dpr);
      const bh = Math.round(LOG_H * dpr);
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
    };

    const drawFrame = (now) => {
      syncBacking();
      const dark = document.documentElement.getAttribute('data-world') === 'claude-dark';
      const c = catColors(dark);
      const sec = reduced ? 0 : (now - startTs) / 1000;

      // Chu kỳ chớp mắt tự nhiên (mỗi ~4.6 giây chớp nhẹ 160ms)
      const cycle = sec % 4.6;
      let blink = 0;
      if (!reduced && cycle > 4.38 && cycle < 4.56) {
        blink = Math.sin(((cycle - 4.38) / 0.18) * Math.PI);
      }
      const breath = reduced ? 0 : Math.sin(sec * 2.2) * 0.75;
      const sway = reduced ? 0 : Math.sin(sec * 2.0) * 4.4;
      const swayY = reduced ? 0 : Math.cos(sec * 2.0) * 1.6;
      const headTilt = reduced ? 0 : Math.sin(sec * 1.1) * 0.028;
      const earCycle = sec % 7.2;
      const earTwitch = (!reduced && earCycle > 6.7 && earCycle < 7.0)
        ? Math.sin(((earCycle - 6.7) / 0.3) * Math.PI) * 0.11
        : 0;

      g.clearRect(0, 0, LOG_W, LOG_H);

      // 1. Bóng tiếp xúc mềm trên mép thẻ
      g.fillStyle = c.shadow;
      g.beginPath();
      g.ellipse(51, 74.5, 31, 4.8, 0, 0, Math.PI * 2);
      g.fill();

      // 2. Đuôi cong chữ S uốn mềm liền mạch với hông (không bao giờ đứt rời)
      const tailRootX = 71;
      const tailRootY = 64.5;
      const cp1x = 90 + sway * 0.35;
      const cp1y = 65.5;
      const cp2x = 102 + sway * 0.85;
      const cp2y = 43.0 - Math.abs(sway) * 0.25;
      const tipX = 91.5 + sway;
      const tipY = 24.5 + swayY;

      const strokeTail = (w, style) => {
        g.beginPath();
        g.moveTo(tailRootX, tailRootY);
        g.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, tipX, tipY);
        g.lineWidth = w;
        g.lineCap = 'round';
        g.strokeStyle = style;
        g.stroke();
      };
      strokeTail(13.2, c.ink);
      const tailGrad = g.createLinearGradient(tailRootX, tailRootY, tipX, tipY);
      tailGrad.addColorStop(0, c.furLow);
      tailGrad.addColorStop(0.55, c.furMid);
      tailGrad.addColorStop(0.86, c.furTop);
      tailGrad.addColorStop(1, c.creamTop);
      strokeTail(9.0, tailGrad);

      // Đầu chóp đuôi kem mịn
      g.beginPath();
      g.arc(tipX, tipY, 4.3, 0, Math.PI * 2);
      g.fillStyle = c.creamTop;
      g.fill();

      // 3. Thân mèo ngồi bầu bĩnh ấm áp
      const bodyPath = () => {
        g.beginPath();
        g.moveTo(31, 46 + breath * 0.5);
        g.bezierCurveTo(23.5, 53, 22.5, 68.5, 30.5, 73.5);
        g.lineTo(69.5, 73.5);
        g.bezierCurveTo(77.5, 68.5, 76.5, 53, 69, 46 + breath * 0.5);
        g.closePath();
      };
      bodyPath();
      const bg = g.createRadialGradient(46, 52, 4, 50, 62, 30);
      bg.addColorStop(0, c.furTop);
      bg.addColorStop(0.62, c.furMid);
      bg.addColorStop(1, c.furLow);
      g.fillStyle = bg;
      g.fill();

      // Yếm ngực trắng kem
      g.save();
      bodyPath();
      g.clip();
      g.beginPath();
      g.ellipse(50, 63, 14.5, 16.5, 0, 0, Math.PI * 2);
      const cg = g.createLinearGradient(50, 47, 50, 74);
      cg.addColorStop(0, c.creamTop);
      cg.addColorStop(1, c.creamLow);
      g.fillStyle = cg;
      g.fill();
      g.restore();

      bodyPath();
      g.lineWidth = 2.2;
      g.lineJoin = 'round';
      g.strokeStyle = c.ink;
      g.stroke();

      // 4. Cổ áo sơ mi trắng + cà vạt lụa đỏ đất nung
      paintCollarAndTie(g, c, 50, 50.8 + breath * 0.6, 1.0, sway * 0.14);

      // 5. Đầu Mèo Cà Vạt biểu cảm
      g.save();
      g.translate(50, 31.5 + breath);
      g.rotate(headTilt);
      paintCatHead(g, c, blink, hover, earTwitch);
      g.restore();

      // 6. Hai bàn chân kem mũm mĩm gác nhẹ lên mép thẻ
      const drawPaw = (px) => {
        g.save();
        g.translate(px, 73.8);
        g.beginPath();
        g.ellipse(0, 0, 8.6, 5.6, 0, 0, Math.PI * 2);
        const pg = g.createLinearGradient(0, -5, 0, 6);
        pg.addColorStop(0, c.creamTop);
        pg.addColorStop(1, c.creamLow);
        g.fillStyle = pg;
        g.fill();
        g.lineWidth = 2.0;
        g.strokeStyle = c.ink;
        g.stroke();

        // Hai đường khe ngón chân xinh
        g.beginPath();
        g.moveTo(-2.6, 2.2);
        g.lineTo(-2.6, 5.1);
        g.moveTo(2.6, 2.2);
        g.lineTo(2.6, 5.1);
        g.lineWidth = 1.3;
        g.lineCap = 'round';
        g.strokeStyle = c.ink;
        g.stroke();
        g.restore();
      };
      drawPaw(35.5);
      drawPaw(64.5);
    };

    const loop = (now) => {
      if (!canvas.isConnected) {
        raf = 0;
        return;
      }
      if (!document.hidden) drawFrame(now);
      if (!reduced) raf = requestAnimationFrame(loop);
    };

    drawFrame(startTs);
    if (!reduced) raf = requestAnimationFrame(loop);

    const onEnter = () => { hover = true; if (reduced) drawFrame(performance.now()); };
    const onLeave = () => { hover = false; if (reduced) drawFrame(performance.now()); };
    const onTheme = () => drawFrame(performance.now());
    canvas.addEventListener('pointerenter', onEnter);
    canvas.addEventListener('pointerleave', onLeave);
    window.addEventListener('vp-world-change', onTheme);

    const cleanup = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      canvas.removeEventListener('pointerenter', onEnter);
      canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('vp-world-change', onTheme);
    };
    canvas._vpCatCleanup = cleanup;
    return cleanup;
  }

  function mountMiniCatBadge(canvas) {
    if (!canvas) return () => {};
    if (canvas._vpCatCleanup) {
      try { canvas._vpCatCleanup(); } catch {}
    }

    const g = canvas.getContext('2d');
    if (!g) return () => {};
    const VIEW = 64;
    let blinkTimer = 0;
    let blinking = false;
    let hovered = false;

    const paint = () => {
      const rectW = canvas.isConnected ? canvas.getBoundingClientRect().width : 0;
      const cssW = Math.max(26, Math.round(rectW || 28));
      const dpr = Math.min(3, Math.max(2, window.devicePixelRatio || 2));
      const bw = Math.round(cssW * dpr);
      if (canvas.width !== bw || canvas.height !== bw) {
        canvas.width = bw;
        canvas.height = bw;
      }
      const scale = bw / VIEW;
      g.setTransform(scale, 0, 0, scale, 0, 0);
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';

      const dark = document.documentElement.getAttribute('data-world') === 'claude-dark';
      const c = catColors(dark);

      g.clearRect(0, 0, VIEW, VIEW);

      // Nền huy hiệu ấm ăn khớp theme
      const bg = g.createRadialGradient(32, 24, 4, 32, 32, 38);
      bg.addColorStop(0, c.bgA);
      bg.addColorStop(1, c.bgB);
      g.fillStyle = bg;
      g.fillRect(0, 0, VIEW, VIEW);

      // Vai & áo sơ mi + cà vạt lụa ở đáy chân dung
      g.beginPath();
      g.moveTo(11, 66);
      g.quadraticCurveTo(15, 48, 32, 48);
      g.quadraticCurveTo(49, 48, 53, 66);
      g.closePath();
      const sg = g.createLinearGradient(32, 48, 32, 66);
      sg.addColorStop(0, c.furMid);
      sg.addColorStop(1, c.furLow);
      g.fillStyle = sg;
      g.fill();
      g.lineWidth = 2.0;
      g.strokeStyle = c.ink;
      g.stroke();

      // Yếm kem nhỏ trước ngực
      g.beginPath();
      g.moveTo(22, 50);
      g.lineTo(42, 50);
      g.lineTo(39, 65);
      g.lineTo(25, 65);
      g.closePath();
      g.fillStyle = c.creamTop;
      g.fill();

      paintCollarAndTie(g, c, 32, 50.5, 0.92, 0);

      // Đầu Mèo Cà Vạt tỉ lệ lớn sắc nét
      g.save();
      g.translate(32, 33.0);
      g.scale(0.95, 0.95);
      paintCatHead(g, c, blinking ? 1 : 0, hovered, 0);
      g.restore();
    };

    paint();
    const reduced = isReducedMotion();
    const scheduleBlink = () => {
      if (reduced) return;
      blinkTimer = window.setTimeout(() => {
        if (!canvas.isConnected) return;
        if (!document.hidden && !hovered) {
          blinking = true;
          paint();
          blinkTimer = window.setTimeout(() => {
            blinking = false;
            if (canvas.isConnected) paint();
            scheduleBlink();
          }, 145);
        } else {
          scheduleBlink();
        }
      }, 4200 + Math.floor(Math.random() * 2800));
    };
    if (!reduced) scheduleBlink();

    const host = canvas.closest('button') || canvas;
    const onEnter = () => { if (!canvas.isConnected) return; hovered = true; paint(); };
    const onLeave = () => { if (!canvas.isConnected) return; hovered = false; paint(); };
    const onTheme = () => { if (canvas.isConnected) paint(); };
    host.addEventListener('pointerenter', onEnter);
    host.addEventListener('pointerleave', onLeave);
    window.addEventListener('vp-world-change', onTheme);

    const cleanup = () => {
      clearTimeout(blinkTimer);
      host.removeEventListener('pointerenter', onEnter);
      host.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('vp-world-change', onTheme);
    };
    canvas._vpCatCleanup = cleanup;
    return cleanup;
  }

  function normSearch(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .trim();
  }

  async function apiJson(route, bodyObj) {
    const opts = bodyObj === undefined
      ? { method: 'GET', headers: { Accept: 'application/json' } }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(bodyObj),
        };
    const res = await fetch(route, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('Lỗi HTTP ' + res.status));
    return data;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  // ---------- HỘP CHỌN THƯ MỤC DỰ ÁN NỔI (dùng chung phien.html & phien-moi.html) ----------
  // Duyệt bất kỳ thư mục nào trên máy qua /workspace/browse (dự phòng /workspace/folders),
  // ghim/gỡ thư mục trong thanh bên và kích hoạt thư mục ngay mà không rời khung chat.
  function normFolderPath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  }

  function samePath(a, b) {
    return !!a && !!b && normFolderPath(a) === normFolderPath(b);
  }

  function baseName(p) {
    const s = String(p || '').replace(/[\\/]+$/, '');
    const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    return i >= 0 ? s.slice(i + 1) || s : s;
  }

  function parentOf(p) {
    const s = String(p || '').replace(/[\\/]+$/, '');
    const i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    if (i <= 0) return '';
    let par = s.slice(0, i);
    if (/^[A-Za-z]:$/.test(par)) par += '\\';
    return par;
  }

  function normalizeBrowse(d, askedPath) {
    const raw = (d && (d.folders || d.dirs || d.entries || d.items)) || [];
    const folders = raw
      .filter((x) => x && x.isDir !== false && x.type !== 'file')
      .map((x) => ({ name: String(x.name || baseName(x.path)), path: String(x.path || '') }))
      .filter((x) => x.path && !x.name.startsWith('.'));
    const roots = ((d && (d.roots || d.drives)) || [])
      .map((r) => (typeof r === 'string' ? { name: r, path: r } : { name: String(r.name || r.path || ''), path: String(r.path || '') }))
      .filter((r) => r.path);
    return {
      path: String((d && (d.path || d.current)) || askedPath || ''),
      parent: (d && d.parent) || null,
      folders,
      roots,
    };
  }

  async function browseFolders(dirPath) {
    const q = dirPath ? '?path=' + encodeURIComponent(dirPath) : '';
    try {
      return normalizeBrowse(await apiJson('/workspace/browse' + q), dirPath);
    } catch {
      return normalizeBrowse(await apiJson('/workspace/folders' + q), dirPath);
    }
  }

  let folderPickerClose = null;

  function openFolderPicker(opts = {}) {
    if (typeof document === 'undefined') return () => {};
    if (folderPickerClose) folderPickerClose();

    const onSelect = typeof opts.onSelect === 'function' ? opts.onSelect : () => {};
    const onListChange = typeof opts.onListChange === 'function' ? opts.onListChange : () => {};
    let pinned = Array.isArray(opts.addedProjects) ? opts.addedProjects.slice() : null;
    const activeProject = opts.activeProject || null;
    const currentPath = String(opts.currentPath || (activeProject && activeProject.path) || '');
    let view = { path: '', parent: null, folders: [], roots: [] };
    let busy = false;
    const prevFocus = document.activeElement;

    const backdrop = el('div', 'vp-folder-backdrop');
    const modal = el('div', 'vp-folder-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Chọn thư mục dự án');

    // Đầu hộp thoại
    const head = el('div', 'vp-folder-head');
    const headText = el('div', 'vp-folder-head-text');
    headText.append(
      el('div', 'vp-folder-title', 'Chọn thư mục dự án'),
      el('div', 'vp-folder-sub', 'Nhảy sang bất kỳ thư mục nào trên máy mà không rời khung chat')
    );
    const closeBtn = el('button', 'folder-pill-btn vp-folder-close', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Đóng hộp chọn thư mục');
    head.append(headText, closeBtn);

    // Thư mục đã ghim
    const pinSec = el('div', 'vp-folder-sec');
    const pinLabel = el('div', 'vp-folder-label', 'Thư mục đã ghim trong thanh bên');
    const pinWrap = el('div', 'vp-folder-pins');
    pinSec.append(pinLabel, pinWrap);

    // Thanh đường dẫn
    const pathbar = el('div', 'vp-folder-pathbar');
    const upBtn = el('button', 'folder-pill-btn', '← Lên thư mục cha');
    upBtn.type = 'button';
    const pathInput = el('input', 'vp-folder-input mono');
    pathInput.type = 'text';
    pathInput.spellcheck = false;
    pathInput.placeholder = 'Dán đường dẫn, ví dụ C:\\Code\\du-an';
    pathInput.setAttribute('aria-label', 'Đường dẫn thư mục');
    const openBtn = el('button', 'folder-pill-btn strong', 'Mở');
    openBtn.type = 'button';
    pathbar.append(upBtn, pathInput, openBtn);

    const rootWrap = el('div', 'vp-folder-roots');
    rootWrap.hidden = true;

    const filterInput = el('input', 'vp-folder-input vp-folder-filter');
    filterInput.type = 'search';
    filterInput.placeholder = 'Lọc nhanh thư mục trong danh sách (gõ không dấu cũng được)...';
    filterInput.setAttribute('aria-label', 'Lọc thư mục');

    const list = el('div', 'vp-folder-list');
    list.setAttribute('role', 'list');

    // Chân hộp thoại
    const foot = el('div', 'vp-folder-foot');
    const status = el('span', 'vp-folder-status', 'Đang đọc thư mục...');
    status.setAttribute('aria-live', 'polite');
    const pickHereBtn = el('button', 'folder-pill-btn strong', 'Chọn chính thư mục này');
    pickHereBtn.type = 'button';
    foot.append(status, pickHereBtn);

    modal.append(head, pinSec, pathbar, rootWrap, filterInput, list, foot);
    backdrop.append(modal);
    document.body.append(backdrop);

    function setBusy(on, msg) {
      busy = on;
      modal.classList.toggle('busy', on);
      for (const b of modal.querySelectorAll('button')) {
        if (b !== closeBtn) b.disabled = on;
      }
      if (msg !== undefined) status.textContent = msg;
    }

    function isPinned(p) {
      return (pinned || []).some((x) => samePath(x.path, p));
    }

    function renderPins() {
      const items = pinned || [];
      if (!items.length) {
        pinWrap.replaceChildren(el('span', 'vp-folder-empty', 'Chưa ghim thư mục nào. Chọn một thư mục bên dưới để bắt đầu.'));
        return;
      }
      pinWrap.replaceChildren(...items.map((proj) => {
        const isActive = (activeProject && samePath(activeProject.path, proj.path)) || samePath(currentPath, proj.path);
        const chip = el('span', isActive ? 'vp-folder-chip active' : 'vp-folder-chip');
        const pick = el('button', 'vp-folder-chip-main', proj.name || baseName(proj.path));
        pick.type = 'button';
        pick.title = proj.path || '';
        pick.addEventListener('click', () => activatePath(proj.path));
        const rm = el('button', 'vp-folder-chip-x', '×');
        rm.type = 'button';
        rm.setAttribute('aria-label', 'Gỡ ' + (proj.name || baseName(proj.path)) + ' khỏi thanh bên');
        rm.title = 'Gỡ khỏi thanh bên';
        rm.addEventListener('click', (e) => {
          e.stopPropagation();
          unpin(proj);
        });
        chip.append(pick, rm);
        return chip;
      }));
    }

    function renderRoots() {
      if (!view.roots.length) {
        rootWrap.hidden = true;
        rootWrap.replaceChildren();
        return;
      }
      rootWrap.hidden = false;
      rootWrap.replaceChildren(...view.roots.map((r) => {
        const b = el('button', samePath(r.path, view.path) ? 'folder-pill-btn active' : 'folder-pill-btn', r.name);
        b.type = 'button';
        b.addEventListener('click', () => navigate(r.path));
        return b;
      }));
    }

    function filteredFolders() {
      const q = normSearch(filterInput.value);
      return view.folders.filter((f) => !q || normSearch(f.name).includes(q));
    }

    function renderList() {
      const rows = filteredFolders().map((f) => {
        const isCurrent = samePath(f.path, currentPath);
        const row = el('div', isCurrent ? 'vp-folder-row current' : 'vp-folder-row');
        row.setAttribute('role', 'listitem');

        const main = el('button', 'vp-folder-pick');
        main.type = 'button';
        main.title = 'Chuyển sang ' + f.path;
        const ico = el('span', 'vp-folder-ico');
        ico.setAttribute('aria-hidden', 'true');
        const txt = el('span', 'vp-folder-name', f.name);
        main.append(ico, txt);
        if (isCurrent) main.append(el('span', 'tag sage vp-folder-tag', 'Đang chọn'));
        else if (isPinned(f.path)) main.append(el('span', 'tag neutral vp-folder-tag', 'Đã ghim'));
        main.addEventListener('click', () => activatePath(f.path));

        const acts = el('span', 'vp-folder-acts');
        if (!isPinned(f.path)) {
          const pinBtn = el('button', 'folder-pill-btn', '+ Ghim');
          pinBtn.type = 'button';
          pinBtn.title = 'Chỉ thêm vào thanh bên, chưa đổi phiên đang xem';
          pinBtn.addEventListener('click', () => pin(f.path));
          acts.append(pinBtn);
        }
        const inBtn = el('button', 'folder-pill-btn', '›');
        inBtn.type = 'button';
        inBtn.title = 'Mở xem thư mục con';
        inBtn.setAttribute('aria-label', 'Mở xem thư mục con của ' + f.name);
        inBtn.addEventListener('click', () => navigate(f.path));
        acts.append(inBtn);

        row.append(main, acts);
        return row;
      });
      if (!rows.length) {
        rows.push(el('div', 'vp-folder-empty', view.folders.length ? 'Không có thư mục nào khớp bộ lọc.' : 'Thư mục này không có thư mục con.'));
      }
      list.replaceChildren(...rows);
      list.scrollTop = 0;
    }

    async function navigate(dirPath, fallbackToDefault) {
      if (busy) return;
      setBusy(true, 'Đang đọc thư mục...');
      try {
        view = await browseFolders(dirPath);
      } catch (err) {
        if (fallbackToDefault && dirPath) {
          try { view = await browseFolders(''); } catch (err2) { setBusy(false, err2.message); return; }
        } else {
          setBusy(false, err.message);
          return;
        }
      }
      pathInput.value = view.path;
      filterInput.value = '';
      setBusy(false, view.folders.length + ' thư mục con · bấm tên để chuyển sang, bấm › để xem bên trong');
      upBtn.disabled = !(view.parent || parentOf(view.path));
      pickHereBtn.disabled = !view.path;
      renderRoots();
      renderList();
    }

    async function activatePath(dirPath) {
      if (busy || !dirPath) return;
      setBusy(true, 'Đang chuyển sang ' + baseName(dirPath) + '...');
      try {
        const res = await apiJson('/workspace/activate', { path: dirPath });
        const act = res && res.active;
        const project = act && act.path
          ? { id: act.id, name: act.name || baseName(act.path), path: act.path, mode: act.mode }
          : { name: baseName(dirPath), path: dirPath };
        if (res && Array.isArray(res.addedProjects)) {
          pinned = res.addedProjects;
          onListChange(pinned.slice());
        }
        close();
        onSelect(project, res);
      } catch (err) {
        setBusy(false, err.message);
      }
    }

    async function pin(dirPath) {
      if (busy) return;
      setBusy(true, 'Đang ghim ' + baseName(dirPath) + '...');
      try {
        const res = await apiJson('/workspace/projects/add', { path: dirPath });
        pinned = res.addedProjects || pinned || [];
        setBusy(false, 'Đã ghim "' + ((res.added && res.added.name) || baseName(dirPath)) + '" vào thanh bên.');
        renderPins();
        renderList();
        onListChange(pinned.slice());
      } catch (err) {
        setBusy(false, err.message);
      }
    }

    async function unpin(proj) {
      if (busy) return;
      setBusy(true, 'Đang gỡ ' + (proj.name || baseName(proj.path)) + '...');
      try {
        const res = await apiJson('/workspace/projects/remove', { id: proj.id || proj.path });
        pinned = res.addedProjects || [];
        setBusy(false, 'Đã gỡ "' + (proj.name || baseName(proj.path)) + '" khỏi thanh bên.');
        renderPins();
        renderList();
        onListChange(pinned.slice(), proj);
      } catch (err) {
        setBusy(false, err.message);
      }
    }

    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    }

    function close() {
      if (folderPickerClose !== close) return;
      folderPickerClose = null;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) prevFocus.focus();
    }

    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey, true);
    upBtn.addEventListener('click', () => {
      const par = view.parent || parentOf(view.path);
      if (par) navigate(par);
    });
    openBtn.addEventListener('click', () => {
      const v = pathInput.value.trim();
      if (v) navigate(v);
    });
    pathInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const v = pathInput.value.trim();
        if (v) navigate(v);
      }
    });
    filterInput.addEventListener('input', renderList);
    filterInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = filteredFolders()[0];
        if (first) {
          e.preventDefault();
          activatePath(first.path);
        }
      }
    });
    pickHereBtn.addEventListener('click', () => activatePath(view.path));

    folderPickerClose = close;
    renderPins();
    filterInput.focus();

    if (!pinned) {
      apiJson('/workspace/status')
        .then((ws) => { pinned = ws.addedProjects || []; renderPins(); renderList(); })
        .catch(() => { pinned = []; renderPins(); });
    }
    navigate(currentPath ? parentOf(currentPath) || currentPath : '', true);
    return close;
  }

  // ---------- CHẾ ĐỘ MÀU (FOLVRA VELLUM <-> STUDIO DARK) & STUDIO HUB POPUP ----------
  const PREF_KEY = 'vp-owner-prefs';
  function getPrefs() {
    const def = { sendKey: 'enter', hitl: true, worktree: true, showAuto: true };
    try {
      const parsed = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
      return {
        sendKey: parsed.sendKey === 'ctrl-enter' ? 'ctrl-enter' : 'enter',
        hitl: parsed.hitl !== false,
        worktree: parsed.worktree !== false,
        showAuto: parsed.showAuto !== false,
      };
    } catch {
      return def;
    }
  }

  function setPref(key, val) {
    const cur = getPrefs();
    cur[key] = val;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(cur)); } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vp-pref-change', { detail: { key, val, prefs: cur } }));
    }
    return cur;
  }

  let studioHubClose = null;

  function openStudioHub(opts = {}) {
    if (typeof document === 'undefined') return () => {};
    if (studioHubClose) studioHubClose();

    const onSelectProject = typeof opts.onSelectProject === 'function' ? opts.onSelectProject : null;
    const onClose = typeof opts.onClose === 'function' ? opts.onClose : () => {};
    const onOpenFolderPicker = typeof opts.onOpenFolderPicker === 'function' ? opts.onOpenFolderPicker : null;
    let projects = Array.isArray(opts.addedProjects) ? opts.addedProjects.slice() : null;
    const activeProject = opts.activeProject || null;
    const prevFocus = document.activeElement;

    const TABS = [
      { id: 'general', label: 'Cài đặt chung', kind: 'settings' },
      { id: '3d', label: 'Không gian 3D', kind: 'frame', href: '/index.html' },
      { id: 'council', label: 'Hội đồng Đàn Ong', kind: 'frame', href: '/hoi-dong.html' },
      { id: 'vault', label: 'Kho Antigravity', kind: 'frame', href: '/taikhoan.html' },
    ];
    let currentTab = TABS.some((t) => t.id === opts.tab) ? opts.tab : 'general';

    const backdrop = el('div', 'vp-hub-backdrop');
    const modal = el('div', 'vp-hub-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Bảng điều khiển Văn phòng AI');

    // Cột trái kiểu Settings / Workbench (Hình 3)
    const side = el('aside', 'vp-hub-side');
    side.append(el('div', 'vp-hub-sec-label', 'Văn phòng & Cài đặt'));
    const navButtons = new Map();
    for (const tab of TABS) {
      const btn = el('button', 'vp-hub-nav-btn');
      btn.type = 'button';
      btn.append(el('span', 'vp-hub-nav-text', tab.label));
      btn.addEventListener('click', () => activateTab(tab.id));
      navButtons.set(tab.id, btn);
      side.append(btn);
    }

    side.append(el('div', 'vp-hub-sec-label', 'Thư mục dự án'));
    const projBox = el('div', '');
    side.append(projBox);

    const addProjBtn = el('button', 'vp-hub-nav-btn');
    addProjBtn.type = 'button';
    addProjBtn.append(el('span', 'vp-hub-nav-text', '+ Chọn thư mục khác...'));
    addProjBtn.addEventListener('click', () => {
      close();
      if (onOpenFolderPicker) {
        onOpenFolderPicker();
      } else {
        openFolderPicker({
          addedProjects: projects || undefined,
          activeProject,
          onSelect: (proj, res) => { if (onSelectProject) onSelectProject(proj, res); },
        });
      }
    });
    side.append(addProjBtn);

    side.append(el('div', 'vp-hub-side-spacer'));

    const profile = el('div', 'vp-hub-profile');
    const cat = document.createElement('canvas');
    cat.className = 'cl-avatar-cat';
    cat.setAttribute('aria-hidden', 'true');
    mountMiniCatBadge(cat);
    const pMeta = el('div', 'vp-hub-profile-meta');
    pMeta.append(
      el('span', 'vp-hub-profile-name', 'Mèo Cà Vạt · Chủ VP'),
      el('span', 'vp-hub-profile-sub', '127.0.0.1 · Cục bộ')
    );
    profile.append(cat, pMeta);
    side.append(profile);

    // Cột phải
    const main = el('section', 'vp-hub-main');
    const topbar = el('div', 'vp-hub-topbar');
    const closeBtn = el('button', 'vp-hub-close', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Đóng bảng điều khiển');
    topbar.append(closeBtn);
    main.append(topbar);

    const settingsPane = el('div', 'vp-hub-settings');
    const frameWrap = el('div', 'vp-hub-frame-wrap');
    frameWrap.hidden = true;
    const frames = new Map();

    main.append(settingsPane, frameWrap);
    modal.append(side, main);
    backdrop.append(modal);
    document.body.append(backdrop);

    function renderSideProjects() {
      const list = projects || [];
      if (!list.length) {
        projBox.replaceChildren(el('div', 'vp-folder-empty', 'Chưa ghim thư mục nào'));
        return;
      }
      projBox.replaceChildren(...list.map((p) => {
        const isAct = activeProject && samePath(activeProject.path, p.path);
        const b = el('button', isAct ? 'vp-hub-nav-btn active' : 'vp-hub-nav-btn');
        b.type = 'button';
        b.title = p.path || '';
        b.append(el('span', 'vp-hub-nav-text', p.name || baseName(p.path)));
        b.addEventListener('click', async () => {
          try {
            const res = await apiJson('/workspace/activate', { path: p.path });
            close();
            if (onSelectProject) onSelectProject(res.active || p, res);
          } catch {}
        });
        return b;
      }));
    }

    function renderSettings() {
      const curWorld = document.documentElement.getAttribute('data-world') || 'folvra';
      const prefs = getPrefs();
      const i18n = typeof window !== 'undefined' ? window.VPI18n : null;
      const tr = (key, fb) => (i18n && typeof i18n.t === 'function' ? (i18n.t(key) !== key ? i18n.t(key) : fb) : fb);

      const header = el('div', '');
      header.append(
        el('h2', 'vp-hub-h1', tr('settings.title', 'Cài đặt chung')),
        el('p', 'vp-hub-lead', tr('settings.lead', 'Tùy chỉnh giao diện, cơ chế phê duyệt và phím tắt soạn thảo.'))
      );

      // 1. Giao diện (2 thẻ chọn)
      const gTheme = el('div', 'vp-hub-group');
      gTheme.append(el('div', 'vp-hub-group-title', tr('settings.theme', 'Chế độ giao diện')));
      const cards = el('div', 'vp-hub-cards');

      const makeChoice = (worldId, title, desc) => {
        const c = el('button', curWorld === worldId ? 'vp-hub-choice active' : 'vp-hub-choice');
        c.type = 'button';
        c.append(el('span', 'vp-hub-choice-title', title), el('span', 'vp-hub-choice-desc', desc));
        c.addEventListener('click', () => {
          if (window.VPUi && window.VPUi.applyWorld) window.VPUi.applyWorld(worldId);
          renderSettings();
        });
        return c;
      };
      cards.append(
        makeChoice('folvra', tr('settings.themeLight', 'Folvra Vellum'), tr('settings.themeLightDesc', 'Nền giấy sáng ấm, chữ tương phản cao, dịu mắt khi đọc lâu.')),
        makeChoice('claude-dark', tr('settings.themeDark', 'Studio Dark'), tr('settings.themeDarkDesc', 'Nền tối ấm cho lập trình, làm nổi bật thay đổi mã nguồn.'))
      );
      gTheme.append(cards);

      // 2. Quyền thực thi & An toàn
      const gPerm = el('div', 'vp-hub-group');
      gPerm.append(el('div', 'vp-hub-group-title', tr('settings.exec', 'Thực thi & Phê duyệt')));
      const makeToggleRow = (title, desc, prefKey) => {
        const row = el('div', 'vp-hub-row');
        const txt = el('div', 'vp-hub-row-text');
        txt.append(el('span', 'vp-hub-row-title', title), el('span', 'vp-hub-row-desc', desc));
        const sw = el('button', prefs[prefKey] ? 'rb-switch on' : 'rb-switch');
        sw.type = 'button';
        sw.setAttribute('role', 'switch');
        sw.setAttribute('aria-checked', prefs[prefKey] ? 'true' : 'false');
        sw.setAttribute('aria-label', title);
        sw.addEventListener('click', () => {
          setPref(prefKey, !getPrefs()[prefKey]);
          renderSettings();
        });
        row.append(txt, sw);
        return row;
      };
      gPerm.append(
        makeToggleRow(tr('settings.hitl', 'Chủ duyệt trước khi áp dụng'), tr('settings.hitlDesc', 'Dừng lại chờ bạn phê duyệt trước khi gộp nhánh hoặc áp dụng thay đổi.'), 'hitl'),
        makeToggleRow(tr('settings.worktree', 'Cô lập bằng Git Worktree'), tr('settings.worktreeDesc', 'Tạo worktree riêng cho mỗi phiên mới để bảo toàn nhánh chính.'), 'worktree'),
        makeToggleRow(tr('settings.showAuto', 'Hiển thị phiên tự động'), tr('settings.showAutoDesc', 'Hiện cả các phiên chạy nền trong danh sách dự án.'), 'showAuto')
      );

      // 3. Ô nhập tin nhắn (Enter | Ctrl+Enter)
      const gInput = el('div', 'vp-hub-group');
      gInput.append(el('div', 'vp-hub-group-title', tr('settings.input', 'Ô nhập tin nhắn')));
      const sendRow = el('div', 'vp-hub-row');
      const sTxt = el('div', 'vp-hub-row-text');
      sTxt.append(
        el('span', 'vp-hub-row-title', tr('settings.sendKey', 'Phím gửi tin nhắn')),
        el('span', 'vp-hub-row-desc', tr('settings.sendKeyDesc', 'Chọn tổ hợp phím gửi trong khung chat và màn hình tạo phiên.'))
      );
      const seg = el('div', 'vp-hub-seg');
      for (const [val, lbl] of [['enter', 'Enter'], ['ctrl-enter', 'Ctrl+Enter']]) {
        const b = el('button', prefs.sendKey === val ? 'active' : '', lbl);
        b.type = 'button';
        b.addEventListener('click', () => {
          setPref('sendKey', val);
          renderSettings();
        });
        seg.append(b);
      }
      sendRow.append(sTxt, seg);
      gInput.append(sendRow);

      // 4. Ngôn ngữ hiển thị (gộp gọn vào nhóm Giao diện để tránh lặp tiêu đề và đỡ cuộn)
      const curLang = (() => {
        if (i18n && typeof i18n.getLang === 'function') return i18n.getLang();
        try { return localStorage.getItem('vp-lang') === 'en' ? 'en' : 'vi'; } catch { return 'vi'; }
      })();
      const langRow = el('div', 'vp-hub-row');
      const lTxt = el('div', 'vp-hub-row-text');
      lTxt.append(
        el('span', 'vp-hub-row-title', tr('settings.language', 'Ngôn ngữ hiển thị')),
        el('span', 'vp-hub-row-desc', tr('settings.languageDesc', 'Áp dụng ngay cho toàn bộ giao diện, không cần tải lại trang.'))
      );
      const langSeg = el('div', 'vp-hub-seg');
      langSeg.setAttribute('role', 'group');
      langSeg.setAttribute('aria-label', tr('settings.language', 'Ngôn ngữ hiển thị'));
      for (const [val, lbl] of [['vi', tr('settings.langVi', 'Tiếng Việt')], ['en', tr('settings.langEn', 'English')]]) {
        const b = el('button', curLang === val ? 'active' : '', lbl);
        b.type = 'button';
        b.setAttribute('aria-pressed', curLang === val ? 'true' : 'false');
        b.addEventListener('click', () => {
          const lib = window.VPI18n;
          if (lib && typeof lib.setLang === 'function') {
            lib.setLang(val);
          } else {
            try { localStorage.setItem('vp-lang', val); } catch {}
            document.documentElement.lang = val;
            window.dispatchEvent(new CustomEvent('vp-lang-change', { detail: { lang: val, changed: true } }));
          }
          renderSettings();
        });
        langSeg.append(b);
      }
      langRow.append(lTxt, langSeg);
      gTheme.append(langRow);

      settingsPane.replaceChildren(header, gTheme, gPerm, gInput);
    }

    function activateTab(tabId) {
      currentTab = tabId;
      for (const [id, b] of navButtons.entries()) {
        b.classList.toggle('active', id === tabId);
      }
      const tab = TABS.find((t) => t.id === tabId) || TABS[0];
      if (tab.kind === 'settings') {
        settingsPane.hidden = false;
        frameWrap.hidden = true;
        renderSettings();
        return;
      }

      settingsPane.hidden = true;
      frameWrap.hidden = false;

      for (const [id, fr] of frames.entries()) {
        fr.hidden = id !== tab.id;
      }
      if (!frames.has(tab.id)) {
        const fr = document.createElement('iframe');
        fr.className = 'vp-hub-frame';
        fr.title = tab.label;
        const w = document.documentElement.getAttribute('data-world') || 'folvra';
        fr.src = tab.href + '?embed=1&world=' + encodeURIComponent(w);
        frames.set(tab.id, fr);
        frameWrap.append(fr);
      }
    }

    function syncFramesTheme(e) {
      const world = (e && e.detail && e.detail.world) || document.documentElement.getAttribute('data-world') || 'folvra';
      for (const fr of frames.values()) {
        try {
          if (fr.contentWindow) fr.contentWindow.postMessage({ type: 'vp-set-world', world }, window.location.origin);
        } catch {}
      }
    }

    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    }

    function onHubMessage(e) {
      if (e.origin !== window.location.origin || !e.data) return;
      if (e.data.type === 'vp-hub-nav' && e.data.tab) {
        activateTab(e.data.tab);
      } else if (e.data.type === 'vp-hub-close') {
        const nextHref = typeof e.data.href === 'string' ? e.data.href : '';
        close();
        if (nextHref && nextHref.startsWith('/')) {
          const curPath = window.location.pathname;
          if (nextHref !== curPath) window.location.href = nextHref;
        }
      }
    }

    function close() {
      if (studioHubClose !== close) return;
      studioHubClose = null;
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('vp-world-change', syncFramesTheme);
      window.removeEventListener('message', onHubMessage);
      backdrop.remove();
      if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) prevFocus.focus();
      onClose();
    }

    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('vp-world-change', syncFramesTheme);
    window.addEventListener('message', onHubMessage);

    studioHubClose = close;
    renderSideProjects();
    activateTab(currentTab);

    if (!projects) {
      apiJson('/workspace/status')
        .then((ws) => { projects = ws.addedProjects || []; renderSideProjects(); })
        .catch(() => { projects = []; renderSideProjects(); });
    }
    return close;
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('embed') === '1') {
      document.documentElement.classList.add('is-embedded');
      document.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
        const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a) return;
        const raw = a.getAttribute('href') || '';
        if (!raw.startsWith('/')) return;
        const pathOnly = raw.split(/[?#]/)[0];
        const tabMap = { '/index.html': '3d', '/hoi-dong.html': 'council', '/taikhoan.html': 'vault' };
        if (tabMap[pathOnly]) {
          e.preventDefault();
          try { window.parent.postMessage({ type: 'vp-hub-nav', tab: tabMap[pathOnly] }, window.location.origin); } catch {}
        } else if (pathOnly === '/phien.html' || pathOnly === '/phien-moi.html') {
          e.preventDefault();
          try { window.parent.postMessage({ type: 'vp-hub-close', href: raw }, window.location.origin); } catch {}
        }
      });
    }
    const urlWorld = params.get('world');
    const savedWorld = (() => {
      try { return localStorage.getItem('vp-world'); } catch { return null; }
    })();
    const initialWorld = VALID.includes(urlWorld)
      ? urlWorld
      : VALID.includes(savedWorld)
        ? savedWorld
        : (document.documentElement.getAttribute('data-world') || 'folvra');

    const applyWorld = (world) => {
      const w = VALID.includes(world) ? world : 'folvra';
      document.documentElement.setAttribute('data-world', w);
      try { localStorage.setItem('vp-world', w); } catch {}
      for (const btn of document.querySelectorAll('.world-btn[data-set-world]')) {
        btn.classList.toggle('active', btn.getAttribute('data-set-world') === w);
      }
      window.dispatchEvent(new CustomEvent('vp-world-change', { detail: { world: w } }));
    };

    applyWorld(initialWorld);

    window.addEventListener('message', (e) => {
      if (e.origin === window.location.origin && e.data && e.data.type === 'vp-set-world') {
        applyWorld(e.data.world);
      }
    });
    window.addEventListener('storage', (e) => {
      if (e.key === 'vp-world' && e.newValue) applyWorld(e.newValue);
    });

    window.VPUi = {
      el,
      apiJson,
      normSearch,
      applyWorld,
      mountPerchedCat,
      mountMiniCatBadge,
      openFolderPicker,
      openStudioHub,
      getPrefs,
      setPref,
      samePath,
      PAGES,
    };

    window.addEventListener('DOMContentLoaded', () => {
      applyWorld(document.documentElement.getAttribute('data-world') || initialWorld);

      for (const btn of document.querySelectorAll('.world-btn[data-set-world]')) {
        btn.addEventListener('click', () => applyWorld(btn.getAttribute('data-set-world')));
      }

      // Tự động gắn linh vật Mèo Cà Vạt trên trang
      for (const c of document.querySelectorAll('[data-tie-cat="perched"]')) mountPerchedCat(c);
      for (const c of document.querySelectorAll('[data-tie-cat="mini"]')) mountMiniCatBadge(c);

      // 1. ReactBits SpotlightCard 80px quadratic proximity
      const PROXIMITY = 80;
      window.addEventListener('pointermove', (e) => {
        for (const card of document.querySelectorAll('.rb-spotlight')) {
          const r = card.getBoundingClientRect();
          const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right);
          const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
          const dist = Math.hypot(dx, dy);
          if (dist <= PROXIMITY) {
            const t = 1 - dist / PROXIMITY;
            card.style.setProperty('--mx', Math.round(e.clientX - r.left) + 'px');
            card.style.setProperty('--my', Math.round(e.clientY - r.top) + 'px');
            card.style.setProperty('--spot-alpha', (t * t).toFixed(3));
          } else {
            card.style.setProperty('--spot-alpha', '0');
          }
        }
      });

      // 2. ReactBits Dock magnification physics
      for (const dock of document.querySelectorAll('.rb-dock')) {
        const items = Array.from(dock.querySelectorAll('.rb-dock-item'));
        dock.addEventListener('pointermove', (e) => {
          for (const item of items) {
            const r = item.getBoundingClientRect();
            const cx = r.left + r.width * 0.5;
            const d = Math.abs(e.clientX - cx);
            const ratio = Math.max(0, 1 - d / 170);
            const smooth = ratio * ratio * (3 - 2 * ratio);
            const sz = 46 + smooth * 18;
            item.style.setProperty('--dock-sz', sz.toFixed(1) + 'px');
          }
        });
        dock.addEventListener('pointerleave', () => {
          for (const item of items) item.style.setProperty('--dock-sz', '46px');
        });
      }

      // 3. ReactBits Pro Segmented Radio Groups
      for (const grp of document.querySelectorAll('.rb-seg-group')) {
        const btns = Array.from(grp.querySelectorAll('.rb-seg-btn'));
        for (const b of btns) {
          b.addEventListener('click', () => {
            for (const other of btns) {
              other.classList.toggle('active', other === b);
              other.setAttribute('aria-checked', other === b ? 'true' : 'false');
            }
          });
        }
      }

      // 4. ReactBits PixelCard Shimmer
      function bindPixelHost(host) {
        if (host.dataset.pixelBound === '1') return;
        host.dataset.pixelBound = '1';
        const cvs = document.createElement('canvas');
        cvs.className = 'rb-pixel-canvas';
        cvs.setAttribute('aria-hidden', 'true');
        host.prepend(cvs);
        const ctx = cvs.getContext('2d');
        let cells = new Float32Array(0);
        let cols = 0, rows = 0, active = false, raf = 0;

        const resize = () => {
          const r = host.getBoundingClientRect();
          cvs.width = Math.max(1, Math.floor(r.width));
          cvs.height = Math.max(1, Math.floor(r.height));
          cols = Math.ceil(cvs.width / 7);
          rows = Math.ceil(cvs.height / 7);
          cells = new Float32Array(cols * rows);
        };
        resize();

        const draw = () => {
          ctx.clearRect(0, 0, cvs.width, cvs.height);
          const dark = document.documentElement.getAttribute('data-world') === 'claude-dark';
          const palette = dark ? ['#d97757', '#dea03c', '#5c564c'] : ['#ad4324', '#d4912a', '#b8ad9b'];
          let any = false;
          for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
              const idx = y * cols + x;
              const target = active ? (((x * 17 + y * 31) % 7 === 0) ? 0.55 : 0.14) : 0;
              cells[idx] += (target - cells[idx]) * 0.12;
              if (cells[idx] > 0.02) {
                any = true;
                ctx.globalAlpha = cells[idx];
                ctx.fillStyle = palette[(x + y) % palette.length];
                ctx.fillRect(x * 7 + 2, y * 7 + 2, 2, 2);
              }
            }
          }
          ctx.globalAlpha = 1;
          if (active || any) raf = requestAnimationFrame(draw);
          else raf = 0;
        };

        host.addEventListener('pointerenter', () => {
          resize();
          active = true;
          if (!raf) raf = requestAnimationFrame(draw);
        });
        host.addEventListener('pointerleave', () => {
          active = false;
          if (!raf) raf = requestAnimationFrame(draw);
        });
      }
      window.VPUi.bindPixelHost = bindPixelHost;
      for (const h of document.querySelectorAll('.rb-pixel-host')) bindPixelHost(h);

      // 4b. Clean-room Glide Select — thay thế toàn bộ native <select> bằng popover nổi có glider trượt mượt
      let activeGlideCloser = null;

      function enhanceSelect(selectEl, opts = {}) {
        if (!selectEl || selectEl.tagName !== 'SELECT') return null;
        if (selectEl._vpGlide) {
          if (opts && Object.keys(opts).length) Object.assign(selectEl._vpGlide.opts, opts);
          selectEl._vpGlide.sync();
          return selectEl._vpGlide;
        }

        const cfg = Object.assign({
          variant: selectEl.classList.contains('ctrl-pill-select')
            ? 'composer'
            : (selectEl.classList.contains('bp-viewport') ? 'compact' : 'field'),
          preferUp: selectEl.classList.contains('ctrl-pill-select'),
          minWidth: 210,
          heading: '',
          searchable: 'auto',
        }, opts || {});

        const wrap = el('div', 'vp-gs-wrap vp-gs-' + cfg.variant);
        if (selectEl.classList.contains('acc-select') || selectEl.classList.contains('pro-field')) {
          wrap.classList.add('vp-gs-block');
        }
        if (selectEl.parentNode) {
          selectEl.parentNode.insertBefore(wrap, selectEl);
        }
        selectEl.classList.add('vp-native-select-hidden');
        selectEl.tabIndex = -1;
        selectEl.setAttribute('aria-hidden', 'true');

        const trigger = el('button', 'vp-gs-trigger');
        trigger.type = 'button';
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        const ariaLbl = selectEl.getAttribute('aria-label') || selectEl.getAttribute('title');
        if (ariaLbl) trigger.setAttribute('aria-label', ariaLbl);
        if (selectEl.title) trigger.title = selectEl.title;

        const trigLead = el('span', 'vp-gs-lead');
        trigLead.hidden = true;
        const trigPrefix = el('span', 'vp-gs-prefix');
        trigPrefix.hidden = true;
        const trigLabel = el('span', 'vp-gs-label');
        const trigBadge = el('span', 'vp-gs-badge');
        trigBadge.hidden = true;
        const trigChev = el('span', 'vp-gs-chev');
        trigChev.setAttribute('aria-hidden', 'true');
        trigger.append(trigLead, trigPrefix, trigLabel, trigBadge, trigChev);
        wrap.append(selectEl, trigger);

        let menuEl = null;
        let closeTimer = 0;
        let focusIdx = -1;
        let visibleRows = [];
        let gliderEl = null;
        let listEl = null;
        let searchEl = null;
        let onDocDown = null;
        let onWinShift = null;

        function readOptions() {
          return Array.from(selectEl.options || []).map((o, idx) => ({
            idx,
            value: o.value,
            rawText: o.textContent || '',
            title: o.getAttribute('data-title') || o.textContent || '',
            triggerText: o.getAttribute('data-trigger') || o.getAttribute('data-title') || o.textContent || '',
            prefix: o.getAttribute('data-prefix') || '',
            sub: o.getAttribute('data-sub') || '',
            tag: o.getAttribute('data-tag') || '',
            tagTone: o.getAttribute('data-tag-tone') || 'neutral',
            dot: o.getAttribute('data-dot') || '',
            glyph: o.getAttribute('data-glyph') || '',
            group: o.getAttribute('data-group') || '',
            disabled: !!o.disabled,
            selected: o.value === selectEl.value && (selectEl.selectedIndex === idx || selectEl.selectedIndex < 0),
          }));
        }

        function syncTrigger() {
          const items = readOptions();
          const cur = items.find((it) => it.idx === selectEl.selectedIndex)
            || items.find((it) => it.value === selectEl.value)
            || items[0]
            || null;

          trigger.disabled = !!selectEl.disabled;
          wrap.classList.toggle('is-disabled', !!selectEl.disabled);

          if (!cur) {
            trigLead.hidden = true;
            trigPrefix.hidden = true;
            trigLabel.textContent = '—';
            trigBadge.hidden = true;
            return;
          }

          if (cur.glyph) {
            trigLead.className = 'vp-gs-lead vp-gs-glyph' + (cur.dot ? ' tone-' + cur.dot : '');
            trigLead.textContent = cur.glyph;
            trigLead.hidden = false;
          } else if (cur.dot) {
            trigLead.className = 'vp-gs-lead vp-gs-dot tone-' + cur.dot;
            trigLead.textContent = '';
            trigLead.hidden = false;
          } else {
            trigLead.hidden = true;
            trigLead.textContent = '';
          }

          if (cur.prefix) {
            trigPrefix.textContent = cur.prefix;
            trigPrefix.hidden = false;
          } else {
            trigPrefix.textContent = '';
            trigPrefix.hidden = true;
          }

          trigLabel.textContent = cur.triggerText;

          if (cur.tag && cfg.showTriggerTag !== false && cfg.variant === 'composer' && cur.glyph) {
            trigBadge.textContent = cur.tag;
            trigBadge.className = 'vp-gs-badge tone-' + cur.tagTone;
            trigBadge.hidden = false;
          } else {
            trigBadge.hidden = true;
            trigBadge.textContent = '';
          }
        }

        function moveGlider(rowEl, resting) {
          if (!gliderEl || !listEl) return;
          if (!rowEl || rowEl.hidden) {
            gliderEl.style.opacity = '0';
            return;
          }
          const top = rowEl.offsetTop;
          const h = rowEl.offsetHeight;
          if (!h) return;
          gliderEl.style.height = h + 'px';
          gliderEl.style.transform = 'translateY(' + top + 'px)';
          gliderEl.style.opacity = resting ? '0.58' : '1';
          gliderEl.classList.toggle('is-resting', !!resting);
        }

        function positionMenu() {
          if (!menuEl || !trigger.isConnected) return;
          const rect = trigger.getBoundingClientRect();
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const margin = 10;
          const gap = 6;
          const targetW = Math.min(Math.max(rect.width, cfg.minWidth || 210), Math.min(360, vw - margin * 2));
          menuEl.style.width = Math.round(targetW) + 'px';

          const menuH = Math.min(menuEl.scrollHeight || 280, 380);
          const spaceAbove = rect.top - margin - gap;
          const spaceBelow = vh - rect.bottom - margin - gap;
          const openUp = cfg.preferUp
            ? (spaceAbove >= Math.min(menuH, 160) || spaceAbove > spaceBelow)
            : (spaceBelow < Math.min(menuH, 180) && spaceAbove > spaceBelow);

          const maxListH = Math.max(120, Math.min(340, (openUp ? spaceAbove : spaceBelow) - 48));
          if (listEl) listEl.style.maxHeight = Math.round(maxListH) + 'px';

          const finalH = menuEl.offsetHeight || Math.min(menuH, maxListH + 48);
          let left = rect.left;
          if (left + targetW > vw - margin) left = vw - margin - targetW;
          if (left < margin) left = margin;

          let top = openUp ? (rect.top - finalH - gap) : (rect.bottom + gap);
          if (top < margin) top = margin;
          if (top + finalH > vh - margin) top = Math.max(margin, vh - margin - finalH);

          menuEl.style.left = Math.round(left) + 'px';
          menuEl.style.top = Math.round(top) + 'px';
          menuEl.classList.toggle('is-up', openUp);
        }

        function closeMenu(restoreFocus) {
          if (!menuEl) return;
          const closing = menuEl;
          menuEl = null;
          gliderEl = null;
          listEl = null;
          searchEl = null;
          visibleRows = [];
          focusIdx = -1;
          if (activeGlideCloser === closeMenu) activeGlideCloser = null;
          wrap.classList.remove('is-open');
          trigger.setAttribute('aria-expanded', 'false');

          if (onDocDown) {
            document.removeEventListener('mousedown', onDocDown, true);
            onDocDown = null;
          }
          if (onWinShift) {
            window.removeEventListener('resize', onWinShift);
            window.removeEventListener('scroll', onWinShift, true);
            onWinShift = null;
          }

          closing.classList.remove('is-visible');
          closing.classList.add('is-closing');
          clearTimeout(closeTimer);
          closeTimer = window.setTimeout(() => {
            if (closing.parentNode) closing.parentNode.removeChild(closing);
          }, 135);

          if (restoreFocus && trigger.isConnected) {
            try { trigger.focus(); } catch {}
          }
        }

        function commitValue(val) {
          const prev = selectEl.value;
          selectEl.value = val;
          syncTrigger();
          closeMenu(true);
          if (selectEl.value !== prev) {
            selectEl.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }

        function setFocusedRow(nextIdx, scrollIt) {
          if (!visibleRows.length) {
            focusIdx = -1;
            moveGlider(null, false);
            return;
          }
          const clamped = ((nextIdx % visibleRows.length) + visibleRows.length) % visibleRows.length;
          focusIdx = clamped;
          for (let i = 0; i < visibleRows.length; i++) {
            visibleRows[i].classList.toggle('is-focused', i === focusIdx);
          }
          const row = visibleRows[focusIdx];
          moveGlider(row, false);
          if (scrollIt && row && typeof row.scrollIntoView === 'function') {
            row.scrollIntoView({ block: 'nearest' });
          }
        }

        function renderRows(queryText) {
          if (!listEl) return;
          const q = normSearch(queryText || '');
          const items = readOptions().filter((it) => {
            if (!q) return true;
            return normSearch(it.title + ' ' + it.sub + ' ' + it.tag + ' ' + it.value).includes(q);
          });

          listEl.replaceChildren();
          gliderEl = el('div', 'vp-gs-glider');
          gliderEl.setAttribute('aria-hidden', 'true');
          listEl.append(gliderEl);

          if (!items.length) {
            const empty = el('div', 'vp-gs-empty', 'Không tìm thấy mục phù hợp');
            listEl.append(empty);
            visibleRows = [];
            focusIdx = -1;
            return;
          }

          let selectedRowIdx = 0;
          const distinctGroups = new Set(items.map((it) => it.group).filter(Boolean));
          const showGroups = distinctGroups.size >= 2;
          let lastGroup = '';

          visibleRows = items.map((it, rowPos) => {
            if (showGroups && it.group && it.group !== lastGroup) {
              if (lastGroup) listEl.append(el('div', 'vp-gs-group-sep'));
              listEl.append(el('div', 'vp-gs-group', it.group));
              lastGroup = it.group;
            }
            const btn = el('button', it.sub ? 'vp-gs-opt' : 'vp-gs-opt is-compact');
            btn.type = 'button';
            btn.setAttribute('role', 'option');
            btn.setAttribute('aria-selected', it.selected ? 'true' : 'false');
            if (it.selected) {
              btn.classList.add('is-selected');
              selectedRowIdx = rowPos;
            }
            if (it.disabled) {
              btn.disabled = true;
              btn.classList.add('is-disabled');
            }

            if (it.glyph) {
              const g = el('span', 'vp-gs-opt-glyph' + (it.dot ? ' tone-' + it.dot : ''), it.glyph);
              btn.append(g);
            } else if (it.dot) {
              const d = el('span', 'vp-gs-opt-dot tone-' + it.dot);
              btn.append(d);
            }

            const body = el('span', 'vp-gs-opt-body');
            body.append(el('span', 'vp-gs-opt-title', it.title));
            if (it.sub) body.append(el('span', 'vp-gs-opt-sub', it.sub));
            btn.append(body);

            const right = el('span', 'vp-gs-opt-right');
            if (it.tag) right.append(el('span', 'vp-gs-tag tone-' + it.tagTone, it.tag));
            const chk = el('span', 'vp-gs-check');
            chk.setAttribute('aria-hidden', 'true');
            right.append(chk);
            btn.append(right);

            btn.addEventListener('pointerenter', () => {
              if (!it.disabled) setFocusedRow(rowPos, false);
            });
            btn.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!it.disabled) commitValue(it.value);
            });
            listEl.append(btn);
            return btn;
          });

          focusIdx = selectedRowIdx;
          const activeRow = visibleRows[selectedRowIdx] || visibleRows[0];
          requestAnimationFrame(() => {
            if (activeRow && listEl && listEl.isConnected) {
              moveGlider(activeRow, true);
              if (typeof activeRow.scrollIntoView === 'function') {
                activeRow.scrollIntoView({ block: 'nearest' });
              }
            }
          });
        }

        function handleMenuKeydown(e) {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeMenu(true);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setFocusedRow(focusIdx + 1, true);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setFocusedRow(focusIdx - 1, true);
          } else if (e.key === 'Home') {
            e.preventDefault();
            setFocusedRow(0, true);
          } else if (e.key === 'End') {
            e.preventDefault();
            setFocusedRow(visibleRows.length - 1, true);
          } else if (e.key === 'Enter' || (e.key === ' ' && document.activeElement !== searchEl)) {
            e.preventDefault();
            if (visibleRows[focusIdx]) visibleRows[focusIdx].click();
          } else if (e.key === 'Tab') {
            closeMenu(false);
          }
        }

        function openMenu() {
          if (trigger.disabled) return;
          if (menuEl) {
            closeMenu(false);
            return;
          }
          if (activeGlideCloser && activeGlideCloser !== closeMenu) {
            activeGlideCloser(false);
          }
          activeGlideCloser = closeMenu;

          const allItems = readOptions();
          const wantSearch = cfg.searchable === true || (cfg.searchable === 'auto' && allItems.length >= 12);

          menuEl = el('div', 'vp-gs-menu');
          menuEl.setAttribute('role', 'listbox');
          if (ariaLbl) menuEl.setAttribute('aria-label', ariaLbl);

          if (cfg.heading) {
            const head = el('div', 'vp-gs-heading', cfg.heading);
            menuEl.append(head);
          }

          if (wantSearch) {
            const sw = el('div', 'vp-gs-search-wrap');
            searchEl = el('input', 'vp-gs-search');
            searchEl.type = 'search';
            searchEl.autocomplete = 'off';
            searchEl.spellcheck = false;
            searchEl.placeholder = 'Lọc nhanh…';
            searchEl.setAttribute('aria-label', 'Lọc nhanh danh sách');
            searchEl.addEventListener('input', () => {
              renderRows(searchEl.value);
              positionMenu();
            });
            searchEl.addEventListener('keydown', handleMenuKeydown);
            sw.append(searchEl);
            menuEl.append(sw);
          }

          listEl = el('div', 'vp-gs-list');
          listEl.tabIndex = -1;
          listEl.addEventListener('keydown', handleMenuKeydown);
          listEl.addEventListener('pointerleave', () => {
            const selRow = visibleRows.find((r) => r.classList.contains('is-selected')) || visibleRows[focusIdx];
            if (selRow) moveGlider(selRow, true);
          });
          menuEl.append(listEl);

          renderRows('');
          document.body.append(menuEl);
          positionMenu();

          wrap.classList.add('is-open');
          trigger.setAttribute('aria-expanded', 'true');
          requestAnimationFrame(() => {
            if (!menuEl) return;
            positionMenu();
            menuEl.classList.add('is-visible');
            if (searchEl) searchEl.focus();
            else if (listEl) listEl.focus();
          });

          onDocDown = (e) => {
            if (!menuEl) return;
            if (menuEl.contains(e.target) || wrap.contains(e.target)) return;
            closeMenu(false);
          };
          onWinShift = (e) => {
            if (menuEl && e && e.type === 'scroll' && menuEl.contains(e.target)) return;
            closeMenu(false);
          };
          document.addEventListener('mousedown', onDocDown, true);
          window.addEventListener('resize', onWinShift);
          window.addEventListener('scroll', onWinShift, true);
        }

        trigger.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openMenu();
        });
        trigger.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openMenu();
          }
        });

        selectEl.addEventListener('change', syncTrigger);
        const mo = new MutationObserver(() => syncTrigger());
        mo.observe(selectEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'data-title', 'data-sub', 'data-tag', 'data-dot', 'data-glyph'] });

        const api = {
          opts: cfg,
          wrap,
          trigger,
          sync: syncTrigger,
          open: openMenu,
          close: closeMenu,
          destroy() {
            closeMenu(false);
            mo.disconnect();
          },
        };
        selectEl._vpGlide = api;
        syncTrigger();
        return api;
      }

      function syncSelect(selectEl) {
        if (selectEl && selectEl._vpGlide) selectEl._vpGlide.sync();
      }

      function enhanceAllSelects(scope) {
        const rootNode = scope || document;
        for (const s of rootNode.querySelectorAll('select:not([data-native-select="1"])')) {
          enhanceSelect(s);
        }
      }

      window.VPUi.enhanceSelect = enhanceSelect;
      window.VPUi.syncSelect = syncSelect;
      window.VPUi.enhanceAllSelects = enhanceAllSelects;
      enhanceAllSelects(document);

      // 4c. Vòng hạn mức kiểu Claude + Popover nổi thanh 5h & Tuần (7 ngày) khi rê chuột
      const QRING_CIRC = 2 * Math.PI * 7.8; // ~49.01 cho circle r=7.8
      const QRING_GLYPHS = { antigravity: 'A', gemini: 'G', claude: '✻', codex: '◈' };

      function fmtTokCompact(n) {
        const v = Number(n) || 0;
        if (v >= 1e9) return (v / 1e9).toFixed(2).replace('.', ',') + ' tỷ';
        if (v >= 1e6) return (v / 1e6).toFixed(1).replace('.', ',') + ' triệu';
        if (v >= 1e3) return (v / 1e3).toFixed(1).replace('.0', '').replace('.', ',') + ' nghìn';
        return v.toLocaleString('vi-VN');
      }

      function bindQuotaRing(btnEl, getSlotFn) {
        if (!btnEl) return null;
        if (btnEl._vpQuotaRing) {
          if (typeof getSlotFn === 'function') btnEl._vpQuotaRing.setGetter(getSlotFn);
          return btnEl._vpQuotaRing;
        }

        let slotGetter = typeof getSlotFn === 'function' ? getSlotFn : null;
        let currentSlot = null;
        let popEl = null;
        let pinned = false;
        let hideTimer = 0;
        let removeTimer = 0;
        let onDocDown = null;
        let onEsc = null;

        function resolveSlot() {
          const fromFn = slotGetter ? slotGetter() : null;
          return fromFn || currentSlot || null;
        }

        function toneForPct(pct, ready) {
          if (!ready) return 'terra';
          if (pct <= 20) return 'terra';
          if (pct <= 55) return 'amber';
          return 'sage';
        }

        function paintRing(slot) {
          currentSlot = slot || null;
          const arc = btnEl.querySelector('.vp-qring-arc');
          const ready = !!(slot && slot.authReady !== false && !slot.hostLoggedOut);
          let pct = 0;
          let tone = 'neutral';
          if (slot) {
            if (!ready) {
              pct = 0;
              tone = 'terra';
            } else if (slot.hasNumericQuota !== false && Number.isFinite(Number(slot.remaining5hPct))) {
              pct = Math.max(0, Math.min(100, Math.round(Number(slot.remaining5hPct))));
              tone = toneForPct(pct, true);
            } else {
              pct = 100;
              tone = 'sage';
            }
          }
          btnEl.classList.remove('tone-sage', 'tone-amber', 'tone-terra', 'tone-neutral');
          btnEl.classList.add('tone-' + tone);
          if (arc) {
            const shownPct = ready ? Math.max(pct, pct > 0 ? 6 : 0) : 0;
            arc.style.strokeDasharray = QRING_CIRC.toFixed(2);
            arc.style.strokeDashoffset = (QRING_CIRC * (1 - shownPct / 100)).toFixed(2);
          }
          const summary = !slot
            ? 'Hạn mức tài khoản (rê chuột để xem 5h & tuần)'
            : (!ready
              ? `${slot.name}: Chưa đăng nhập OAuth`
              : `${slot.name} · 5h: ${slot.hasNumericQuota !== false ? pct + '%' : 'Sẵn sàng'} · 7 ngày: ${Number.isFinite(Number(slot.remaining7dPct)) ? Math.round(Number(slot.remaining7dPct)) + '%' : '—'}`);
          btnEl.setAttribute('aria-label', summary);
          btnEl.removeAttribute('title');
          if (popEl) fillPopover(popEl, slot);
        }

        function makeBarRow({ label, pct, resetText, detailText, estimated, ready, known }) {
          const safePct = known && ready ? Math.max(0, Math.min(100, Math.round(Number(pct) || 0))) : 0;
          const tone = !ready ? 'terra' : (known ? toneForPct(safePct, true) : 'sage');

          const row = el('div', 'vp-qpop-row');
          const top = el('div', 'vp-qpop-row-top');
          const left = el('span', 'vp-qpop-lbl');
          left.append(el('i', 'vp-qpop-dot tone-' + tone), document.createTextNode(label));

          const right = el('span', 'vp-qpop-val');
          if (!ready) {
            right.append(el('strong', 'tone-terra', 'Chưa đăng nhập'));
          } else if (known) {
            right.append(el('strong', 'tone-' + tone, (estimated ? '~' : '') + safePct + '%'));
            if (resetText) right.append(el('span', 'vp-qpop-reset', resetText));
          } else {
            right.append(el('strong', 'tone-sage', 'Sẵn sàng'));
            if (detailText) right.append(el('span', 'vp-qpop-reset', detailText));
          }
          top.append(left, right);

          const track = el('div', 'vp-qpop-track');
          const fill = el('i', 'vp-qpop-fill tone-' + tone);
          fill.style.width = (!ready ? 0 : (known ? Math.max(safePct, safePct > 0 ? 3 : 0) : 100)) + '%';
          track.append(fill);

          row.append(top, track);
          if (detailText && known && ready) {
            row.append(el('div', 'vp-qpop-sub', detailText));
          }
          return row;
        }

        function fillPopover(node, slot) {
          node.replaceChildren();
          if (!slot) {
            node.append(
              el('div', 'vp-qpop-empty', 'Chưa chọn tài khoản AI. Mở Kho Antigravity để kết nối OAuth cục bộ.')
            );
            return;
          }

          const ready = slot.authReady !== false && !slot.hostLoggedOut;
          const known = slot.hasNumericQuota !== false && slot.quotaKnown !== false;
          const isEst = slot.quotaSource === 'estimated_logs';
          const hasExtra = Array.isArray(slot.extraQuotas) && slot.extraQuotas.length > 0;

          // 1. Tiêu đề tài khoản
          const head = el('div', 'vp-qpop-head');
          const idBox = el('div', 'vp-qpop-id');
          const glyph = el('span', 'vp-gs-opt-glyph tone-' + toneForPct(slot.remaining5hPct ?? 100, ready), QRING_GLYPHS[slot.family] || 'A');
          const titleWrap = el('div', 'vp-qpop-title-wrap');
          const nameLine = el('div', 'vp-qpop-name');
          nameLine.append(el('span', '', slot.name));
          if (slot.planLabel) nameLine.append(el('span', 'vp-gs-tag tone-terra', slot.planLabel));
          const metaLine = el('div', 'vp-qpop-meta', `${slot.modelLabel || '—'} · ${slot.effort || 'High'}`);
          titleWrap.append(nameLine, metaLine);
          idBox.append(glyph, titleWrap);

          const srcTag = el(
            'span',
            'vp-gs-tag ' + (slot.quotaSource === 'live_cli' ? 'tone-sage' : 'tone-neutral'),
            slot.quotaSource === 'live_cli' ? 'CLI live' : (isEst ? 'Ước tính' : (ready ? 'OAuth' : 'Offline'))
          );
          head.append(idBox, srcTag);

          // 2. Các thanh 5h & Tuần (7 ngày)
          const bars = el('div', 'vp-qpop-bars');
          const tok = slot.tokens || {};
          const detail5h = slot.win5hTokens > 0
            ? `${fmtTokCompact(slot.win5hTokens)} token (${slot.win5hRequests || 0} lượt trong 5h)`
            : '';
          bars.append(makeBarRow({
            label: hasExtra ? 'Gemini · 5h' : (slot.primaryWindowLabel || 'Phiên 5 giờ (5h)'),
            pct: slot.remaining5hPct,
            resetText: slot.reset5hText || '',
            detailText: detail5h,
            estimated: isEst,
            ready,
            known,
          }));

          const detail7d = tok.weekTotal > 0
            ? `${fmtTokCompact(tok.weekTotal)} token · ${tok.weekCachePct || 0}% Cache`
            : (tok.weekRequests > 0 ? `${tok.weekRequests} lượt trong 7 ngày` : '');
          bars.append(makeBarRow({
            label: hasExtra ? 'Gemini · 7 ngày' : (slot.secondaryWindowLabel || 'Hạn mức tuần (7 ngày)'),
            pct: slot.remaining7dPct,
            resetText: slot.reset7dText || '',
            detailText: detail7d,
            estimated: isEst,
            ready,
            known: known && Number.isFinite(Number(slot.remaining7dPct)),
          }));

          // Nhóm quota phụ (Antigravity: Claude & GPT 5h / 7d)
          if (hasExtra) {
            for (const eq of slot.extraQuotas) {
              bars.append(el('div', 'vp-qpop-sep'));
              if (eq.remaining5hPct != null) {
                bars.append(makeBarRow({
                  label: `${eq.group} · 5h`,
                  pct: eq.remaining5hPct,
                  resetText: eq.reset5hText || '',
                  detailText: '',
                  estimated: false,
                  ready,
                  known: true,
                }));
              }
              if (eq.remaining7dPct != null) {
                bars.append(makeBarRow({
                  label: `${eq.group} · 7 ngày`,
                  pct: eq.remaining7dPct,
                  resetText: eq.reset7dText || '',
                  detailText: '',
                  estimated: false,
                  ready,
                  known: true,
                }));
              }
            }
          }

          // 3. Chân thẻ: số token hôm nay + link Kho tài khoản
          const foot = el('div', 'vp-qpop-foot');
          const todayText = tok.todayTotal > 0
            ? `Hôm nay: ${fmtTokCompact(tok.todayTotal)} tok`
            : `Hôm nay: ${tok.todayRequests || 0} lượt`;
          const link = el('a', 'vp-qpop-link', 'Kho tài khoản ↗');
          link.href = '/taikhoan.html';
          foot.append(el('span', 'vp-qpop-today', todayText), link);

          node.append(head, bars, foot);
        }

        function positionPopover() {
          if (!popEl || !btnEl.isConnected) return;
          const r = btnEl.getBoundingClientRect();
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const margin = 10;
          const gap = 8;
          const pw = Math.min(324, vw - margin * 2);
          popEl.style.width = pw + 'px';
          const ph = popEl.offsetHeight || 190;

          let left = r.right - pw;
          if (left < margin) left = margin;
          if (left + pw > vw - margin) left = vw - margin - pw;

          const openUp = r.top - gap - ph >= margin || r.top > (vh - r.bottom);
          let top = openUp ? (r.top - ph - gap) : (r.bottom + gap);
          if (top < margin) top = margin;
          if (top + ph > vh - margin) top = Math.max(margin, vh - margin - ph);

          popEl.style.left = Math.round(left) + 'px';
          popEl.style.top = Math.round(top) + 'px';
          popEl.classList.toggle('is-up', openUp);
        }

        function closePopover(force) {
          if (!popEl) return;
          if (!force && pinned) return;
          pinned = false;
          const closing = popEl;
          popEl = null;
          btnEl.classList.remove('is-open');
          btnEl.setAttribute('aria-expanded', 'false');
          if (onDocDown) {
            document.removeEventListener('mousedown', onDocDown, true);
            onDocDown = null;
          }
          if (onEsc) {
            document.removeEventListener('keydown', onEsc);
            onEsc = null;
          }
          closing.classList.remove('is-visible');
          closing.classList.add('is-closing');
          clearTimeout(removeTimer);
          removeTimer = window.setTimeout(() => {
            if (closing.parentNode) closing.parentNode.removeChild(closing);
          }, 135);
        }

        function scheduleHide() {
          clearTimeout(hideTimer);
          hideTimer = window.setTimeout(() => closePopover(false), 140);
        }

        function openPopover(pinMode) {
          clearTimeout(hideTimer);
          if (pinMode) pinned = true;
          const slot = resolveSlot();
          if (popEl) {
            fillPopover(popEl, slot);
            positionPopover();
            return;
          }
          popEl = el('div', 'vp-qpop');
          popEl.setAttribute('role', 'dialog');
          popEl.setAttribute('aria-label', 'Chi tiết hạn mức 5h và chu kỳ tuần');
          fillPopover(popEl, slot);
          popEl.addEventListener('pointerenter', () => clearTimeout(hideTimer));
          popEl.addEventListener('pointerleave', () => {
            if (!pinned) scheduleHide();
          });
          document.body.append(popEl);
          positionPopover();
          btnEl.classList.add('is-open');
          btnEl.setAttribute('aria-expanded', 'true');
          requestAnimationFrame(() => {
            if (!popEl) return;
            positionPopover();
            popEl.classList.add('is-visible');
          });
          onDocDown = (e) => {
            if (!popEl) return;
            if (popEl.contains(e.target) || btnEl.contains(e.target)) return;
            closePopover(true);
          };
          onEsc = (e) => {
            if (e.key === 'Escape') closePopover(true);
          };
          document.addEventListener('mousedown', onDocDown, true);
          document.addEventListener('keydown', onEsc);
        }

        btnEl.setAttribute('aria-haspopup', 'dialog');
        btnEl.setAttribute('aria-expanded', 'false');
        btnEl.addEventListener('pointerenter', () => openPopover(false));
        btnEl.addEventListener('pointerleave', () => {
          if (!pinned) scheduleHide();
        });
        btnEl.addEventListener('focus', () => openPopover(false));
        btnEl.addEventListener('blur', () => {
          if (!pinned) scheduleHide();
        });
        btnEl.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (popEl && pinned) closePopover(true);
          else openPopover(true);
        });

        const api = {
          setGetter(fn) { slotGetter = typeof fn === 'function' ? fn : slotGetter; },
          update: paintRing,
          open: () => openPopover(true),
          close: () => closePopover(true),
        };
        btnEl._vpQuotaRing = api;
        paintRing(resolveSlot());
        return api;
      }

      window.VPUi.bindQuotaRing = bindQuotaRing;

      // 5. Hộp tìm nhanh Ctrl+K / Cmd+K toàn văn phòng
      const backdrop = el('div', 'vp-cmd-backdrop');
      backdrop.hidden = true;
      const modal = el('div', 'vp-cmd-modal');
      const input = el('input', 'vp-cmd-input');
      input.type = 'text';
      input.placeholder = 'Tìm nhanh trang, phiên chat hoặc dự án (Ctrl+K)...';
      input.setAttribute('aria-label', 'Tìm nhanh trong Văn phòng AI');
      const list = el('div', 'vp-cmd-list');
      modal.append(input, list);
      backdrop.append(modal);
      document.body.append(backdrop);

      let cachedEntries = PAGES.slice();
      let selIdx = 0;

      function renderCmd() {
        const q = normSearch(input.value);
        const filtered = cachedEntries.filter((it) => !q || normSearch(it.title + ' ' + it.sub).includes(q)).slice(0, 12);
        if (selIdx >= filtered.length) selIdx = 0;
        const rows = filtered.map((it, idx) => {
          const a = el('a', 'vp-cmd-row');
          a.href = it.href;
          a.setAttribute('aria-selected', idx === selIdx ? 'true' : 'false');
          a.append(el('span', '', it.title), el('span', 'vp-cmd-sub mono', it.sub));
          return a;
        });
        list.replaceChildren(...rows);
      }

      async function openCmd() {
        backdrop.hidden = false;
        input.value = '';
        selIdx = 0;
        renderCmd();
        input.focus();
        try {
          const [chatList, att] = await Promise.all([
            apiJson('/chat-sessions/list').catch(() => ({ sessions: [] })),
            apiJson('/attention/state').catch(() => ({ sessions: [] })),
          ]);
          const dynamic = [];
          for (const s of chatList.sessions || []) {
            dynamic.push({ href: '/phien.html?session=' + encodeURIComponent(s.id), title: s.title, sub: s.shortId + ' · ' + s.projectName });
          }
          for (const s of (att.sessions || []).slice(0, 15)) {
            dynamic.push({ href: '/phien.html#' + encodeURIComponent(s.platform + ':' + s.sessionId), title: s.name, sub: s.project + ' · ' + s.platform });
          }
          cachedEntries = [...dynamic, ...PAGES];
          renderCmd();
        } catch {}
      }

      input.addEventListener('input', () => { selIdx = 0; renderCmd(); });
      input.addEventListener('keydown', (e) => {
        const links = Array.from(list.querySelectorAll('.vp-cmd-row'));
        if (e.key === 'ArrowDown' && links.length) {
          e.preventDefault();
          selIdx = (selIdx + 1) % links.length;
          renderCmd();
        } else if (e.key === 'ArrowUp' && links.length) {
          e.preventDefault();
          selIdx = (selIdx - 1 + links.length) % links.length;
          renderCmd();
        } else if (e.key === 'Enter' && links[selIdx]) {
          e.preventDefault();
          window.location.href = links[selIdx].getAttribute('href');
        }
      });

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.hidden = true;
      });

      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          if (backdrop.hidden) openCmd();
          else backdrop.hidden = true;
        } else if (e.key === 'Escape' && !backdrop.hidden) {
          backdrop.hidden = true;
        }
      });
    });
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { normSearch, PAGES, CAT_FULL, CAT_MINI, normalizeBrowse, parentOf, samePath };
  }
})();
