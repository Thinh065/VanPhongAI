// ==========================================================================
// NGÂN HÀ: nền của Bảng chỉ huy, mỗi phiên AI là một ngôi sao lớn trên nhánh xoắn.
// WebGL2 thuần, không thư viện. Dải sáng và dải bụi tối vẽ một lần vào ảnh, sao chạy chậm dọc theo nhánh.
// Một tông bạc tím; màu cam chỉ dành cho phiên cần bạn.
// ==========================================================================
const NHANH = 3, XOAN = (r) => Math.log(1 + 11.4 * r) * 2.05, XA = 3.4, KHUNG = 1.2;
const CHUNG = `#version 300 es
precision highp float; precision highp int;
float h1(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`;
const VQ = `#version 300 es
out vec2 u; void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); u = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
// Ảnh đĩa nhìn thẳng từ trên: lõi, nhánh, dải bụi tối ở mép trong nhánh, sợi khí nhỏ
const F_DIA = CHUNG + `in vec2 u; out vec4 o;
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + 1.), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 7; i++) { s += a * n2(p); p = mat2(.8, -.6, .6, .8) * p * 2.03 + 7.1; a *= .5; } return s; }
float soi(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 6; i++) { s += a * (1. - abs(n2(p) * 2. - 1.)); p = mat2(.8, -.6, .6, .8) * p * 2.1 + 3.7; a *= .52; } return s; }
void main(){ vec2 p = (u * 2. - 1.) * ${KHUNG.toFixed(2)}; float r = length(p), w = log(1. + 11.4 * r) * 2.05, c = cos(w), s = sin(w); vec2 q = vec2(p.x * c + p.y * s, p.y * c - p.x * s); // q: đĩa đã duỗi thẳng nhánh, nhiễu đặt ở đây sẽ tự cuộn theo nhánh
 float g = fbm(q * 5. + 2.), k = fbm(q * 13. + g * 2.), f = soi(q * 9. + g * 1.6), psi = atan(q.y, q.x) + (g - .5) * .55;
 float nh = pow(.5 + .5 * cos(3. * psi), 2.6), phu = pow(.5 + .5 * cos(6. * psi + 1.2), 4.) * smoothstep(.25, .7, r);
 float bui = pow(.5 + .5 * cos(3. * (psi + .36)), 5.) * smoothstep(.40, .90, f) + .60 * smoothstep(.72, 1.02, soi(q * 17. + 9.)) * nh; bui *= smoothstep(.05, .16, r);
 float I = nh * exp(-r * 2.1) * (.18 + 1.05 * smoothstep(.28, .75, k)) * .62 + phu * exp(-r * 2.4) * .14 * k * 2. + exp(-r * 3.4) * .055;
 vec3 m = mix(vec3(.74, .70, .96), vec3(.46, .44, .84), smoothstep(.1, .9, r)) * I; m *= 1. - .80 * clamp(bui, 0., 1.);
 float loi = exp(-r * 15.) * 1.5 + exp(-r * 6.8) * .24; m += mix(vec3(1., .94, .88), vec3(.80, .74, 1.), smoothstep(.02, .26, r)) * loi * (1. - .45 * clamp(bui, 0., 1.));
 o = vec4(m * smoothstep(1.16, .72, r), 1.); }`;
const V_DIA = CHUNG + `uniform mat4 M; out vec2 u; void main(){ vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1); u = p; p = (p * 2. - 1.) * ${KHUNG.toFixed(2)}; gl_Position = M * vec4(p.x, 0., p.y, 1.); }`;
const F_ANH = `#version 300 es
precision highp float; in vec2 u; uniform sampler2D a; uniform float hien; out vec4 o; void main(){ o = vec4(texture(a, u).rgb * hien, 1.); }`;
// Sao: p = (vị trí dọc nhánh, góc lệch, độ cao), k = (cỡ, sáng, sắc, pha)
const V_SAO = CHUNG + `layout(location=0) in vec3 p; layout(location=1) in vec4 k; uniform mat4 M; uniform float t, px, hien; uniform int loai; out vec3 m; out float R;
void main(){ float a = k.y; vec4 q; if (loai == 1) { q = vec4(p.xy, 0., 1.); q.xy += M[3].xy * .0; } else { float f = fract(p.x + t * .0011), r = .012 + pow(f, .78) * 1.05, w = p.y + log(1. + 11.4 * r) * 2.05; a *= smoothstep(0., .03, f) * smoothstep(1., .82, f) * mix(1.15, .62, f) * smoothstep(0., .25, hien * 1.3 - r); q = M * vec4(cos(w) * r, p.z * (.25 + r), sin(w) * r, 1.); }
 a *= .86 + .14 * sin(t * (.4 + k.w * 1.7) + k.w * 60.); float s = k.x * px * (loai == 1 ? 1. : ${XA.toFixed(1)} / q.w); a *= min(1., s * s * .5 + .25); R = max(s, 1.) * 2.6; gl_Position = q; gl_PointSize = R; m = mix(vec3(.80, .77, 1.), vec3(1., .95, .90), k.z) * a; }`;
const F_SAO = `#version 300 es
precision highp float; in vec3 m; in float R; out vec4 o; void main(){ vec2 p = gl_PointCoord * 2. - 1.; float d = dot(p, p); if (d > 1.) discard; o = vec4(m * exp(-d * 4.2) * (1. - d), 1.); }`;
// Sao của phiên: lõi nhỏ sắc, quầng mềm, bốn tia mảnh
const V_PHIEN = CHUNG + `layout(location=0) in vec3 p; layout(location=1) in vec4 k; layout(location=2) in vec3 c; uniform mat4 M; uniform float t, px; out vec3 m; out float R, tia; void main(){ gl_Position = M * vec4(p, 1.); R = k.x * px; gl_PointSize = R; tia = k.z; m = c * k.y * (1. + k.w * .35 * sin(t * 3.4)); }`;
const F_PHIEN = `#version 300 es
precision highp float; in vec3 m; in float R, tia; out vec4 o; void main(){ vec2 p = gl_PointCoord * 2. - 1.; float d = length(p); if (d > 1.) discard; float r = d * R * .5, e = 1. - d, l = mix(1.0, 2.5, tia); float s = exp(-r * r / (l * l)) * 1.9 + e * e * e * .13 * tia + tia * .55 * (exp(-abs(p.x) * R * .8) * pow(1. - abs(p.y), 7.) + exp(-abs(p.y) * R * .8) * pow(1. - abs(p.x), 7.)); o = vec4(mix(m, vec3(dot(m, vec3(.4))), .35 * exp(-r * r / 5.)) * s, 1.); }`;
const F_CUOI = CHUNG + `in vec2 u; uniform sampler2D a; uniform vec2 kt; out vec4 o; void main(){ vec3 c = max(texture(a, u).rgb, 0.) * 1.25; float m = max(c.r, max(c.g, c.b)) + 1e-5; c = c / m * (1. - exp(-m * 1.35)); c = mix(c, vec3(1.), smoothstep(2., 7., m) * .5); vec2 v = u - .5; c += vec3(.0013, .0011, .0030) * (1.2 - dot(v, v)); c = pow(c, vec3(1. / 2.2)); o = vec4(c + (h1(gl_FragCoord.xy) - .5) / 200., 1.); }`;

export const viTri = ([nhanh, r]) => { const w = nhanh * 2 * Math.PI / NHANH + XOAN(r); return [Math.cos(w) * r, 0, Math.sin(w) * r]; };

export function moNganHa(canvas, { dungYen = false, khiVe = () => {} } = {}) {
  const g = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }); if (!g) throw new Error('không có WebGL2');
  const nhe = (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4, hdr = !!g.getExtension('EXT_color_buffer_float') || !!g.getExtension('EXT_color_buffer_half_float');
  const ct = (v, f) => { const p = g.createProgram(); for (const [l, s] of [[g.VERTEX_SHADER, v], [g.FRAGMENT_SHADER, f]]) { const o = g.createShader(l); g.shaderSource(o, s); g.compileShader(o); if (!g.getShaderParameter(o, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(o)); g.attachShader(p, o); } g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p)); const u = {}; for (let i = g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i--;) { const n = g.getActiveUniform(p, i).name; u[n] = g.getUniformLocation(p, n); } return { p, u }; };
  const pDia = ct(VQ, F_DIA), pAnh = ct(V_DIA, F_ANH), pSao = ct(V_SAO, F_SAO), pPhien = ct(V_PHIEN, F_PHIEN), pCuoi = ct(VQ, F_CUOI), trong = g.createVertexArray();
  const anh = (w, h, mip) => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); const n = mip ? Math.floor(Math.log2(w)) + 1 : 1; g.texStorage2D(g.TEXTURE_2D, n, hdr ? g.RGBA16F : g.RGBA8, w, h); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, mip ? g.LINEAR_MIPMAP_LINEAR : g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE); const f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); return { t, f }; };

  // ---------- đĩa: vẽ một lần ----------
  const CO = nhe ? 1024 : 2048, dia = anh(CO, CO, true); g.viewport(0, 0, CO, CO); g.useProgram(pDia.p); g.bindVertexArray(trong); g.drawArrays(g.TRIANGLES, 0, 3); g.bindTexture(g.TEXTURE_2D, dia.t); g.generateMipmap(g.TEXTURE_2D);

  // ---------- sao: dọc nhánh, quanh các cụm nhỏ trên nhánh, rải đều trên đĩa, và lõi ----------
  let hat = 77; const r = () => (hat = hat * 16807 % 2147483647) / 2147483647, chuong = () => (r() + r() + r() + r() - 2) / 1.2;
  const N = nhe ? 20000 : 56000, NEN = nhe ? 700 : 1500, P = new Float32Array((N + NEN) * 7), CUM = Array.from({ length: 150 }, () => { const q = r(), n = Math.floor(r() * 3); return [q, n * 2.0944 + chuong() * .14 + .07, .005 + r() * .011, .05 + r() * .09]; }); let i = 0; const them = (...x) => { P.set(x, i); i += 7; };
  for (let j = 0; j < N; j++) { const v = r(), to = .55 + r() ** 14 * 1.7 + r() * .35; if (v < .17) { const c = CUM[Math.floor(r() ** 1.5 * CUM.length)]; them(c[0] + chuong() * c[2], c[1] + chuong() * c[3], chuong() * .012, to, .22 + r() ** 3 * .75, r() * .3, r()); } else if (v < .74) { const q = r(); them(q, Math.floor(r() * 3) * 2.0944 + chuong() * (.40 - .15 * q) + .07, chuong() * .018, to, .14 + r() ** 5 * .8, r() * .5, r()); } else if (v < .92) them(r(), r() * 6.2832, chuong() * .03, to * .9, .08 + r() ** 6 * .6, r(), r()); else them(r() ** 2 * .22, r() * 6.2832, chuong() * .05, to * .9, .10 + r() ** 4 * .5, .6 + r() * .4, r()); }
  for (let j = 0; j < NEN; j++) them(r() * 2 - 1, r() * 2 - 1, 0, .5 + r() ** 12 * 1.5, .05 + r() ** 5 * .5, r(), r());
  const mang = (ds, buf, buoc) => { const a = g.createVertexArray(); g.bindVertexArray(a); g.bindBuffer(g.ARRAY_BUFFER, buf); let o = 0; ds.forEach((n, l) => { g.enableVertexAttribArray(l); g.vertexAttribPointer(l, n, g.FLOAT, false, buoc * 4, o * 4); o += n; }); return a; };
  const bSao = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, bSao); g.bufferData(g.ARRAY_BUFFER, P, g.STATIC_DRAW); const aSao = mang([3, 4], bSao, 7), bPhien = g.createBuffer(), aPhien = mang([3, 4, 3], bPhien, 10);

  // ---------- phiên: ngôi sao lớn và chùm sao con quanh nó ----------
  const phien = new Map(); let nPhien = 0, nhin = null;
  const BAC = [.86, .84, 1], CAM = [1, .60, .22];
  function dat(ds) { const con = new Set(ds.map((d) => d.khoa)); for (const [k, m] of phien) if (!con.has(k)) m.di = true;
    for (const d of ds) { let m = phien.get(d.khoa); if (!m) { let s = 7; for (const c of d.khoa) s = (s * 31 + c.charCodeAt(0)) % 2147483647; const q = () => (s = (s * 16807 + 11) % 2147483647) / 2147483647; m = { hien: 0, mo: 1, sang: 0, con: Array.from({ length: 15 }, (_, i) => { const a = i * 2.4 + q(), l = .024 + q() * .034; return [Math.cos(a) * l, (q() - .5) * .03, Math.sin(a) * l * 1.5, q()]; }) }; phien.set(d.khoa, m); } Object.assign(m, d, { di: false }); } }
  function gui(dt) { const e = (k) => (dungYen ? 1 : 1 - Math.exp(-dt * k)), S = [];
    for (const [k, m] of phien) { m.hien += ((m.di ? 0 : 1) - m.hien) * e(4); if (m.di && m.hien < .02) { phien.delete(k); continue; } m.mo += ((m.khuat ? .38 : 1) - m.mo) * e(8); m.sang += ((nhin === k ? 1 : 0) - m.sang) * e(10);
      const c = m.kieu === 'cho' || m.kieu === 'dut' ? CAM : BAC, a = m.hien * m.mo * (m.kieu === 'xong' ? .5 : 1), [x, y, z] = m.vt; S.push(x, y, z, (m.kieu === 'xong' ? 40 : 66) * (1 + m.sang * .3), a * (1 + m.sang * .5), 1, m.kieu === 'cho' ? 1 : 0, ...c);
      for (const [u, v, w, s] of m.con) { S.push(x + u, y + v, z + w, 5 + s * 4, a * (.35 + s * .5), 0, 0, ...c); } }
    nPhien = S.length / 10; g.bindBuffer(g.ARRAY_BUFFER, bPhien); g.bufferData(g.ARRAY_BUFFER, new Float32Array(S), g.DYNAMIC_DRAW); }

  // ---------- máy quay ----------
  let K = null, ld = null, tl = Math.min(devicePixelRatio || 1, nhe ? 1.25 : 2), tt = 0, tcu = 0, hien = dungYen ? 1.6 : 0, mx = 0, my = 0, nx = 0, ny = 0, dem = 0, tong = 0, soSao = N, chay = false, ban = true; const M = new Float32Array(16);
  function maTran() { const a = -.02 + nx * .05, b = .50 + ny * .035, c = .30, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c), fx = 2 * K.R / K.W * XA, fy = 2 * K.R / K.H * XA, ox = 2 * K.cx / K.W - 1, oy = 1 - 2 * K.cy / K.H;
    [[ca, 0, sa], [0, 1, 0], [-sa, 0, ca], [0, 0, 0]].forEach(([x, y, z], i) => { const y1 = y * cb - z * sb, z1 = y * sb + z * cb, x2 = x * cc - y1 * sc, y2 = x * sc + y1 * cc, w = (i === 3 ? XA : 0) - z1; M[i * 4] = x2 * fx + ox * w; M[i * 4 + 1] = y2 * fy + oy * w; M[i * 4 + 2] = 0; M[i * 4 + 3] = w; }); }
  function chieu([x, y, z]) { const w = M[3] * x + M[7] * y + M[11] * z + M[15]; return { x: ((M[0] * x + M[4] * y + M[8] * z + M[12]) / w * .5 + .5) * K.W, y: (.5 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / w * .5) * K.H }; }
  function dung() { const w = Math.round(K.W * tl), h = Math.round(K.H * tl); canvas.width = w; canvas.height = h; if (ld) { g.deleteTexture(ld.t); g.deleteFramebuffer(ld.f); } ld = anh(w, h); ld.w = w; ld.h = h; }
  function do_(k) { const doi = !K || K.W !== k.W || K.H !== k.H; K = k; if (doi) dung(); maTran(); ban = true; }
  const CV = (p) => { g.useProgram(p.p); if (p.u.M) g.uniformMatrix4fv(p.u.M, false, M); if (p.u.t) g.uniform1f(p.u.t, tt); return p.u; };
  function ve() { const px = tl * Math.max(.75, K.R / 600); g.bindFramebuffer(g.FRAMEBUFFER, ld.f); g.viewport(0, 0, ld.w, ld.h); g.clearColor(0, 0, 0, 1); g.clear(g.COLOR_BUFFER_BIT); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE);
    let u = CV(pAnh); g.bindTexture(g.TEXTURE_2D, dia.t); g.uniform1f(u.hien, Math.min(1, hien) * .92); g.bindVertexArray(trong); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    u = CV(pSao); g.uniform1f(u.px, px); g.uniform1f(u.hien, hien); g.bindVertexArray(aSao); g.uniform1i(u.loai, 1); g.drawArrays(g.POINTS, N, NEN); g.uniform1i(u.loai, 0); g.drawArrays(g.POINTS, 0, soSao);
    if (nPhien) { u = CV(pPhien); g.uniform1f(u.px, px); g.bindVertexArray(aPhien); g.drawArrays(g.POINTS, 0, nPhien); }
    g.disable(g.BLEND); g.bindFramebuffer(g.FRAMEBUFFER, null); CV(pCuoi); g.bindTexture(g.TEXTURE_2D, ld.t); g.bindVertexArray(trong); g.drawArrays(g.TRIANGLES, 0, 3); }
  function khung(ms) { requestAnimationFrame(khung); const raw = (ms - tcu) / 1000; if (document.hidden || !K) { tcu = ms; return; } if (dungYen && !ban && raw < .4) return; tcu = ms; if (raw <= 0) return; const dt = Math.min(.05, raw); if (!dungYen) { tt += dt; hien = Math.min(1.6, hien + dt * .9); }
    const cx = nx, cy = ny; nx += (mx - nx) * (1 - Math.exp(-dt * 3)); ny += (my - ny) * (1 - Math.exp(-dt * 3)); const dich = !dungYen && Math.abs(nx - cx) + Math.abs(ny - cy) > 1e-5; if (dich) maTran(); if (dich || ban) khiVe(); ban = false; gui(dt); ve();
    if (raw < .2) { tong += raw; if (++dem === 50) { if (tong / 50 > .022) { if (tl > 1) { tl = Math.max(1, tl - .35); dung(); } else if (soSao > 16000) soSao = Math.round(soSao * .7); else if (tl > .7) { tl -= .15; dung(); } } dem = tong = 0; } } }
  if (!dungYen) addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; } }, { passive: true });
  canvas.addEventListener('webglcontextlost', () => { K = null; });
  return { do: do_, dat, chieu, nhin(k) { nhin = k; ban = true; }, chay() { if (!chay) { chay = true; tcu = performance.now(); requestAnimationFrame(khung); } } };
}
