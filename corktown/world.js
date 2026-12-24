// Builds the 3D neighborhood from window.SCENE. Local metres: x east, y north, z up.
// three.js space is (x, z, -y).
(() => {
const S = window.SCENE, T = THREE, D = 0.1;
const rnd = s => { let a = (s * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const xy = p => { const o = []; for (let i = 0; i < p.length; i += 2) o.push([p[i] * D, p[i + 1] * D]); return o; };
const col = h => new T.Color(h);
const small = matchMedia('(pointer:coarse)').matches;

/* ---------- terrain ---------- */
const G = S.terrain, bin = atob(G.d), hgt = new Float32Array(G.nx * G.ny);
for (let i = 0; i < hgt.length; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v > 32767) v -= 65536; hgt[i] = v / 100; }
const X0 = G.x0, Y1 = G.y1, X1 = X0 + (G.nx - 1) * G.s, Y0 = Y1 - (G.ny - 1) * G.s;
function ground(x, y) {
  const c = Math.min(Math.max((x - X0) / G.s, 0), G.nx - 1.001), r = Math.min(Math.max((Y1 - y) / G.s, 0), G.ny - 1.001);
  const i = c | 0, j = r | 0, a = c - i, b = r - j, k = j * G.nx + i;
  const h00 = hgt[k], h10 = hgt[k + 1], h01 = hgt[k + G.nx], h11 = hgt[k + G.nx + 1];
  return a + b <= 1 ? h00 + (h10 - h00) * a + (h01 - h00) * b : h11 + (h01 - h11) * (1 - a) + (h10 - h11) * (1 - b);
}
// highest thing you can stand on that is not far above `from`
const decks = S.decks.map(d => { const p = xy(d.p), l = [0]; for (let i = 1; i < p.length; i++) l.push(l[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return { ...d, p, l, len: l[l.length - 1] }; });
function near(p, x, y) { let best = 1e9, at = 0, len = 0; for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay, L = Math.hypot(dx, dy) || 1e-6, t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (L * L))), d = Math.hypot(x - ax - dx * t, y - ay - dy * t); if (d < best) { best = d; at = len + t * L; } len += L; } return [best, at]; }
function stand(x, y, from = 1e9) {
  let z = ground(x, y);
  for (const d of decks) { const [q, at] = near(d.p, x, y); if (q < d.w / 2 + .3) { const h = d.a + (d.b - d.a) * at / d.len + .12; if (h > z && h < from + 1.3) z = h; } }
  return z;
}

/* ---------- geometry collector ---------- */
class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  tri(A, B, C, ua, ub, uc, k) {
    const ax = B[0] - A[0], ay = B[1] - A[1], az = B[2] - A[2], bx = C[0] - A[0], by = C[1] - A[1], bz = C[2] - A[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1;
    for (const [P, u] of [[A, ua], [B, ub], [C, uc]]) { this.p.push(P[0], P[2], -P[1]); this.n.push(nx / l, nz / l, -ny / l); this.u.push(u[0], u[1]); this.c.push(k.r, k.g, k.b); }
  }
  quad(A, B, C, E, w, h, k, u0 = 0, v0 = 0) { const a = [u0, v0], b = [u0 + w, v0], c = [u0 + w, v0 + h], e = [u0, v0 + h]; this.tri(A, B, C, a, b, c, k); this.tri(A, C, E, a, c, e, k); }
  wall(a, b, z0, z1, k, u0 = 0) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); this.quad([...a, z0], [...b, z0], [...b, z1], [...a, z1], L, z1 - z0, k, u0, z0); }
  cap(poly, zf, k, up = 1) { const v = poly.map(q => new T.Vector2(q[0], q[1])); for (const f of T.ShapeUtils.triangulateShape(v, [])) { let [i, j, l] = f; const a = poly[i], b = poly[j], c = poly[l]; const ccw = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0; if (ccw !== up > 0) [j, l] = [l, j]; const P = q => [q[0], q[1], typeof zf === 'function' ? zf(q[0], q[1]) : zf]; this.tri(P(poly[i]), P(poly[j]), P(poly[l]), poly[i], poly[j], poly[l], k); } }
  prism(poly, z0, z1, k, kt = k) { for (let i = 0; i < poly.length; i++) this.wall(poly[i], poly[(i + 1) % poly.length], z0, z1, k); this.cap(poly, z1, kt); }
  box(cx, cy, z0, z1, hx, hy, ux, uy, k) { const P = (s, t) => [cx + ux * hx * s - uy * hy * t, cy + uy * hx * s + ux * hy * t]; const q = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)]; this.prism(q, z0, z1, k); this.cap(q, z0, k, -1); }
  cone(cx, cy, z0, z1, r, n, k, a0 = 0) { for (let i = 0; i < n; i++) { const a = a0 + i / n * 2 * Math.PI, b = a0 + (i + 1) / n * 2 * Math.PI; this.tri([cx + r * Math.cos(a), cy + r * Math.sin(a), z0], [cx + r * Math.cos(b), cy + r * Math.sin(b), z0], [cx, cy, z1], [0, 0], [r, 0], [r / 2, z1 - z0], k); } }
  cyl(cx, cy, z0, z1, r, n, k) { const q = []; for (let i = 0; i < n; i++) q.push([cx + r * Math.cos(i / n * 6.2832), cy + r * Math.sin(i / n * 6.2832)]); this.prism(q, z0, z1, k); }
  build() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); this.p = this.n = this.u = this.c = null; return g; }
}

/* ---------- painted textures ---------- */
const canvas = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c; };
const tex = (c, rx, ry, srgb = true) => { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(1 / rx, 1 / ry); t.anisotropy = 8; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; };
const speck = (g, w, h, n, a) => { const r = rnd(7); for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${r() < .5 ? '0,0,0' : '255,255,255'},${r() * a})`; g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3); } };
const TX = {
  siding: tex(canvas(256, 256, (g, w, h) => { g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 32) { const q = g.createLinearGradient(0, y, 0, y + 32); q.addColorStop(0, '#fff'); q.addColorStop(.8, '#e6e6e6'); q.addColorStop(.88, '#8c8c8c'); q.addColorStop(1, '#c9c9c9'); g.fillStyle = q; g.fillRect(0, y, w, 32); } speck(g, w, h, 500, .06); }), 1.1, 1.1),
  brick: tex(canvas(512, 512, (g, w, h) => { g.fillStyle = '#cfc6ba'; g.fillRect(0, 0, w, h); const r = rnd(3); for (let j = 0; j < 16; j++) for (let i = -1; i < 8; i++) { const v = 205 + r() * 50 | 0; g.fillStyle = `rgb(${v},${v - r() * 8 | 0},${v - r() * 10 | 0})`; g.fillRect(i * 64 + (j % 2) * 32 + 2, j * 32 + 2, 60, 27); } speck(g, w, h, 2500, .1); }), 1.76, 1.2),
  plain: tex(canvas(256, 256, (g, w, h) => { g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, w, h); speck(g, w, h, 2500, .08); }), 3, 3),
  shingle: tex(canvas(512, 512, (g, w, h) => { const r = rnd(5); for (let j = 0; j < 16; j++) for (let i = -1; i < 16; i++) { const v = 165 + r() * 75 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * 34 + (j % 2) * 17, j * 32, 33, 32); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(i * 34 + (j % 2) * 17, j * 32 + 28, 34, 4); } speck(g, w, h, 5000, .15); }), 3, 3),
  flat: tex(canvas(256, 256, (g, w, h) => { g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, w, h); speck(g, w, h, 7000, .14); g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(0, 0, w, 3); }), 6, 6),
  tower: tex(canvas(256, 256, (g, w, h) => { g.fillStyle = '#efefef'; g.fillRect(0, 0, w, h); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const q = g.createLinearGradient(0, y * 64, 0, y * 64 + 44); q.addColorStop(0, '#5d6d7c'); q.addColorStop(1, '#33404d'); g.fillStyle = q; g.fillRect(x * 64 + 15, y * 64 + 12, 34, 42); } }), 13, 14.4),
  link: tex(canvas(64, 64, g => { g.strokeStyle = '#8f9698'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 64); g.moveTo(64, 0); g.lineTo(0, 64); g.stroke(); }), .16, .16),
  picket: tex(canvas(64, 128, g => { g.fillStyle = '#1d1f21'; g.fillRect(27, 0, 9, 128); g.fillRect(0, 14, 64, 8); g.fillRect(0, 108, 64, 8); }), .16, 1.15),
  leaf: (() => { const t = new T.CanvasTexture(canvas(256, 256, (g, w) => { const r = rnd(11); for (let i = 0; i < 170; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 104, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, v = 150 + r() * 105 | 0; g.fillStyle = `rgb(${v},${v},${v * .86 | 0})`; g.save(); g.translate(x, y); g.rotate(r() * 6.28); g.beginPath(); g.ellipse(0, 0, 13, 7, 0, 0, 6.3); g.fill(); g.restore(); } })); t.colorSpace = T.SRGBColorSpace; return t; })()
};

/* window and door faces: [real width, real height, painter]; the glow canvas marks panes lit at dusk */
const glass = (g, x, y, w, h, lit) => { if (lit) { g.fillStyle = '#ffd38a'; g.fillRect(x, y, w, h); return; } const q = g.createLinearGradient(x, y, x + w * .4, y + h); q.addColorStop(0, '#8fa6b5'); q.addColorStop(.45, '#46586a'); q.addColorStop(1, '#26313c'); g.fillStyle = q; g.fillRect(x, y, w, h); };
const FACE = {
  hung: [128, 224, (g, w, h, L) => { if (!L) { g.fillStyle = '#f3f0e8'; g.fillRect(0, 0, w, h); g.fillStyle = '#d2cdc0'; g.fillRect(0, h - 12, w, 12); g.fillRect(8, 14, w - 16, 3); } glass(g, 18, 24, w - 36, 84, L); glass(g, 18, 118, w - 36, 84, L); if (!L) { g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(18, 24, w - 36, 34); } }],
  arch: [128, 256, (g, w, h, L) => { const p = m => { g.beginPath(); g.moveTo(m, h); g.lineTo(m, 60); g.quadraticCurveTo(m, m, w / 2, m); g.quadraticCurveTo(w - m, m, w - m, 60); g.lineTo(w - m, h); g.closePath(); }; if (!L) { g.fillStyle = '#cfc3ac'; p(0); g.fill(); g.fillStyle = '#3a2d27'; p(13); g.fill(); } g.save(); p(20); g.clip(); glass(g, 20, 18, w - 40, 112, L); glass(g, 20, 138, w - 40, h - 152, L); g.restore(); if (!L) { g.fillStyle = '#d8cdb8'; g.fillRect(0, h - 13, w, 13); } }],
  sash: [256, 192, (g, w, h, L) => { if (!L) { g.fillStyle = '#4b5350'; g.fillRect(0, 0, w, h); } for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) glass(g, 7 + i * 41, 7 + j * 45, 37, 41, L); }],
  modern: [160, 192, (g, w, h, L) => { if (!L) { g.fillStyle = '#2b2e31'; g.fillRect(0, 0, w, h); } glass(g, 7, 7, 94, h - 14, L); glass(g, 107, 7, 46, h - 14, L); }],
  store: [384, 320, (g, w, h, L) => { if (!L) { g.fillStyle = '#26292a'; g.fillRect(0, 0, w, h); g.fillStyle = '#3a3029'; g.fillRect(0, 262, w, 58); } glass(g, 8, 8, 238, 40, L); glass(g, 8, 56, 238, 202, L); glass(g, 262, 8, 112, 40, L); if (!L) { g.fillStyle = '#4a372b'; g.fillRect(258, 54, 120, 266); } glass(g, 274, 70, 88, 170, L); if (!L) { g.fillStyle = '#c9a86a'; g.fillRect(270, 250, 7, 26); g.fillStyle = 'rgba(255,255,255,.13)'; g.beginPath(); g.moveTo(40, 56); g.lineTo(110, 56); g.lineTo(60, 258); g.lineTo(8, 258); g.fill(); } }],
  door: [128, 272, (g, w, h, L) => { if (!L) { g.fillStyle = '#f3f0e8'; g.fillRect(0, 0, w, h); g.fillStyle = '#6b2f26'; g.fillRect(15, 52, w - 30, h - 52); g.fillStyle = '#54231c'; g.fillRect(30, 170, 30, 82); g.fillRect(68, 170, 30, 82); g.fillStyle = '#d8b56a'; g.fillRect(98, 158, 7, 7); } glass(g, 17, 14, w - 34, 30, L); glass(g, 34, 68, w - 68, 82, L); }],
  bigdoor: [256, 224, (g, w, h, L) => { if (L) return; g.fillStyle = '#e4e1d8'; g.fillRect(0, 0, w, h); for (let j = 0; j < 4; j++) { g.fillStyle = '#b9b5aa'; g.fillRect(8, 8 + j * 54, w - 16, 3); for (let i = 0; i < 4; i++) { g.strokeStyle = '#c6c2b7'; g.lineWidth = 3; g.strokeRect(18 + i * 57, 19 + j * 54, 46, 32); } } }],
  bigarch: [512, 640, (g, w, h, L) => { const p = m => { const r = w / 2 - m; g.beginPath(); g.moveTo(m, h); g.lineTo(m, w / 2); g.arc(w / 2, w / 2, r, Math.PI, 0); g.lineTo(w - m, h); g.closePath(); }; if (!L) { g.fillStyle = '#ded5c0'; p(0); g.fill(); g.fillStyle = '#8c8270'; p(26); g.fill(); } g.save(); p(38); g.clip(); glass(g, 0, 0, w, h, L); g.fillStyle = L ? '#000' : '#4c5046'; for (let i = 1; i < 8; i++) g.fillRect(i * 64 - 3, 0, i % 4 ? 5 : 13, h); for (let j = 1; j < 10; j++) g.fillRect(0, j * 64 - 3, w, j === 4 ? 14 : 5); g.restore(); }],
  lancet: [96, 320, (g, w, h, L) => { const p = m => { g.beginPath(); g.moveTo(m, h - m); g.lineTo(m, 90); g.quadraticCurveTo(m + 4, 40, w / 2, m); g.quadraticCurveTo(w - m - 4, 40, w - m, 90); g.lineTo(w - m, h - m); g.closePath(); }; if (!L) { g.fillStyle = '#d6cbb6'; p(0); g.fill(); } g.save(); p(12); g.clip(); const r = rnd(2); for (let j = 0; j < 16; j++) for (let i = 0; i < 4; i++) { g.fillStyle = L ? '#ffb95e' : ['#2c4a78', '#7a2a34', '#34503c', '#8a6a2e', '#25304a'][r() * 5 | 0]; g.fillRect(12 + i * 18, j * 20, 17, 19); } g.restore(); }]
};
const units = {}; for (const k in FACE) units[k] = [];
const nightMats = [];
// a = left point, u = unit direction along wall, w/h = size, z = sill height
function unit(kind, cx, cy, z, ux, uy, w, h, off = .05, lit = false) { units[kind].push([cx + uy * off, cy - ux * off, z, ux, uy, w, h, lit ? 1 : 0]); }

/* ---------- signs ---------- */
const atlasC = document.createElement('canvas'); atlasC.width = 2048; atlasC.height = 2048; const ag = atlasC.getContext('2d'); let slot = 0; const cut = {};
const signGeo = new Geo(), white = col(0xffffff);
function sign(text, cx, cy, z, ux, uy, w, bg, fg, two) {
  const id = text + bg; let tw;
  if (cut[id]) tw = cut[id][2]; else { if (slot >= 256) return; const sx = (slot % 4) * 512, sy = (slot >> 2) * 32; slot++;
  ag.fillStyle = bg; ag.fillRect(sx, sy, 512, 32); ag.fillStyle = fg; ag.textAlign = 'center'; ag.textBaseline = 'middle';
  let f = 25; do { ag.font = `800 ${f}px Overpass, "Arial Narrow", Arial, sans-serif`; f--; } while (ag.measureText(text).width > 490 && f > 9);
  tw = Math.min(512, ag.measureText(text).width + 34); ag.fillText(text, sx + 256, sy + 17); cut[id] = [sx, sy, tw]; }
  const [sx, sy] = cut[id], h = w / tw * 32;
  const u0 = (sx + 256 - tw / 2) / 2048, u1 = (sx + 256 + tw / 2) / 2048, v0 = 1 - (sy + 31) / 2048, v1 = 1 - (sy + 1) / 2048;
  for (const s of two ? [1, -1] : [1]) { const a = [cx - ux * w / 2 * s + uy * .02 * s, cy - uy * w / 2 * s - ux * .02 * s], b = [cx + ux * w / 2 * s + uy * .02 * s, cy + uy * w / 2 * s - ux * .02 * s];
    signGeo.tri([...a, z], [...b, z], [...b, z + h], [u0, v0], [u1, v0], [u1, v1], white); signGeo.tri([...a, z], [...b, z + h], [...a, z + h], [u0, v0], [u1, v1], [u0, v1], white); }
}

/* ---------- buildings ---------- */
const M = { siding: new Geo(), brick: new Geo(), plain: new Geo(), shingle: new Geo(), flat: new Geo(), tower: new Geo() };
const TRIM = col(0xefece2), STONE = col(0xcdc4b0), DARK = col(0x2a2b2c), CONC = col(0xb3afa6);
const ROOFS = [0x77777a, 0x8a7c70, 0x6a7076, 0x968a7d, 0x80706a];
const B = S.b.map((b, i) => { const p = xy(b.p); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const q of p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); } return { ...b, i, p, bb: [x0, y0, x1, y1] }; });
const CELL = 25, cells = new Map(), key = (i, j) => i * 4096 + j;
for (const b of B) for (let i = Math.floor((b.bb[0] - 1) / CELL); i <= Math.floor((b.bb[2] + 1) / CELL); i++) for (let j = Math.floor((b.bb[1] - 1) / CELL); j <= Math.floor((b.bb[3] + 1) / CELL); j++) { const k = key(i + 200, j + 200); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(b); }
const inside = (p, x, y) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r; return r; };
function hit(x, y, skip) { for (const b of cells.get(key(Math.floor(x / CELL) + 200, Math.floor(y / CELL) + 200)) || []) if (b !== skip && b.k !== 'c' && x > b.bb[0] && x < b.bb[2] && y > b.bb[1] && y < b.bb[3] && inside(b.p, x, y)) return b; return null; }

const edges = b => b.p.map((a, i) => { const c = b.p[(i + 1) % b.p.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1e-6; return { i, a, b: c, L, ux: (c[0] - a[0]) / L, uy: (c[1] - a[1]) / L }; });
const at = (e, t, out = 0) => [e.a[0] + e.ux * t + e.uy * out, e.a[1] + e.uy * t - e.ux * out];
const open = (b, e, d = 1.1) => !hit(...at(e, e.L / 2, d), b);

function gabled(b, R) {
  const [mx, my, ux, uy, half] = b.g, z = b.z, mat = M[b.m === 'b' ? 'brick' : 'siding'], k = col(b.c), top = (x, y) => z + b.e + b.ri * Math.max(0, 1 - Math.abs(-(x - mx) * uy + (y - my) * ux) / half);
  const side = q => -(q[0] - mx) * uy + (q[1] - my) * ux, E = edges(b), zb = z - 1.5, house = b.k === 'h', fnd = z + (house ? .45 : .1), front = E[b.f] || E[0];
  for (const e of E) {
    const sa = side(e.a), sb = side(e.b), pts = [e.a]; if (sa * sb < 0) { const t = sa / (sa - sb); pts.push([e.a[0] + (e.b[0] - e.a[0]) * t, e.a[1] + (e.b[1] - e.a[1]) * t]); } pts.push(e.b);
    M.plain.wall(e.a, e.b, zb, fnd, CONC);
    for (let i = 0, u = 0; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1], L = Math.hypot(q[0] - p[0], q[1] - p[1]), za = top(...p), zq = top(...q);
      mat.tri([...p, fnd], [...q, fnd], [...q, zq], [u, fnd], [u + L, fnd], [u + L, zq], k); mat.tri([...p, fnd], [...q, zq], [...p, za], [u, fnd], [u + L, zq], [u, za], k); u += L; }
    if (house && b.m !== 'b' && e.L > 2) for (const t of [.06, e.L - .06]) { const c = at(e, t, .02); M.plain.box(c[0], c[1], fnd, Math.min(top(...at(e, t)), z + b.e + .2), .07, .04, e.ux, e.uy, TRIM); }
  }
  const rk = col(b.rc ?? ROOFS[b.s % 5]);
  for (const [f, A, Bb, C] of b.r) { const poly = xy(f), zf = (x, y) => z + A * x + Bb * y + C; const v = poly.map(q => new T.Vector2(...q)), along = q => (q[0] - mx) * ux + (q[1] - my) * uy, up = q => side(q) * Math.hypot(1, b.ri / half);
    for (const [i, j, l] of T.ShapeUtils.triangulateShape(v, [])) { let t = [poly[i], poly[j], poly[l]]; if ((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[1][1] - t[0][1]) * (t[2][0] - t[0][0]) < 0) t = [t[0], t[2], t[1]]; M.shingle.tri(...t.map(q => [...q, zf(...q) + .1]), ...t.map(q => [along(q), up(q)]), rk); M.plain.tri(...[t[0], t[2], t[1]].map(q => [...q, zf(...q) - .06]), [0, 0], [1, 0], [1, 1], TRIM); }
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; if (Math.abs(side(p)) < .05 && Math.abs(side(q)) < .05) continue; const L = Math.hypot(q[0] - p[0], q[1] - p[1]); M.plain.quad([...p, zf(...p) - .08], [...q, zf(...q) - .08], [...q, zf(...q) + .11], [...p, zf(...p) + .11], L, .2, TRIM); } }
  if (!house) { const w = Math.min(front.L * .72, 4.6); if (front.L > 2.4) unit('bigdoor', ...at(front, front.L / 2), z + .05, front.ux, front.uy, w, Math.min(2.2, b.e - .15), .04); return; }
  const fl = Math.max(1, Math.round((b.e - .3) / 2.95)), fh = Math.min(3.1, (b.e - .35) / fl), wk = b.m === 'b' ? 'arch' : 'hung', wh = Math.min(1.65, fh - 1.05);
  const doorT = front.L > 4 ? (b.s % 2 ? front.L * .24 : front.L * .76) : front.L / 2;
  for (const e of E) { if (e.L < 2 || !open(b, e, .7)) continue; const n = Math.max(1, Math.floor((e.L - .7) / (e === front ? 2.05 : 3.1)));
    for (let f = 0; f < fl; f++) for (let i = 0; i < n; i++) { const t = e.L * (i + .5) / n; if (e === front && f === 0 && Math.abs(t - doorT) < 1.05) continue; if (e !== front && R() < .22) continue; const zz = z + .55 + f * fh + .75; unit(wk, ...at(e, t), zz, e.ux, e.uy, .98, wh, .045, R() < .4); }
    const c = at(e, e.L / 2); if (Math.abs(side(c)) < half * .3 && b.ri > 2.2 && Math.abs(e.ux * ux + e.uy * uy) < .3) unit(wk, ...c, z + b.e + .3, e.ux, e.uy, .8, Math.min(1.35, b.ri * .42), .045, R() < .3); }
  unit('door', ...at(front, doorT), z + .5, front.ux, front.uy, 1.15, 2.4, .05, R() < .5);
  // porch on the street side, where there is room for one
  const room = open(b, front, 2.6), wide = b.s % 3, pw = wide ? Math.min(front.L - .3, 7) : 2.3, pc = wide ? front.L / 2 : Math.min(Math.max(doorT, 1.3), front.L - 1.3), dep = 1.9, tk = b.m === 'b' ? STONE : TRIM;
  if (room && front.L > 3.4) { const c = at(front, pc, dep / 2); M.plain.box(...c, z - .6, z + .48, pw / 2, dep / 2, front.ux, front.uy, col(0x8b8a84)); const rr = at(front, pc, dep / 2 + .1);
    M.plain.box(...rr, z + 2.95, z + 3.17, pw / 2 + .15, dep / 2 + .15, front.ux, front.uy, tk); const A = at(front, pc - pw / 2 - .15, 0), Bq = at(front, pc + pw / 2 + .15, 0), C = at(front, pc + pw / 2 + .15, dep + .3), F = at(front, pc - pw / 2 - .15, dep + .3); M.shingle.quad([...F, z + 3.17], [...C, z + 3.17], [...Bq, z + 3.72], [...A, z + 3.72], pw, 2.1, rk); for (const [p, q] of [[A, F], [Bq, C]]) { M.plain.tri([...p, z + 3.17], [...q, z + 3.17], [...p, z + 3.72], [0, 0], [1, 0], [0, 1], tk); M.plain.tri([...q, z + 3.17], [...p, z + 3.17], [...p, z + 3.72], [0, 0], [1, 0], [0, 1], tk); }
    const np = pw > 4 ? 4 : 2; for (let i = 0; i < np; i++) { const q = at(front, pc - pw / 2 + .12 + i * (pw - .24) / (np - 1), dep - .1); M.plain.box(...q, z + .48, z + 2.95, .075, .075, front.ux, front.uy, tk); }
    for (let i = 0; i < pw / .16; i++) { const t = pc - pw / 2 + .12 + i * .16; if (Math.abs(t - doorT) < .75) continue; if (i % 2 === 0) M.plain.box(...at(front, t, dep - .1), z + .55, z + 1.32, .025, .025, front.ux, front.uy, tk); }
    for (const s of [-1, 1]) { const l = s < 0 ? pc - pw / 2 : doorT + .75, r = s < 0 ? doorT - .75 : pc + pw / 2; if (r - l > .4) M.plain.box(...at(front, (l + r) / 2, dep - .1), z + 1.32, z + 1.4, (r - l) / 2, .05, front.ux, front.uy, tk); }
    for (let i = 0; i < 3; i++) M.plain.box(...at(front, doorT, dep + .15 + i * .28), z - .5, z + .36 - i * .15, .7, .16, front.ux, front.uy, CONC); }
  else for (let i = 0; i < 3; i++) M.plain.box(...at(front, doorT, .3 + i * .28), z - .5, z + .45 - i * .15, .75, .32 - i * .05, front.ux, front.uy, CONC);
  if (b.s % 10 < 6) { const s = b.s % 2 ? 1 : -1, d = half * .35, cx = mx + ux * s * 1.7 - uy * d, cy = my + uy * s * 1.7 + ux * d; if (inside(b.p, cx, cy)) M.brick.box(cx, cy, z + b.e, z + b.e + b.ri + .9, .36, .3, ux, uy, col(0x8a4a3a)); }
}
const AWN = ['#7c2a22', '#1f4d3a', '#23364d', '#2b2b2b', '#a56a1f', '#efe6d2'], INK = ['#fff', '#fff', '#fff', '#f4d58a', '#fff', '#2b1a14'];
function flat(b, R) {
  const z = b.z, h = b.h, E = edges(b), store = b.k === 's', big = Math.abs(area(b.p)) > 700, brick = b.m === 'b', mat = M[brick ? 'brick' : 'plain'], k = col(b.c), pr = z + h + (h > 4 ? .7 : .3), front = E[b.f];
  for (const e of E) { mat.wall(e.a, e.b, z - 1.5, pr, k); const i0 = at(e, 0, -.28), i1 = at(e, e.L, -.28); mat.quad([...i1, z + h], [...i0, z + h], [...i0, pr], [...i1, pr], e.L, .7, k); M.plain.quad([...e.a, pr], [...e.b, pr], [...i1, pr], [...i0, pr], e.L, .3, STONE); }
  M.flat.cap(b.p, z + h, col(b.rc ?? [0x8f8d88, 0x6f6e6c, 0xb5b2aa, 0x55565a][b.s % 4]));
  const fl = b.fl || Math.max(1, Math.round(h / (store ? 3.75 : big ? 4.4 : 3.4))), fh = h / fl, kind = b.w || (store ? (brick ? 'arch' : 'hung') : big && fl < 4 ? 'sash' : fl > 2 ? 'modern' : 'hung');
  const [ww, wh, sp] = { arch: [1.1, Math.min(2.1, fh - 1.1), 2], hung: [1.05, Math.min(1.7, fh - 1.2), 2.5], sash: [3.1, Math.min(2.4, fh - 1.4), 4.6], modern: [1.6, Math.min(1.9, fh - 1), 3.1] }[kind];
  for (const e of E) { if (e.L < 2.2 || !open(b, e)) continue; const street = store && (e === front || (front && e.ux * front.ux + e.uy * front.uy > .9 && e.L > 4)), n = Math.max(1, Math.floor((e.L - .6) / sp));
    for (let f = street ? 1 : 0; f < fl; f++) for (let i = 0; i < n; i++) { if (store && !street && R() < .45) continue; if (wh > .5) unit(kind, ...at(e, e.L * (i + .5) / n), z + f * fh + (f || !street ? .95 : 0), e.ux, e.uy, ww, wh, .045, R() < .35); }
    if (street) { const m = Math.max(1, Math.round(e.L / 4.6)), bw = e.L / m, sh = Math.min(3, fh - .75); for (let i = 0; i < m; i++) { unit('store', ...at(e, bw * (i + .5)), z + .08, e.ux, e.uy, bw - .5, sh, .06, R() < .8); }
      for (let i = 0; i <= m; i++) M.plain.box(...at(e, Math.min(Math.max(bw * i, .14), e.L - .14), .08), z - .3, z + sh + .7, .16, .1, e.ux, e.uy, brick ? STONE : TRIM);
      M.plain.box(...at(e, e.L / 2, .1), z + sh + .1, z + sh + .72, e.L / 2, .12, e.ux, e.uy, col([0x3b2c25, 0x2c3a35, 0x2e3440, 0x4a231d, 0xd9d2c2][b.s % 5]));
      if (h > 5.5) { M.plain.box(...at(e, e.L / 2, .28), pr - .35, pr + .12, e.L / 2 + .1, .34, e.ux, e.uy, col([0x5a3a2e, 0xcdc4b0, 0x3d4a44, 0x7a6a55][b.s % 4])); for (let t = .4; t < e.L; t += .85) M.plain.box(...at(e, t, .2), pr - .8, pr - .35, .07, .2, e.ux, e.uy, col(0xcdc4b0)); }
      else M.plain.box(...at(e, e.L / 2, .06), pr - .15, pr + .05, e.L / 2, .1, e.ux, e.uy, STONE);
      if (e === front) { const q = b.sg || []; q.slice(0, Math.max(1, Math.floor(e.L / 5))).forEach((s, i, a) => { const c = (b.s + i) % 6, w = Math.min(e.L / a.length - .8, 1.2 + s.length * .3); sign(s, ...at(e, e.L * (i + .5) / a.length, .26), z + sh + .14, e.ux, e.uy, w, AWN[c], INK[c]); });
        if (b.s % 3 === 0 && fh > 3) { const c = col(parseInt(AWN[b.s % 5].slice(1), 16)), t0 = .3, t1 = Math.min(e.L - .3, bw), A = at(e, t0, .08), Q = at(e, t1, .08), C = at(e, t1, 1.25), F = at(e, t0, 1.25); M.plain.quad([...F, z + 2.35], [...C, z + 2.35], [...Q, z + sh + .05], [...A, z + sh + .05], 3, 1.4, c); M.plain.quad([...A, z + sh], [...Q, z + sh], [...C, z + 2.3], [...F, z + 2.3], 3, 1.4, c); M.plain.wall(F, C, z + 2.12, z + 2.36, c); } } }
    else if (e === front && !store) { unit(big ? 'bigdoor' : 'door', ...at(e, e.L * (big ? .3 : .5)), z + .02, e.ux, e.uy, big ? 4 : 1.3, big ? Math.min(3.6, fh - .3) : 2.4, .08); if (b.sg) { const s = b.sg[0]; sign(s, ...at(e, e.L / 2, .1), z + Math.min(h - .9, fh + .05), e.ux, e.uy, Math.min(e.L - 1, 1.4 + s.length * .33), AWN[b.s % 6], INK[b.s % 6]); } } }
  if (Math.abs(area(b.p)) > 220) for (let i = 0, n = Math.min(9, Math.abs(area(b.p)) / 260); i < n; i++) { const x = b.bb[0] + R() * (b.bb[2] - b.bb[0]), y = b.bb[1] + R() * (b.bb[3] - b.bb[1]); if ([[2, 2], [-2, 2], [2, -2], [-2, -2]].every(q => inside(b.p, x + q[0], y + q[1]))) M.plain.box(x, y, z + h, z + h + 1.3, 1.2, .9, E[0].ux, E[0].uy, col(0xa9adae)); }
}
const area = p => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return s / 2; };
function tower(p, z0, z1, k, cap = col(0x77777a)) { for (let i = 0; i < p.length; i++) M.tower.wall(p[i], p[(i + 1) % p.length], z0, z1, k); M.flat.cap(p, z1, cap); }

/* landmarks: true footprints, hand-built fronts */
function station(b) {
  const z = b.z, base = col(0xd3cab6), shaft = col(0xc2b194), P = b.pt.map(q => ({ ...q, p: xy(q.p) })), tw = P.find(q => q.h === 70), pav = P.find(q => q.fl === 3), hall = P.filter(q => q !== tw && q !== pav);
  hall.forEach(q => { const h = q.fl === 2 ? 14.5 : q.fl === 1 ? 6 : 11, big = Math.abs(area(q.p)) > 3000; for (const e of edges({ p: q.p })) { M.plain.wall(e.a, e.b, z - 4, z + h + .8, base); M.plain.box(...at(e, e.L / 2, .2), z + h - .2, z + h + .8, e.L / 2 + .2, .5, e.ux, e.uy, STONE); if (e.L > 6 && big) for (let i = 0, n = Math.floor(e.L / 5.2); i < n; i++) unit('bigarch', ...at(e, e.L * (i + .5) / n), z + 1, e.ux, e.uy, 3.6, 8.6, .1, i % 2 === 0); } M.flat.cap(q.p, z + h, col(0x9b9a92)); });
  // main waiting-room pavilion, facing Roosevelt Park
  for (const e of edges({ p: pav.p })) M.plain.wall(e.a, e.b, z - 1, z + 22, base); M.flat.cap(pav.p, z + 22, col(0x8b8a83));
  const A = [-74.2, -8.5].map(v => v * 10), Bq = [-67.0, -10.7].map(v => v * 10), L = Math.hypot(Bq[0] - A[0], Bq[1] - A[1]), e = { a: Bq, b: A, L, ux: (A[0] - Bq[0]) / L, uy: (A[1] - Bq[1]) / L };
  M.plain.box(...at(e, L / 2, 2.6), z - 1, z + .5, L / 2 + 2, 4.6, e.ux, e.uy, STONE); M.plain.box(...at(e, L / 2, 1.2), z + 18.2, z + 22.6, L / 2 + .6, 1.7, e.ux, e.uy, base); M.plain.box(...at(e, L / 2, 1.4), z + 21.2, z + 22, L / 2 + 1.4, 2.5, e.ux, e.uy, STONE);
  M.plain.box(...at(e, L / 2, .4), z + .4, z + 18.4, L / 2, 1.2, e.ux, e.uy, base);
  for (let i = 0; i < 3; i++) unit('bigarch', ...at(e, L / 2 + (i - 1) * 16.6, 1.62), z + .6, e.ux, e.uy, 11.4, 15.6, .06, true);
  for (const t of [-1.5, -.5, .5, 1.5]) for (const s of [-1.15, 1.15]) { const q = at(e, L / 2 + t * 16.6 + s, 2.35); M.plain.cyl(...q, z + 1.6, z + 16.9, .78, 14, STONE); M.plain.box(...q, z + .4, z + 1.7, 1, 1, e.ux, e.uy, STONE); M.plain.box(...q, z + 16.8, z + 18.3, 1.05, 1.05, e.ux, e.uy, STONE); }
  for (const s of [-1, 1]) unit('bigarch', ...at(e, L / 2 + s * 31.5, 1.62), z + 3, e.ux, e.uy, 5.4, 9.4, .06, true);
  // office tower
  const H = 72;
  for (const q of edges({ p: tw.p })) { M.plain.wall(q.a, q.b, z + 5, z + 17, base); M.brick.wall(q.a, q.b, z + 17, z + 58, shaft); M.plain.wall(q.a, q.b, z + 58, z + H, base);
    M.plain.box(...at(q, q.L / 2, .3), z + 16.4, z + 17.4, q.L / 2 + .3, .6, q.ux, q.uy, STONE); M.plain.box(...at(q, q.L / 2, .3), z + 57.6, z + 58.5, q.L / 2 + .3, .6, q.ux, q.uy, STONE); M.plain.box(...at(q, q.L / 2, .8), z + H - 1.6, z + H + .7, q.L / 2 + 1.1, 1.3, q.ux, q.uy, STONE);
    const n = Math.floor(q.L / 3.35); for (let i = 0; i < n; i++) { const t = q.L * (i + .5) / n; for (let f = 0; f < 11; f++) unit('hung', ...at(q, t), z + 19 + f * 3.52, q.ux, q.uy, 1.55, 2.2, .06, (i * 7 + f * 13) % 5 < 2); unit('arch', ...at(q, t), z + 59.6, q.ux, q.uy, 1.75, 6.6, .08, i % 3 === 0); if (i % 1 === 0 && q.L > 9) M.plain.box(...at(q, q.L * i / n + .01, .12), z + 58.5, z + H - 1.6, .28, .22, q.ux, q.uy, STONE); } }
  M.flat.cap(tw.p, z + H, col(0x86857f)); const c = tw.p.reduce((a, q) => [a[0] + q[0] / tw.p.length, a[1] + q[1] / tw.p.length], [0, 0]); M.plain.box(...c, z + H, z + H + 5, 14, 5, e.ux, e.uy, shaft);
}
function church(b, o) {
  const z = b.z, k = col(o.k), rk = col(o.r), R = o.box, [cx, cy, ux, uy, hl, hw] = R, P = (s, t) => [cx + ux * s - uy * t, cy + uy * s + ux * t], ev = o.eave, rg = o.ridge, mat = M[o.stone ? 'plain' : 'brick'];
  const c = [P(-hl, -hw), P(hl, -hw), P(hl, hw), P(-hl, hw)]; for (const e of edges({ p: c })) { mat.wall(e.a, e.b, z - 1.5, z + ev, k); if (Math.abs(e.ux * ux + e.uy * uy) > .9) for (let i = 0; i < 6; i++) { unit('lancet', ...at(e, e.L * (i + .5) / 6), z + 2.4, e.ux, e.uy, 1.5, ev - 4, .06, true); mat.box(...at(e, e.L * i / 6 + .5, .5), z - 1, z + ev - 1.5, .4, .55, e.ux, e.uy, k); } }
  for (const s of [-1, 1]) { const a = P(s * hl, -hw * s), d = P(s * hl, hw * s), m = P(s * hl, 0); mat.tri([...a, z + ev], [...d, z + ev], [...m, z + rg], [0, ev], [2 * hw, ev], [hw, rg], k); }
  const E1 = [P(-hl - .3, -hw - .4), P(hl + .3, -hw - .4)], E2 = [P(hl + .3, hw + .4), P(-hl - .3, hw + .4)], r0 = [...P(-hl - .3, 0), z + rg + .1], r1 = [...P(hl + .3, 0), z + rg + .1], sl = Math.hypot(hw, rg - ev);
  M.shingle.quad([...E1[0], z + ev - .2], [...E1[1], z + ev - .2], r1, r0, 2 * hl, sl, rk); M.shingle.quad([...E2[0], z + ev - .2], [...E2[1], z + ev - .2], r0, r1, 2 * hl, sl, rk);
  const F = { a: P(hl, -hw), b: P(hl, hw), L: 2 * hw, ux: -uy, uy: ux }; for (const t of o.tc ? [.17, .83] : [.5]) unit('lancet', ...at(F, F.L * t), z + (o.tc ? 4.4 : 5.2), F.ux, F.uy, o.tc ? 1.9 : 3.4, ev - (o.tc ? 5 : 2.6), .08, true); if (o.tc) { const q = [o.tc[0] + ux * o.tw, o.tc[1] + uy * o.tw]; unit('door', ...q, z + .3, F.ux, F.uy, 2.6, 4.2, .1); unit('lancet', ...q, z + 5.6, F.ux, F.uy, 2.3, 4.6, .08, true); } for (const t of o.tc ? [.17, .83] : [.27, .5, .73]) unit('door', ...at(F, F.L * t), z + .3, F.ux, F.uy, t === .5 ? 2.4 : 1.5, t === .5 ? 3.9 : 3, .1);
  if (o.top) { const t = o.tc, w = o.tw, sh = o.shaft; mat.box(...t, z - 1.5, z + sh, w, w, ux, uy, k); for (const f of o.tc ? [.72, 1] : [.35, .7, 1]) M.plain.box(...t, z + sh * f - .4, z + sh * f + .2, w + .25, w + .25, ux, uy, STONE); for (const d of [[ux, uy], [-uy, ux], [-ux, -uy], [uy, -ux]]) { unit('lancet', t[0] + d[0] * w, t[1] + d[1] * w, z + sh * .74, -d[1], d[0], w * .8, sh * .2, .06); unit('lancet', t[0] + d[0] * w, t[1] + d[1] * w, z + sh * .42, -d[1], d[0], w * .5, sh * .16, .06); }
    M.shingle.cone(...t, z + sh, z + o.top, w * 1.18, 8, rk, Math.atan2(uy, ux) + .3927); for (const q of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) M.plain.cone(t[0] + (ux * q[0] - uy * q[1]) * w * .88, t[1] + (uy * q[0] + ux * q[1]) * w * .88, z + sh, z + sh + 4.5, .7, 6, STONE); }
}
const obb = p => { let best; for (const e of edges({ p })) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const q of p) { const s = q[0] * e.ux + q[1] * e.uy, t = -q[0] * e.uy + q[1] * e.ux; a = Math.min(a, s); b = Math.max(b, s); c = Math.min(c, t); d = Math.max(d, t); } if (!best || (b - a) * (d - c) < best[0]) best = [(b - a) * (d - c), (a + b) / 2 * e.ux - (c + d) / 2 * e.uy, (a + b) / 2 * e.uy + (c + d) / 2 * e.ux, e.ux, e.uy, (b - a) / 2, (d - c) / 2]; } return best.slice(1); };
// long axis pointing toward the street the building fronts
const axis = (b, to) => { let [cx, cy, ux, uy, a, c] = obb(b.p); if (a < c) [ux, uy, a, c] = [-uy, ux, c, a]; const f = edges(b)[b.f || 0], m = to || at(f, f.L / 2); if ((m[0] - cx) * ux + (m[1] - cy) * uy < 0) { ux = -ux; uy = -uy; } return [cx, cy, ux, uy, a, c]; };
function garage(b) { const z = b.z, E = edges(b), n = 5, fh = b.h / n; for (let f = 0; f < n; f++) { for (const e of E) { M.plain.wall(e.a, e.b, z + f * fh - (f ? 0 : 1), z + f * fh + 1.25, col(0xd6d3cb)); const i0 = at(e, 0, -.3), i1 = at(e, e.L, -.3); M.plain.quad([...i1, z + f * fh], [...i0, z + f * fh], [...i0, z + f * fh + 1.25], [...i1, z + f * fh + 1.25], e.L, 1.2, col(0x8d8b86)); M.plain.quad([...e.a, z + f * fh + 1.25], [...e.b, z + f * fh + 1.25], [...i1, z + f * fh + 1.25], [...i0, z + f * fh + 1.25], e.L, .3, CONC); for (let t = .3; t < e.L; t += 7.5) M.plain.box(...at(e, t, -.6), z + f * fh, z + (f + 1) * fh, .28, .28, e.ux, e.uy, CONC); for (let t = 0; t < e.L; t += 1.1) if (f) M.plain.box(...at(e, t, .12), z + f * fh - .2, z + f * fh + fh * .8, .05, .16, e.ux, e.uy, col(0x3c6e8f)); } M.flat.cap(b.p, z + f * fh, col(0x9c9a94)); M.plain.cap(b.p, z + f * fh - .35, col(0x77756f), -1); } M.flat.cap(b.p, z + b.h, col(0xaaa8a1)); for (const e of E) M.plain.wall(e.a, e.b, z + b.h - .4, z + b.h + 1.1, col(0xd6d3cb)); }

const GEOS = { ...M, sign: signGeo }, marks = () => [Object.values(GEOS).map(g => g.p.length), Object.values(units).map(u => u.length)];
for (const b of B) {
  const R = rnd(b.s + 1), m0 = marks();
  if (b.lm === 'Michigan Central Station') station(b);
  else if (b.lm === 'Most Holy Trinity Church') church(b, { k: 0x9b6251, r: 0x4c5452, box: axis(b, [711, -45]), eave: 11.5, ridge: 19.8, tw: 3.1, shaft: 25.5, top: 46, tc: [711.3, -34] });
  else if (b.lm === "St. Peter's Episcopal Church") church(b, { k: 0xb7a78c, r: 0x5b4a40, box: axis(b), eave: 9.5, ridge: 17 });
  else if (b.lm === 'Fort Street Presbyterian Church') church(b, { k: 0xa9a08c, r: 0x4b4f50, box: axis(b), eave: 14, ridge: 24, tw: 5, shaft: 42, top: 69, tc: [1234.4, -264], stone: 1 });
  else if (b.lm === 'Bagley Mobility Hub') garage(b);
  else if (b.k === 't') tower(b.p, b.z - 1, b.z + b.h, col([0xb9ab94, 0xa7a9ab, 0x9a7f6b, 0xc7c0b2][b.s % 4]));
  else if (b.k === 'c') { M.plain.prism(b.p, b.z + Math.max(2.6, b.h) - .5, b.z + Math.max(2.6, b.h), col(0xe8e6e0)); for (const q of b.p) M.plain.box(...q, b.z, b.z + b.h - .4, .12, .12, 1, 0, CONC); }
  else if (b.r) gabled(b, R);
  else { if (b.lm === 'Roosevelt Warehouse') Object.assign(b, { c: 0xc9bda3, m: 'b', w: 'sash', fl: 3, k: 'b' }); if (b.lm === 'The Godfrey Detroit') Object.assign(b, { c: 0x6f4a3d, m: 'b', w: 'modern', k: 'b' }); if (b.lm === 'The Corner') Object.assign(b, { c: 0x8a4a3b, m: 'b', w: 'modern', k: 's' }); flat(b, R); }
  b.span = [m0, marks()]; // which vertices and windows belong to this building, so it can be swapped for a scan
}
for (const [h, mh, c, n, p] of S.sky) tower(xy(p), -8 + mh, h, col(c || [0xb9ab94, 0xa7a9ab, 0x9a7f6b, 0xc7c0b2, 0x8d99a3][(p.length * 7 + (h | 0)) % 5]));

/* ---------- streets: paint, crossings, bridges, rails ---------- */
const links = new Geo(), pickets = new Geo(), paint = new Geo(), YEL = col(0xd9a520), WHT = col(0xe9e7e0);
const roads = S.roads.map(r => ({ c: r[0], w: r[1], n: r[2], p: xy(r[3]) }));
const main = roads.filter(r => r.n && !['motorway', 'service', 'link', 'alley'].includes(r.c));
const rc = new Map(); for (const r of main) for (let i = 1; i < r.p.length; i++) { const [a, b] = [r.p[i - 1], r.p[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), seen = new Set(); for (let t = 0; t <= L + 10; t += 10) { const s = Math.min(1, t / (L || 1)), k = key(Math.floor((a[0] + (b[0] - a[0]) * s) / 40) + 200, Math.floor((a[1] + (b[1] - a[1]) * s) / 40) + 200); if (seen.has(k)) continue; seen.add(k); if (!rc.has(k)) rc.set(k, []); rc.get(k).push([a, b, r]); } }
function streets(x, y, max = 60) { const o = {}; const I = Math.floor(x / 40) + 200, J = Math.floor(y / 40) + 200, q = Math.ceil(max / 40); for (let i = I - q; i <= I + q; i++) for (let j = J - q; j <= J + q; j++) for (const [a, b, r] of rc.get(key(i, j)) || []) { const d = near([a, b], x, y)[0]; if (d < max && (o[r.n] === undefined || d < o[r.n].d)) o[r.n] = { n: r.n, d, w: r.w, a, b }; } return Object.values(o).sort((a, b) => a.d - b.d); }
const over = (x, y) => { let z = ground(x, y); for (const d of decks) { const [q, a] = near(d.p, x, y); if (q < d.w / 2) z = Math.max(z, d.a + (d.b - d.a) * a / d.len + .12); } return z; };
function strip(p, off, w, k, on = 0, gap = 0, skip) { let run = 0; for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], dx = p[i][0] - ax, dy = p[i][1] - ay, L = Math.hypot(dx, dy); if (L < .05) continue; const ux = dx / L, uy = dy / L; for (let t = 0; t < L;) { const cyc = on + gap, ph = on ? run % cyc : 0, st = Math.min(L - t, on ? (ph < on ? on - ph : cyc - ph) : 4, 4); if (!on || ph < on - .01) { const A = [ax + ux * t, ay + uy * t], C = [ax + ux * (t + st), ay + uy * (t + st)], m = [(A[0] + C[0]) / 2, (A[1] + C[1]) / 2]; if (!skip || !skip(...m)) { const q = (P, s) => { const x = P[0] - uy * s, y = P[1] + ux * s; return [x, y, over(x, y) + .035]; }; paint.quad(q(A, off - w / 2), q(C, off - w / 2), q(C, off + w / 2), q(A, off + w / 2), st, w, k); } } t += Math.max(st, .02); run += st; } } }
for (const r of main) { if (!['primary', 'secondary', 'tertiary'].includes(r.c)) continue; const skip = (x, y) => streets(x, y, 14).some(s => s.n !== r.n && s.d < s.w / 2 + 3);
  strip(r.p, .14, .11, YEL, 0, 0, skip); strip(r.p, -.14, .11, YEL, 0, 0, skip); if (r.c === 'primary') for (const s of [-1, 1]) { strip(r.p, s * 3.5, .12, WHT, 3, 9, skip); strip(r.p, s * 7, .14, WHT, 0, 0, skip); strip(r.p, s * 8.6, .1, WHT, 0, 0, skip); } }
for (const c of S.cross) { const p = xy(c); for (const s of [-1.35, 1.35]) strip(p, s, .22, WHT); strip(p, 0, 2.3, WHT, .5, .75); }
for (const [t] of [['pitch']]) { const h = [5, 222], u = [.912, .41], v = [-.41, .912], P = (a, b) => [h[0] + u[0] * a + v[0] * b, h[1] + u[1] * a + v[1] * b], clay = col(0x7d5a4c), dr = (q, k, up) => { const c = q.map(s => [...s, ground(...s) + up]); for (let i = 1; i < c.length - 1; i++) paint.tri(c[0], c[i], c[i + 1], [0, 0], [1, 0], [1, 1], k); };
  const arc = [P(0, 0), P(33, 0)]; for (let a = 0; a <= 12; a++) { const g = a / 12 * Math.PI / 2; arc.push(P(Math.min(33, 19 + 24 * Math.cos(g * 1.02) - 8), Math.min(33, 19 + 24 * Math.sin(g * 1.02) - 8))); } arc.push(P(0, 33)); dr(arc, clay, .05); dr([P(3.5, 3.5), P(24.5, 3.5), P(24.5, 24.5), P(3.5, 24.5)], col(0x3a6b4c), .07); for (const q of [[0, 0], [27.4, 0], [27.4, 27.4], [0, 27.4]]) dr([P(q[0] - .4, q[1] - .4), P(q[0] + .4, q[1] - .4), P(q[0] + .4, q[1] + .4), P(q[0] - .4, q[1] + .4)], white, .1); strip([P(0, 0), P(80, 0)], 0, .12, white); strip([P(0, 0), P(0, 88)], 0, .12, white); const m = []; for (let i = 0; i < 16; i++) m.push(P(13.7 + 2.7 * Math.cos(i / 16 * 6.283), 13.7 + 2.7 * Math.sin(i / 16 * 6.283))); dr(m, clay, .09); }
const ASPH = col(0x55565a);
for (const d of decks) { const e = edges({ p: d.p }).slice(0, -1), zz = i => d.a + (d.b - d.a) * d.l[i] / d.len + .1; e.forEach((q, i) => { const z0 = zz(i), z1 = zz(i + 1), w = d.w / 2, L0 = at(q, 0, -w), L1 = at(q, q.L, -w), R0 = at(q, 0, w), R1 = at(q, q.L, w), th = .9; const top = d.w < 4 ? CONC : ASPH;
  M.plain.quad([...R0, z0], [...R1, z1], [...L1, z1], [...L0, z0], q.L, d.w, top); M.plain.quad([...L0, z0 - th], [...L1, z1 - th], [...R1, z1 - th], [...R0, z0 - th], q.L, d.w, CONC); const rail = d.w > 4 || d.w < 3 ? .95 : 0;
  for (const [a, c, y0, y1] of [[R0, R1, z0, z1], [L1, L0, z1, z0]]) { M.plain.quad([...a, y0 - th], [...c, y1 - th], [...c, y1 + (d.w > 4 ? .3 : .1)], [...a, y0 + (d.w > 4 ? .3 : .1)], q.L, 1, CONC); if (d.w < 4) { fenceQuad(a, c, y0, y1, 1.3); } } }); }
function fenceQuad(a, c, y0, y1, h, g = links) { const L = Math.hypot(c[0] - a[0], c[1] - a[1]); g.quad([...a, y0], [...c, y1], [...c, y1 + h], [...a, y0 + h], L, h, white); }
for (const r of S.rails) { const p = [], src = xy(r); for (let i = 1; i < src.length; i++) { const [a, b] = [src[i - 1], src[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 5)); for (let t = 0; t < n; t++) p.push([a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]); } p.push(src[src.length - 1]);
  const g = p.map(q => ground(...q)), z = g.map((_, i) => Math.max(...g.slice(Math.max(0, i - 6), i + 7))), zs = z.map((_, i) => { const w = z.slice(Math.max(0, i - 4), i + 5); return w.reduce((a, b) => a + b) / w.length + .12; });
  for (let i = 1; i < p.length; i++) { const [a, b] = [p[i - 1], p[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .1) continue; const e = { a, b, L, ux: (b[0] - a[0]) / L, uy: (b[1] - a[1]) / L }, up = zs[i] - g[i] > 2.2 || zs[i - 1] - g[i - 1] > 2.2;
    const q = (s, w0, w1, h, k) => M.plain.quad([...at(e, 0, w1), zs[i - 1] + h], [...at(e, L, w1), zs[i] + h], [...at(e, L, w0), zs[i] + h], [...at(e, 0, w0), zs[i - 1] + h], L, w1 - w0, k);
    q(0, -1.7, 1.7, 0, col(0x7d766c)); q(0, -.8, -.7, .12, col(0x8a7b6e)); q(0, .7, .8, .12, col(0x8a7b6e)); if (up) { M.plain.box(...at(e, L / 2), Math.min(zs[i], zs[i - 1]) - 1.3, Math.min(zs[i], zs[i - 1]) - .02, L / 2 + .1, 2.3, e.ux, e.uy, col(0x6b6a60)); } } }
const HEDGE = col(0x3f5a2c);
S.fences.forEach(([t, f], n) => { const p = xy(f); for (let i = 1; i < p.length; i++) { const [a, b] = [p[i - 1], p[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .3) continue; const z0 = ground(...a), z1 = ground(...b), e = { a, b, L, ux: (b[0] - a[0]) / L, uy: (b[1] - a[1]) / L };
  if (t === 'h') M.plain.box(...at(e, L / 2), Math.min(z0, z1), Math.max(z0, z1) + 1.1, L / 2, .4, e.ux, e.uy, HEDGE); else if (t === 'w') M.brick.box(...at(e, L / 2), Math.min(z0, z1) - .3, Math.max(z0, z1) + .9, L / 2, .16, e.ux, e.uy, col(0x9b5a48));
  else if (n % 3) { fenceQuad(a, b, z0, z1, 1.1, pickets); } else { fenceQuad(a, b, z0, z1, 1.6); for (let u = 0; u <= L; u += 3) M.plain.box(...at(e, u), z0 + (z1 - z0) * u / L, z0 + (z1 - z0) * u / L + 1.65, .03, .03, 1, 0, col(0x8f9698)); } } });

/* ---------- instanced things ---------- */
const root = new T.Group(), lam = (o = {}) => new T.MeshLambertMaterial({ vertexColors: true, ...o });
const add = (g, m, cast = true, recv = true) => { const o = new T.Mesh(g, m); o.castShadow = cast; o.receiveShadow = recv; root.add(o); return o; };
function many(geo, mat, list, cast = true) { if (!list.length) return; const m = new T.InstancedMesh(geo, mat, list.length), o = new T.Object3D(); list.forEach(([x, y, z, rot = 0, sx = 1, sy = sx, k], i) => { o.position.set(x, z, -y); o.rotation.set(0, rot, 0); o.scale.set(sx, sy, sx); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (k !== undefined) m.setColorAt(i, col(k)); }); m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; root.add(m); return m; }
const near1 = (x, y) => streets(x, y, 30)[0];
const facing = (x, y) => { const s = near1(x, y); if (!s) return 0; const n = [s.a, s.b], dx = n[1][0] - n[0][0], dy = n[1][1] - n[0][1], L = Math.hypot(dx, dy), sd = (x - n[0][0]) * -dy + (y - n[0][1]) * dx; return Math.atan2(sd > 0 ? -dx : dx, sd > 0 ? -dy : dy) * -1 || 0; };
const pt = k => { const o = []; for (const [x, y] of xy(S.pts[k] || [])) o.push([x, y, over(x, y)]); return o; };
const G2 = f => { const g = new Geo(); f(g); return g.build(); }, STEEL = col(0x3b4145), WOOD = col(0x6f5a45), pl = lam();
const toStreet = q => { const s = near1(q[0], q[1]); if (!s) return 0; const [a, b] = [s.a, s.b], dx = b[0] - a[0], dy = b[1] - a[1], t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1); return Math.atan2(a[1] + dy * t - q[1], a[0] + dx * t - q[0]); };
many(G2(g => { g.cyl(0, 0, 0, 8.4, .1, 8, STEEL); g.box(0, 0, 0, .6, .2, .2, 1, 0, CONC); g.box(1.1, 0, 8.25, 8.4, 1.2, .05, 1, 0, STEEL); g.box(2.4, 0, 8.18, 8.36, .45, .17, 1, 0, col(0xcfd3d2)); }), pl, pt('lamp').map(q => [...q, toStreet(q)]));
many(G2(g => { g.cyl(0, 0, 0, 9.5, .15, 7, WOOD); g.box(0, 0, 8.6, 8.75, .08, 1.1, 1, 0, WOOD); g.cyl(.3, 0, 7, 7.9, .22, 8, col(0x8a8f8f)); }), pl, pt('pole').map(q => [...q, toStreet(q)]));
many(G2(g => { g.cyl(0, 0, 0, .55, .12, 8, col(0xb3271e)); g.cyl(0, 0, .5, .72, .16, 8, col(0xb3271e)); g.cone(0, 0, .72, .86, .14, 8, col(0xb3271e)); g.box(0, 0, .36, .5, .2, .06, 1, 0, col(0xb3271e)); }), pl, pt('hyd').map(q => [...q, toStreet(q)]));
many(G2(g => { g.cyl(0, 0, 0, 5.6, .09, 8, STEEL); g.box(2.4, 0, 5.4, 5.52, 2.5, .05, 1, 0, STEEL); for (const x of [2.2, 4.6]) { g.box(x, 0, 4.7, 5.7, .17, .15, 1, 0, col(0xd8a21c)); for (const [z, k] of [[5.45, 0xd8352a], [5.15, 0x5a4a10], [4.85, 0x1c4a2a]]) for (const s of [-1, 1]) g.box(x, s * .16, z - .1, z + .1, .1, .02, 1, 0, col(k)); } }), pl, pt('sig').map(q => [...q, toStreet(q)]));
many(G2(g => { for (let i = 0; i < 3; i++) { g.box(0, i * .16 - .16, .43, .47, .85, .065, 1, 0, WOOD); g.box(0, .28, .56 + i * .14, .66 + i * .14, .85, .025, 1, 0, WOOD); } for (const x of [-.7, .7]) g.box(x, .05, 0, .9, .03, .25, 1, 0, STEEL); }), pl, pt('bench').map(q => [...q, toStreet(q) + Math.PI / 2]));
many(G2(g => { g.cyl(0, 0, 0, .95, .28, 10, col(0x2f3b36)); }), pl, pt('bin'));
many(G2(g => { g.cyl(0, 0, 0, 2.7, .035, 6, STEEL); g.box(0, 0, 2.05, 2.7, .02, .23, 1, 0, col(0x00573f)); }), pl, pt('bus').map(q => [...q, toStreet(q)]));
many(G2(g => { g.cyl(0, 0, 0, 2.2, .035, 6, STEEL); const o = []; for (let i = 0; i < 8; i++) o.push([Math.cos((i + .5) / 8 * 6.2832) * .38, Math.sin((i + .5) / 8 * 6.2832) * .38]); for (const s of [1, -1]) for (let i = 1; i < 7; i++) { const V = q => [.04 * s, q[0] * s, 2.4 + q[1]]; g.tri(V(o[0]), V(o[i]), V(o[i + 1]), [0, 0], [1, 0], [1, 1], col(0xb5231d)); } for (const s of [1, -1]) g.box(.045 * s, 0, 2.33, 2.47, .003, .25, 1, 0, white); }), pl, pt('stop').map(q => [...q, toStreet(q) + Math.PI / 2]));

// street-name blades at real intersections
const cross = new Map(); for (const r of main) for (const p of r.p) { const k = Math.round(p[0]) + ',' + Math.round(p[1]); if (!cross.has(k)) cross.set(k, { p, n: new Map() }); const c = cross.get(k); if (!c.n.has(r.n)) c.n.set(r.n, r); }
const used = [], posts = []; for (const { p, n } of cross.values()) { if (n.size < 2) continue; const id = [...n.keys()].sort().join('|'); if (used.some(u => u[0] === id && Math.hypot(u[1] - p[0], u[2] - p[1]) < 60)) continue; used.push([id, ...p]);
  const dirs = [...n.values()].slice(0, 2).map(r => { let i = 0, b = 1e9; r.p.forEach((q, j) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < b) { b = d; i = j; } }); const q = r.p[i ? i - 1 : 1], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / L, (q[1] - p[1]) / L, r]; });
  const [d1, d2] = dirs, s = d1[0] * d2[1] - d1[1] * d2[0]; if (Math.abs(s) < .3) continue; const o1 = d2[2].w / 2 + 1.1, o2 = d1[2].w / 2 + 1.1, x = p[0] + (d1[0] * o1 + d2[0] * o2) / Math.max(.6, Math.abs(s)), y = p[1] + (d1[1] * o1 + d2[1] * o2) / Math.max(.6, Math.abs(s)); if (hit(x, y)) continue; const z = over(x, y); posts.push([x, y, z]);
  dirs.forEach(([ux, uy, r], i) => sign(r.n.replace(' Street', ' St').replace(' Avenue', ' Ave').replace(' Boulevard', ' Blvd').replace('Fisher Freeway Service Drive West', 'Fisher Fwy Service Dr'), x, y, z + 2.75 + i * .27, ux, uy, 1.35, '#17603f', '#fff', true)); }
many(G2(g => g.cyl(0, 0, 0, 3.2, .035, 6, STEEL)), pl, posts);

// parked cars: illustrative, on real curbs and in real lots
const carG = G2(g => { const bd = white, gl = col(0x1c2329), bk = col(0x161617); g.box(0, 0, .32, .82, 2.25, .88, 1, 0, bd); const q = (x, y, z) => [x, y, z], b0 = [[-1.75, -.82], [1.05, -.82], [1.05, .82], [-1.75, .82]], t0 = [[-1.2, -.68], [.35, -.68], [.35, .68], [-1.2, .68]]; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; g.quad(q(...b0[i], .82), q(...b0[j], .82), q(...t0[j], 1.42), q(...t0[i], 1.42), 1, 1, gl); } g.cap(t0, 1.43, bd); for (const x of [-1.4, 1.4]) for (const y of [-.8, .8]) { const o = []; for (let i = 0; i < 10; i++) o.push([x + Math.cos(i / 10 * 6.2832) * .33, .33 + Math.sin(i / 10 * 6.2832) * .33]); for (const s of [-1, 1]) for (let i = 1; i < 9; i++) { const V = k => [k[0], y + .11 * s, k[1]], T3 = s < 0 ? [o[0], o[i], o[i + 1]] : [o[0], o[i + 1], o[i]]; g.tri(...T3.map(V), [0, 0], [1, 0], [1, 1], bk); } } for (const y of [-.62, .62]) { g.box(2.24, y, .58, .74, .03, .18, 1, 0, col(0xe8e8de)); g.box(-2.24, y, .58, .74, .03, .18, 1, 0, col(0x8c1712)); } });
const cars = [], CK = [0xd9dadb, 0x1f2224, 0x8b9094, 0x9e1f1b, 0x24456b, 0xf0f0ee, 0x54585c, 0x3d4a3b, 0xb7ab96], cr = rnd(99);
for (const r of main) if (['residential', 'unclassified', 'tertiary'].includes(r.c)) for (let i = 1; i < r.p.length; i++) { const [a, b] = [r.p[i - 1], r.p[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; for (let t = 9; t < L - 9; t += 6.4) for (const s of [-1, 1]) { if (cr() > .3) continue; const o = (r.w / 2 - 1.1) * s, x = a[0] + ux * t + uy * o, y = a[1] + uy * t - ux * o; if (streets(x, y, 14).some(q => q.n !== r.n && q.d < q.w / 2 + 6) || hit(x, y) || over(x, y) > ground(x, y) + .3) continue; cars.push([x, y, ground(x, y), Math.atan2(uy, ux) + (s > 0 ? 0 : Math.PI), 1, 1, CK[cr() * 9 | 0]]); } }
for (const [t, , f] of S.areas) { if (t !== 'lot' || cars.length > (small ? 380 : 1100)) continue; const p = xy(f).slice(0, -1); if (p.length < 3) continue; const [cx, cy, ux, uy, hl, hw] = obb(p); for (let v = -hw + 3; v < hw - 2; v += 8.4) for (let u = -hl + 2; u < hl - 1.5; u += 2.75) { if (cr() > .28) continue; const x = cx + ux * u - uy * v, y = cy + uy * u + ux * v; if (!inside(p, x, y) || hit(x, y) || hit(x - uy * 2, y + ux * 2) || hit(x + uy * 2, y - ux * 2)) continue; cars.push([x, y, ground(x, y), Math.atan2(ux, -uy) + (cr() < .5 ? Math.PI : 0), 1, 1, CK[cr() * 9 | 0]]); } }
many(carG, new T.MeshStandardMaterial({ vertexColors: true, roughness: .38, metalness: .1, envMapIntensity: .6 }), cars);

// trees at measured canopy peaks, scaled to measured height
const trunks = [], crowns = [], tr = rnd(5), LEAF = [0x93ab62, 0x84a058, 0xa3b56c, 0x8ca765, 0xadb468];
for (let i = 0; i < S.trees.length; i += 3) { const x = S.trees[i] * D, y = S.trees[i + 1] * D, h = Math.max(3.2, S.trees[i + 2] * D), z = ground(x, y), r = Math.min(5.5, h * .3 + .9) * (.9 + tr() * .2); trunks.push([x, y, z - .3, tr() * 6, .4 + h * .055, h * .62]); crowns.push([x, y, z + h * .6, tr() * 6.28, r, h * .42, LEAF[tr() * 5 | 0]]); }
many(G2(g => { const n = 7, k = col(0x5f5346); for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832; g.quad([Math.cos(a) * .3, Math.sin(a) * .3, 0], [Math.cos(b) * .3, Math.sin(b) * .3, 0], [Math.cos(b) * .16, Math.sin(b) * .16, 1], [Math.cos(a) * .16, Math.sin(a) * .16, 1], .5, 2, k); } }), pl, trunks).name = 'tree';
{ const p = [], n = [], u = [], c = [], r = rnd(21), N = small ? 46 : 84; for (let i = 0; i < N; i++) { const t = Math.acos(1 - 2 * (i + .5) / N), f = i * 2.39996, d = .5 + r() * .42, C = new T.Vector3(Math.sin(t) * Math.cos(f), Math.cos(t), Math.sin(t) * Math.sin(f)), q = new T.Quaternion().setFromEuler(new T.Euler(r() * 6, r() * 6, r() * 6)), s = .34 + r() * .16, ao = .62 + .38 * (C.y * .5 + .5) + r() * .12; const v = [[-s, -s], [s, -s], [s, s], [-s, s]].map(w => new T.Vector3(w[0], w[1], 0).applyQuaternion(q).add(C.clone().multiplyScalar(d))); for (const j of [0, 1, 2, 0, 2, 3]) { p.push(v[j].x, v[j].y, v[j].z); const m = v[j].clone().normalize(); n.push(m.x, m.y, m.z); u.push(j === 1 || j === 2 ? 1 : 0, j > 1 ? 1 : 0); c.push(ao, ao, ao); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); 
  const m = lam({ map: TX.leaf, alphaTest: .45, side: T.DoubleSide }); m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );'); }; many(g, m, crowns).name = 'tree'; }

/* window units */
const panes = []; for (const k in units) { const L = units[k]; if (!L.length) { panes.push(null); continue; } const [w, h, f] = FACE[k], day = canvas(w, h, g => f(g, w, h, false)), glow = canvas(w, h, g => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); f(g, w, h, true); }), t1 = tex(day, 1, 1), t2 = tex(glow, 1, 1); t1.wrapS = t1.wrapT = t2.wrapS = t2.wrapT = T.ClampToEdgeWrapping;
  const round = small || /arch|lancet/.test(k), P = [], N = [], U = [], q = (a, b, c, d, n, uv) => { for (const j of [0, 1, 2, 0, 2, 3]) { P.push(...[a, b, c, d][j]); N.push(...n); U.push(...uv[j]); } }; q([-.5, 0, 0], [.5, 0, 0], [.5, 1, 0], [-.5, 1, 0], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  if (!round) { const e = [[.02, .5], [.02, .5], [.02, .5], [.02, .5]], z = -.12; q([.5, 0, 0], [.5, 0, z], [.5, 1, z], [.5, 1, 0], [1, 0, 0], e); q([-.5, 0, z], [-.5, 0, 0], [-.5, 1, 0], [-.5, 1, z], [-1, 0, 0], e); q([-.5, 1, 0], [.5, 1, 0], [.5, 1, z], [-.5, 1, z], [0, 1, 0], e); q([-.5, 0, z], [.5, 0, z], [.5, 0, 0], [-.5, 0, 0], [0, -1, 0], e); }
  const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setAttribute('lit', new T.InstancedBufferAttribute(new Float32Array(L.map(o => o[7])), 1));
  const m = new T.MeshStandardMaterial({ map: t1, emissiveMap: t2, emissive: 0xffffff, emissiveIntensity: 0, roughness: .3, envMapIntensity: .55, alphaTest: /arch|lancet/.test(k) ? .5 : 0 }); m.onBeforeCompile = s => { s.vertexShader = 'attribute float lit; varying float vLit;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = lit;'); s.fragmentShader = 'varying float vLit;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vLit;'); }; nightMats.push(m);
  const im = new T.InstancedMesh(g, m, L.length), X = new T.Matrix4(); L.forEach(([x, y, z, ux, uy, w, h], i) => { X.set(ux * w, 0, uy, x, 0, h, 0, z, -uy * w, 0, ux, -y, 0, 0, 0, 1); im.setMatrixAt(i, X); }); im.receiveShadow = true; im.frustumCulled = false; root.add(im); panes.push(im); }

/* ---------- ground ---------- */
const FULL = [X0, Y0, X1, Y1], CORE = [-720, -360, 640, 320];
function masks(R, W) { const k = W / (R[2] - R[0]), Hh = Math.round((R[3] - R[1]) * k), mk = f => { const t = new T.CanvasTexture(canvas(W, Hh, g => { g.fillStyle = '#000'; g.fillRect(0, 0, W, Hh); g.setTransform(k, 0, 0, -k, -R[0] * k, R[3] * k); g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter'; f(g); })); t.anisotropy = 8; t.generateMipmaps = true; return t; };
  const path = (g, p, close) => { g.beginPath(); p.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); if (close) g.closePath(); }, line = (g, p, w, c, cap = 'round') => { g.lineCap = cap; g.lineWidth = w; g.strokeStyle = c; path(g, p); g.stroke(); }, fill = (g, p, c) => { g.fillStyle = c; path(g, p, true); g.fill(); };
  const A = mk(g => { for (const [t, , f] of S.areas) { if (t === 'lot') fill(g, xy(f), '#00f'); if (t === 'plaza') fill(g, xy(f), '#0f0'); }
    for (const r of roads) { if (r.n.startsWith('Michigan') && r.p[0][0] < 640) line(g, r.p, 35, '#0f0', 'butt'); if (['service', 'parking_aisle', 'driveway', 'alley'].includes(r.c)) line(g, r.p, r.w, '#00f'); else line(g, r.p, r.w, '#f00'); } for (const w of S.walks) line(g, xy(w), 1.9, '#0f0'); for (const b of B) if (b.k === 's') line(g, [...b.p, b.p[0]], 3, '#0f0'); });
  const C = mk(g => { for (const [t, n, f] of S.areas) { const c = n.startsWith('Willie') ? '#0ff' : { park: '#0f0', pitch: '#0f0', dirt: '#00f', play: '#00f' }[t]; if (c) fill(g, xy(f), c); } for (const r of roads) if (r.n.startsWith('Michigan') && r.p.some(q => q[0] > -215 && q[0] < 520)) { g.save(); g.beginPath(); g.rect(-215, 100, 343, 150); g.rect(193, 100, 327, 150); g.clip(); line(g, r.p, 13.6, '#f00', 'butt'); g.restore(); } });
  return [A, C, new T.Vector4(R[0], R[1], 1 / (R[2] - R[0]), 1 / (R[3] - R[1]))]; }
const uni = { air: { value: null }, airOn: { value: 0 }, airR: { value: new T.Vector4(X0, Y0, 1 / (X1 - X0), 1 / (Y1 - Y0)) } };
const [fA, fC, fR] = masks(FULL, 4096), [cA, cC, cR] = masks(CORE, 4096); Object.assign(uni, { fA: { value: fA }, fC: { value: fC }, fR: { value: fR }, cA: { value: cA }, cC: { value: cC }, cR: { value: cR } });
{ const st = small ? 2 : 1, nx = Math.floor((G.nx - 1) / st) + 1, ny = Math.floor((G.ny - 1) / st) + 1, P = [], I = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = X0 + i * st * G.s, y = Y1 - j * st * G.s; P.push(x, hgt[j * st * G.nx + i * st], -y); } for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; I.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); }
  const ring = [], F = 5200; for (let i = 0; i < nx; i++) ring.push([i, 0]); for (let j = 1; j < ny; j++) ring.push([nx - 1, j]); for (let i = nx - 2; i >= 0; i--) ring.push([i, ny - 1]); for (let j = ny - 2; j > 0; j--) ring.push([0, j]); const b0 = P.length / 3, cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2; ring.forEach(([i, j]) => { const x = X0 + i * st * G.s, y = Y1 - j * st * G.s, k = F / Math.max(Math.abs(x - cx), Math.abs(y - cy)); P.push(cx + (x - cx) * k, -3, -(cy + (y - cy) * k)); }); ring.forEach(([i, j], n) => { const m = (n + 1) % ring.length, a = j * nx + i, b = ring[m][1] * nx + ring[m][0]; I.push(a, b, b0 + n, b, b0 + m, b0 + n); });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
  const m = new T.MeshLambertMaterial(); m.onBeforeCompile = s => { Object.assign(s.uniforms, uni); s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = `varying vec3 vW; uniform sampler2D fA,fC,cA,cC,air; uniform vec4 fR,cR,airR; uniform float airOn;
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
vec3 S3(float r,float g,float b){return pow(vec3(r,g,b)/255.,vec3(2.2));}
vec3 sm(sampler2D t,vec2 u){vec2 e=1.35/vec2(textureSize(t,0));return .2*(texture2D(t,u).rgb+texture2D(t,u+e).rgb+texture2D(t,u-e).rgb+texture2D(t,u+vec2(e.x,-e.y)).rgb+texture2D(t,u+vec2(-e.x,e.y)).rgb);}
float ed(float m){return smoothstep(.45,.55,m);}\n` + s.fragmentShader.replace('#include <color_fragment>', `
vec2 P=vec2(vW.x,-vW.z); vec2 uf=(P-fR.xy)*fR.zw, uc=(P-cR.xy)*cR.zw; vec3 a=sm(fA,uf), b=sm(fC,uf);
if(uc.x>.002&&uc.y>.002&&uc.x<.998&&uc.y<.998){a=sm(cA,uc);b=sm(cC,uc);}
float out1=step(uf.x,0.)+step(uf.y,0.)+step(1.,uf.x)+step(1.,uf.y); if(out1>0.){a=vec3(0);b=vec3(0);}
float dist=length(vViewPosition), px=length(fwidth(P)), fine=1.-smoothstep(.015,.09,px), mid=1.-smoothstep(.2,1.2,px);
float n1=ns(P*.07),n2=ns(P*.6),n3=mix(.5,ns(P*7.),fine),n4=mix(.5,ns(P*34.),fine);
vec2 Q=mat2(.914,-.406,.406,.914)*P; 
vec3 c=mix(S3(108.,116.,76.),S3(142.,138.,102.),clamp(n1*.75+n2*.35-.1,0.,1.))*(.72+.3*n3+.34*n4);
c=mix(c,mix(S3(100.,118.,70.),S3(120.,134.,84.),n2)*(.78+.24*n3+.26*n4)*(1.+.07*sign(sin(Q.x*1.05))*mid),ed(b.g));
c=mix(c,S3(150.,132.,106.)*(.72+.3*n2+.25*n4),ed(b.b));
c=mix(c,S3(44.,92.,66.)*(.86+.2*n4+.05*sign(sin(P.x*.9))*mid),ed(b.b)*ed(b.g));
c=mix(c,S3(116.,115.,113.)*(.8+.18*n1+.12*n2+.16*n4),ed(a.b));
vec2 J=abs(fract(Q/1.55)-.5); float jt=smoothstep(.482,.492,max(J.x,J.y))*fine;
vec3 wk=S3(186.,181.,170.)*(.82+.12*n2+.08*n3+.12*n4)*(1.-.42*jt); c=mix(c,wk,ed(a.g));
vec3 rd=S3(98.,98.,100.)*(.76+.2*n1+.12*n2+.24*n4); float ck=smoothstep(.03,.0,abs(ns(P*.33+7.)-.5))*smoothstep(.45,.7,n1); rd*=1.-.35*ck*mid;
vec2 K=vec2(Q.x/.21,Q.y/.1); K.x+=.5*mod(floor(K.y),2.); vec2 kf=abs(fract(K)-.5); float mt=max(smoothstep(.42,.48,kf.x),smoothstep(.36,.46,kf.y)); vec3 bk=mix(S3(112.,90.,82.),S3(136.,112.,101.),mix(.5,h1(floor(K)),fine))*(.78+.2*n2+.16*n1)*(1.-.45*mt*fine);
rd=mix(rd,bk,ed(b.r)); float R=ed(a.r); c=mix(c,rd,R); float curb=smoothstep(.10,.2,a.r)*(1.-smoothstep(.46,.52,a.r)); c=mix(c,S3(196.,192.,182.)*(.85+.2*n4),curb*mid*.9);
if(airOn>0.){vec2 ua=(P-airR.xy)*airR.zw; if(ua.x>0.&&ua.y>0.&&ua.x<1.&&ua.y<1.){vec3 q=texture2D(air,ua).rgb; q=pow(q,vec3(1.18))*1.08; c=mix(c,q,airOn*.94);}}
if(out1>0.)c=S3(152.,150.,138.)*(.94+.08*n1); diffuseColor.rgb=c;`); };
  const o = new T.Mesh(g, m); o.receiveShadow = true; o.name = 'ground'; root.add(o); window.GROUND = o; }

const solid = Object.keys(M).map(k => add(M[k].build(), lam({ map: TX[k] })));
add(paint.build(), lam({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), false);
add(links.build(), lam({ map: TX.link, alphaTest: .35, side: T.DoubleSide }), false); add(pickets.build(), lam({ map: TX.picket, alphaTest: .4, side: T.DoubleSide }));
const at0 = new T.CanvasTexture(atlasC); at0.colorSpace = T.SRGBColorSpace; at0.anisotropy = 8; const signMat = lam({ map: at0, emissiveMap: at0, emissive: 0xffffff, emissiveIntensity: .12 }); solid.push(add(signGeo.build(), signMat, false));

// hide or restore one building's stock model
const kept = new Map(), O4 = new T.Matrix4().makeScale(0, 0, 0);
function swap(b, hide) {
  if (hide === kept.has(b)) return; const [[v0, u0], [v1, u1]] = b.span, was = kept.get(b) || { v: [], u: [] }, m4 = new T.Matrix4();
  solid.forEach((o, i) => { const a = o.geometry.attributes.position; if (v1[i] === v0[i]) return; if (hide) { was.v[i] = a.array.slice(v0[i], v1[i]); a.array.fill(0, v0[i], v1[i]); } else a.array.set(was.v[i], v0[i]); a.needsUpdate = true; });
  panes.forEach((o, i) => { if (!o) return; for (let j = u0[i]; j < u1[i]; j++) { if (hide) { o.getMatrixAt(j, m4); (was.u[i] ||= []).push(m4.clone()); o.setMatrixAt(j, O4); } else o.setMatrixAt(j, was.u[i][j - u0[i]]); } o.instanceMatrix.needsUpdate = true; });
  hide ? kept.set(b, was) : kept.delete(b);
}
window.WORLD = { swap, cars, root, ground, stand, hit, streets, roads, main, B, nightMats, signMat, uni, xy, inside, trees: trunks, FULL, counts: { buildings: B.length, trees: trunks.length, windows: Object.values(units).reduce((a, u) => a + u.length, 0), cars: cars.length, signs: slot } };
})();
