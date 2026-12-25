// vanphong.js
import * as T3 from "three";

// cat.txt
var cat_default = "...OO............OO.........\n..OFFO..........OFFO........\n..OFPFO........OFPFO........\n..OFPFFOOOOOOOOFFPFO........\n..OFFFFSFFSSFFSFFFFO........\n.OFFFFFFFFFFFFFFFFFFO.......\n.OFFFEHFFFFFFFFEHFFFO...OO..\nMOFFFEEFFFFFFFFEEFFFOM.OFFO.\n.OFFBFFFFFPPFFFFFBFFO..OFFO.\nMOFFFFFFWWWWWWFFFFFFOM.OFFO.\n..OOOOOOWWWWWWOOOOOO...OFFO.\n...OFFCWWWKKWWWCFFO...OFFO..\n..OFFFWCCWRRWCCWFFFO..OFFO..\n..OFFFWWWWRRWWWWFFFO.OFFO...\n..OFSFWWWRRRRWWWFSFOOOFFO...\n..OFFFWWWWRRWWWWFFFOFFOO....\n..OFFFFWWWWWWWWFFFFOOO......\n...OWWWWOOOOOOWWWWO.........\n...OWWCWO....OWCWWO.........\n....OOOO......OOOO..........\n";

// art.js
var cv = (w, h, f) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  f(c.getContext("2d"), w, h);
  return c;
};
var FONT = '"Be Vietnam Pro", "Segoe UI", system-ui, sans-serif';
var fill = (g, c, ...r) => {
  g.fillStyle = c;
  g.fillRect(...r);
};
var rr = (g, c, x, y, w, h, r) => {
  g.fillStyle = c;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
};
var txt = (g, s, x, y, px, c, w = 500, a = "left") => {
  g.font = `${w} ${px}px ${FONT}`;
  g.fillStyle = c;
  g.textAlign = a;
  g.fillText(s, x, y);
};
var rnd = (s) => () => (s = s * 16807 % 2147483647) / 2147483647;
function view(night, w, h) {
  return cv(w, h, (g) => {
    const k = g.createLinearGradient(0, 0, 0, h);
    if (night) {
      k.addColorStop(0, "#0d1830");
      k.addColorStop(1, "#2d3d5e");
    } else {
      k.addColorStop(0, "#8fc3e6");
      k.addColorStop(1, "#e6f1f3");
    }
    g.fillStyle = k;
    g.fillRect(0, 0, w, h);
    const r = rnd(7);
    if (night) for (let i = 0; i < 60; i++) fill(g, `rgba(255,255,255,${0.3 + r() * 0.6})`, r() * w, r() * h * 0.55, 2, 2);
    else for (let i = 0; i < 5; i++) {
      g.fillStyle = "rgba(255,255,255,.75)";
      const x = r() * w, y = h * (0.1 + r() * 0.28);
      for (let j = 0; j < 6; j++) {
        g.beginPath();
        g.arc(x + j * 26, y - Math.sin(j / 5 * 3.14) * 18, 16 + 12 * Math.sin(j / 5 * 3.14), 0, 7);
        g.fill();
      }
    }
    for (let L = 0; L < 3; L++) {
      let x = -30;
      const c = night ? ["#22304c", "#1a263f", "#121c30"][L] : ["#b7cfd6", "#94b4bc", "#6f959c"][L];
      while (x < w) {
        const bw = 50 + r() * 80, bh = h * (0.24 + r() * 0.3 - L * 0.06);
        fill(g, c, x, h - bh, bw, bh);
        for (let yy = h - bh + 12; yy < h - 8; yy += 18) for (let xx = x + 8; xx < x + bw - 12; xx += 16) if (r() < (night ? 0.42 : 0.7)) fill(g, night ? r() < 0.7 ? "#ffd58c" : "#ffe9c4" : "rgba(255,255,255,.28)", xx, yy, 8, 10);
        x += bw + 4;
      }
    }
  });
}
var code = (lines, title) => cv(1024, 656, (g, w, h) => {
  fill(g, "#14191f", 0, 0, w, h);
  fill(g, "#1d242c", 0, 0, w, 56);
  txt(g, title, 28, 38, 24, "#dfe6ea", 600);
  lines.forEach((l, i) => {
    const y = 104 + i * 38, m = l[0];
    if (m === "+") fill(g, "#17382d", 0, y - 27, w, 38);
    if (m === "-") fill(g, "#40211f", 0, y - 27, w, 38);
    g.font = "500 24px Consolas, monospace";
    g.textAlign = "left";
    g.fillStyle = m === "+" ? "#7fe0b4" : m === "-" ? "#f5a094" : "#c3ccd3";
    g.fillText(l, 28, y);
  });
});
var CODE = {
  code1: () => code(["  async runTask(state, task, feedback) {", "+   entry.status = 'running'; this.save(state);", "    const before = git(dir, ['rev-parse', 'HEAD'])", "-   const worker = await runWorker(task);", "+   const worker = await runWorker({ cwd: dir, task });", "    git(dir, ['add', '-A']);", "+   const outside = changed.filter(", "+     f => !owned(f, task.owns));", "    this.save(state);", "    return entry;", "  }"], "Thợ 1, nhánh lib"),
  code3: () => code(["  test('mỗi thợ một nhánh riêng', async t => {", "    const run = await harness.start(plan);", "+   assert.equal(run.lanes.size, 3);", "+   assert.ok(checks.every(c => c.exit === 0));", "  });", "", "  chạy kiểm tra", "+ đạt  mỗi thợ một nhánh riêng", "+ đạt  không sửa file ngoài phần việc", "+ đạt  chỉ gộp khi mọi kiểm tra đều đạt"], "Thợ 3, kiểm thử")
};
var cat = (g, x, y, s) => cat_default.trim().split(/\s+/).forEach((row, j) => [...row].forEach((c, i) => {
  if (c !== ".") fill(g, { O: "#3d2618", F: "#eb9a42", S: "#bf661f", P: "#ee9a8b", E: "#211713", H: "#fff", B: "#f0a183", W: "#fdf1dd", C: "#fff", K: "#8f2414", R: "#d2422a", M: "#7a5a40" }[c], x + i * s, y + j * s, s, s);
}));
var CHUNG = {
  board: () => cv(1600, 936, (g, w, h) => {
    fill(g, "#f6f8f7", 0, 0, w, h);
    txt(g, "Kế hoạch đợt này", 70, 120, 62, "#1b2529", 700);
    const L = [["#46a39a", "Thợ 1", "Lõi harness"], ["#e2b93b", "Thợ 2", "Giao diện"], ["#4a8fd8", "Thợ 3", "Kiểm thử"]];
    g.lineWidth = 12;
    g.lineCap = "round";
    L.forEach(([c, a, b], i) => {
      const y = 290 + i * 190;
      txt(g, a, 70, y + 4, 46, "#1b2529", 700);
      txt(g, b, 70, y + 58, 38, "#3d4b50", 500);
      g.strokeStyle = c;
      g.beginPath();
      g.moveTo(400, y);
      g.lineTo(860, y);
      g.bezierCurveTo(1010, y, 1010, 480, 1150, 480);
      g.stroke();
      for (const x of [450, 620, 790]) {
        g.fillStyle = c;
        g.beginPath();
        g.arc(x, y, 24, 0, 7);
        g.fill();
      }
    });
    g.fillStyle = "#d4572b";
    g.beginPath();
    g.arc(1190, 480, 52, 0, 7);
    g.fill();
    g.strokeStyle = "#fff";
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(1166, 482);
    g.lineTo(1184, 500);
    g.lineTo(1216, 462);
    g.stroke();
    txt(g, "Claude duyệt", 1275, 468, 46, "#1b2529", 700);
    txt(g, "rồi mới gộp", 1275, 522, 38, "#3d4b50", 500);
  }),
  phone: () => cv(200, 420, (g, w, h) => {
    fill(g, "#5b35b8", 0, 0, w, h);
    rr(g, "#fff", 20, 60, 130, 60, 16);
    rr(g, "#a98bf0", 60, 140, 120, 60, 16);
    rr(g, "#fff", 20, 220, 150, 90, 16);
  }),
  sheet: () => cv(640, 400, (g, w, h) => {
    fill(g, "#14121f", 0, 0, w, h);
    for (let i = 0; i < 8; i++) for (let k = 0; k < 14 + i * 4; k++) {
      const a = -2.4 + k / (14 + i * 4) * (1 + i * 0.42), r = 40 + i * 2, x = 80 + i % 4 * 160, y = 100 + (i >> 2) * 190;
      for (let q = 0; q < 3 - (k < 5); q++) fill(g, ["#fff6d8", "#b79bff", "#6a4fd0"][q], Math.round((x + Math.cos(a) * (r - q * 6)) / 6) * 6, Math.round((y + Math.sin(a) * (r - q * 6)) / 6) * 6, 6, 6);
    }
  }),
  tablet: () => cv(340, 480, (g, w, h) => {
    fill(g, "#fff", 0, 0, w, h);
    txt(g, "Duyệt", 30, 66, 44, "#1b2529", 800);
    ["#46a39a", "#e2b93b", "#4a8fd8"].forEach((c, i) => {
      rr(g, c, 30, 110 + i * 82, 280, 60, 14);
      g.strokeStyle = "#fff";
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(56, 141 + i * 82);
      g.lineTo(68, 153 + i * 82);
      g.lineTo(90, 128 + i * 82);
      g.stroke();
    });
    rr(g, "#d4572b", 30, 380, 280, 66, 14);
    txt(g, "Gộp", 170, 424, 34, "#fff", 700, "center");
  })
};
var word = (s, color) => cv(2048, 420, (g, w, h) => {
  txt(g, s, w / 2, 300, 300, color, 800, "center");
});
function arcade() {
  const c = cv(384, 288, () => {
  }), g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  let last = -1;
  return { c, draw(t) {
    const f = Math.floor(t * 15);
    if (f === last) return false;
    last = f;
    const T4 = f / 15, s = 4;
    fill(g, "#1a1533", 0, 0, 384, 288);
    fill(g, "#ffe9b0", 292, 36, 44, 44);
    fill(g, "#1a1533", 280, 28, 40, 40);
    for (let i = 0; i < 9; i++) {
      const x = ((i * 61 - T4 * 14) % 420 + 420) % 420 - 30, H = 50 + i * 37 % 60;
      fill(g, "#2d2358", x, 232 - H, 44, H);
    }
    fill(g, "#5b45b8", 0, 232, 384, 56);
    for (let i = 0; i < 14; i++) fill(g, "#46359a", ((i * 32 - T4 * 90) % 448 + 448) % 448 - 32, 240, 16, 8);
    const p = T4 * 90 % 460, bx = 400 - p, d = bx - 96, j = Math.max(0, 1 - (d / 105) ** 2);
    fill(g, "#e0679a", bx, 208, 24, 24);
    fill(g, "#f7a6c4", bx, 208, 24, 6);
    cat(g, 56, Math.round((174 - j * 74) / s) * s, 3);
    return true;
  } };
}

// phong.js
import * as T2 from "three";

// cho.js
var CHO = {
  vanphongai: { more_box: [[-0.35, 0.7, 0.1], [1.6, 2.5, 1.95]], at: [[0.8, 0.05, 0.95], -53, 24, 6.3], box: [[-0.95, -2.2, 0], [2.5, 1, 1.2]], pin: [1.5, -0.55, 1.5], floor: [[0.42, -4.3], 0, 0.52], people: ["claude", "tho1", "tho2", "tho3"] },
  thuky: { at: [[-3.3, 3.85, 1.2], -50, 19, 4.7], box: [[-4.6, 2.6, 0], [-1.75, 4.5, 2.7]], pin: [-3.2, 4.1, 1.72], floor: [[-3.55, 2.45], 0, 0.46], people: ["thuky"] },
  trainai: { at: [[-4.75, 1.35, 1.2], -31, 19, 4.7], box: [[-5.4, 0, 0], [-3.75, 3.9, 2.7]], pin: [-5, 1.3, 1.72], floor: [[-3, 0.45], 90, 0.46], people: ["trainai"] },
  projtt: { at: [[3.25, 3.85, 1.25], -64, 18, 4.7], box: [[1.95, 2.6, 0], [5.3, 4.5, 2.7]], pin: [3.4, 4.1, 1.75], floor: [[2.75, 2.25], 0, 0.46], people: ["projtt"] },
  kurotsuki: { at: [[-4.8, -2.95, 1.2], -29, 19, 4.8], box: [[-5.4, -4.7, 0], [-3.75, -1.7, 2.8]], pin: [-5, -3.1, 1.6], floor: [[-3, -2.75], 90, 0.44], people: ["kuro"] }
};
var FACE = { thuky: 180, projtt: 180, trainai: -90, kuro: -90, claude: 0, tho1: -90 - 0.95 * 57.2958 - 90, tho2: -90 + 0.22 * 57.2958 - 90, tho3: -90 + 1.42 * 57.2958 - 90 };

// vuon.js
import * as T from "three";

// ../../Youtube/remotion/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js
import {
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  MathUtils,
  TriangleFanDrawMode,
  TriangleStripDrawMode,
  TrianglesDrawMode,
  Vector3
} from "three";
function mergeGeometries(geometries, useGroups = false) {
  const isIndexed = geometries[0].index !== null;
  const attributesUsed = new Set(Object.keys(geometries[0].attributes));
  const morphAttributesUsed = new Set(Object.keys(geometries[0].morphAttributes));
  const attributes = {};
  const morphAttributes = {};
  const morphTargetsRelative = geometries[0].morphTargetsRelative;
  const mergedGeometry = new BufferGeometry();
  mergedGeometry.morphTargetsRelative = morphTargetsRelative;
  let offset = 0;
  for (let i = 0; i < geometries.length; ++i) {
    const geometry = geometries[i];
    let attributesCount = 0;
    let morphAttributesCount = 0;
    if (isIndexed !== (geometry.index !== null)) {
      console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index " + i + ". All geometries must have compatible attributes; make sure index attribute exists among all geometries, or in none of them.");
      return null;
    }
    for (const name in geometry.attributes) {
      if (!attributesUsed.has(name)) {
        console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index " + i + '. All geometries must have compatible attributes; make sure "' + name + '" attribute exists among all geometries, or in none of them.');
        return null;
      }
      if (attributes[name] === void 0) attributes[name] = [];
      attributes[name].push(geometry.attributes[name]);
      attributesCount++;
    }
    if (attributesCount !== attributesUsed.size) {
      console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index " + i + ". Make sure all geometries have the same number of attributes.");
      return null;
    }
    if (morphTargetsRelative !== geometry.morphTargetsRelative) {
      console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index " + i + ". .morphTargetsRelative must be consistent throughout all geometries.");
      return null;
    }
    for (const name in geometry.morphAttributes) {
      if (!morphAttributesUsed.has(name)) {
        console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index " + i + ".  .morphAttributes must be consistent throughout all geometries.");
        return null;
      }
      if (geometry.morphAttributes[name].length !== geometries[0].morphAttributes[name].length) {
        console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index " + i + '. All geometries must have the same number of morph targets for the "' + name + '" morph attribute.');
        return null;
      }
      if (morphAttributes[name] === void 0) morphAttributes[name] = [];
      morphAttributes[name].push(geometry.morphAttributes[name]);
      morphAttributesCount++;
    }
    if (morphAttributesCount !== morphAttributesUsed.size) {
      console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index " + i + ". Make sure all geometries have the same number of morph attributes.");
      return null;
    }
    if (useGroups) {
      let count;
      if (isIndexed) {
        count = geometry.index.count;
      } else if (geometry.attributes.position !== void 0) {
        count = geometry.attributes.position.count;
      } else {
        console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index " + i + ". The geometry must have either an index or a position attribute");
        return null;
      }
      mergedGeometry.addGroup(offset, count, i);
      offset += count;
    }
  }
  if (isIndexed) {
    let indexOffset = 0;
    const mergedIndex = [];
    for (let i = 0; i < geometries.length; ++i) {
      const index = geometries[i].index;
      for (let j = 0; j < index.count; ++j) {
        mergedIndex.push(index.getX(j) + indexOffset);
      }
      indexOffset += geometries[i].attributes.position.count;
    }
    mergedGeometry.setIndex(mergedIndex);
  }
  for (const name in attributes) {
    const mergedAttribute = mergeAttributes(attributes[name]);
    if (!mergedAttribute) {
      console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the " + name + " attribute.");
      return null;
    }
    mergedGeometry.setAttribute(name, mergedAttribute);
  }
  for (const name in morphAttributes) {
    const numMorphTargets = morphAttributes[name][0].length;
    if (numMorphTargets === 0) continue;
    mergedGeometry.morphAttributes = mergedGeometry.morphAttributes || {};
    mergedGeometry.morphAttributes[name] = [];
    for (let i = 0; i < numMorphTargets; ++i) {
      const morphAttributesToMerge = [];
      for (let j = 0; j < morphAttributes[name].length; ++j) {
        morphAttributesToMerge.push(morphAttributes[name][j][i]);
      }
      const mergedMorphAttribute = mergeAttributes(morphAttributesToMerge);
      if (!mergedMorphAttribute) {
        console.error("THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the " + name + " morphAttribute.");
        return null;
      }
      mergedGeometry.morphAttributes[name].push(mergedMorphAttribute);
    }
  }
  return mergedGeometry;
}
function mergeAttributes(attributes) {
  let TypedArray;
  let itemSize;
  let normalized;
  let gpuType = -1;
  let arrayLength = 0;
  for (let i = 0; i < attributes.length; ++i) {
    const attribute = attributes[i];
    if (TypedArray === void 0) TypedArray = attribute.array.constructor;
    if (TypedArray !== attribute.array.constructor) {
      console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.array must be of consistent array types across matching attributes.");
      return null;
    }
    if (itemSize === void 0) itemSize = attribute.itemSize;
    if (itemSize !== attribute.itemSize) {
      console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.itemSize must be consistent across matching attributes.");
      return null;
    }
    if (normalized === void 0) normalized = attribute.normalized;
    if (normalized !== attribute.normalized) {
      console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.normalized must be consistent across matching attributes.");
      return null;
    }
    if (gpuType === -1) gpuType = attribute.gpuType;
    if (gpuType !== attribute.gpuType) {
      console.error("THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.gpuType must be consistent across matching attributes.");
      return null;
    }
    arrayLength += attribute.count * itemSize;
  }
  const array = new TypedArray(arrayLength);
  const result = new BufferAttribute(array, itemSize, normalized);
  let offset = 0;
  for (let i = 0; i < attributes.length; ++i) {
    const attribute = attributes[i];
    if (attribute.isInterleavedBufferAttribute) {
      const tupleOffset = offset / itemSize;
      for (let j = 0, l = attribute.count; j < l; j++) {
        for (let c = 0; c < itemSize; c++) {
          const value = attribute.getComponent(j, c);
          result.setComponent(j + tupleOffset, c, value);
        }
      }
    } else {
      array.set(attribute.array, offset);
    }
    offset += attribute.count * itemSize;
  }
  if (gpuType !== void 0) {
    result.gpuType = gpuType;
  }
  return result;
}

// vuon.js
var G = -0.25;
var SUN = new T.Vector3(0.62, -0.42, 0.82).normalize();
var R0 = 30;
var PATH = [[5.8, -5.8], [7.9, -7.4], [8.6, -10.6], [11.5, -17]];
var BR = [[7.6, -7.1], [10.4, -6.2], [13.6, -5], [15.4, -1.2], [15.6, 3.4], [19, 9]];
var POND = [10.7, -1.7, 2.9, 2, 1.25];
var LAMPS = [[7.7, -5.5], [13.9, -3.3], [8.1, 2.1], [8.2, 7.2], [-1.6, -7.7], [-7.9, -5.2], [14.2, 3.4], [10.3, -9]];
var seed = 7;
var rnd2 = () => (seed = seed * 16807 % 2147483647) / 2147483647;
var box = (x, y) => Math.hypot(Math.max(Math.abs(x) - 5.62, 0), Math.max(Math.abs(y + 0.2) - 4.9, 0));
var seg = (x, y, L) => {
  let m = 1e9;
  for (let i = 1; i < L.length; i++) {
    const [a, b] = L[i - 1], [c, d] = L[i], u = c - a, v = d - b, t = Math.min(1, Math.max(0, ((x - a) * u + (y - b) * v) / (u * u + v * v)));
    m = Math.min(m, Math.hypot(x - a - u * t, y - b - v * t));
  }
  return m;
};
var pond = (x, y) => {
  const [cx, cy, a, b, r] = POND, dx = x - cx, dy = y - cy, u = dx * Math.cos(r) + dy * Math.sin(r), v = -dx * Math.sin(r) + dy * Math.cos(r), t = Math.atan2(v / b, u / a);
  return (Math.hypot(u / a, v / b) - 1 - 0.09 * Math.sin(t * 3 + 0.6) - 0.05 * Math.sin(t * 5)) * b;
};
var N = `float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); } float fb(vec2 p){ return ns(p) * .55 + ns(p * 2.1 + 7.) * .28 + ns(p * 4.3 + 3.) * .17; }`;
var vec = (a) => `vec2(${a.map((v) => v.toFixed(3)).join(",")})`;
var segs = (L) => L.slice(1).map((p, i) => `d = min(d, sg(p, ${vec(L[i])}, ${vec(p)}));`).join(" ");
var COMMON = `uniform float uN, uT, uFade, uMu; uniform vec4 uF; uniform sampler2D uMask; ${N}
vec3 L(vec3 c){ return pow(c, vec3(2.2)); }
float cloud(vec2 p){ return smoothstep(.42, .68, fb(p * .055 + vec2(uT * .011, uT * .006))) * .30; }
vec3 lamps(vec3 p, vec3 n){ vec3 s = vec3(0.); vec3 q; ${LAMPS.map((l) => `q = vec3(${l[0].toFixed(2)}, ${l[1].toFixed(2)}, .95) - p; s += (.35 + .65 * max(dot(n, normalize(q)), 0.)) * max(1. / (1. + 1.25 * dot(q, q)) - .035, 0.);`).join(" ")}
 vec2 b = max(abs(p.xy - vec2(0., -.2)) - vec2(5.6, 4.9), 0.); float e = step(p.x, 5.6) * step(-5.1, p.y) ; s += .13 * exp(-length(b) * 1.1) * (1. - e); return s * vec3(2.3, 1.22, .50); }
vec3 lit(vec3 a, vec3 p, vec3 n, float sh, float ao){ float nl = max(dot(n, vec3(${SUN.toArray().map((v) => v.toFixed(4)).join(",")})), 0.), up = n.z * .5 + .5; vec3 day = a * (vec3(2.95, 2.55, 1.95) * nl * (1. - sh) * (1. - cloud(p.xy)) + mix(vec3(.24, .27, .20), vec3(.46, .60, .74), up) * ao); vec3 ngt = a * (vec3(.050, .092, .215) * (.35 + .65 * nl) * (1. - .55 * sh) + vec3(.030, .042, .078) * ao + lamps(p, n) * ao); return mix(day, ngt, uN); }
vec4 xa(vec3 c, vec3 p){ float r = length(p.xy - vec2(0., -.2)), f = max(smoothstep(14., 40., r), uMu * smoothstep(6.5, 15., r) * .86); vec3 fog = mix(mix(L(vec3(.97, .95, .84)) * 2.3, L(vec3(.70, .88, 1.)) * 2.5, smoothstep(9., 30., r)), L(vec3(.075, .10, .15)), uN); c *= mix(1., .42, uF.w * smoothstep(uF.z, uF.z + 1.7, distance(p.xy, uF.xy))); return vec4(mix(c, fog, f * mix(.97, .95, uN)), uFade > 0. ? 1. - smoothstep(uFade * .55, uFade, r) : 1.); }
vec3 co(vec2 p){ float a = fb(p * .33), b = fb(p * 1.7 + 9.), s = ns(p * 9.); vec3 c = mix(L(vec3(.44, .60, .30)), L(vec3(.62, .72, .36)), smoothstep(.25, .75, a)); c = mix(c, L(vec3(.36, .53, .31)), smoothstep(.5, .85, b) * .55); return c * (.88 + .22 * s); }`;
var END = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
function taoVuon(U2, R, nhe = false, trong = []) {
  const g = new T.Group(), un = { ...U2, uMask: { value: null }, uFade: { value: 0 } }, mat = (vs2, fs2, o2 = {}) => new T.ShaderMaterial({ vertexShader: vs2, fragmentShader: fs2, uniforms: un, transparent: true, ...o2 });
  const leaf = [], solid = [], discs = [], put = (geo, x, y, z, c, rz = 0, rx = 0) => {
    const h = geo.index ? geo.toNonIndexed() : geo;
    h.deleteAttribute("uv");
    h.rotateX(rx);
    h.rotateZ(rz);
    h.translate(x, y, z);
    const k2 = new T.Color(c), n = h.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([k2.r, k2.g, k2.b], i * 3);
    h.setAttribute("color", new T.BufferAttribute(a, 3));
    solid.push(h);
  };
  const cyl = (r0, r1, h, s = 10) => new T.CylinderGeometry(r0, r1, h, s).rotateX(Math.PI / 2), blob = (x, y, z, r, col, n, sq = 0.86, size = 0.3) => {
    for (let i = 0; i < n; i++) {
      const t = i / n, u = 1 - 2 * (t + 0.5 / n), a = i * 2.39996 + rnd2() * 0.5, s = Math.sqrt(1 - u * u), nx = Math.cos(a) * s, ny = Math.sin(a) * s, rr2 = r * (0.86 + rnd2() * 0.2);
      if (u < -0.72) continue;
      leaf.push([x + nx * rr2, y + ny * rr2, z + u * rr2 * sq, size * r * (0.75 + rnd2() * 0.55), nx, ny, u, ...col.map((c) => c * (0.9 + rnd2() * 0.2)), rnd2() * 6.28, Math.max(0, z - G) * 0.02 + 8e-3]);
    }
  };
  const LA = [[0.44, 0.6, 0.33], [0.54, 0.68, 0.37], [0.36, 0.54, 0.36], [0.6, 0.71, 0.4]], HOA = [[0.93, 0.72, 0.68], [0.95, 0.8, 0.72]], k = nhe ? 0.55 : 1;
  const tree = (x, y, h, r, col) => {
    put(cyl(0.07 * h * 0.32, 0.11 * h * 0.36, h * 0.55, 9), x, y, G + h * 0.27, "#8a6a4e");
    discs.push([x, y, r * 1.15]);
    const m = 4 + (rnd2() * 2 | 0);
    blob(x, y, G + h - r * 0.78, r * 0.92, col, 150 * k | 0);
    for (let i = 0; i < m; i++) {
      const a = i / m * 6.28 + rnd2(), d = r * 0.62;
      blob(x + Math.cos(a) * d, y + Math.sin(a) * d, G + h * 0.6 + rnd2() * r * 0.35, r * (0.56 + rnd2() * 0.16), col, 80 * k | 0, 0.9, 0.38);
    }
  };
  const pine = (x, y, h, r) => {
    put(cyl(0.08, 0.13, h * 0.3, 8), x, y, G + h * 0.14, "#7b5c45");
    discs.push([x, y, r]);
    for (let i = 0; i < 5; i++) {
      const t = i / 5, rr2 = r * (1 - t * 0.82), n = 46 * (1 - t * 0.6) * k | 0;
      for (let j = 0; j < n; j++) {
        const a = j / n * 6.28 * 2.3 + rnd2() * 0.3, q = Math.sqrt(0.25 + 0.75 * rnd2());
        leaf.push([x + Math.cos(a) * rr2 * q, y + Math.sin(a) * rr2 * q, G + h * (0.24 + t * 0.74) - q * rr2 * 0.28, 0.3 * rr2 + 0.07, Math.cos(a) * 0.8, Math.sin(a) * 0.8, 0.5, 0.3 + rnd2() * 0.05, 0.48 + rnd2() * 0.06, 0.38, rnd2() * 6.28, 0.012]);
      }
    }
  };
  const shrub = (x, y, r, col, hoa) => {
    discs.push([x, y, r * 1.2]);
    blob(x, y, G + r * 0.55, r, col, 60 * k | 0, 0.8, 0.36);
    if (hoa) for (let i = 0; i < 16; i++) {
      const a = rnd2() * 6.28, u = 0.25 + rnd2() * 0.7, s = Math.sqrt(1 - u * u);
      leaf.push([x + Math.cos(a) * s * r * 1.12, y + Math.sin(a) * s * r * 1.12, G + r * 0.55 + u * r * 0.95, 0.075, Math.cos(a) * s, Math.sin(a) * s, u, ...hoa, 0, 0.01]);
    }
  };
  for (const [x, y, h, r, c] of [[-8.1, 6.6, 5.6, 1.75, 0], [-4.6, 7.6, 5.2, 1.55, 1], [-1.2, 8.6, 6, 1.8, 2], [2.9, 7.4, 5, 1.5, 3], [6.4, 9.2, 5.5, 1.7, 0], [-8.6, 2.8, 5.3, 1.6, 3], [-9.4, -0.9, 5.7, 1.75, 1], [-8.8, -8.6, 4.5, 1.5, 0], [-12.6, 4.4, 6.2, 2, 2], [-12.8, -4.4, 5.4, 1.8, 0], [-5.8, 11.8, 6.3, 2, 0], [1.2, 12.2, 6.2, 1.9, 1], [10.2, 12.4, 6, 1.9, 2], [17.8, 7.6, 5.2, 1.8, 1], [18.6, -5.4, 4.6, 1.5, 0], [-13.6, -10.4, 5.4, 1.9, 1], [-17, 0.6, 6.2, 2, 3], [-13.6, 11.6, 6.4, 2.1, 1], [5, 16.2, 6.4, 2.1, 3], [15, 15, 6.2, 2, 0], [-9.4, 17.4, 6.4, 2.1, 2], [22, 2.4, 5.4, 1.9, 2], [23, 12, 6, 2.1, 1], [-20, 8, 6.4, 2.2, 0], [-20, -8, 6, 2.1, 2], [-2, 20, 6.4, 2.2, 1]]) tree(x, y, h, r, LA[c]);
  tree(9.4, 7.2, 3.7, 1.25, HOA[0]);
  tree(-7.6, -4.6, 3.6, 1.15, HOA[1]);
  tree(15.6, 1.4, 3.4, 1.1, HOA[1]);
  for (const [x, y, h, r] of [[-10.8, 8.8, 6.4, 1.5], [-6.6, 9.6, 5.8, 1.35], [4.6, 10.6, 6, 1.4], [13.4, 9.4, 5.4, 1.3], [-15.6, -7.2, 6, 1.5], [-11.2, 2.2, 6, 1.4], [20.4, 6.4, 5.6, 1.4], [-3, 14.8, 6.8, 1.6], [9, 17.6, 6.6, 1.6]]) pine(x, y, h, r);
  const HO = [[0.96, 0.93, 0.86], [0.95, 0.7, 0.52], [0.8, 0.7, 0.9], [0.97, 0.82, 0.47]];
  for (const [x, y, r, c, f] of [[-4.9, -6.9, 0.44, 0, 0], [-4, -7.1, 0.52, 1, 1], [-3, -6.95, 0.42, 2, 0], [0.4, -7, 0.4, 1, 3], [1.3, -7.15, 0.5, 0, 0], [2.3, -6.95, 0.4, 2, 2], [7.45, -2.6, 0.4, 1, 1], [7.5, 3, 0.54, 0, 0], [7.35, 3.9, 0.42, 2, 3], [11.2, 2.6, 0.5, 1, 2], [9, -4.6, 0.42, 0, 2], [12.9, 0.6, 0.46, 2, 3], [8, 5.4, 0.6, 0, 0], [15.2, 5.4, 0.55, 1, 1], [13.6, 7, 0.6, 2, 0], [9, -8.7, 0.5, 1, 2], [12.9, -7.3, 0.55, 0, 0], [13.8, -8.1, 0.42, 2, 1], [6.3, -8.2, 0.46, 0, 3], [-7.2, -7.2, 0.6, 2, 0], [17, -2.6, 0.6, 1, 3], [-2.2, -10.5, 0.6, 1, 0], [3.4, -11, 0.5, 0, 1]]) shrub(x, y, r, LA[c], HO[f]);
  for (let i = 0; i < 34; i++) {
    const a = i / 34 * 6.28 + rnd2() * 0.1;
    let r = 1;
    const [cx2, cy2] = POND;
    while (pond(cx2 + Math.cos(a) * r, cy2 + Math.sin(a) * r) < 0.1) r += 0.04;
    const s = 0.14 + rnd2() * 0.2, q = new T.DodecahedronGeometry(s, 1);
    q.scale(1.25, 1, 0.62);
    put(q, cx2 + Math.cos(a) * r, cy2 + Math.sin(a) * r, G + s * 0.22, ["#cfc6b6", "#b9b2a5", "#ddd5c6", "#a9a69c"][rnd2() * 4 | 0], rnd2() * 6);
  }
  const bench = (x, y, a) => {
    const c = Math.cos(a), s = Math.sin(a), at = (u, v, z, w, d, h, col, rx = 0) => put(new T.BoxGeometry(w, d, h), x + u * c - v * s, y + u * s + v * c, G + z, col, a, rx);
    for (const v of [-0.17, 0, 0.17]) at(0, v, 0.46, 1.7, 0.14, 0.05, "#b98a5c");
    for (const z of [0.68, 0.86]) at(0, 0.3, z, 1.7, 0.05, 0.13, "#b98a5c");
    for (const u of [-0.7, 0.7]) {
      at(u, 0, 0.22, 0.07, 0.46, 0.44, "#4b4f4e");
      at(u, 0.3, 0.66, 0.07, 0.06, 0.56, "#4b4f4e");
    }
    discs.push([x, y, 0.95]);
  };
  bench(9.9, 2, -0.28);
  bench(13.9, -1.3, -1.7);
  for (const [x, y] of LAMPS) {
    put(cyl(0.03, 0.045, 1.15), x, y, G + 0.57, "#3f4345");
    put(cyl(0.12, 0.15, 0.07, 14), x, y, G + 0.03, "#3f4345");
    put(cyl(0.05, 0.17, 0.1, 14), x, y, G + 1.38, "#3f4345");
    discs.push([x, y, 0.3]);
  }
  for (const [x, y, r] of [[10, -2.9, 0.24], [10.45, -3.2, 0.18], [11.3, -0.6, 0.26], [11, -0.2, 0.17], [11.7, -1, 0.15]]) {
    put(new T.CircleGeometry(r, 22, 0.4, 5.7), x, y, G + 0.03, "#7fa65c");
    if (r > 0.2) for (let i = 0; i < 7; i++) put(new T.SphereGeometry(0.05, 8, 6).scale(1.5, 0.6, 0.9).translate(0.055, 0, 0), x + 0.04, y + 0.03, G + 0.075, "#f3c1cf", i * 0.9);
  }
  const sg = mergeGeometries(solid), Q = Math.floor(leaf.length), lg = new T.IcosahedronGeometry(1, 1), ib = new Float32Array(Q * 4), nb = new Float32Array(Q * 4), cb = new Float32Array(Q * 4);
  leaf.forEach((l, i) => {
    ib.set(l.slice(0, 4), i * 4);
    nb.set([l[4], l[5], l[6], l[10]], i * 4);
    cb.set([l[7] ** 2.2, l[8] ** 2.2, l[9] ** 2.2, l[11]], i * 4);
  });
  const li = new T.InstancedBufferGeometry();
  li.index = lg.index;
  li.setAttribute("position", lg.attributes.position);
  li.setAttribute("normal", lg.attributes.normal);
  li.setAttribute("ip", new T.InstancedBufferAttribute(ib, 4));
  li.setAttribute("im", new T.InstancedBufferAttribute(nb, 4));
  li.setAttribute("ic", new T.InstancedBufferAttribute(cb, 4));
  li.instanceCount = Q;
  const LEAFV = `in vec4 ip, im, ic; uniform float uT; vec3 leaf(){ float a = im.w; vec3 q = position * vec3(1., 1., .62); q = vec3(q.x, q.y * cos(a) - q.z * sin(a), q.y * sin(a) + q.z * cos(a)); q = vec3(q.x * cos(a * 3.) - q.y * sin(a * 3.), q.x * sin(a * 3.) + q.y * cos(a * 3.), q.z); vec3 p = ip.xyz + q * ip.w * GAN; p.xy += ic.w * vec2(sin(uT * 1.1 + ip.x * .7 + ip.y * .4), cos(uT * .9 + ip.y * .8)) * (1. + .5 * sin(uT * 2.3 + a * 2.)); return p; }`;
  const rt = new T.WebGLRenderTarget(nhe ? 1024 : 2048, nhe ? 1024 : 2048, { type: T.UnsignedByteType, depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }), oc = new T.OrthographicCamera(-R0, R0, R0, -R0, 0, 50);
  oc.position.z = 30;
  oc.updateMatrixWorld();
  const PJ = `vec4 pj(vec3 p){ float h = p.z + .25; p.xy -= vec2(${(SUN.x / SUN.z).toFixed(4)}, ${(SUN.y / SUN.z).toFixed(4)}) * h; p.z = 0.; return projectionMatrix * viewMatrix * vec4(p, 1.); }`, white = "void main(){ gl_FragColor = vec4(1., 0., 0., 1.); }", ms = new T.Scene(), add = { blending: T.CustomBlending, blendEquation: T.MaxEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor, depthTest: false, side: T.DoubleSide };
  const m1 = new T.Mesh(li, new T.ShaderMaterial({ vertexShader: `
#define GAN 1.
${LEAFV} ${PJ} void main(){ gl_Position = pj(leaf()); }`, fragmentShader: white, uniforms: { uT: { value: 0 } }, ...add })), m2 = new T.Mesh(sg, new T.ShaderMaterial({ vertexShader: `${PJ} void main(){ gl_Position = pj(position); }`, fragmentShader: white, ...add }));
  m1.frustumCulled = m2.frustumCulled = false;
  ms.add(m1, m2);
  const dg = mergeGeometries(discs.map(([x, y, r]) => new T.PlaneGeometry(r * 2.2, r * 2.2).translate(x, y, 0))), m3 = new T.Mesh(dg, new T.ShaderMaterial({ vertexShader: "out vec2 u; void main(){ u = uv * 2. - 1.; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }", fragmentShader: "in vec2 u; void main(){ float d = clamp(1. - length(u), 0., 1.); gl_FragColor = vec4(0., d * d * (3. - 2. * d), 0., 1.); }", ...add }));
  m3.frustumCulled = false;
  ms.add(m3);
  const c0 = new T.Color(), a0 = R.getClearAlpha();
  R.getClearColor(c0);
  R.setClearColor(0, 1);
  R.setRenderTarget(rt);
  R.clear();
  R.render(ms, oc);
  R.setRenderTarget(null);
  R.setClearColor(c0, a0);
  un.uMask.value = rt.texture;
  const W = "out vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }";
  const [cx, cy, pa, pb, pr] = POND, SD = `float sg(vec2 p, vec2 a, vec2 b){ vec2 u = b - a, q = p - a; return length(q - u * clamp(dot(q, u) / dot(u, u), 0., 1.)); } float pond(vec2 p){ p -= vec2(${cx}, ${cy}); p = vec2(p.x * ${Math.cos(pr).toFixed(4)} + p.y * ${Math.sin(pr).toFixed(4)}, -p.x * ${Math.sin(pr).toFixed(4)} + p.y * ${Math.cos(pr).toFixed(4)}) / vec2(${pa.toFixed(2)}, ${pb.toFixed(2)}); float t = atan(p.y, p.x); return (length(p) - 1. - .09 * sin(t * 3. + .6) - .05 * sin(t * 5.)) * ${pb.toFixed(2)}; } float bx(vec2 p){ return length(max(abs(p - vec2(0., -.2)) - vec2(5.62, 4.9), 0.)); }
vec3 vor(vec2 p){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9.; vec2 id = vec2(0.); for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 o = vec2(x, y), c = i + o; vec2 r = o + .5 + .36 * (vec2(h21(c), h21(c + 31.7)) * 2. - 1.) - f; float d = dot(r, r); if (d < a) { b = a; a = d; id = c; } else if (d < b) b = d; } return vec3(sqrt(b) - sqrt(a), h21(id), sqrt(a)); }`;
  const ground = new T.Mesh(new T.PlaneGeometry(130, 130), mat(W, `in vec3 vP; ${COMMON} ${SD} void main(){ vec2 p = vP.xy, q = p / ${(2 * R0).toFixed(1)} + .5; float sh = 0., ao = 0.; for (int i = 0; i < 9; i++) { float a = float(i) * 2.4 + h21(floor(p * 60.)) * .9, r = sqrt(float(i) / 9.) * .0026; vec2 m = texture(uMask, q + vec2(cos(a), sin(a)) * r).rg; sh += m.r / 9.; ao += m.g / 9.; } float inm = step(max(abs(q.x - .5), abs(q.y - .5)), .495); sh *= inm; ao *= inm;
 vec3 a = co(p), n = vec3(0., 0., 1.); float d = 99.; ${segs(PATH)} ${segs(BR)} float wob = (fb(p * 2.6) - .5) * .28, pth = smoothstep(.62, .56, d + wob); vec3 v = vor(p * 1.75 + (fb(p * 3.) - .5) * .2); vec3 stone = mix(L(vec3(.86, .82, .74)), L(vec3(.76, .72, .66)), v.y) * (.92 + .14 * ns(p * 14.)); float jo = smoothstep(.05, .13, v.x); a = mix(a, mix(a * .72, stone, jo), pth);
 float b = bx(p), dk = smoothstep(1.34, 1.32, b); vec2 t = p / .62; t.x += .5 * mod(floor(t.y), 2.); vec2 f = abs(fract(t) - .5); float w = .012 + fwidth(t.x) * .7, gl = 1. - smoothstep(.5 - w - .022, .5 - .022, max(f.x, f.y)); vec3 tile = mix(L(vec3(.88, .85, .79)), L(vec3(.81, .78, .73)), h21(floor(t))) * (.94 + .1 * ns(p * 17.)); a = mix(a, mix(L(vec3(.60, .57, .50)), tile, gl), dk); a = mix(a, L(vec3(.70, .67, .61)), dk * smoothstep(1.16, 1.18, b));
 float pd = pond(p); a = mix(a, L(vec3(.80, .74, .60)), smoothstep(.34 + wob, .1 + wob, pd) * (1. - pth)); ao = (1. - .62 * ao) * (1. - .22 * smoothstep(.16, 0., abs(b - 1.36)) * step(1.33, b));
 vec3 c = lit(a, vP, n, sh, ao); gl_FragColor = xa(c, vP); ${END}`, { depthWrite: true }));
  ground.position.z = G;
  ground.renderOrder = -5;
  g.add(ground);
  const sky = new T.Mesh(new T.SphereGeometry(70, 32, 20), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: un, vertexShader: W, fragmentShader: `in vec3 vP; ${COMMON} void main(){ float h = normalize(vP - vec3(0., 0., 1.)).z; vec3 d = mix(L(vec3(.74, .90, 1.)) * 2.5, L(vec3(.40, .70, .98)) * 2.0, smoothstep(0., .45, h)), n = mix(L(vec3(.075, .10, .15)), L(vec3(.03, .05, .10)), smoothstep(0., .4, h)); gl_FragColor = vec4(mix(d, n, uN), 1.); ${END}` }));
  sky.renderOrder = -9;
  g.add(sky);
  const water = new T.Mesh(new T.CircleGeometry(5, 48).translate(cx, cy, 0), mat(W, `in vec3 vP; ${COMMON} ${SD} void main(){ vec2 p = vP.xy; float d = pond(p); if (d > .02) discard; float t = uT * .22; vec2 e = vec2(.06, 0.); 
#define H(q) (fb((q) * 1.5 + vec2(t, t * .7)) + .6 * fb((q) * 3.1 - vec2(t * 1.2, -t)))
 float h = H(p); vec3 n = normalize(vec3((h - H(p + e)) * .55, (h - H(p + e.yx)) * .55, .30)), E = normalize(cameraPosition - vP), r = reflect(-E, n); float f = .06 + .94 * pow(1. - max(dot(n, E), 0.), 3.2), sh = texture(uMask, p / ${(2 * R0).toFixed(1)} + .5).r, dp = smoothstep(0., -1.3, d); vec3 deep = mix(L(vec3(.50, .72, .66)), L(vec3(.20, .46, .48)), dp), sky = mix(L(vec3(.80, .90, .95)), L(vec3(.55, .76, .92)), clamp(r.z, 0., 1.)) * 1.5; vec3 day = mix(deep * (1.45 - .7 * sh) * (1. - cloud(p)), sky, f) + pow(max(dot(r, vec3(${SUN.toArray().map((v) => v.toFixed(4)).join(",")})), 0.), 160.) * 2.2 * (1. - sh); vec3 ng = mix(L(vec3(.06, .13, .18)) * .6, L(vec3(.13, .19, .33)), f) + lamps(vP, n) * (.05 + .35 * f) + pow(max(dot(r, normalize(vec3(-.5, .55, .62))), 0.), 900.) * vec3(.30, .34, .42); vec3 c = mix(day, ng, uN); c = mix(c, mix(vec3(.95), vec3(.10, .13, .17), uN), smoothstep(-.10, -.02, d + (h - .8) * .16) * .5); gl_FragColor = xa(c, vP); ${END}`, { depthWrite: false }));
  water.position.z = G + 0.012;
  water.renderOrder = -4;
  g.add(water);
  const trees = new T.Mesh(li, mat(`
#define GAN smoothstep(5., 10., distance(cameraPosition, ip.xyz))
${LEAFV} out vec3 vP, vN, vC; out float vA; void main(){ vec3 p = leaf(); vP = p; vN = normalize(mix(normalize(p - ip.xyz), im.xyz, .66)); vC = ic.rgb; vA = .52 + .48 * smoothstep(-.7, .75, im.z); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`, `in vec3 vP, vN, vC; in float vA; ${COMMON} void main(){ vec3 n = normalize(vN); vec3 c = lit(vC * (.72 + .28 * vA) , vP, n, .28 * (1. - vA), vA); c += mix(vC * vec3(1.1, 1.05, .45) * pow(max(dot(normalize(vP - cameraPosition), vec3(${SUN.toArray().map((v) => (-v).toFixed(4)).join(",")})) * -.5 + .5, 0.), 3.) * .18, vec3(0.), uN); gl_FragColor = xa(c, vP); ${END}`));
  trees.frustumCulled = false;
  trees.renderOrder = -3;
  g.add(trees);
  const hard = new T.Mesh(sg, mat(`in vec3 color; out vec3 vP, vN, vC; void main(){ vP = position; vN = normal; vC = color; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`, `in vec3 vP, vN, vC; ${COMMON} void main(){ if (distance(vP, cameraPosition) < 6.) discard; vec3 c = lit(vC, vP, normalize(vN), 0., .72 + .28 * smoothstep(-.25, .3, vP.z)); gl_FragColor = xa(c, vP); ${END}`));
  hard.frustumCulled = false;
  hard.renderOrder = -3;
  g.add(hard);
  const bl = nhe ? 5e3 : 15e3, bp = new Float32Array(bl * 4);
  let o = 0, tries = 0;
  while (o < bl && tries++ < bl * 12) {
    const a = rnd2() * 6.28, r = 5 + Math.sqrt(rnd2()) * 14, x = Math.cos(a) * r, y = Math.sin(a) * r - 0.2;
    if (box(x, y) < 1.42 || seg(x, y, PATH) < 0.74 || seg(x, y, BR) < 0.74 || pond(x, y) < 0.3) continue;
    bp.set([x, y, 0.6 + rnd2() * 0.8, rnd2() * 6.28], o++ * 4);
  }
  const bg = new T.InstancedBufferGeometry();
  bg.setAttribute("position", new T.Float32BufferAttribute([-0.022, 0, 0, 0.022, 0, 0, 0.03, 0, 0.15, -0.06, 0.02, 0, -0.02, 0.02, 0, -0.1, 0.03, 0.11, 0.02, 0.03, 0, 0.06, 0.03, 0, 0.11, 0.02, 0.1], 3));
  bg.setAttribute("ip", new T.InstancedBufferAttribute(bp, 4));
  bg.instanceCount = o;
  const grass = new T.Mesh(bg, mat(`in vec4 ip; out vec3 vP; out float vH; uniform float uT; void main(){ float a = ip.w; vec3 q = position * ip.z; q.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.xy; vH = position.z / .15; q.xy += vH * .035 * vec2(sin(uT * 1.5 + ip.x * .8 + ip.y * .5), cos(uT * 1.2 + ip.x * .5)); vP = vec3(ip.xy + q.xy, ${G} + q.z); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`, `in vec3 vP; in float vH; ${COMMON} void main(){ float sh = texture(uMask, vP.xy / ${(2 * R0).toFixed(1)} + .5).r; vec3 c = lit(co(vP.xy) * (.92 + .34 * vH), vP, vec3(0., 0., 1.), sh, .9); gl_FragColor = xa(c, vP); ${END}`, { side: T.DoubleSide }));
  grass.frustumCulled = false;
  grass.renderOrder = -4;
  g.add(grass);
  const pt = [...LAMPS.map(([x, y]) => [x, y, G + 1.25, 1, 0]), ...trong.map(([x, y, z, k2]) => [x, y, z, 1 + k2, 0]), ...Array.from({ length: nhe ? 14 : 34 }, () => {
    let x, y;
    do {
      const a = rnd2() * 6.28, r = 7 + rnd2() * 8;
      x = Math.cos(a) * r;
      y = Math.sin(a) * r;
    } while (box(x, y) < 1.2);
    return [x, y, G + 0.5 + rnd2() * 1.3, 0, rnd2() * 100];
  })], pg = new T.InstancedBufferGeometry();
  pg.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  pg.setIndex([0, 1, 2, 0, 2, 3]);
  pg.setAttribute("ip", new T.InstancedBufferAttribute(new Float32Array(pt.flatMap((p) => p.slice(0, 4))), 4));
  pg.setAttribute("is", new T.InstancedBufferAttribute(new Float32Array(pt.map((p) => p[4])), 1));
  pg.instanceCount = pt.length;
  const glow = new T.Mesh(pg, mat(`in vec4 ip; in float is; uniform float uT; out vec2 vU; out float vK, vB; out vec3 vP; void main(){ vU = position.xy; vK = ip.w; vec3 p = ip.xyz; if (ip.w < .5) p += vec3(sin(uT * .31 + is) + .4 * sin(uT * .9 + is * 3.), cos(uT * .27 + is * 1.7), .35 * sin(uT * .6 + is * 2.)) * .7; vB = ip.w > .5 ? 1. : pow(max(sin(uT * 1.1 + is * 5.), 0.), 2.); vP = p; vec4 v = viewMatrix * vec4(p, 1.); v.xy += position.xy * (ip.w > 1.01 ? ip.w - 1. : ip.w > .5 ? 1.05 : .085); v.z += .1; gl_Position = projectionMatrix * v; }`, `in vec2 vU; in float vK, vB; in vec3 vP; ${COMMON} void main(){ float d = length(vU), c, a; if (vK > .5) { float bulb = vK > 1.01 ? 0. : smoothstep(.115, .095, d); c = bulb; a = max(bulb, pow(max(1. - d, 0.), 3.) * (vK > 1.01 ? .42 : .55) * uN); } else { a = pow(max(1. - d, 0.), 2.) * vB * uN; c = 0.; } float r = length(vP.xy); a *= 1. - smoothstep(14., 24., r) * .7; if (uFade > 0.) a *= 1. - smoothstep(uFade * .5, uFade * .9, r); vec3 col = vK > .5 ? mix(vec3(1., .70, .34), mix(vec3(1., .97, .9), vec3(1., .93, .75), uN), c) : vec3(.95, 1., .55); gl_FragColor = vec4(col, a);
#include <colorspace_fragment>
}`, { depthWrite: false, toneMapped: false }));
  glow.frustumCulled = false;
  glow.renderOrder = 6;
  g.add(glow);
  g.userData = { la: Q, uFade: un.uFade, sky };
  return g;
}

// phong.js
var D = Math.PI / 180;
var clamp = (x, a, b) => Math.min(b, Math.max(a, x));
var V = (...a) => new T2.Vector3(...a);
var U = { uDay: { value: null }, uDark: { value: null }, uN: { value: 0 }, uA: { value: V(-99, -99, -99) }, uB: { value: V(99, 99, 99) }, uF: { value: new T2.Vector4(0, 0, 0, 0) }, uGrain: { value: null }, uT: { value: 0 }, uMu: { value: 0 }, uHoC: { value: Array.from({ length: 6 }, () => V(0, 0, 99)) }, uHoM: { value: Array.from({ length: 6 }, () => V()) } };
var EN = `uniform float uN; uniform vec3 uA, uB; uniform vec4 uF; void cut(vec3 p){ if (any(lessThan(p, uA)) || any(greaterThan(p, uB))) discard; } float dimAt(vec2 p){ return mix(1., .42, uF.w * smoothstep(uF.z, uF.z + 1.7, distance(p, uF.xy))); }`;
var vs = `in vec4 pf; in vec4 nm; in vec4 cl; in vec2 lm; in vec2 gr; uniform vec3 lo; uniform float span; out vec3 vP, vN, vC; out vec2 vL, vG; flat out int vM;
void main(){ vec4 w = modelMatrix * vec4(lo + pf.xyz * span, 1.); vP = w.xyz; vN = mat3(modelMatrix) * nm.xyz; vC = pow(cl.rgb, vec3(2.2)); vM = int(cl.a * 255. + .5); vL = lm; vG = gr / 1024.; gl_Position = projectionMatrix * viewMatrix * w; }`;
var fs = `precision highp float; in vec3 vP, vN, vC; in vec2 vL, vG; flat in int vM; uniform sampler2D uDay, uDark, uGrain; uniform vec3 uHoC[6], uHoM[6]; ${EN}
vec3 env(vec3 r, float gloss){ float up = smoothstep(-.25, .55, r.z), win = smoothstep(.35, .75, r.y) * smoothstep(-.1, .25, r.z) * smoothstep(.9, .5, r.z); vec3 d = mix(vec3(.42, .36, .29), vec3(.86, .93, 1.), up) + win * vec3(.7, .8, .9) + pow(max(dot(r, normalize(vec3(.62, -.42, .82))), 0.), mix(12., 90., gloss)) * vec3(3.2, 2.9, 2.4) * (.25 + gloss);
 vec3 n = mix(vec3(.05, .04, .04), vec3(.07, .1, .19), up) + pow(max(dot(r, normalize(vec3(.1, -.05, 1.))), 0.), mix(6., 40., gloss)) * vec3(1.1, .72, .4) * (.3 + gloss); return mix(d, n, uN); }
void main(){ cut(vP); vec3 a = vC, N = normalize(vN), E = normalize(cameraPosition - vP); if (dot(N, E) < 0. && vM == 7) N = -N; vec3 d = texture(uDay, vL).rgb, k = texture(uDark, vL).rgb, I = mix(d * d * DAYMAX, k * k * NIGHTMAX * 1.35 + vec3(.022, .028, .042), uN);
 if (vM == 4) { float g = texture(uGrain, vG * vec2(.55, 4.6)).r, h = texture(uGrain, vG * vec2(1.7, 17.)).g; a *= .74 + .36 * g + .16 * h; }
 if (vM == 5) a *= .95 + .1 * texture(uGrain, vG * 9.).b;
 float spec = vM == 1 ? .4 : vM == 2 ? 1. : vM == 3 ? 1. : vM == 4 ? .5 : vM == 7 ? .3 : 0., gl = vM == 2 ? 1. : vM == 3 ? .8 : vM == 4 ? .35 : .2, ao = clamp(dot(I, vec3(.33)) * mix(1.5, 3.5, uN), 0., 1.), f = pow(1. - max(dot(N, E), 0.), 5.); vec3 r = reflect(-E, N), c;
 if (vM == 6) c = a * mix(1.15, 3.4, uN); else { c = a * I; vec3 e = env(r, gl) * ao; if (vM == 3) c = c * .45 + a * e * .8; else c += e * spec * (.035 + .55 * f); if (vM == 5) c += a * I * .35 * pow(1. - max(dot(N, E), 0.), 3.); }
 for (int i = 0; i < 6; i++) { vec3 q = uHoC[i] - vP; float l = dot(q, q); c += (a + .05) * uHoM[i] * max(.25 + .75 * dot(N, q / sqrt(l + .01)), 0.) * 2.4 / (.8 + l * l * .55); }
 gl_FragColor = vec4(c * dimAt(vP.xy), 1.); 
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
var mk = (day, dark, meta) => new T2.ShaderMaterial({ glslVersion: null, vertexShader: vs.replaceAll("in vec4 pf", "attribute vec4 pf").replaceAll("in vec4 nm", "attribute vec4 nm").replaceAll("in vec4 cl", "attribute vec4 cl").replace("in vec2 lm", "attribute vec2 lm").replace("in vec2 gr", "attribute vec2 gr"), fragmentShader: fs.replace("DAYMAX", meta.max[0].toFixed(4)).replace("NIGHTMAX", meta.max[1].toFixed(4)), side: T2.DoubleSide, uniforms: { ...U, uDay: { value: day }, uDark: { value: dark }, lo: { value: V(...meta.lo) }, span: { value: meta.span } } });
var qv = `out vec2 vU; out vec3 vP; void main(){ vU = uv; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
var quadMat = (map, day, night, tone = false) => new T2.ShaderMaterial({ vertexShader: qv, fragmentShader: `in vec2 vU; in vec3 vP; uniform sampler2D map; uniform float kd, kn; ${EN} void main(){ cut(vP); vec4 t = texture(map, vU); gl_FragColor = vec4(t.rgb * mix(kd, kn, uN) * mix(1., dimAt(vP.xy), .8), 1.);
#include <colorspace_fragment>
}`, uniforms: { ...U, map: { value: map }, kd: { value: day }, kn: { value: night } }, toneMapped: false });
var canvasTex = (c) => {
  const t = new T2.CanvasTexture(c);
  t.colorSpace = T2.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
var loadTex = (u, srgb) => new Promise((ok, no) => new T2.TextureLoader().load(u, (t) => {
  if (srgb) t.colorSpace = T2.SRGBColorSpace;
  t.anisotropy = 8;
  ok(t);
}, void 0, no));
function grain() {
  const n = 256, d = new Uint8Array(n * n * 4), g = (N2, sx, sy) => {
    const a2 = Array.from({ length: N2 * N2 }, Math.random);
    return (x, y) => {
      x = x / n * N2 * sx % N2;
      y = y / n * N2 * sy % N2;
      const i = x | 0, j = y | 0, f = x - i, h = y - j, q = (u, v) => a2[v % N2 * N2 + u % N2];
      return (q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - h) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * h;
    };
  }, a = g(16, 1, 1), b = g(64, 1, 1);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = (y * n + x) * 4, s = Math.sin((a(x, y) * 3.2 + y / n * 6) * 6.283) * 0.5 + 0.5;
    d[k] = 255 * (0.35 * a(x, y) + 0.3 * b(x, y) + 0.35 * s);
    d[k + 1] = 255 * b(x / 4 | 0, y);
    d[k + 2] = 255 * Math.random();
    d[k + 3] = 255;
  }
  const t = new T2.DataTexture(d, n, n);
  t.wrapS = t.wrapT = T2.RepeatWrapping;
  t.magFilter = T2.LinearFilter;
  t.minFilter = T2.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
var parts = {};
var look = {};
var X = new T2.Matrix4();
var Y = new T2.Matrix4();
var Z = new T2.Matrix4();
var turn = (name, rz, yaw, nod, roll = 0) => {
  const m = parts[name];
  if (!m) return;
  const p = m.userData.pivot;
  X.makeRotationZ(yaw);
  Y.makeRotationAxis(V(Math.cos(rz), Math.sin(rz), 0), nod);
  Z.makeRotationAxis(V(Math.sin(rz), -Math.cos(rz), 0), roll);
  m.matrix.makeTranslation(p).multiply(X).multiply(Y).multiply(Z).multiply(new T2.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
};
function cuDong(t, dt, cam, nhin = () => false, hop = -9) {
  Object.entries(FACE).forEach(([id, deg], i) => {
    const rz = deg * D, p = parts[id + "_head"].userData.pivot, on = nhin(id);
    let y = Math.sin(t * 0.5 + i * 1.9) * 0.16 + Math.sin(t * 0.23 + i) * 0.1, n = 0.1 + Math.sin(t * 0.8 + i * 2.1) * 0.035;
    if (on) {
      let a2 = Math.atan2(cam.position.y - p.y, cam.position.x - p.x) - (rz - Math.PI / 2);
      a2 = Math.atan2(Math.sin(a2), Math.cos(a2));
      y = clamp(a2, -1.15, 1.15);
      n = -0.12;
    }
    if (id === "claude" && !on) {
      y = Math.sin(t * 0.4) * 0.55;
      n = 0.12;
    }
    const s = look[id] ||= { y, n }, k = 1 - Math.exp(-dt * 4);
    s.y += (y - s.y) * k;
    s.n += (n - s.n) * k;
    turn(id + "_head", rz, s.y, s.n, on ? 0.06 : 0);
    for (const [q, w] of [["L", 0], ["R", 1]]) {
      const busy = Math.sin(t * 0.7 + i * 1.3) > -0.35 && !on ? 1 : 0.15;
      if (id === "claude") turn(id + "_arm" + q, rz, w ? Math.sin(t * 1.3) * 0.12 : 0, w ? -0.12 + Math.sin(t * 1.9) * 0.1 : 0);
      else turn(id + "_arm" + q, rz, 0, Math.sin(t * 11 + i + w * 2.4) * 0.022 * busy);
    }
  });
  const h = t - hop, up = h < 1.15 ? Math.abs(Math.sin(h / 1.15 * Math.PI * 2)) * (h < 0.575 ? 0.55 : 0.24) : 0, a = 0.62;
  for (const [n, yaw, nod, roll] of [["cat_body", 0, 0, 0], ["cat_head", 0, 0, Math.sin(t * 1.1) * 0.035], ["cat_tail", 0, 0, Math.sin(t * 2.4) * 0.14]]) {
    turn(n, a, yaw, nod, roll);
    parts[n].matrix.elements[14] += up + (n === "cat_head" ? Math.sin(t * 2.2) * 6e-3 : 0);
  }
  const d = /* @__PURE__ */ new Date(), m = d.getMinutes() + d.getSeconds() / 60;
  for (const [n, r] of [["clock_m", m / 60], ["clock_h", (d.getHours() % 12 + m / 60) / 12]]) {
    const o = parts[n], p = o.userData.pivot;
    o.matrix.makeTranslation(p).multiply(X.makeRotationAxis(V(0, -1, 0), -r * Math.PI * 2)).multiply(Y.makeTranslation(-p.x, -p.y, -p.z));
  }
}
async function bytes(u, tell) {
  const r = await fetch(u);
  if (!r.ok) throw Error(u);
  const n = +r.headers.get("content-length") || 35e5, rd = r.body.getReader(), out = [];
  let g = 0;
  for (; ; ) {
    const { done, value } = await rd.read();
    if (done) break;
    out.push(value);
    g += value.length;
    tell(Math.min(1, g / n));
  }
  return new Response(new Blob(out).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
function mo(z, n) {
  const p = new Uint8Array(z, 4), m = (p.length - n * 24) / 3, o = new ArrayBuffer(n * 24 + m * 4), v = new Uint16Array(o, 0, n * 12), ix = new Uint32Array(o, n * 24);
  for (let c = 0; c < 12; c++) {
    const a2 = c * 2 * n, b2 = a2 + n;
    let t = 0;
    for (let i = 0, j = c; i < n; i++, j += 12) {
      const x = p[a2 + i] | p[b2 + i] << 8;
      v[j] = t += x >> 1 ^ -(x & 1);
    }
  }
  const a = 24 * n, b = a + m, d = b + m;
  let top = -1;
  for (let i = 0; i < m; i++) {
    const e = top + 1 - (p[a + i] | p[b + i] << 8 | p[d + i] << 16);
    ix[i] = e;
    if (e > top) top = e;
  }
  return o;
}
async function napPhong({ R, scene, goc = "", nhe = false, tell = () => {
}, man, chu, cho }) {
  const [meta, nen, ad, an, fd, fn] = await Promise.all([fetch(goc + "office.json").then((r) => r.json()), bytes(goc + "office.mesh", tell), ...["atlas_d", "atlas_n", "floor_d", "floor_n"].map((n2) => loadTex(`${goc}light/${n2}${nhe && n2[0] === "a" ? "_nho" : ""}.webp`))]), quads = {};
  U.uGrain.value = grain();
  const n = meta.verts, buf = mo(nen, n), ib = new T2.InterleavedBuffer(new Uint16Array(buf, 0, n * 12), 12), at = (A2, off, items, norm, S) => {
    const b = new T2.InterleavedBuffer(new A2(buf, 0, n * 24 / A2.BYTES_PER_ELEMENT), 24 / A2.BYTES_PER_ELEMENT);
    return new T2.InterleavedBufferAttribute(b, items, off / A2.BYTES_PER_ELEMENT, norm);
  };
  const A = { pf: at(Uint16Array, 0, 4, true), nm: at(Int8Array, 8, 4, true), cl: at(Uint8Array, 12, 4, true), lm: at(Uint16Array, 16, 2, true), gr: at(Int16Array, 20, 2, false) }, index = new T2.BufferAttribute(new Uint32Array(buf, n * 24), 1), M = mk(ad, an, { ...meta, max: meta.max.atlas }), F = mk(fd, fn, { ...meta, max: meta.max.floor });
  for (const p of meta.parts) {
    const g = new T2.BufferGeometry();
    for (const k in A) g.setAttribute(k, A[k]);
    g.setAttribute("position", A.pf);
    g.setIndex(index);
    g.setDrawRange(p.start, p.count);
    const m = new T2.Mesh(g, p.name === "floor" ? F : M);
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.userData.pivot = V(...p.pivot);
    parts[p.name] = m;
    scene.add(m);
  }
  const game = arcade(), gt = canvasTex(game.c);
  gt.magFilter = T2.NearestFilter;
  for (const q of meta.quads) {
    const [a, b, c, d] = q.p.map((p) => V(...p)), g = new T2.BufferGeometry().setFromPoints([a, b, c, d]);
    g.setAttribute("uv", new T2.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    let mat;
    if (q.name.startsWith("view")) {
      const [w, h] = q.name === "view_back" ? [1360, 800] : [600, 800];
      mat = new T2.ShaderMaterial({ vertexShader: qv, fragmentShader: `in vec2 vU; in vec3 vP; uniform sampler2D a, b; ${EN} void main(){ cut(vP); gl_FragColor = vec4(mix(texture(a, vU).rgb, texture(b, vU).rgb * 1.1, uN) * mix(1., dimAt(vP.xy), .7), 1.);
#include <colorspace_fragment>
}`, uniforms: { ...U, a: { value: canvasTex(view(false, w, h)) }, b: { value: canvasTex(view(true, w, h)) } }, toneMapped: false });
    } else if (q.name.startsWith("lid")) continue;
    else {
      const lit = !q.glow, t = q.name === "arcade" ? gt : man(q.name);
      mat = quadMat(t, lit ? 0.82 : 0.97, lit ? q.name === "board" ? 0.5 : 0.26 : 0.92);
    }
    const m = new T2.Mesh(g, mat);
    mat.side = T2.DoubleSide;
    scene.add(m);
    quads[q.name] = { mesh: m, c: a.clone().add(c).multiplyScalar(0.5), n: b.clone().sub(a).cross(d.clone().sub(a)).normalize(), w: a.distanceTo(b), h: a.distanceTo(d) };
  }
  const sh = new T2.Mesh(new T2.PlaneGeometry(40, 40), new T2.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, vertexShader: qv, uniforms: U, fragmentShader: `in vec2 vU; in vec3 vP; uniform float uN; uniform vec4 uF; float box(vec2 p, vec2 c, vec2 h){ vec2 q = abs(p - c) - h; return length(max(q, 0.)) + min(max(q.x, q.y), 0.); }
void main(){ float d = max(box(vP.xy, vec2(0., -.2), vec2(5.5, 4.75)), 0.), a = .34 * exp(-d * 2.6) + .16 * exp(-d * .75); float s = 0.; for (int i = 0; i < 7; i++) { float t = float(i) / 6.; s += smoothstep(.12 + t * .9, -.12 - t * .9, box(vP.xy, vec2(0., -.2) + vec2(-2.5, 1.63) * t, vec2(5.45, 4.7))); } a = max(a, a * .6 + .30 * smoothstep(0., 3.2, s) * exp(-d * .16)); gl_FragColor = vec4(mix(vec3(.13, .08, .035), vec3(0.), uN), a * mix(.85, 1., uN) * (1. - .5 * uF.w)); }` }));
  sh.position.z = -0.24;
  sh.renderOrder = -1;
  scene.add(sh);
  parts.shadow = sh;
  const vuon = parts.vuon = taoVuon(U, R, nhe, [[0.78, -0.53, 2.12, 1.9], [5.05, -4.6, 1.55, 1.5]]);
  scene.add(vuon);
  const f0 = meta.floor;
  const san = {};
  for (const id in chu) {
    const [c, rz, h] = cho[id], w = h * 1.45 * 2048 / 420, g = new T2.PlaneGeometry(w, h * 1.45), mat = new T2.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: qv, fragmentShader: `in vec2 vU; in vec3 vP; uniform sampler2D map, uDay, uDark; uniform float on; ${EN} void main(){ cut(vP); float a = texture(map, vU).a; vec2 q = (vP.xy - vec2(${f0[0].toFixed(3)}, ${f0[1].toFixed(3)})) / vec2(${f0[2].toFixed(3)}, ${f0[3].toFixed(3)}) * .996 + .002; vec3 d = texture(uDay, q).rgb, k = texture(uDark, q).rgb; vec3 c = mix(vec3(.030, .018, .012) * (.4 + d * d * ${meta.max.floor[0].toFixed(4)}), vec3(.95, .88, .78) * (.22 + k * k * ${meta.max.floor[1].toFixed(4)}), uN); c = mix(c, mix(vec3(.62, .06, .012), vec3(1.5, .42, .14), uN), on); gl_FragColor = vec4(c, a * .93 * mix(1., .35, uF.w));
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`, uniforms: { ...U, uDay: { value: fd }, uDark: { value: fn }, map: { value: canvasTex(word(chu[id], "#fff")) }, on: { value: 0 } } });
    const m = new T2.Mesh(g, mat);
    m.position.set(c[0], c[1], 0.012);
    m.rotation.z = rz * D;
    m.updateMatrixWorld();
    m.renderOrder = 2;
    scene.add(m);
    san[id] = m;
  }
  return { quads, san, game, gt };
}

// vanphong.js
var GOC = "/vendor/van-phong-3d/";
var BAN = { agy1: "thuky", agy2: "projtt", agy3: "trainai", agy4: "kurotsuki" };
var TAT = { hub: "vanphongai", ...BAN };
var chuTo = (nen, chu, mau) => () => cv(980, 700, (g, w, h) => {
  fill(g, nen, 0, 0, w, h);
  chu.forEach((s, i) => txt(g, s, 70, 190 + i * 130, 112, i === chu.length - 1 ? mau : "#fff", 800));
  for (let i = 0; i < 3; i++) rr(g, [mau, "#ffffff", "#ffffff66"][i], 70 + i * 190, 560, 160, 56, 28);
});
var VE = {
  ...CHUNG,
  thuky: () => code(["  const run = await harness.start(plan);", "+ for (const task of plan.tasks) {", "+   lanes.set(task.id, await worktree(task));", "+ }", "  await Promise.all(lanes.map(runWorker));", "", "  // mỗi thợ chỉ sửa phần việc của mình", "- merge(all);", "+ if (checks.every(ok)) merge(lane);"], "Bàn 01, chia việc"),
  projtt: () => code(["  kiểm tra máy chủ", "+ đạt  chỉ mở trên 127.0.0.1", "+ đạt  chặn trang lạ gửi lệnh", "+ đạt  không lộ khóa trong nhật ký", "", "  kiểm tra giao diện", "+ đạt  đổi màu sáng và tối", "+ đạt  đọc được trên màn hình nhỏ"], "Bàn 02, kiểm tra"),
  trainai: () => code(["  export function review(lane) {", '    const diff = git(lane.dir, "diff");', "+   const outside = files(diff).filter(", "+     f => !owned(f, lane.task));", "+   if (outside.length) return reject(lane);", "    return approve(lane);", "  }"], "Bàn 03, duyệt bản sửa"),
  kurotsuki: () => code(["  .pin-badge {", "    display: inline-flex;", "+   border-radius: 8px;", "+   box-shadow: var(--shadow-card);", "-   border: 1px solid #ccc;", "  }"], "Bàn 04, giao diện"),
  chat: () => cv(520, 880, (g, w, h) => {
    fill(g, "#fbf6ee", 0, 0, w, h);
    fill(g, "#b8432a", 0, 0, w, 92);
    txt(g, "Nhóm làm việc", 32, 58, 34, "#fff", 700);
    [[0, "Kế hoạch có 3 phần"], [1, "Mình nhận phần 1"], [1, "Mình nhận phần 2"], [0, "Xong thì gửi duyệt"], [1, "Đạt hết kiểm tra"], [0, "Gộp được rồi"]].forEach(([me, s], i) => {
      const x = me ? 130 : 28, y = 130 + i * 118;
      rr(g, me ? "#e9dccb" : "#fff", x, y, 362, 88, 24);
      txt(g, s, x + 26, y + 54, 30, "#2a2320", 500);
    });
  }),
  p_school: () => cv(500, 700, (g, w, h) => {
    fill(g, "#8f2f1c", 0, 0, w, h);
    ["Đạt", "kiểm tra", "mới gộp"].forEach((s, i) => txt(g, s, 44, 150 + i * 100, 88, i > 1 ? "#f2c14e" : "#fff", 800));
    g.strokeStyle = "#fff";
    g.lineWidth = 34;
    g.lineCap = g.lineJoin = "round";
    g.beginPath();
    g.moveTo(130, 540);
    g.lineTo(220, 620);
    g.lineTo(380, 450);
    g.stroke();
  }),
  p_rag: chuTo("#1f6b50", ["Mỗi thợ", "một nhánh", "riêng"], "#f2c14e"),
  marquee: () => cv(1024, 236, (g, w, h) => {
    fill(g, "#3a2470", 0, 0, w, h);
    txt(g, "Giờ nghỉ", w / 2, 164, 142, "#ffd98a", 800, "center");
  })
};
function mountStudioDiorama(container, { onProject } = {}) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, nhe = innerWidth < 820, root = document.documentElement;
  let R;
  try {
    R = new T3.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  } catch {
    return () => {
    };
  }
  R.toneMapping = T3.AgXToneMapping;
  R.toneMappingExposure = 1.12;
  const el = R.domElement;
  el.style.cssText = "display:block;width:100%;height:100%;touch-action:none;cursor:grab";
  container.append(el);
  const scene = new T3.Scene(), cam = new T3.PerspectiveCamera(33, 1, 0.08, 170);
  cam.up.set(0, 0, 1);
  const HOME = { t: V(0, -0.3, 0.9), az: -47, el: 31, d: 18 }, now = { t: V(0, -0.3, 0.9), az: -30, el: 24, d: 26 }, want = { t: V(0, -0.3, 0.9), az: -47, el: 31, d: 18 };
  const goc = [0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => V([-5.6, 5.6][i], [-5.1, 4.7][j], [-0.2, 3.2][k])))).filter((p) => !(p.z > 1 && p.x > 0 && p.y < 0));
  let W = 1, H = 1, ratio = 2, raf = 0, song = true, ready = false, dem = root.dataset.world === "claude-dark", hover = null, dirty = 3, san = {}, game, gt, speed = 4;
  const put = (s) => {
    const c = Math.cos(s.el * D);
    cam.position.set(s.t.x + s.d * c * Math.cos(s.az * D), s.t.y + s.d * c * Math.sin(s.az * D), s.t.z + s.d * Math.sin(s.el * D));
    cam.lookAt(s.t);
    cam.updateMatrixWorld();
  };
  function size() {
    W = container.clientWidth || innerWidth;
    H = container.clientHeight || innerHeight;
    R.setPixelRatio(Math.min(devicePixelRatio || 1, ratio));
    R.setSize(W, H, false);
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
    const nhung = root.classList.contains("is-embedded"), le = nhung || W <= 1120 ? 0.94 : Math.max(0.5, 1 - 640 / W), tren = nhung ? 0.92 : 0.8, duoi = nhung ? -0.9 : W <= 1120 ? -0.1 : -0.84;
    const s = { ...HOME, t: V(0, -0.3, 0.9), d: 18 }, v2 = V();
    for (let i = 0; i < 14; i++) {
      put(s);
      let a = [9, 9, -9, -9];
      for (const c of goc) {
        v2.copy(c).project(cam);
        a = [Math.min(a[0], v2.x), Math.min(a[1], v2.y), Math.max(a[2], v2.x), Math.max(a[3], v2.y)];
      }
      const h = Math.tan(cam.fov * D / 2) * s.d;
      s.t.add(V().setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar((a[0] + a[2]) / 2 * h * cam.aspect)).add(V().setFromMatrixColumn(cam.matrixWorld, 1).multiplyScalar((a[1] + a[3] - tren - duoi) / 2 * h));
      s.d *= Math.max((a[2] - a[0]) / (2 * le), (a[3] - a[1]) / (tren - duoi));
    }
    const k = want.d / HOME.d;
    HOME.t.copy(s.t);
    HOME.d = s.d;
    want.t.copy(s.t);
    want.d = s.d * (ready ? k : 1);
    dirty = 3;
  }
  const tay = /* @__PURE__ */ new Map();
  let khoang = 0;
  const xoay = (dx, dy) => {
    want.az = clamp(want.az - dx, -88, -2);
    want.el = clamp(want.el + dy, 8, 82);
    dirty = 3;
  }, phong = (k) => {
    want.d = clamp(want.d * k, HOME.d * 0.42, HOME.d * 1.35);
    speed = 8;
    dirty = 3;
  };
  const xuong = (e) => {
    if (e.button) return;
    el.setPointerCapture(e.pointerId);
    tay.set(e.pointerId, [e.clientX, e.clientY]);
    khoang = 0;
    el.style.cursor = "grabbing";
  };
  const dich = (e) => {
    const p = tay.get(e.pointerId);
    if (!p) return;
    speed = 12;
    if (tay.size === 1) xoay((e.clientX - p[0]) * 0.28, (e.clientY - p[1]) * 0.22);
    tay.set(e.pointerId, [e.clientX, e.clientY]);
    if (tay.size === 2) {
      const [a, b] = [...tay.values()], l = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (khoang) phong(khoang / l);
      khoang = l;
    }
  };
  const len = (e) => {
    tay.delete(e.pointerId);
    khoang = 0;
    if (!tay.size) el.style.cursor = "grab";
  }, cuon = (e) => {
    e.preventDefault();
    phong(Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -160, 160) * 16e-4));
  }, ve = () => {
    speed = 4;
    Object.assign(want, { az: HOME.az, el: HOME.el, d: HOME.d });
    dirty = 3;
  };
  el.addEventListener("pointerdown", xuong);
  el.addEventListener("pointermove", dich);
  el.addEventListener("pointerup", len);
  el.addEventListener("pointercancel", len);
  el.addEventListener("wheel", cuon, { passive: false });
  el.addEventListener("dblclick", ve);
  const re = (e) => {
    const k = e.target.closest?.('[id^="pin-"]')?.id.split("-")[1];
    const h = TAT[k] || null;
    if (h !== hover) {
      hover = h;
      dirty = 3;
    }
  };
  document.addEventListener("pointerover", re);
  const mau = new MutationObserver(() => {
    dem = root.dataset.world === "claude-dark";
    dirty = 40;
  });
  mau.observe(root, { attributes: true, attributeFilter: ["data-world", "class"] });
  const ro = new ResizeObserver(size);
  ro.observe(container);
  U.uN.value = +dem;
  size();
  const nhin = (id) => !!hover && CHO[hover].people.includes(id), diem = {}, v = V();
  let cu = performance.now(), t = 0, cham = 0, dem60 = 0, tong = 0;
  const frame = (ms) => {
    if (!song) return;
    raf = requestAnimationFrame(frame);
    const raw = (ms - cu) / 1e3;
    cu = ms;
    if (raw <= 0 || document.hidden) return;
    const dt = Math.min(0.05, raw);
    t += dt;
    tong += raw;
    if (++dem60 === 60) {
      if (tong / 60 > 0.021 && ratio > 1 && ++cham > 1) {
        ratio = Math.max(1, ratio - 0.35);
        cham = 0;
        R.setPixelRatio(Math.min(devicePixelRatio || 1, ratio));
        R.setSize(W, H, false);
      }
      dem60 = tong = 0;
    }
    const k = 1 - Math.exp(-dt * speed), q = 1 - Math.exp(-dt * 5);
    now.t.lerp(want.t, k);
    now.az += (want.az - now.az) * k;
    now.el += (want.el - now.el) * k;
    now.d *= Math.exp(Math.log(want.d / now.d) * k);
    put(now);
    if (Math.abs(want.d - now.d) > 0.01 || Math.abs(want.az - now.az) > 0.02 || Math.abs(want.el - now.el) > 0.02) dirty = 3;
    U.uN.value += (+dem - U.uN.value) * q;
    for (const id in san) {
      const u = san[id].material.uniforms.on;
      u.value += ((hover === id ? 1 : 0) - u.value) * q;
    }
    if (!calm || dirty > 0) {
      if (!calm) U.uT.value = t;
      cuDong(calm ? 1 : t, dt, cam, nhin);
      if (game.draw(calm ? 1 : t)) gt.needsUpdate = true;
      R.render(scene, cam);
      dirty--;
    }
    if (onProject) {
      const r = container.getBoundingClientRect();
      for (const id in TAT) {
        v.set(...CHO[TAT[id]].pin).project(cam);
        diem[id] = { x: r.left + (v.x + 1) / 2 * W, y: r.top + (1 - v.y) / 2 * H };
      }
      onProject(diem);
    }
  };
  (async () => {
    const anh = await loadTex(GOC + "man-hinh.webp", true), kq = await napPhong({ R, scene, goc: GOC, nhe, man: (n) => n === "code2" ? anh : canvasTex((VE[n] || CODE[n])()), chu: { vanphongai: "Hội đồng", thuky: "Bàn 01", projtt: "Bàn 02", trainai: "Bàn 03", kurotsuki: "Bàn 04" }, cho: Object.fromEntries(Object.values(TAT).map((id) => [id, CHO[id].floor])) });
    if (!song) return;
    ({ san, game, gt } = kq);
    if (calm) Object.assign(now, { ...HOME, t: HOME.t.clone() });
    put(now);
    cuDong(0, 1, cam);
    await R.compileAsync(scene, cam).catch(() => {
    });
    ready = true;
    cu = performance.now();
    container.dataset.ready = "1";
    raf = requestAnimationFrame(frame);
  })().catch((e) => {
    console.error("Không mở được cảnh 3D:", e);
  });
  return () => {
    song = false;
    cancelAnimationFrame(raf);
    mau.disconnect();
    ro.disconnect();
    document.removeEventListener("pointerover", re);
    scene.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose?.();
    });
    R.dispose();
    el.remove();
  };
}
export {
  mountStudioDiorama
};
