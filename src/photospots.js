// Places rebuilt from the user's own photos and from the university's public drone tour (reference only, nothing copied): Carnesecca Arena and its plaza, Bent Hall / Tobin entrance, the
// Marillac campus store and terrace, Lourdes Hall with its walkable gallery, Newman Hall, the Belson Stadium wall,
// the quad between Newman and St. John Hall, St. Augustine Hall, St. Thomas More Church, the Little Theatre and the dining hall. Outlines and roof levels are measured (OSM, NYC 3D Model);
// positions of signs, windows, planters and furniture are read off the photos by eye.
import * as THREE from 'three';
import { clipHalf, pointInRing, patchMat } from './world.js';

const ARENA = 248317320, BENT = 248317322, LOURDES = 248317339, NEWMAN = 248317410, MARILLAC = 248317419, THEATRE = 840196757, DINING = 248317426;
export const PHOTO_IDS = new Set([ARENA, BENT, LOURDES, THEATRE]);   // drawn here instead of by the generic building code
export const PHOTO_NAMES = { [ARENA]: 'Carnesecca Arena', [BENT]: 'Bent Hall', [LOURDES]: 'Lourdes Hall', [NEWMAN]: 'Newman Hall', [THEATRE]: 'The Little Theatre' };

// ---------- paving textures: one small repeating canvas each ----------
function paverTexture(kind) {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  let s = 11; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  if (kind === 'brick') {   // basket weave of red pavers with a few dark ones: 2 m of ground
    c.fillStyle = '#86503f'; c.fillRect(0, 0, S, S);
    const u = S / 8, cols = ['#bd6350', '#c46c57', '#b25a48', '#c8735d', '#ba604d', '#a35443'];
    for (let i = 0; i < 8; i += 2) for (let j = 0; j < 8; j += 2) for (let k = 0; k < 2; k++) {
      c.fillStyle = R() < 0.04 ? '#7a5348' : cols[Math.floor(R() * cols.length)];
      if ((i + j) % 4) c.fillRect(i * u + 1, (j + k) * u + 1, 2 * u - 2, u - 2); else c.fillRect((i + k) * u + 1, j * u + 1, u - 2, 2 * u - 2);
    }
  } else {   // tan aggregate pavers (0.6 m) or grey-tan sidewalk slabs (2 m)
    const n = kind === 'tan' ? 4 : 1, base = kind === 'tan' ? [196, 168, 128] : [184, 172, 150];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const d = (R() - 0.5) * 16; c.fillStyle = `rgb(${base.map((v) => v + d).join()})`; c.fillRect(i * S / n, j * S / n, S / n, S / n); }
    for (let i = 0; i < 2600; i++) { const d = (R() - 0.5) * 70; c.fillStyle = `rgba(${base.map((v) => Math.round(v + d)).join()},0.6)`; c.fillRect(R() * S, R() * S, 2, 2); }
    c.strokeStyle = '#6f6452'; c.lineWidth = 2.5; for (let i = 0; i <= n; i++) { const q = i * S / n; c.beginPath(); c.moveTo(q, 0); c.lineTo(q, S); c.moveTo(0, q); c.lineTo(S, q); c.stroke(); }
  }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const PAVE = { brick: { size: 1.2, col: '#a0503e' }, tan: { size: 2.4, col: '#c4a880' }, slab: { size: 2, col: '#b8ac96' }, asphalt: { size: 1, col: '#54565a' } };

export function buildPhotoSpots({ ID, usFlag, world, height, chunkOf, GB, C, scene, nightLit, textMesh, rect, box, at, add, byId, solids }) {
  const buff = C('#b59c7e'), white = C('#e6e4dd'), dark = C('#1b1c1f'), red = C('#a3142c'), navy = C('#1c2440'), conc = C('#d6cab4'),
    silver = C('#a9adb2'), roofC = C('#8f8d88'), shrub = C('#3d5a30'), gold = C('#b9a93a'), steel = C('#8b8f94'), blockW = C('#7a6048'), cap = C('#a39678'), wood = C('#b07a45'), field = C('#989489');
  const glass = new GB(), shop = new GB();   // dark glass, and pale lit glass; both glow at night

  // ---------- helpers ----------
  // a straight wall run, A to B left to right as seen from outside; P(u, o): u along from the middle, o outward
  const seg = (A, B) => {
    const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, nx = -uz, nz = ux, mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2;
    const P = (u, o = 0) => [mx + u * ux + o * nx, mz + u * uz + o * nz];
    return { L, P, rot: Math.atan2(nx, nz), gy: height(...P(0, 2.5)), g: chunkOf(mx, mz) };
  };
  const bx = (s, w, h, d, u, o, y, col, g = s.g) => { const [x, z] = s.P(u, o); box(g, w, h, d, x, y, z, s.rot, col); };
  const prism = (g, ring, y0, y1, col, kind, roof) => { g.walls(ring, y0, y1, col, kind); g.flat(ring, y1, roof || col); };
  const ringOf = (s, u0, u1, o0, o1) => [...s.P(u0, o0), ...s.P(u1, o0), ...s.P(u1, o1), ...s.P(u0, o1)];
  const two = (g, a, b, c, d, col) => { g.tri(a, b, c, col); g.tri(a, c, d, col); g.tri(a, c, b, col); g.tri(a, d, c, col); };
  const label = (s, text, w, h, u, o, y, fg, bg, font) => { const m = textMesh(text, w, h, bg || null, fg, font || 'bold 96px Georgia, serif'), [x, z] = s.P(u, o); m.position.set(x, y, z); m.rotation.y = s.rot; scene.add(m); return m; };
  const art = (s, w, h, u, o, y, draw, px = 512) => {   // a canvas drawn by hand, hung on a wall
    const cv = document.createElement('canvas'); cv.width = px; cv.height = Math.round(px * h / w); draw(cv.getContext('2d'), cv.width, cv.height);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: t, transparent: true, alphaTest: 0.3 })), [x, z] = s.P(u, o);
    m.position.set(x, y, z); m.rotation.y = s.rot; m.receiveShadow = true; scene.add(m); return m;
  };
  const lines = (txt, fg, font) => (c, w, h) => { c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = font; txt.forEach((t, i) => c.fillText(t, w / 2, h * (i + 0.5) / txt.length)); };
  const window3 = (s, u, w, y0, h, o = 0.06, n = 3, col = white) => {   // glass with a frame and n panes
    bx(s, w, h, 0.1, u, o, y0, white, glass);
    for (let k = 0; k <= n; k++) bx(s, 0.09, h, 0.16, u - w / 2 + k * w / n, o + 0.02, y0, col);
    for (const y of [y0 - 0.04, y0 + h - 0.05]) bx(s, w + 0.1, 0.09, 0.18, u, o + 0.02, y, col);
  };
  const awning = (s, u, w, y, depth, drop, val, col = red) => {   // sloped canvas with a valance
    const g = s.g, q = (uu, o, yy) => { const [x, z] = s.P(uu, o); return [x, yy, z]; }, a = u - w / 2, b = u + w / 2;
    two(g, q(a, 0.05, y), q(b, 0.05, y), q(b, depth, y - drop), q(a, depth, y - drop), col);
    two(g, q(a, depth, y - drop), q(b, depth, y - drop), q(b, depth, y - drop - val), q(a, depth, y - drop - val), col);
    for (const e of [a, b]) { two(g, q(e, 0.05, y), q(e, depth, y - drop), q(e, depth, y - drop - val), q(e, 0.05, y - drop - val), col); }
  };
  const bush = (g, x, z, r, col = shrub) => g.add(new THREE.IcosahedronGeometry(r, 0).scale(1, 0.85, 1), at(x, height(x, z) + r * 0.6, z, x * 7), col);
  const solid = (p, y, top) => solids.push({ p, base: y - 1, top });
  const bar = (g, a, b, t, col) => {   // thin beam between two 3D points
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), m = new THREE.Matrix4().lookAt(A, B, new THREE.Vector3(0, 1, 0)).setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    g.add(new THREE.BoxGeometry(t, t, A.distanceTo(B)), m, col);
  };
  // paving draped over the terrain: the polygon is cut on a 2.5 m grid so it follows the slope
  const paving = {};
  world.photoGround = world.photoGround || [];
  const pave = (kind, ring, lift = 0.17, paint = true) => {
    const q = (paving[kind] ||= { p: [], uv: [] }), st = 2.5, sz = PAVE[kind].size;
    if (paint) world.photoGround.push({ p: ring, k: kind, col: PAVE[kind].col });
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < ring.length; i += 2) { a = Math.min(a, ring[i]); b = Math.max(b, ring[i]); c = Math.min(c, ring[i + 1]); d = Math.max(d, ring[i + 1]); }
    for (let x = Math.floor(a / st) * st; x < b; x += st) {
      const col = clipHalf(clipHalf(ring, (X) => X - x), (X) => x + st - X); if (col.length < 6) continue;
      for (let z = Math.floor(c / st) * st; z < d; z += st) {
        const cell = clipHalf(clipHalf(col, (X, Z) => Z - z), (X, Z) => z + st - Z); if (cell.length < 6) continue;
        const pts = []; for (let i = 0; i < cell.length; i += 2) pts.push(new THREE.Vector2(cell[i], cell[i + 1]));
        for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) {
          let [A, B, D] = t.map((i) => pts[i]); if ((B.y - A.y) * (D.x - A.x) - (B.x - A.x) * (D.y - A.y) < 0) [B, D] = [D, B];
          for (const v of [A, B, D]) { q.p.push(v.x, height(v.x, v.y) + lift, v.y); q.uv.push(v.x / sz, v.y / sz); }
        }
      }
    }
  };
  const ribbon = (kind, pts, w, lift) => {   // a paved walk along a line of points
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [ex, ez] = pts[i + 1], L = Math.hypot(ex - ax, ez - az), ux = (ex - ax) / L, uz = (ez - az) / L, nx = -uz * w / 2, nz = ux * w / 2, e = i < pts.length - 2 ? 0.25 : 0;
      pave(kind, [ax + nx, az + nz, ex + ux * e + nx, ez + uz * e + nz, ex + ux * e - nx, ez + uz * e - nz, ax - nx, az - nz], lift + (i % 2) * 0.004, false);
    }
  };
  const lowWall = (g, pts, h, col = blockW, capC = cap, t = 0.4) => {   // retaining wall with a lighter cap; steps down with the ground
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [ex, ez] = pts[i + 1], L = Math.hypot(ex - ax, ez - az), n = Math.max(1, Math.round(L / 2.5)), ro = Math.atan2(ex - ax, ez - az);
      for (let k = 0; k < n; k++) {
        const f = (k + 0.5) / n, x = ax + (ex - ax) * f, z = az + (ez - az) * f, y = height(x, z);
        g.walls(rect(x, z, ro, t, L / n + 0.1), y - 1, y + h, col, 15); box(g, t + 0.12, 0.12, L / n + 0.14, x, y + h, z, ro, capC);
      }
      const nx = (ez - az) / L * 0.25, nz = -(ex - ax) / L * 0.25;
      solid([ax + nx, az + nz, ex + nx, ez + nz, ex - nx, ez - nz, ax - nx, az - nz], Math.min(height(ax, az), height(ex, ez)), Math.max(height(ax, az), height(ex, ez)) + h);
    }
  };
  const planter = (g, x, z, r, tree) => {
    const y = height(x, z);
    g.add(new THREE.CylinderGeometry(r, r, 0.9, 18, 1, true), at(x, y + 0.2, z), blockW); g.add(new THREE.RingGeometry(r - 0.35, r + 0.08, 18).rotateX(-Math.PI / 2), at(x, y + 0.66, z), cap);
    g.add(new THREE.CircleGeometry(r - 0.3, 18).rotateX(-Math.PI / 2), at(x, y + 0.5, z), C('#5a4030'));
    if (tree) world.allTrees.push(x, z, tree, 0);
    solid(rect(x, z, 0.4, r * 1.8, r * 1.8), y, y + 0.7);
  };
  const tableSet = (g, x, z) => {
    const y = height(x, z) + 0.15, w2 = C('#4b382c');
    g.add(new THREE.CylinderGeometry(0.6, 0.6, 0.06, 12), at(x, y + 0.74, z), w2); g.add(new THREE.CylinderGeometry(0.06, 0.2, 0.74, 6), at(x, y + 0.37, z), dark);
    for (const a of [0.3, 2.4, 4.5]) { const px = x + Math.cos(a) * 1.05, pz = z + Math.sin(a) * 1.05; box(g, 0.45, 0.06, 0.45, px, y + 0.44, pz, a, w2); box(g, 0.06, 0.5, 0.45, px + Math.cos(a) * 0.22, y + 0.44, pz + Math.sin(a) * 0.22, -a, w2); box(g, 0.3, 0.44, 0.3, px, y, pz, a, w2); }
  };
  const solarTable = (g, x, z) => {   // red picnic table under an eight-sided umbrella with solar panels
    const y = height(x, z) + 0.15, r2 = C('#c8213c');
    g.add(new THREE.CylinderGeometry(0.1, 0.1, 2.6, 8), at(x, y + 1.3, z), white); g.add(new THREE.CylinderGeometry(0.4, 2.0, 0.55, 8), at(x, y + 2.85, z), C('#93313f'));
    for (let k = 0; k < 8; k += 2) g.add(new THREE.BoxGeometry(0.95, 0.04, 1.0).rotateX(0.33).translate(0, 2.9, 1.22), at(x, y, z, k * Math.PI / 4 + Math.PI / 8), C('#26303f'));
    g.add(new THREE.CylinderGeometry(0.8, 0.8, 0.06, 8), at(x, y + 0.76, z), r2);
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; box(g, 1.1, 0.06, 0.35, x + Math.sin(a) * 1.25, y + 0.45, z + Math.cos(a) * 1.25, a, r2); box(g, 0.1, 0.45, 1.2, x + Math.sin(a) * 0.75, y, z + Math.cos(a) * 0.75, a, dark); }
    solid(rect(x, z, 0, 2.4, 2.4), y, y + 1);
  };
  const bin = (g, x, z) => g.add(new THREE.CylinderGeometry(0.35, 0.32, 0.95, 10), at(x, height(x, z) + 0.6, z), wood);
  const lanterns = [];   // single six-sided lanterns on fluted black posts
  const bench = (x, z, yaw) => (world.extraBenches ||= []).push({ x, z, yaw });
  const fence = (g, a, b, h = 2.3, gate = false) => {   // black iron pickets
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / 0.24), ro = Math.atan2(b[0] - a[0], b[1] - a[1]), p = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const yA = height(...a) + 0.12, yB = height(...b) + 0.12, yy = (t) => (gate ? yA : yA + (yB - yA) * t);
    for (let k = 0; k <= n; k++) { const [x, z] = p(k / n); box(g, 0.035, h, 0.035, x, yy(k / n), z, ro, dark); }
    for (const q of [0.2, h - 0.35]) bar(g, [a[0], yy(0) + q, a[1]], [b[0], yy(1) + q, b[1]], 0.06, dark);
    for (const t of [0, 1]) { const [x, z] = p(t); box(g, 0.14, h + 0.25, 0.14, x, yy(t), z, ro, dark); }
    const nx = Math.cos(ro) * 0.15, nz = -Math.sin(ro) * 0.15; solid([a[0] + nx, a[1] + nz, b[0] + nx, b[1] + nz, b[0] - nx, b[1] - nz, a[0] - nx, a[1] - nz], Math.min(yA, yB), Math.max(yA, yB) + h);
  };
  const medallion = (g, x, y, z, ro, r) => {   // red disc with the interlocking letters, both sides
    g.add(new THREE.CylinderGeometry(r, r, 0.08, 24).rotateX(Math.PI / 2), at(x, y, z, ro), C('#b0122c'));
    for (const sd of [0, Math.PI]) { const m = textMesh('SJ', r * 1.3, r * 1.3, null, '#ffffff', 'bold 700px Georgia, serif'); m.position.set(x + Math.sin(ro + sd) * 0.06, y, z + Math.cos(ro + sd) * 0.06); m.rotation.y = ro + sd; scene.add(m); }
  };

  // ---------- Carnesecca Arena ----------
  {
    const b = byId.get(ARENA), g = chunkOf(0, -290), base = b.b - 3, low = -7.5, top = 0.3;
    g.roofFaces(b.rf.filter((f) => f[2] > -8), base, buff, 12, roofC, roofC);   // hall and east wing; the canopy strip is built below
    prism(g, [-19.9, -235.2, -4.6, -242.1, -34.2, -307.7, -49.5, -300.8], base, low, buff, 12, roofC);   // low west wing (missing from the NYC model)
    // recessed front: glass doors behind brick piers, a thin white canopy, two rows of ribbon windows above
    const f = seg([5.0, -242.5], [34.5, -255.8]), gy = f.gy, can = -8.4;
    pave('slab', ringOf(f, -16.5, 16.5, -3.7, 3), 0.42, false);
    for (const [o, h] of [[3.5, 0.16], [3.1, 0.34]]) { bx(f, 33.5, h + 0.5, 0.5, 0, o, gy - 0.5, conc); world.floors.push({ p: ringOf(f, -16.75, 16.75, o - 0.25, o + 0.25), y: gy + h }); }
    bx(f, f.L, can - gy, 0.15, 0, -2.6, gy, white, glass);
    for (let k = 0; k <= 8; k++) {
      const u = (k - 4) * (f.L - 1.1) / 8; prism(g, rect(...f.P(u, -0.6), f.rot, 1.15, 1.2), gy - 1, can, buff, 12);
      if (k < 8) { const c = u + (f.L - 1.1) / 16; for (const d of [-1.45, 0, 1.45]) bx(f, 0.14, can - gy, 0.2, c + d, -2.5, gy, dark); bx(f, 3.1, 0.18, 0.2, c, -2.5, gy + 2.7, dark); bx(f, 2.8, 0.1, 0.2, c, -2.5, gy + 1.2, dark); bx(f, 2.9, 0.7, 0.05, c, -2.45, gy + 3.1, red); }
    }
    bx(f, f.L + 0.6, 0.4, 5.2, 0, -1.3, can, white); bx(f, f.L, 0.12, 3.6, 0, -2, can - 0.12, conc);
    label(f, 'Carnesecca Arena', 13.5, 1.6, 1.5, 1.2, can + 1.2, '#f4f4f2', null, '600 110px "Trebuchet MS", Arial, sans-serif');
    for (const u of [-3, 0, 3, 6]) bx(f, 0.06, 0.7, 0.06, u, 1.1, can + 0.3, steel);
    const back = seg([3.4, -245.9], [33.0, -259.2]);
    for (let k = -2; k <= 2; k++) for (const y of [-2.7, -6.5]) window3(back, k * 6, 4.4, y, 1.5, 0.08, 4, C('#a9a69c'));
    // front corner towers: a slim metal cross over a medallion and an inscription
    for (const s of [seg([-3.2, -238.9], [5.0, -242.5]), seg([34.5, -255.8], [42.5, -259.4])]) {
      bx(s, 0.28, 7.6, 0.14, 0, 0.1, -8.6, C('#6f665a')); bx(s, 2.9, 0.28, 0.14, 0, 0.1, -3.6, C('#6f665a'));
      const [x, z] = s.P(0, 0.12); for (const [r, t, c] of [[0.85, 0.16, '#8a7b66'], [0.62, 0.24, '#a3947c']]) g.add(new THREE.CylinderGeometry(r, r, t, 20).rotateX(Math.PI / 2), at(x, -8.9, z, s.rot), C(c));
      art(s, 5.2, 1.5, 0, 0.06, -10.6, lines(['NOT THAT WE ARE SUFFICIENT', 'TO THINK ANYTHING OF OURSELVES', 'AS OF OURSELVES', 'BUT OUR SUFFICIENCY IS FROM GOD'], '#6a5f4e', 'bold 24px Georgia, serif'));
      lowWall(g, [s.P(-s.L / 2, 2.4), s.P(s.L / 2, 2.4)], 0.5, conc, conc);
      for (let u = -3.6; u <= 3.6; u += 1.2) { const [bxx, bz] = s.P(u, 1.3); bush(g, bxx, bz, 0.75, Math.round(u / 1.2) % 2 ? gold : shrub); }
    }
    // tower windows over the low wings, and the taller brick stack on the ticket-office side
    for (const s of [seg([41.1, -262.4], [11.5, -328.0]), seg([-34.2, -307.7], [-4.6, -242.1])]) {
      const e = s.P(0)[0] > 10 ? -1 : 1;
      for (const [d, y] of [[3, -2.8], [3, -6.4], [8, -3.4], [8, -6.8]]) window3(s, e * (s.L / 2 - d), 1.9, y, 1.2, 0.08, 2, C('#a9a69c'));
      if (e < 0) prism(g, ringOf(s, -s.L / 2 + 12, -s.L / 2 + 17, 0.6, -2.5), low, top + 2.2, buff, 12, roofC);
    }
    const door = seg([42.5, -259.4], [41.1, -262.4]); door.gy = height(...door.P(0, 3));
    bx(door, 2.2, 2.5, 0.12, 0, 0.06, door.gy, white, glass); awning(door, 0, 3.2, door.gy + 3.6, 1.6, 0.7, 0.5);
    // ticket office: six windows under a long red awning
    const t = seg([41.1, -262.4], [56.5, -269.3]), ty = t.gy + 0.1;
    awning(t, 1.8, 12, ty + 4.9, 1.5, 1.0, 0.75);
    label(t, 'TICKET OFFICE', 4.2, 0.55, 2.4, 1.53, ty + 3.52, '#ffffff', null, 'bold 110px "Gill Sans", Optima, Arial, sans-serif');
    label(t, 'ST. JOHN\'S UNIVERSITY', 2.2, 0.28, -1.6, 1.53, ty + 3.52, '#ffffff', null, 'bold 74px Georgia, serif');
    const tw = (u, names) => {
      bx(t, 4.3, 2.4, 0.1, u, 0.04, ty + 0.85, C('#3a3f3c'));
      art(t, 4.1, 2.2, u, 0.12, ty + 2.05, (c, w, h) => names.forEach(([n, k], i) => {
        const q = w / 3; c.fillStyle = '#d9d8d2'; c.fillRect(i * q + 4, 0, q - 8, h); c.fillStyle = 'rgba(0,0,0,.06)'; for (let y = 0; y < h; y += 9) c.fillRect(i * q + 4, y, q - 8, 3);
        c.fillStyle = '#a3142c'; c.textAlign = 'center'; c.font = '18px Arial'; c.fillText(n, (i + 0.5) * q, 46); c.font = 'bold 54px Arial'; c.fillText(k, (i + 0.5) * q, 112); c.fillStyle = '#222'; c.fillRect((i + 0.5) * q - 10, h - 42, 20, 20);
      }));
    };
    tw(-1.5, [['TICKET SALES', '1'], ['TICKET SALES', '2'], ['VISITORS', '3']]); tw(5.0, [['WILL CALL', '4'], ['WILL CALL', '5'], ['STUDENTS', '6']]);
    window3(t, -6.6, 3.4, ty + 0.8, 2.5, 0.08, 3, C('#26332c'));
    for (const u of [1.75, 7.7]) { bx(t, 1.0, 1.8, 0.16, u, 0.1, ty + 0.9, dark); art(t, 0.86, 1.6, u, 0.2, ty + 1.8, (c, w, h) => { c.fillStyle = '#f2eeee'; c.fillRect(0, 0, w, h); c.fillStyle = '#c8102e'; c.font = 'bold 110px Arial'; c.textAlign = 'center'; c.fillText('RED', w / 2, 190); c.fillText('STORM', w / 2, 310, w * 0.9); c.fillRect(40, 380, w - 80, 70); c.fillRect(40, 480, w - 80, 70); c.fillStyle = '#222'; c.fillRect(40, 620, w - 80, h - 680); }); }
    add('arena', b.p, { r: 16 });
  }

  // ---------- Bent Hall and the Tobin College of Business entrance ----------
  {
    const b = byId.get(BENT), g = chunkOf(28, -209);
    g.roofFaces(b.rf, b.b - 3, C('#8d7161'), 9, roofC, roofC);
    const s = seg([14.6, -196.4], [24.1, -175.3]), gy = Math.max(s.gy, height(...s.P(6, 2))), c0 = gy + 4.1;
    bx(s, 2.7, 2.9 - gy, 0.5, -10.0, 0.2, gy, white, glass);                                        // tall glass slot
    for (const u of [-11.2, -10.0, -8.8]) bx(s, 0.1, 2.9 - gy, 0.12, u, 0.48, gy, silver);
    for (let y = gy + 1.5; y < 2.8; y += 1.5) bx(s, 2.6, 0.1, 0.12, -10, 0.48, y, silver);
    { const [x, z] = s.P(-8.0, 0.9); g.add(new THREE.BoxGeometry(0.9, 3.0 - c0 + 0.6, 1.3).rotateZ(0.07), at(x, (3.0 + c0) / 2, z, s.rot), silver); }   // leaning metal fin
    bx(s, 19.6, 0.85, 1.9, 1.7, 0.95, c0, silver); bx(s, 0.9, c0 - gy + 1.2, 1.9, 11.1, 0.95, gy - 1.2, silver);
    bx(s, 18.6, 0.9, 0.3, 1.5, 0.15, gy - 0.2, C('#8d5f4b')); bx(s, 18.6, c0 - gy - 0.7, 0.16, 1.5, 0.2, gy + 0.7, white, shop);
    for (let u = -7.8; u <= 10.8; u += 1.55) bx(s, 0.07, c0 - gy - 0.7, 0.1, u, 0.3, gy + 0.7, silver);
    for (const u of [-6.6, -4.9]) { bx(s, 1.5, 2.7, 0.14, u, 0.32, gy + 0.15, white); bx(s, 1.1, 2.2, 0.16, u, 0.34, gy + 0.35, white, glass); }
    label(s, 'THE PETER J TOBIN COLLEGE OF BUSINESS', 14.5, 0.95, 0.6, 1.5, c0 + 1.35, '#f6f6f4', null, 'bold 110px "Gill Sans", "Trebuchet MS", Arial, sans-serif');
    // landing, accessible ramp with steel rails, and the planting bed
    pave('slab', ringOf(s, -9, 11, 0.3, 3.6), 0.2, false);
    for (const o of [3.5]) { for (let u = -3; u <= 11; u += 1.75) { const [x, z] = s.P(u, o); box(g, 0.05, 1.05, 0.05, x, height(x, z) + 0.15, z, s.rot, silver); }
      for (const h of [0.6, 1.2]) { const p = s.P(-3, o), q = s.P(11, o); for (let k = 0; k < 4; k++) { const a = [p[0] + (q[0] - p[0]) * k / 4, p[1] + (q[1] - p[1]) * k / 4], e = [p[0] + (q[0] - p[0]) * (k + 1) / 4, p[1] + (q[1] - p[1]) * (k + 1) / 4]; bar(g, [a[0], height(...a) + h, a[1]], [e[0], height(...e) + h, e[1]], 0.05, silver); } } }
    for (let k = 0; k < 7; k++) { const [x, z] = s.P(-2 + k * 1.1, 4.6 + (k % 2) * 0.9); bush(g, x, z, 0.5 + (k % 3) * 0.12, k < 4 ? gold : shrub); }
    for (const u of [-4.6, -2.6]) { const [x, z] = s.P(u, 1.9); g.add(new THREE.ConeGeometry(0.5, 2.1, 7), at(x, height(x, z) + 1.1, z), shrub); }
    add('bent', b.p, { r: 14 });
  }

  // ---------- Marillac: glazed low block, campus store, terrace and courtyard ----------
  {
    const g = chunkOf(-18, -159), b = byId.get(MARILLAC), top = -2.5;
    const front = seg([13.0, -148.9], [-24.2, -172.8]), end = seg([7.1, -139.7], [13.0, -148.9]), court = seg([-11.4, -151.6], [7.1, -139.7]);
    for (const [s, u0, u1] of [[front, -22, -3], [end, -5.3, 5.3], [court, -10.8, 10.8]]) {   // dark glass under a brick band
      const y = s.gy - 0.5; bx(s, u1 - u0, top - 1.7 - y, 0.12, (u0 + u1) / 2, 0.08, y, white, glass);
      for (let u = u0; u <= u1 + 0.01; u += (u1 - u0) / Math.round((u1 - u0) / 1.3)) bx(s, 0.1, top - 1.7 - y, 0.12, u, 0.18, y, dark);
      bx(s, u1 - u0, 0.14, 0.2, (u0 + u1) / 2, 0.16, top - 1.75, dark); bx(s, u1 - u0 + 0.2, 0.3, 0.3, (u0 + u1) / 2, 0.1, top - 0.1, dark);
    }
    const green = (s, u0, u1, y0, d, eave) => {   // lean-to greenhouse: glass front, sloping glass roof
      const q = (u, o, y) => { const [x, z] = s.P(u, o); return [x, y, z]; }, n = Math.round((u1 - u0) / 1.3);
      two(shop, q(u0, d, y0), q(u1, d, y0), q(u1, d, eave), q(u0, d, eave), white); two(shop, q(u0, d, eave), q(u1, d, eave), q(u1, 0, top + 0.1), q(u0, 0, top + 0.1), white);
      for (const u of [u0, u1]) two(shop, q(u, 0, y0), q(u, d, y0), q(u, d, eave), q(u, 0, top + 0.1), white);
      for (let k = 0; k <= n; k++) { const u = u0 + (u1 - u0) * k / n; bar(g, q(u, d + 0.03, y0), q(u, d + 0.03, eave), 0.09, dark); bar(g, q(u, d, eave + 0.04), q(u, 0, top + 0.16), 0.09, dark); }
      for (const y of [y0 + 0.05, (y0 + eave) / 2, eave]) bar(g, q(u0, d + 0.03, y), q(u1, d + 0.03, y), 0.1, dark);
    };
    green(front, -3, 21.5, height(...front.P(8, 2)), 1.5, top - 1.3);
    // campus store: shop front at street level, navy fascia, greenhouse on top
    const s1 = seg([-24.2, -172.8], [-17.6, -183.2]), s2 = seg([-17.6, -183.2], [-24.8, -187.8]);
    for (const s of [s1, s2]) {
      const gy = height(...s2.P(0, 3)), fy = Math.max(gy + 3.0, top - 4.6), w = s.L + 1.1;
      bx(s, s.L, fy - gy - 0.5, 0.14, 0, 0.1, gy + 0.5, white, glass); bx(s, s.L, 1.5, 0.2, 0, 0.1, gy - 1, buff);
      for (let k = 0; k <= 6; k++) bx(s, 0.13, fy - gy, 0.2, (k / 6 - 0.5) * s.L, 0.16, gy, navy);
      bx(s, s.L, 0.8, 0.1, 0, 0.2, gy + 0.5, C('#8c1a2e')); bx(s, w, 1.25, 1.2, 0, 0.5, fy, navy);
      green(s, -s.L / 2 - 0.4, s.L / 2 + 0.4, fy + 1.25, 0.9, top - 0.9);
      label(s, 'Campus Store', 4.6, 0.8, s === s1 ? 1 : -0.6, 1.13, fy + 0.62, '#f2f3f5', null, '600 130px Arial, sans-serif');
    }
    for (const [u, c] of [[3.6, '#e0568a'], [4.9, '#e58a35'], [2.3, '#e8b23c']]) bx(s1, 1.15, 1.3, 0.06, u, 0.98, -5.0, C(c));   // bright posters in the greenhouse
    // rooftop plant
    const rp = front.P(-12, -5); box(g, 6, 1.9, 2.6, rp[0], top, rp[1], front.rot, steel);
    // terrace: red brick, low walls, tables, the red solar umbrella table
    const T = [...front.P(-22, 0.2), ...front.P(19, 0.2), ...front.P(19, 4.5), ...front.P(5, 6.8), ...front.P(-8, 6.8), ...front.P(-22, 7.5)];
    pave('brick', T, 0.18);
    lowWall(g, [front.P(4, 6.4), front.P(-5, 6.4)], 0.55); lowWall(g, [front.P(-8.5, 6.4), front.P(-20, 6.6)], 0.55);
    lowWall(g, [front.P(11, 7), front.P(16, 5.6), front.P(20, 4.6)], 0.7);
    solarTable(g, ...front.P(-9, 4.4)); for (const u of [-5.5, -1.5, 2.5]) tableSet(g, ...front.P(u, 3.7)); for (const u of [-13, 5.5]) bin(g, ...front.P(u, 5.6));
    for (let u = -20; u < -5; u += 1.5) { const [x, z] = front.P(u, 1.0); bush(g, x, z, 0.55); }
    // brick plaza between Marillac, Lourdes and Newman, the courtyard behind the glass block, and the walk along the road
    pave('brick', [13, -148.9, 7.1, -139.7, -11.4, -151.6, -17.4, -142.3, 4.5, -128.2, 8, -126, 19, -117, 30, -134.5, 36.5, -139.5, 37.5, -144, 29.5, -152, 24, -148.5, 18.5, -152.5, 17, -155.3], 0.17);
    ribbon('brick', [[-28.5, -210.8], [-20.3, -197.2], [-13.9, -188], [-8.4, -181.7], [-1, -175.5], [29.4, -155]], 3.6, 0.17); ribbon('brick', [[28, -152.6], [121.8, -92.6]], 3.4, 0.17);
    pave('brick', [-17.6, -183.2, -24.8, -187.8, -23.5, -194, -19, -196, -12.5, -187, -7.5, -181.2, -14, -176.5, -21.6, -176.6], 0.165);   // in front of the campus store
    for (const [x, z, t] of [[19, -141.5, 0.75], [25.5, -145, 0.7], [17, -133.5, 0.8], [11.5, -135.5, 0]]) planter(g, x, z, t ? 1.9 : 1.5, t);
    // scalloped planting bed walls in front of Newman, then the timber pergola
    const arc = (cx, cz, r, a0, a1) => { const o = []; for (let k = 0; k <= 5; k++) { const a = a0 + (a1 - a0) * k / 5; o.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } return o; };
    lowWall(g, arc(27.5, -134.5, 3.2, 2.4, 4.6), 0.6); lowWall(g, arc(31.5, -139.8, 3.2, 2.4, 4.8), 0.6);
    { const px = 21, pz = -126.5, ro = -0.57, y = height(px, pz), tim = C('#4a3a2d'), L2 = (u, v) => [px + u * Math.cos(ro) + v * Math.sin(ro), pz - u * Math.sin(ro) + v * Math.cos(ro)];
      for (const [u, v] of [[-3, -1.4], [0, -1.4], [3, -1.4], [-3, 1.4], [0, 1.4], [3, 1.4]]) { const [x, z] = L2(u, v); box(g, 0.26, 2.9, 0.26, x, height(x, z), z, ro, tim); }
      for (const v of [-1.4, 1.4]) { const [x, z] = L2(0, v); box(g, 7.2, 0.25, 0.16, x, y + 2.8, z, ro, tim); }
      for (let u = -3.4; u <= 3.4; u += 0.55) { const [x, z] = L2(u, 0); box(g, 0.1, 0.16, 3.8, x, y + 3.05, z, ro, tim); } }
    for (const u of [-6, -1.5, 3]) tableSet(g, ...court.P(u, 4));   // wooden tables in the courtyard
    // evergreens along the courtyard wall
    const cw = seg([-17.4, -142.3], [4.5, -128.2]); cw.P = ((P) => (u, o) => P(u, -o))(cw.P);
    for (let u = -9; u <= 9; u += 4.5) { const [x, z] = cw.P(u, 1.1); g.add(new THREE.ConeGeometry(0.6, 2.8, 7), at(x, height(x, z) + 1.5, z), shrub); }
  }

  // ---------- Newman Hall: red entrance canopy on University Road ----------
  {
    const s = seg([90.5, -102.3], [35.5, -137.7]), u = 17, [x, z] = s.P(u, 2.5), y = Math.max(height(x, z), height(...s.P(u, 0.8)));
    bx(s, 2.4, 2.6, 0.14, u, 0.08, y, white, glass);
    const q = (uu, o, yy) => { const [a, b] = s.P(uu, o); return [a, yy, b]; };
    two(s.g, q(u - 1.5, 0, y + 2.9), q(u - 1.5, 5, y + 2.9), q(u, 5, y + 3.7), q(u, 0, y + 3.7), red); two(s.g, q(u + 1.5, 0, y + 2.9), q(u + 1.5, 5, y + 2.9), q(u, 5, y + 3.7), q(u, 0, y + 3.7), red);
    for (const sd of [-1.5, 1.5]) { two(s.g, q(u + sd, 0, y + 2.9), q(u + sd, 5, y + 2.9), q(u + sd, 5, y + 2.4), q(u + sd, 0, y + 2.4), red); bar(s.g, q(u + sd, 4.9, y - 0.4), q(u + sd, 4.9, y + 2.6), 0.07, white); }
    two(s.g, q(u - 1.5, 5, y + 2.4), q(u + 1.5, 5, y + 2.4), q(u + 1.5, 5, y + 2.9), q(u - 1.5, 5, y + 2.9), red);
    for (const sd of [0, 1]) { const m = textMesh('NEWMAN HALL', 3.4, 0.4, null, '#ffffff', 'bold 100px Georgia, serif'), [a, b] = s.P(u + (sd ? 1.53 : -1.53), 2.5); m.position.set(a, y + 2.65, b); m.rotation.y = s.rot + (sd ? Math.PI / 2 : -Math.PI / 2); scene.add(m); }
    label(s, 'NEWMAN HALL', 2.7, 0.34, u, 5.03, y + 2.66, '#ffffff', null, 'bold 100px Georgia, serif');
    for (let k = -12; k < 30; k += 3) if (Math.abs(k - u) > 3) { const [a, b] = s.P(k, 1.4); bush(s.g, a, b, 0.6, k % 2 ? shrub : gold); }
    add('newman', byId.get(NEWMAN).p, { r: 10 });
  }

  // ---------- Lourdes Hall: offices below, a covered gallery you can walk along above ----------
  {
    const b = byId.get(LOURDES), g = chunkOf(9, -83), q = (world.passages || []).find((p) => p.bid === LOURDES), F = q ? q.F : 0.2, top = b.b + b.h, base = b.b - 3, lb = C('#c7ad7d');
    const A0 = [11.8, -101.3], B0 = [-6.6, -73.4], W0 = seg(A0, B0), out = (x, z) => (x - A0[0]) * Math.sin(W0.rot) + (z - A0[1]) * Math.cos(W0.rot);
    for (const p of b.pieces) {
      let cx = 0, cz = 0; for (let i = 0; i < p.length; i += 2) { cx += p[i] / (p.length / 2); cz += p[i + 1] / (p.length / 2); }
      if (Math.hypot(cx - 11.8, cz + 101.3) < 8) { prism(g, p, base, top, lb, 12, roofC); continue; }   // sliver north of the archway
      const inner = clipHalf(p, (x, z) => -out(x, z) - 3.2);
      g.walls(p, base, F, lb, 12); g.flat(p, F + 0.03, C('#a7a49b')); g.walls(inner, F, top, lb, 12);
      g.flat(p, F + 3.3, C('#cfc9bb'), true); g.walls(p, F + 3.3, top, conc, 0); g.flat(p, top, roofC);
      for (const s of world.solids) if (s.p === p) s.top = F - 0.05;   // stand on the gallery floor, above the offices
      world.solids.push({ p: inner, base: F, top }); world.floors.push({ p, y: F });
      // west face of this piece: from the archway to the south corner
      let uMin = 1e9; for (let i = 0; i < p.length; i += 2) if (out(p[i], p[i + 1]) > -0.3) uMin = Math.min(uMin, Math.hypot(p[i] - A0[0], p[i + 1] - A0[1]));
      const L0 = W0.L, s = seg(W0.P(uMin - L0 / 2, 0), B0), H = s.L / 2, n = Math.round(s.L / 4.2), gy = s.gy;
      // gallery: parapet, square columns, classroom glass over blue-grey panels, doors at the far end
      bx(s, s.L - 1.6, 1.0, 0.3, 0.8, -0.15, F, lb); bx(s, s.L - 1.6, 0.1, 0.4, 0.8, -0.15, F + 1.0, C('#5d574d'));
      solid(ringOf(s, -H + 1.6, H, -0.32, 0.02), F, F + 1.1);
      for (let k = 0; k <= n; k++) { const u = -H + 0.45 + k * (s.L - 0.9) / n; bx(s, 0.75, 3.3, 0.75, u, -0.42, F, conc); solids.push({ p: ringOf(s, u - 0.38, u + 0.38, -0.8, 0), base: F, top: top }); }
      for (let k = 0; k < n; k++) { const u = -H + (k + 0.5) * s.L / n; bx(s, 3.7, 2.1, 0.1, u, -3.15, F + 1.05, white, shop); bx(s, 3.7, 0.95, 0.12, u, -3.15, F + 0.08, C('#44566a')); for (const d of [-1.85, -0.6, 0.6, 1.85]) bx(s, 0.08, 3.1, 0.16, u + d, -3.13, F + 0.06, C('#33414f')); bx(s, 1.5, 0.08, 0.25, u, -1.7, F + 3.2, white); }
      const E = ringOf(s, H - 0.3, H, -3.2, 0); prism(g, E, F, F + 3.3, lb, 12); solids.push({ p: E, base: F, top });
      bx(s, 0.1, 2.2, 1.9, H - 0.34, -1.6, F, C('#8b959b')); for (const o of [-2.05, -1.15]) bx(s, 0.12, 0.5, 0.35, H - 0.36, o, F + 1.4, C('#e0c070'));
      // below: windows, double doors, a thin white canopy, the name on the brick
      for (const u of [-H + 4, -H + 9, -H + 14, -H + 19]) window3(s, u, 3.8, gy + 0.7, 2.2, 0.08, 3);
      bx(s, 2.4, 2.4, 0.14, H - 4, 0.08, gy + 0.1, white); for (const d of [-0.55, 0.55]) bx(s, 0.8, 1.6, 0.16, H - 4 + d, 0.1, gy + 0.5, white, glass);
      bx(s, s.L, 0.24, 1.5, 0, 0.75, gy + 3.05, white);
      label(s, 'LOURDES HALL', 4.2, 0.5, 0, 0.06, F - 0.05, '#2b2723', null, 'bold 110px Georgia, serif');
      label(s, 'FAITHFUL TO THE MISSION SINCE 1870', 9, 0.5, -H + 7.5, 0.08, F + 4.0, '#9d1f33', null, 'bold 60px "Gill Sans", Optima, Arial, sans-serif');
      art(s, 3.6, 1.05, 4.6, 0.08, F + 4.0, (c, w, h) => { c.fillStyle = '#9d1f33'; c.font = 'bold 78px Georgia, serif'; c.textBaseline = 'middle'; c.fillText('ST. JOHN\'S', 110, h * 0.3, w - 120); c.font = '62px Georgia, serif'; c.fillText('UNIVERSITY', 112, h * 0.74, w - 120); c.fillStyle = '#b0122c'; c.beginPath(); c.moveTo(12, 20); c.lineTo(92, 20); c.lineTo(92, 90); c.quadraticCurveTo(80, 130, 52, h - 8); c.quadraticCurveTo(24, 130, 12, 90); c.fill(); c.fillStyle = '#1c2440'; c.fillRect(12, 16, 80, 32); });
      for (const y of [top + 0.45, top + 0.9]) bar(g, [...s.P(-H, -0.2)].flatMap((v, i) => (i ? [y, v] : [v])), [...s.P(H, -0.2)].flatMap((v, i) => (i ? [y, v] : [v])), 0.05, steel);
      // plaza in tan pavers, brick planters with golden shrubs, lanterns
      pave('tan', [...s.P(-H - 1, 0.1), ...s.P(H, 0.1), ...s.P(H - 2, 9), -22, -85, -30, -92, -31, -101, -24, -106.5, -16, -104], 0.2);
      for (const u of [-5.5, H - 4.5]) { const R = ringOf(s, u - 3, u + 3, 6.2, 8.2); prism(g, R, gy - 1, gy + 0.65, lb, 12, C('#5a4030')); solid(R, gy, gy + 0.7); for (const d of [-1.8, 1.2]) { const [x, z] = s.P(u + d, 7.2); g.add(new THREE.IcosahedronGeometry(0.85, 0), at(x, gy + 1.2, z), gold); } lanterns.push([...s.P(u + 2.4, 7.2), gy + 0.6]); }
      tableSet(g, ...s.P(-2, 3.2)); tableSet(g, ...s.P(4, 3.2)); bin(g, ...s.P(6.5, 2.2));
    }
    add('lourdes', b.p, { r: 12 });
  }

  // ---------- Carnesecca Plaza: s runs east along the road, t south toward Bent ----------
  const Pl = (s, t) => [-24.5 + s * 0.912 + t * 0.409, -218.8 - s * 0.409 + t * 0.912], ro = Math.atan2(0.912, -0.409);
  const quadOf = (s0, s1, t0, t1, sl = 0) => [...Pl(s0, t0), ...Pl(s1, t0), ...Pl(s1 + sl, t1), ...Pl(s0 + sl, t1)];
  {
    const g = chunkOf(...Pl(45, 0));
    pave('brick', [...Pl(22, -9.5), ...Pl(84, -9.5), ...Pl(84, 13.6), ...Pl(66, 13.6), ...Pl(30, 13.6), ...Pl(22, 13.6)], 0.17);
    for (let k = 0; k < 9; k++) { pave('tan', quadOf(24 + k * 6.2, 27.4 + k * 6.2, -6.2, 1.2, 3.2), 0.185, false); pave('tan', quadOf(27.2 + k * 6.2, 30.6 + k * 6.2, 2.6, 10, -3.2), 0.185, false); }
    for (const [s0, s1] of [[2, 22], [84, 112]]) for (const sd of [-1, 1]) {   // brick edging and concrete walks either side of the roadway
      const q = (t0, t1) => quadOf(s0, s1, Math.min(sd * t0, sd * t1), Math.max(sd * t0, sd * t1));
      if (s0 < 22 && sd > 0) continue;   // Bent's corner garden
      pave('brick', q(3.6, 6), 0.2); pave('slab', q(6, sd < 0 && s0 > 80 ? 14 : 9.6), 0.2);
      const c = seg(Pl(sd > 0 ? s1 : s0, sd * 3.5), Pl(sd > 0 ? s0 : s1, sd * 3.5)), nC = Math.ceil(c.L / 4);
      for (let k = 0; k < nC; k++) { const u = (k + 0.5) / nC * c.L - c.L / 2, [x, z] = c.P(u, 0); box(g, c.L / nC + 0.05, 0.4, 0.2, x, height(x, z) - 0.12, z, c.rot, conc); }
      for (let s = s0 + 5; s < s1 - 2; s += 9) { const [x, z] = Pl(s, sd * 4.8); bench(x, z, ro + (sd > 0 ? Math.PI / 2 : -Math.PI / 2)); lanterns.push([...Pl(s + 3.2, sd * 4.8)]); }
    }
    for (const [s, t] of [[30, 12.4], [42, 12.4], [54, 12.4], [66, 12.4]]) { lanterns.push(Pl(s, t)); const [x, z] = Pl(s + 4, t); bench(x, z, ro + Math.PI / 2); }
    // iron gates at both ends, folded open, with the red medallion
    for (const [s, dir, n0] of [[22.5, -1, -9.4], [84, 1, -9.4]]) {
      fence(g, Pl(s, n0), Pl(s, -6)); fence(g, Pl(s, 6), Pl(s, 13.5));
      for (const t of [-6, 6]) { const a = Pl(s, t), e = Pl(s + dir * 3.6, t + Math.sign(t) * 0.8); fence(g, a, e, 2.3, true); const m = Pl(s + dir * 1.8, t + Math.sign(t) * 0.4); medallion(g, m[0], height(...a) + 1.45, m[1], Math.atan2(e[0] - a[0], e[1] - a[1]) + Math.PI / 2, 0.62); }
    }
    // the shield: navy and red, on a stepped stone-coloured base, readable from both ends of the plaza
    const [sx, sz] = Pl(44, 0.5), y = height(sx, sz) + 0.15, stone = C('#c9c0a6');
    const face = (d) => seg([sx - Math.cos(ro + d), sz + Math.sin(ro + d)], [sx + Math.cos(ro + d), sz - Math.sin(ro + d)]);
    box(g, 3.2, 0.06, 2.0, sx, y, sz, ro, silver); box(g, 2.7, 0.14, 1.5, sx, y + 0.06, sz, ro, stone); box(g, 2.4, 0.75, 1.25, sx, y + 0.2, sz, ro, stone); box(g, 2.7, 0.14, 1.5, sx, y + 0.95, sz, ro, stone); box(g, 2.5, 0.5, 1.3, sx, y + 1.09, sz, ro, stone); box(g, 1.9, 0.5, 1.1, sx, y + 1.59, sz, ro, stone);
    const sh = new THREE.Shape(); sh.moveTo(-0.85, 2.0); sh.lineTo(-0.5, 2.0); sh.quadraticCurveTo(-0.45, 2.45, 0, 2.5); sh.quadraticCurveTo(0.45, 2.45, 0.5, 2.0); sh.lineTo(0.85, 2.0); sh.lineTo(0.85, 0.95); sh.quadraticCurveTo(0.8, 0.35, 0, 0); sh.quadraticCurveTo(-0.8, 0.35, -0.85, 0.95); sh.closePath();
    g.add(new THREE.ExtrudeGeometry(sh, { depth: 0.6, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -0.3), at(sx, y + 2.05, sz, ro), C('#a5122b'));
    for (const d of [0, Math.PI]) {
      const f = face(d);
      art(f, 1.7, 2.5, 0, 0.31, y + 3.3, (c, w, h) => {
        const X = (v) => (v + 0.85) / 1.7 * w, Y = (v) => h - v / 2.5 * h, path = () => { c.beginPath(); c.moveTo(X(-0.85), Y(2)); c.lineTo(X(-0.5), Y(2)); c.quadraticCurveTo(X(-0.45), Y(2.45), X(0), Y(2.5)); c.quadraticCurveTo(X(0.45), Y(2.45), X(0.5), Y(2)); c.lineTo(X(0.85), Y(2)); c.lineTo(X(0.85), Y(0.95)); c.quadraticCurveTo(X(0.8), Y(0.35), X(0), Y(0)); c.quadraticCurveTo(X(-0.8), Y(0.35), X(-0.85), Y(0.95)); c.closePath(); };
        path(); c.save(); c.clip(); c.fillStyle = '#c8102e'; c.fillRect(0, 0, w, h); c.fillStyle = '#17203c'; c.fillRect(0, 0, w, Y(1.52)); c.fillStyle = '#fff'; c.fillRect(0, Y(1.52), w, 8); c.fillRect(X(0) - 6, Y(1.3), 12, h); c.restore();
        c.strokeStyle = '#fff'; c.lineWidth = 9; for (const a of [-0.55, -0.28, 0, 0.28, 0.55]) { c.beginPath(); c.moveTo(X(a * 0.25), Y(1.78)); c.lineTo(X(a * 0.6), Y(2.35)); c.stroke(); }
        c.fillStyle = '#fff'; c.fillRect(X(-0.4), Y(1.66), X(0.4) - X(-0.4), Y(1.18) - Y(1.66)); c.fillStyle = '#b0122c'; c.textAlign = 'center'; c.font = 'bold 60px Arial'; c.fillText('ECCE', X(0), Y(1.46)); c.fillText('AGNUS', X(0), Y(1.24), 225);
        c.fillStyle = '#fff'; const hx = X(0.43), hy = Y(0.95); c.beginPath(); c.moveTo(hx, hy + 70); c.bezierCurveTo(hx - 95, hy - 10, hx - 50, hy - 75, hx, hy - 28); c.bezierCurveTo(hx + 50, hy - 75, hx + 95, hy - 10, hx, hy + 70); c.fill();
        const fx = X(-0.43), fy = Y(0.95); c.beginPath(); c.ellipse(fx, fy - 12, 16, 56, 0, 0, 7); c.fill(); for (const q of [-1, 1]) { c.beginPath(); c.ellipse(fx + q * 34, fy - 4, 13, 36, q * 0.5, 0, 7); c.fill(); } c.fillRect(fx - 44, fy + 22, 88, 13); c.beginPath(); c.ellipse(fx, fy + 48, 11, 24, 0, 0, 7); c.fill();
      });
      label(f, 'WE ARE', 1.6, 0.42, 0, 0.56, y + 1.85, '#b8142e', null, 'bold 230px Arial, sans-serif'); label(f, 'ST. JOHN\'S', 2.3, 0.46, 0, 0.66, y + 1.34, '#b8142e', null, 'bold 190px Arial, sans-serif'); label(f, 'St. John\'s University', 1.9, 0.26, 0, 0.64, y + 0.58, '#2b2b30', null, '100px Georgia, serif');
    }
    solid(rect(sx, sz, ro, 3, 1.8), y, y + 4.6);
    { const r = rect(sx, sz, ro, 3, 1.8); add('shield', r, { r: 7 }); }
    // string lights across the plaza
    for (const s of [34, 50, 66]) { let p = null; for (let k = 0; k <= 10; k++) { const t = -9.5 + k * 2.3, [x, z] = Pl(s + k * 0.6, t), yy = -7.6 - Math.sin(k / 10 * Math.PI) * 0.9; if (p) bar(g, p, [x, yy, z], 0.03, dark); if (k % 2) box(shop, 0.12, 0.16, 0.12, x, yy - 0.18, z, 0, white); p = [x, yy, z]; } }
  }

  // ---------- Belson Stadium: the long wall at the end of the plaza, with banners and nets ----------
  {
    const s = seg([80, -313], [110, -242]), o = 5, g = s.g, top = -9.0, H = s.L / 2;
    for (let u = -H + 3; u < H; u += 6) {
      const y = height(...s.P(u, o + 1.5)), e = Math.min(6, H - u + 3);
      prism(g, rect(...s.P(u, o), s.rot, e + 0.05, 0.6), Math.min(y + 1.7, top - 1.4), top - 1.1, C('#84483c'), 12); bx(s, e + 0.05, 1.1, 0.62, u, o, top - 1.1, C('#4b4543'));
      prism(g, rect(...s.P(u - 2.7, o), s.rot, 0.7, 0.7), y - 1, top - 1, C('#84483c'), 12); bx(s, e, 2.4, 0.2, u, o - 0.5, y - 0.5, dark);
    }
    solid(ringOf(s, -H, H, o - 0.6, o + 0.4), -14, top + 2);
    bx(s, s.L, 0.25, 1.4, 0, o - 1, top, steel); bx(s, s.L, 1.1, 0.12, 0, o - 1.7, top + 0.2, C('#5e3236'));   // back of the bleachers
    for (const yy of [0.9, 1.6]) bx(s, s.L, 0.05, 0.05, 0, o - 0.1, top + yy, steel);
    for (let u = -H; u <= H; u += 3) bx(s, 0.06, 1.6, 0.06, u, o - 0.1, top, steel);
    for (let u = -H; u <= H; u += 12.8) bx(s, 0.22, 8.5, 0.22, u, o - 0.8, top, dark);   // net poles
    for (const y of [top + 8.3]) bx(s, s.L, 0.04, 0.04, 0, o - 0.8, y, dark);
    const names = [['RED STORM'], ['FOR TICKETS', 'REDSTORMSPORTS.COM'], ['LACROSSE'], ['COX FAMILY FIELD', 'AT BELSON STADIUM'], ['SOCCER'], ['SJ']];
    names.forEach((t, i) => {
      const u = -H + 8 + i * (s.L - 16) / 5; for (const d of [-2.9, 2.9]) bx(s, 0.14, 4.6, 0.14, u + d, o - 0.2, top, steel);
      bx(s, 5.6, 2.5, 0.1, u, o, top + 2.0, C('#17191c'));
      art(s, 5.5, 2.4, u, o + 0.07, top + 3.25, (c, w, h) => { c.fillStyle = '#17191c'; c.fillRect(0, 0, w, h); c.textAlign = 'center'; c.textBaseline = 'middle'; const big = i === 0 || i === 5; if (!big && i !== 1) { c.fillStyle = '#c8102e'; c.font = 'bold 44px Georgia, serif'; c.fillText('ST. JOHN\'S', w / 2, h * 0.28); } c.fillStyle = big ? '#c8102e' : '#f2f2f0'; t.forEach((l, k) => { c.font = `bold ${big ? (i ? 170 : 78) : k ? 36 : 58}px Georgia, serif`; c.fillText(l, w / 2, h * (big ? 0.52 : (i === 1 ? 0.38 : 0.62) + k * 0.24), w * 0.92); }); });
    });
    // lawn with the winding path, where the map only had a driveway
    const lawn = [...Pl(84, 10.2), ...Pl(112, 10.2), 77, -236, 63.5, -221, 57, -225]; world.photoGround.push({ p: lawn, k: 'grass' });
    const cr = new THREE.CatmullRomCurve3([[62, -246], [66.2, -243.5], [67, -239.5], [70.5, -236.5], [76, -235]].map(([x, z]) => new THREE.Vector3(x, 0, z))).getPoints(14).map((v) => [v.x, v.z]);
    ribbon('asphalt', cr, 1.9, 0.14);
    for (const r of world.roads) if (r.pa && Math.hypot(r.p[0] - 65.4, r.p[1] + 219.6) < 2) r.pa = 0;   // a driveway, not a row of stalls
  }

  // ---------- Taffner Field House: fieldstone front with pointed arches ----------
  {
    const s = seg([-76.8, -209.5], [-44.2, -224.2]), y = Math.max(...[-14, -7, 0, 7, 14].map((u) => height(...s.P(u, 2))));
    prism(s.g, ringOf(s, -s.L / 2, s.L / 2, 0.5, -0.5), y - 6, y + 5.6, field, 15, cap);
    const A = new THREE.Shape(); A.moveTo(-1.2, 0); A.lineTo(-1.2, 1.9); A.quadraticCurveTo(-1.1, 3.1, 0, 3.7); A.quadraticCurveTo(1.1, 3.1, 1.2, 1.9); A.lineTo(1.2, 0); A.closePath();
    for (let k = 0; k < 6; k++) { const u = (k - 2.5) * 5.6, [x, z] = s.P(u, 0.5); s.g.add(new THREE.ExtrudeGeometry(A, { depth: 0.12, bevelEnabled: false, curveSegments: 5 }).scale(1.16, 1.07, 1), at(x, y + 0.75, z, s.rot), cap); glass.add(new THREE.ExtrudeGeometry(A, { depth: 0.2, bevelEnabled: false, curveSegments: 5 }), at(x, y + 0.9, z, s.rot), white); bx(s, 0.12, 3.4, 0.1, u, 0.74, y + 0.9, cap); }
    for (let k = 0; k <= 6; k++) { const u = (k - 3) * 5.6; prism(s.g, rect(...s.P(u, 0.9), s.rot, 0.8, 0.9), y - 3, y + 4.6, field, 15, cap); bx(s, 0.95, 0.9, 0.5, u, 0.6, y + 4.6, cap); }
  }

  // ---------- St. Augustine Hall: fieldstone front, limestone portico under the seal, oval patio ----------
  {
    const b = byId.get(ID.augustine), g = chunkOf(-25, -28), base = b.lo - 3, stone = C('#bfbbb0'), lime = C('#ddd7ca'), shade = C('#a8a294');
    g.roofFaces(b.rf.filter((f) => f[2] < 23), base, C('#cdb78f'), 11, roofC, roofC);        // buff brick toward the lane (user's photo)
    g.roofFaces(b.rf.filter((f) => f[2] >= 23), base, stone, 15, roofC, roofC);               // the tower
    for (const [A, B] of [[[-70.2, -0.7], [-45, 15.4]], [[-45, 15.4], [-23.5, -17.8]], [[-14.6, -31.3], [7, -64.7]], [[7, -64.7], [-18.2, -81.2]]]) {
      const s = seg(A, B); prism(g, ringOf(s, -s.L / 2 - 0.35, s.L / 2 + 0.35, 0.35, -0.4), base, 17.2, stone, 13, cap);
    }
    const s = seg([-21.5, -16.5], [-12.7, -30.1]), y = s.gy, T = 23.8;
    bx(s, 10.4, 16.6, 0.3, 0, 0.12, y, lime);
    for (const u of [-3.1, 0, 3.1]) {
      bx(s, 2.5, 15.2, 0.1, u, 0.3, y, shade); const [x, z] = s.P(u, 0.3);
      g.add(new THREE.CylinderGeometry(1.25, 1.25, 0.1, 20).rotateX(Math.PI / 2), at(x, y + 15.2, z, s.rot), shade);
      for (const wy of [5.5, 9.1, 12.7]) window3(s, u, 1.7, y + wy, 2.1, 0.36, 2);
      window3(s, u, 2.3, y + 0.1, 3.0, 0.38, 2, dark);
    }
    for (const u of [-4.75, -1.55, 1.55, 4.75]) bx(s, 0.62, 16.2, 0.9, u, 0.5, y, lime);
    bx(s, 10.6, 1.1, 1.0, 0, 0.5, y + 3.5, lime); bx(s, 10.8, 0.5, 1.0, 0, 0.5, y + 16.5, lime);
    for (const u of [-7.6, 7.6]) bx(s, 1.0, T - y + 0.5, 0.8, u, 0.25, y, stone);
    for (const [rr, t, c] of [[2.5, 0.3, '#d3ccbe'], [2.05, 0.4, '#8f8a7e'], [1.75, 0.5, '#c5beae'], [0.95, 0.6, '#9a9486']]) { const [x, z] = s.P(0, 0.1); g.add(new THREE.CylinderGeometry(rr, rr, t, 28).rotateX(Math.PI / 2), at(x, y + 20.2, z, s.rot), C(c)); }
    { const [x, z] = s.P(0, -3); g.add(new THREE.CylinderGeometry(0.7, 1.1, 1.4, 8), at(x, T + 0.7, z), lime); box(g, 0.2, 4.6, 0.2, x, T + 1.2, z, s.rot, steel); box(g, 2.4, 0.2, 0.2, x, T + 4.4, z, s.rot, steel); }
    for (const u of [-7.4, 7.4]) { const [x, z] = s.P(u, 1.8); g.add(new THREE.ConeGeometry(1.1, 4.4, 8), at(x, height(x, z) + 2.2, z), shrub); }
    // patio: tan oval inside a grey border, low wall on the lawn side, open where the two walks come in
    const oval = (a, d, n = 24) => { const o = []; for (let k = 0; k <= n; k++) { const t = k / n * Math.PI; o.push(...s.P(Math.cos(t) * a, 3.6 + Math.sin(t) * d)); } o.push(...s.P(-a, 0.4), ...s.P(a, 0.4)); return o; };
    pave('slab', oval(19, 12.4), 0.17); pave('tan', oval(16.4, 10), 0.2);
    for (const [t0, t1] of [[16, 46], [67, 113], [134, 164]]) { const w = []; for (let t = t0; t <= t1 + 0.1; t += (t1 - t0) / 6) { const q = t * Math.PI / 180; w.push(s.P(Math.cos(q) * 18.6, 3.6 + Math.sin(q) * 12)); } lowWall(g, w, 0.65, field, cap, 0.5); }
    const umbrella = (u, o, red2) => {
      const [x, z] = s.P(u, o), yy = height(x, z) + 0.2, w2 = C('#9b8467'); tableSet(g, x, z);
      g.add(new THREE.CylinderGeometry(0.04, 0.04, 2.5, 5), at(x, yy + 1.25, z), white); g.add(new THREE.ConeGeometry(1.6, 0.6, 8), at(x, yy + 2.6, z), red2 ? red : C('#ece6d6')); solid(rect(x, z, 0, 1.4, 1.4), yy, yy + 0.9);
    };
    for (const [u, o, k] of [[-11, 5.5, 0], [-7.5, 7.8, 1], [-11, 10, 0], [-6.6, 11.6, 0], [7.5, 7.8, 0], [11, 5.5, 1], [6.6, 11.6, 0], [11, 10, 0]]) umbrella(u, o, k);
    for (const u of [-17.4, 17.4]) {   // flagpoles: national flag to the left, university red to the right
      const [x, z] = s.P(u, 3.2), yy = height(x, z); g.add(new THREE.CylinderGeometry(0.07, 0.12, 14, 6), at(x, yy + 7, z), C('#dcdcdc')); solid(rect(x, z, 0, 0.4, 0.4), yy, yy + 14);
      const fx = x + Math.cos(s.rot) * 1.35, fz = z - Math.sin(s.rot) * 1.35;
      if (u < 0) usFlag(fx, yy + 12.9, fz, s.rot); else two(g, [x, yy + 13.7, z], [fx + (fx - x), yy + 13.7, fz + (fz - z)], [fx + (fx - x), yy + 12.2, fz + (fz - z)], [x, yy + 12.2, z], red);
    }
    for (let u = -24; u >= -44; u -= 1.6) for (const k of [-1, 1]) { const [x, z] = s.P(u * k * 0.98, 1.6); bush(g, x, z, 0.7); }   // clipped hedge along both wings
    add('augustine', b.p, { r: 20 });
  }

  // ---------- St. Thomas More Church: white octagon, glazed lantern, low curved entrance ----------
  {
    const b = byId.get(ID.church), g = chunkOf(21, 118), y = b.b, wall = C('#e6e3da'), roof = C('#dcddd8'), trim = C('#bdbab0'), green = C('#b4c4ae'), block2 = C('#8c867c');
    const ox = 17.5, oz = 121, R = 14.6, oct = []; for (let k = 0; k < 8; k++) { const a = (k + 0.5) * Math.PI / 4 - 0.2; oct.push(ox + Math.cos(a) * R, oz + Math.sin(a) * R); }
    prism(g, b.p, b.lo - 3, y + 5, wall, 0, trim); g.walls(b.p, y + 5, y + 5.7, wall, 0);
    prism(g, oct, b.lo - 3, y + 10.4, wall, 0, trim);
    for (let k = 0; k < 16; k += 2) { const j = (k + 2) % 16, e = 1.035, P3 = (i) => [ox + (oct[i] - ox) * e, y + 10.3, oz + (oct[i + 1] - oz) * e]; two(g, P3(k), P3(j), [ox, y + 16, oz], [ox, y + 16, oz], k % 4 ? roof : C('#d2d4cf')); }
    for (let k = 0; k < 8; k += 2) {   // tall tapering windows
      const j = (k * 2 + 2) % 16, a = [oct[j], oct[j + 1]], e = [oct[k * 2], oct[k * 2 + 1]], s = seg(a, e); bx(s, 2.2, 8.8, 0.2, 0, 0.1, y + 1, white, glass); for (const u of [-1.15, 1.15]) bx(s, 0.35, 9, 0.3, u, 0.15, y + 1, wall); for (let h = 2; h < 9; h += 1.5) bx(s, 2.1, 0.08, 0.1, 0, 0.22, y + h, dark);
    }
    g.add(new THREE.CylinderGeometry(1.6, 1.8, 1, 8), at(ox, y + 15.7, oz), trim); shop.add(new THREE.CylinderGeometry(1.25, 1.25, 3.4, 8), at(ox, y + 17.8, oz), white);
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; box(g, 0.2, 3.4, 0.2, ox + Math.cos(a) * 1.3, y + 16.1, oz + Math.sin(a) * 1.3, -a, C('#9c8a52')); }
    g.add(new THREE.SphereGeometry(1.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), at(ox, y + 19.5, oz), roof); box(g, 0.14, 2.4, 0.14, ox, y + 21, oz, 0.5, C('#9c8a52')); box(g, 1.1, 0.14, 0.14, ox, y + 22.4, oz, 0.5, C('#9c8a52'));
    g.add(new THREE.CylinderGeometry(5.4, 5.4, 1.5, 24), at(31.5, y + 6.2, 102), wall); g.add(new THREE.CylinderGeometry(1.7, 1.7, 0.7, 16), at(31.5, y + 7.2, 102), trim);   // round hall behind the entrance
    { const x = 14, z = 108, r2 = 1.9; for (const [ra, h, yy, c] of [[r2, 7, 3.5, wall], [r2 * 1.15, 0.4, 7.2, trim], [r2 * 0.85, 2.8, 8.7, dark], [r2 * 1.15, 0.4, 10.2, trim]]) g.add(new THREE.CylinderGeometry(ra, ra, h, 8), at(x, y + yy, z), c); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; box(g, 0.5, 2.8, 0.5, x + Math.cos(a) * r2 * 0.95, y + 7.3, z + Math.sin(a) * r2 * 0.95, -a, wall); } g.add(new THREE.ConeGeometry(r2 * 1.15, 1.5, 8), at(x, y + 11.1, z), roof); }   // small bell tower
    // entrance: stone blocks with green panels either side, curved canopy on two round columns
    const s = seg([43.2, 95.6], [30.2, 88.4]), gy = s.gy;
    pave('slab', ringOf(s, -11, 11, -1, 9), 0.17);
    bx(s, 9.5, 4.2, 0.2, 0, 0.35, gy, white, glass); for (let u = -4.5; u <= 4.6; u += 1.5) bx(s, 0.12, 4.2, 0.2, u, 0.5, gy, C('#8d8455')); bx(s, 9.5, 0.14, 0.2, 0, 0.5, gy + 2.7, C('#8d8455'));
    for (const sd of [-1, 1]) {
      for (const [u, w] of [[5.6, 1.1], [10.2, 1.1]]) { prism(g, rect(...s.P(sd * u, 1.4), s.rot, w, 1.1), gy - 1, gy + 4.6, block2, 0); solid(rect(...s.P(sd * u, 1.4), s.rot, w, 1.1), gy, gy + 4.6); }
      bx(s, 5.8, 0.9, 1.1, sd * 7.9, 1.4, gy + 3.9, block2); bx(s, 5.8, 1.9, 4, sd * 7.9, 0, gy + 4.7, green); bx(s, 4, 3.9, 0.3, sd * 7.9, -0.9, gy, C('#b79f82')); bx(s, 1.5, 2.3, 0.12, sd * 7.9, -0.7, gy + 0.7, white, glass);
      const [x, z] = s.P(sd * 2.4, 1.9); g.add(new THREE.CylinderGeometry(0.42, 0.42, 4.2, 14), at(x, gy + 2.1, z), C('#cfcdc4')); solid(rect(x, z, 0, 0.8, 0.8), gy, gy + 4.2);
    }
    for (let k = -5; k <= 5; k++) { const u = k * 0.98, o = 2.6 - k * k * 0.03; bx(s, 1.02, 1.15, o + 1, u, (o - 1) / 2, gy + 4.2, C('#dfe2d6')); }
    label(s, 'ST. THOMAS MORE CHURCH', 7.4, 0.62, 0, 2.64, gy + 4.78, '#4a4a46', null, '600 100px "Gill Sans", Optima, Arial, sans-serif');
    add('church', b.p, { r: 22 });
  }

  // ---------- The Little Theatre: one tall storey of buff brick, white canopy, screen over the doors ----------
  {
    const b = byId.get(THEATRE), s = seg([-36.8, -238.6], [-29.3, -241.9]), g = s.g, y = s.gy;
    prism(g, b.p, b.b - 3, y + 6, buff, 12, roofC); bx(s, s.L, 0.2, 0.3, 0, 0, y + 5.95, white);
    bx(s, 4.4, 3.1, 0.1, 0, 0.05, y, white, glass); for (let k = 0; k <= 4; k++) bx(s, 0.16, 3.1, 0.2, (k / 4 - 0.5) * 4.3, 0.12, y, C('#d6d2c8')); for (const h of [0.02, 2.2, 3.0]) bx(s, 4.4, 0.16, 0.2, 0, 0.12, y + h, C('#d6d2c8'));
    bx(s, 8.0, 0.4, 2.2, 0, 1.1, y + 3.25, white); label(s, 'The Little Theatre', 3.6, 0.36, -0.6, 2.23, y + 3.45, '#26282b', null, '600 110px "Trebuchet MS", Arial, sans-serif');
    bx(s, 3.7, 1.95, 0.35, -0.3, 1.3, y + 3.85, dark);
    for (const u of [-3.2, 3.2]) { bx(s, 1.35, 1.5, 0.14, u, 0.08, y + 0.9, C('#2c56a8')); bx(s, 1.1, 1.25, 0.16, u, 0.09, y + 1.02, C('#e4e6e6')); }
    for (const u of [-5.5, -6.8, 5.4, 6.6, -4.6]) { const [x, z] = s.P(u, 2 + Math.abs(u) % 1.7); bush(g, x, z, 0.75, Math.round(u) % 2 ? shrub : C('#8a5a3a')); }
    pave('slab', ringOf(s, -3.6, 3.6, 0.2, 5), 0.19);
  }

  // ---------- Montgoris Dining Hall: glass end wall under a curved metal roof, glazed entrance ----------
  {
    const b = byId.get(DINING), g = chunkOf(-160, 137), brickO = C('#bf976c'), metal = C('#b4bcc2'), teal = C('#5f7f7d');
    const e = seg([-145.5, 173.9], [-135.1, 158]), y = e.gy, top = 1.2;
    bx(e, e.L, top - y - 0.8, 0.4, 0, 0.25, y + 0.5, white, glass); bx(e, e.L, 0.9, 0.5, 0, 0.25, y - 0.4, brickO);
    for (let k = 0; k <= 12; k++) bx(e, 0.12, top - y - 0.8, 0.16, (k / 12 - 0.5) * e.L, 0.5, y + 0.5, teal); for (let h = 1.8; h < top - y; h += 1.35) bx(e, e.L, 0.1, 0.16, 0, 0.5, y + h, teal);
    for (let k = 0; k < 6; k++) { const o = 2.2 - k * 2.1, yy = top - 0.35 + Math.sin((k + 0.4) / 6 * Math.PI * 0.55) * 1.5; bx(e, e.L + 1.6, 0.25, 2.2, 0, o - 1, yy, metal); if (k) bx(e, e.L, 0.5, 2.1, 0, o - 1, yy - 0.5, brickO); }   // curved roof in strips
    const d = seg([-138.8, 151.1], [-134, 146.1]), dy = d.gy;
    bx(d, 5.4, 3.0, 0.14, 0, 0.06, dy, white, glass); for (let k = 0; k <= 4; k++) bx(d, 0.12, 3.0, 0.2, (k / 4 - 0.5) * 5.3, 0.14, dy, C('#cfd2cf'));
    bx(d, 6.2, 0.65, 0.5, 0, 0.2, dy + 3.1, conc); label(d, 'MONTGORIS DINING HALL', 5.6, 0.42, 0, 0.47, dy + 3.42, '#3a3a3c', null, 'bold 90px Georgia, serif');
    window3(d, 0, 5.4, dy + 4.0, 4.2, 0.08, 4, teal); bx(d, 6.2, 2.6, 0.2, 0, 0.05, dy + 8.4, white);
    const ne = seg([-134, 146.1], [-162.1, 118.9]); for (let u = -15; u <= 15; u += 6) window3(ne, u, 4.2, ne.gy + 1, 5.2, 0.08, 4, teal);
    bench(...d.P(5.6, 2.4), d.rot); bench(...d.P(5.6, 4.6), d.rot);
    pave('slab', ringOf(d, -5.4, 5.4, 0.1, 8), 0.17);
  }

  // ---------- the quad between Newman and St. John Hall: stone wall, pergola, patio, lawn chairs ----------
  {
    // Q(d, r): d metres ahead and r metres right of where the user's photo was taken, by the lane behind Lourdes Hall.
    // That spot comes from the sizes and angles of the two halls in the photo; the rest is read off it the same way.
    const g = chunkOf(35, -84), st = C('#928a7a'), Q = (d, r) => [27.5 + d * 0.995 - r * 0.09, -86 + d * 0.09 + r * 0.995], turn = Math.atan2(0.995, 0.09);
    pave('brick', [[3.5, -0.8], [4.9, -0.6], [5.2, 1.3], [6.2, 2.4], [9.4, 2.4], [9.4, 9.5], [0.2, 9.5], [0.2, 5.2], [2.2, 1.3]].flatMap((q) => Q(...q)), 0.18);
    lowWall(g, [[9.6, -5.2], [7.8, -4.5], [6.4, -3.3], [5.3, -1.9], [4.9, -0.4], [5.2, 1.1], [6.1, 2.3]].map((q) => Q(...q)), 0.75, st, C('#b3a587'), 0.55);
    const posts = [[6.3, 2.8], [8.9, 2.8], [6.3, 8.2], [8.9, 8.2]].map((q) => Q(...q)), py = height(...Q(7.6, 5.5)) + 2.75;
    for (const [px, pz] of posts) { const y = height(px, pz); prism(g, rect(px, pz, turn, 0.75, 0.75), y - 1, py, st, 15, cap); solid(rect(px, pz, turn, 0.8, 0.8), y, y + 3); }
    for (const d of [6.3, 8.9]) { const [x, z] = Q(d, 5.5); box(g, 7, 0.24, 0.16, x, py, z, turn, white); }
    for (let r = 2.4; r < 8.8; r += 0.65) { const [x, z] = Q(7.6, r); box(g, 0.12, 0.18, 4.4, x, py + 0.24, z, turn, white); }
    solarTable(g, ...Q(4.3, 4));
    for (const [d, r, q] of [[7.2, 1.2, 0.85], [8.1, 1.5, 0.95], [9.2, 1.3, 0.85]]) bush(g, ...Q(d, r), q);
    for (const [d, r, a] of [[14.7, -2.4, 2.2], [26, -8.5, 1.2], [29, -3.8, 4.1], [31, 1.4, 4.4], [23.5, 7.3, 3.6]]) {   // Adirondack chairs
      const [x, z] = Q(d, r), y = height(x, z) + 0.05, c = C('#a9b0b4'), m = (geo) => g.add(geo, at(x, y, z, a), c);
      m(new THREE.BoxGeometry(0.6, 0.05, 0.6).rotateX(0.2).translate(0, 0.36, 0)); m(new THREE.BoxGeometry(0.6, 0.95, 0.05).rotateX(-0.42).translate(0, 0.76, -0.45)); for (const d of [-0.36, 0.36]) { m(new THREE.BoxGeometry(0.12, 0.04, 0.8).translate(d, 0.58, -0.05)); m(new THREE.BoxGeometry(0.05, 0.58, 0.08).translate(d, 0.29, 0.3)); m(new THREE.BoxGeometry(0.05, 0.5, 0.08).translate(d, 0.25, -0.35)); }
    }
    for (const [d, r] of [[18, -8.2], [19.4, -7.4], [21, -8.6], [37, 0.2], [36, 4], [36, 7], [37, 8]]) bush(g, ...Q(d, r), 0.65, C('#b89a5e'));   // ornamental grass
    world.allTrees.push(...Q(26, -0.6), 1.15, 0);   // the birch in the middle of the lawn
  }

  // ---------- meshes shared by everything above ----------
  for (const [k, q] of Object.entries(paving)) {
    world.paved.add(q.p);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(q.p, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2)); geo.computeVertexNormals();
    const mat = k === 'asphalt' ? new THREE.MeshLambertMaterial({ color: PAVE.asphalt.col }) : new THREE.MeshLambertMaterial({ map: paverTexture(k) });
    const m = new THREE.Mesh(geo, patchMat(mat)); m.receiveShadow = true; scene.add(m);
  }
  nightLit(glass.mesh(new THREE.MeshLambertMaterial({ color: '#33404a', emissive: '#ffc77a', emissiveIntensity: 0 })), 0.7);
  nightLit(shop.mesh(new THREE.MeshLambertMaterial({ color: '#9fb6b4', emissive: '#ffdca0', emissiveIntensity: 0 })), 0.9);
  const n = lanterns.length, post = new GB(), lamp = new GB(), I = new THREE.Matrix4(), cI = C('#1a1b1e');
  for (const [r0, r1, h, y] of [[0.22, 0.26, 0.5, 0.25], [0.12, 0.17, 0.35, 0.67], [0.055, 0.085, 2.6, 2.1], [0.11, 0.07, 0.14, 3.42], [0.05, 0.33, 0.2, 4.15]]) post.add(new THREE.CylinderGeometry(r0, r1, h, 6), I.makeTranslation(0, y, 0), cI);
  post.add(new THREE.SphereGeometry(0.05, 5, 4), I.makeTranslation(0, 4.3, 0), cI); lamp.add(new THREE.CylinderGeometry(0.24, 0.13, 0.56, 6), I.makeTranslation(0, 3.77, 0), cI);
  const mk = (gb, mat) => { const m0 = gb.mesh(mat), m = new THREE.InstancedMesh(m0.geometry, mat, n); lanterns.forEach(([x, z, y], i) => m.setMatrixAt(i, I.makeTranslation(x, y ?? height(x, z) + 0.12, z))); m.castShadow = true; return m; };
  scene.add(mk(post, new THREE.MeshLambertMaterial({ color: '#1a1b1e' })));
  nightLit(mk(lamp, new THREE.MeshLambertMaterial({ color: '#d9dcd6', emissive: '#ffcf7a', emissiveIntensity: 0 })), 1.6);
  for (const [x, z, y] of lanterns) solid(rect(x, z, 0, 0.45, 0.45), y ?? height(x, z), height(x, z) + 4);
  // trees the canopy map put on the new paving, walls and gates
  const keep = [], hard = [quadOf(0, 112, -12, 12.5)];
  for (let i = 0; i < world.allTrees.length; i += 4) { const [x, z] = [world.allTrees[i], world.allTrees[i + 1]]; if (!hard.some((r) => pointInRing(x, z, r))) keep.push(...world.allTrees.slice(i, i + 4)); }
  world.allTrees.length = 0; for (const v of keep) world.allTrees.push(v);
}
