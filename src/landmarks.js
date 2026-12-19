// Hand-built landmarks, modelled from reference photos (Wikimedia Commons, university pages). Low-poly, one shared
// building material; each landmark lives in the chunk GB of its centre.
import * as THREE from 'three';
import { pointInRing as pointIn } from './world.js';
import { buildPhotoSpots } from './photospots.js';

export const ID = { marillac: 248317419, church: 248317420, augustine: 248317412, stjohn: 248317414, dangelo: 248317427, sullivan: 248317422, yeh: 248317423 };
export const LANDMARK_IDS = new Set(Object.values(ID));
export const GATE = { x: 322, z: 34 };   // main gate, University Road just inside Utopia Parkway

export const INFO = {
  marillac: ['St. Louise de Marillac Hall', 'Named for St. Louise de Marillac, who founded the Daughters of Charity with St. Vincent de Paul in 1633. Marillac is everyday campus life: the food court, the bookstore, Global Studies and the counseling center are all inside, and its glass terrace looks out over the walk to the Great Lawn.'],
  church: ['St. Thomas More Church', 'The spiritual centre of the Queens campus, named for the English scholar and saint Thomas More and dedicated in 2004. St. John\'s was founded in 1870 by the Vincentian Fathers, and Mass is still celebrated here every day under the lantern on its roof.'],
  augustine: ['St. Augustine Hall', 'The main library, and home of the Lesley H. and William L. Collins College of Professional Studies and the Center for Student Success. The university seal and cross crown its stone tower, facing south across the Great Lawn.'],
  stjohn: ['St. John Hall', 'One of the first buildings on the Queens campus, built when St. John\'s moved here from Brooklyn in the 1950s onto the old Hillcrest Golf Club grounds. Its tall stone piers and central tower house St. John\'s College of Liberal Arts and Sciences.'],
  dangelo: ['D\'Angelo Center', 'The student centre, opened in 2006, with a Gothic-style bell tower that looks over DaSilva Memorial Field. Classrooms, study lounges, Starbucks and Taco Bell make it the busiest building between classes.'],
  sullivan: ['Sullivan Hall', 'Home of The School of Education, which has prepared generations of New York City teachers. It stands on the west side of campus beside DaSilva Memorial Field.'],
  yeh: ['Sun Yat Sen Memorial Hall', 'Built in the 1970s in the style of a Chinese palace hall, with orange glazed-tile roofs and a carved stone gateway, in honour of Dr. Sun Yat-sen. Inside is the Dr. M.T. Geoffrey Yeh Art Gallery, which hosts changing exhibitions open to the public.'],
  arena: ['Carnesecca Arena', 'Home of Red Storm basketball and volleyball. It opened in 1961 as Alumni Hall and was renamed in 2004 for Lou Carnesecca, the Hall of Fame coach who led St. John\'s to the 1985 Final Four. The ticket office is on the east side.'],
  bent: ['Bent Hall', 'Home of The Peter J. Tobin College of Business. The glass-fronted entrance faces University Road.'],
  lourdes: ['Lourdes Hall', 'Links Marillac and St. Augustine at the head of the fountain plaza. Climb the steps and turn along the covered upper gallery for a view over the plaza to the D\'Angelo bell tower.'],
  newman: ['Newman Hall', 'An L-shaped buff-brick hall between University Road and the quad it shares with St. John Hall.'],
  shield: ['We Are St. John\'s', 'The shield in the middle of Carnesecca Plaza, between the arena and Bent Hall. The motto reads Ecce Agnus: "Behold the Lamb".'],
  gate: ['Main Gate', 'The Utopia Parkway entrance, where most visitors arrive. St. John\'s was founded in 1870 in Brooklyn by the Vincentian Fathers and opened this Queens campus in the 1950s. Walk up University Road to reach the Great Lawn.'],
  fields: ['The Fields', 'St. John\'s athletes have competed as the Red Storm since 1994. The campus fields sit along Union Turnpike and Utopia Parkway.'],
  kaiser: ['Jack Kaiser Stadium', 'Home of Red Storm baseball, named for Jack Kaiser, the longtime St. John\'s baseball coach and athletic director.'],
  belson: ['Belson Stadium', 'Home of Red Storm soccer, on the north-east corner of campus by Utopia Parkway.'],
  dasilva: ['DaSilva Memorial Field', 'The turf field and running track below the D\'Angelo Center bell tower, used for lacrosse, track and big campus events.'],
  redstorm: ['Red Storm Field', 'Home of Red Storm softball, at the south-west corner of campus beside the Residence Village.'],
};

function centroid(r) { let x = 0, z = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; } return [x / (r.length / 2), z / (r.length / 2)]; }

// The edge facing (dx, dz) that lies on the axis through the centre in that direction (the middle of a facade,
// or a tower notch drawn in the footprint).
function faceEdge(r, dx, dz, outward) {
  const ring = outward(r), [cx, cz] = centroid(r), l = Math.hypot(dx, dz); dx /= l; dz /= l;
  let best = null, score = -1e9;
  for (let i = 0; i < ring.length; i += 2) {
    const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % ring.length], bz = ring[(i + 3) % ring.length];
    const L = Math.hypot(bx - ax, bz - az); if (L < 3) continue;
    const nx = -(bz - az) / L, nz = (bx - ax) / L, d = nx * dx + nz * dz;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, off = Math.abs((mx - cx) * dz - (mz - cz) * dx);
    const s = d * 3 - off / 15 + Math.min(L, 12) / 40;
    if (s > score) { score = s; best = { mx, mz, nx, nz, L, rot: Math.atan2(nx, nz) }; }
  }
  return best;
}
const LAWN = [40, 18];   // middle of the Great Lawn; main facades face it
const toLawn = (r) => { const [x, z] = centroid(r); return [LAWN[0] - x, LAWN[1] - z]; };

function rect(cx, cz, rot, w, d) {   // ring of a w (local x) by d (local z) rectangle rotated by rot about y
  const c = Math.cos(rot), s = Math.sin(rot), o = [];
  for (const [u, v] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) o.push(cx + u * c + v * s, cz - u * s + v * c);
  return o;
}

function textMesh(text, w, h, bg, fg, font = 'bold 60px Georgia, serif') {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = Math.round(1024 * h / w);
  const ctx = cv.getContext('2d'); if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, cv.width, cv.height); }
  ctx.fillStyle = fg; ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width;
  if (tw > cv.width * 0.96) ctx.font = font.replace(/(\d+)px/, (m, n) => `${Math.floor(n * cv.width * 0.96 / tw)}px`);
  ctx.fillText(text, cv.width / 2, cv.height / 2 + 4);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex, transparent: !bg, alphaTest: bg ? 0 : 0.3 }));
  m.receiveShadow = true; return m;
}

export function buildLandmarks({ world, height, chunkOf, GB, C, scene, U }) {
  const byId = new Map(world.buildings.map((b) => [b.id, b]));
  // The bake seats buildings at their lowest ground point. The hand-built landmarks are designed around the
  // ground at their doors, so they use the median ground of their outline (b.b) and extend walls down to the
  // lowest point (b.lo); b.h is trimmed so the measured roof elevation stays the same.
  for (const id of LANDMARK_IDS) {
    const b = byId.get(id); if (!b || b.lo != null) continue;
    const hs = []; for (let i = 0; i < b.p.length; i += 2) hs.push(height(b.p[i], b.p[i + 1]));
    hs.sort((p, q) => p - q);
    const med = Math.max(b.b, hs[hs.length >> 1]);
    b.lo = b.b; b.h -= med - b.b; b.b = med;
  }
  const solids = [], landmarks = [];
  const M = new THREE.Matrix4();
  const at = (x, y, z, rot = 0) => M.makeRotationY(rot).setPosition(x, y, z);
  // re-use the world's outward helper by asking GB.walls' logic: compute signed area here
  const out = (r) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; if (a <= 0) return r; const o = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); return o; };
  const face = (r, dx, dz) => faceEdge(r, dx, dz, out);
  const box = (g, w, h, d, x, y, z, rot, col) => g.add(new THREE.BoxGeometry(w, h, d), at(x, y + h / 2, z, rot), col);
  const block = (g, ring, y0, y1, col, kind, roof = col) => { g.walls(ring, y0, y1, col, kind); g.flat(ring, y1, roof); };
  const sign2 = (text, w, h, x, y, z, rot, bg, fg, font) => { const m = textMesh(text, w, h, bg, fg, font); m.position.set(x, y, z); m.rotation.y = rot; scene.add(m); };
  const sign = (text, w, h, x, y, z, rot, bg, fg, font) => { const m = textMesh(text, w, h, bg, fg, font); m.position.set(x, y, z); m.rotation.y = rot; scene.add(m); };
  const add = (key, ring, extra = {}) => { const [x, z] = centroid(ring); landmarks.push({ key, name: INFO[key][0], info: INFO[key][1], x, z, ring, sight: extra.sight || key, r: extra.r ?? 16 }); };
  const flatRoof = C('#c3c0b8');
  const nightLit = (mesh, k = 1.4) => { mesh.onBeforeRender = () => { mesh.material.emissiveIntensity = U.uNight.value * k; }; scene.add(mesh); return mesh; };
  const usFlag = (x, y, z, rot) => {
    const cv = document.createElement('canvas'); cv.width = 190; cv.height = 100; const c = cv.getContext('2d');
    for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#ffffff' : '#b22234'; c.fillRect(0, i * 100 / 13, 190, 100 / 13 + 1); }
    c.fillStyle = '#3c3b6e'; c.fillRect(0, 0, 76, 54); c.fillStyle = '#fff';
    for (let r = 0; r < 9; r++) for (let k = 0; k < (r % 2 ? 5 : 6); k++) c.fillRect(6 + k * 12.5 + (r % 2 ? 6 : 0), 4 + r * 5.6, 2, 2);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(2.6, 1.4, 8, 1); const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin((pos.getX(i) + 1.3) * 2.2) * 0.12 * (pos.getX(i) + 1.3) / 2.6);
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.y = rot; m.castShadow = true; scene.add(m);
  };
  world.solidsLm = solids; world.lampSpots = world.lampSpots || [];
  const up = (g, a, b, c, col) => { const n = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]); n < 0 ? g.tri(a, b, c, col) : g.tri(a, c, b, col); world.paved.add([...a, ...b, ...c]); };
  const V = (x, z, lift = 0.16) => [x, height(x, z) + lift, z];
  const pave = (g, cx, cz, w, d, col) => {   // axis-aligned paver patch that follows the ground
    const nx = Math.ceil(w / 2), nz = Math.ceil(d / 2);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x0 = cx - w / 2 + i * w / nx, x1 = x0 + w / nx, z0 = cz - d / 2 + j * d / nz, z1 = z0 + d / nz;
      up(g, V(x0, z0), V(x1, z0), V(x1, z1), col); up(g, V(x0, z0), V(x1, z1), V(x0, z1), col);
    }
  };
  const paveDisc = (g, cx, cz, R, col) => {
    const n = 32, rings = 4;
    for (let k = 0; k < n; k++) for (let r = 0; r < rings; r++) {
      const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2, r0 = R * r / rings, r1 = R * (r + 1) / rings;
      const P = (rr, a) => V(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
      if (!r) { up(g, V(cx, cz), P(r1, a0), P(r1, a1), col); continue; }
      up(g, P(r0, a0), P(r1, a0), P(r1, a1), col); up(g, P(r0, a0), P(r1, a1), P(r0, a1), col);
    }
  };

  // ---- St. Louise de Marillac Hall: buff brick slab, glass terrace pavilion on the south side ----
  {
    // massing from the NYC 3D Model: two tall slabs and a low glazed block toward University Road (details: photospots.js)
    const b = byId.get(ID.marillac), g = chunkOf(...centroid(b.p)), buff = C('#cbb389');
    g.roofFaces(b.rf.filter((f) => f[2] > 0), b.lo - 3, buff, 10, flatRoof, flatRoof);
    g.roofFaces(b.rf.filter((f) => f[2] <= 0), b.lo - 3, buff, 12, flatRoof, flatRoof);
    const f = face(b.p, ...toLawn(b.p)), y = height(f.mx + f.nx * 5, f.mz + f.nz * 5);
    sign('ST. LOUISE DE MARILLAC HALL', 16, 1.0, f.mx + f.nx * 0.2, y + 4.3, f.mz + f.nz * 0.2, f.rot, '#cbb389', '#4a4134');
    add('marillac', b.p);
  }

  // ---- St. Thomas More Church: low tan octagon, pitched roof up to a drum, dome and glass lantern ----
  {
    const b = byId.get(ID.church), r = b.p, [cx, cz] = centroid(r), g = chunkOf(cx, cz), y = b.b;
    let R = 0; for (let i = 0; i < r.length; i += 2) R += Math.hypot(r[i] - cx, r[i + 1] - cz); R /= r.length / 2;
    const wall = C('#c9b799'), roof = C('#b7aa93'), light = C('#e4ddcf');
    g.walls(r, b.lo - 3, y + 8.5, wall, 5);
    g.hip(r, y + 8.5, y + 13.5, roof, 0.36);
    const dr = R * 0.33;
    g.add(new THREE.CylinderGeometry(dr, dr, 3, 8), at(cx, y + 15, cz), light);
    g.add(new THREE.ConeGeometry(dr * 1.05, 3.6, 8), at(cx, y + 18.3, cz), C('#d9d1c1'));
    g.add(new THREE.CylinderGeometry(1.5, 1.5, 3, 8), at(cx, y + 21.2, cz), C('#55666f'));
    g.add(new THREE.ConeGeometry(1.9, 1.2, 8), at(cx, y + 23.3, cz), light);
    box(g, 0.3, 3, 0.3, cx, y + 23.8, cz, 0, C('#3b3b3b')); box(g, 1.5, 0.3, 0.3, cx, y + 25.6, cz, 0, C('#3b3b3b'));
    // entrance portico facing the Great Lawn (north)
    const f = face(r, ...toLawn(r)), px = f.mx + f.nx * 3, pz = f.mz + f.nz * 3;
    box(g, 14, 2.4, 6, px, y + 7, pz, f.rot, light);
    for (const s of [-3.6, 3.6]) {
      const c = Math.cos(f.rot), sn = Math.sin(f.rot);
      g.add(new THREE.CylinderGeometry(0.65, 0.7, 7, 10), at(px + s * c + f.nx * 2, y + 3.5, pz - s * sn + f.nz * 2), light);
    }
    box(g, 4.5, 3.6, 0.3, f.mx + f.nx * 0.2, y, f.mz + f.nz * 0.2, f.rot, C('#5a4c3c'));
    sign('ST. THOMAS MORE CHURCH', 12, 1.1, px + f.nx * 3.02, y + 8.2, pz + f.nz * 3.02, f.rot, '#e4ddcf', '#4a4134');
    add('church', r, { r: 22 });
  }

  // ---- St. Augustine Hall: pale buff slab, stone tower with three tall arches, seal and cross ----
  {
    const b = byId.get(ID.augustine), g = chunkOf(...centroid(b.p)), y = b.b, H = b.h;
    block(g, b.p, b.lo - 3, y + H, C('#cdb78f'), 11, flatRoof);   // paired sash windows, from the user's photo of the lane side
    const f = face(b.p, ...toLawn(b.p)), stone = C('#a9a398');
    const tx = f.mx + f.nx * 2, tz = f.mz + f.nz * 2, T = H + 9;
    block(g, rect(tx, tz, f.rot, 15, 5), b.lo - 3, y + T, stone, 0);
    const c = Math.cos(f.rot), s = Math.sin(f.rot);
    for (const k of [-1, 0, 1]) {
      const ax = tx + k * 3.9 * c + f.nx * 2.5, az = tz - k * 3.9 * s + f.nz * 2.5;
      box(g, 3.0, 10, 0.4, ax, y + 7, az, f.rot, C('#d9d2c2'));
      g.add(new THREE.CylinderGeometry(1.5, 1.5, 0.4, 12, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), at(ax, y + 17, az, f.rot), C('#d9d2c2'));
      for (const wy of [8.2, 11.4, 14.6]) box(g, 1.0, 1.9, 0.45, ax, y + wy, az, f.rot, C('#4c5257'));   // windows in each limestone bay
      box(g, 2.2, 3.2, 0.5, ax, y, az, f.rot, C('#3a3a38'));
    }
    for (const k of [-1.5, -0.5, 0.5, 1.5]) box(g, 0.9, T - 8, 0.5, tx + k * 3.9 * c + f.nx * 2.45, y, tz - k * 3.9 * s + f.nz * 2.45, f.rot, C('#ddd6c6'));   // pale pilasters
    box(g, 6, 0.9, 0.5, tx + f.nx * 2.7, y + 3.2, tz + f.nz * 2.7, f.rot, C('#e2dccd'));   // door lintel
    // forecourt: low stone walls, patio umbrellas and tables to the right, flagpole with the US flag to the left
    const P = (u, n) => [tx + u * c + f.nx * n, tz - u * s + f.nz * n];
    for (const u of [-9, 9]) { const [x, z] = P(u, 9); box(g, 10, 0.75, 0.55, x, height(x, z), z, f.rot, stone); box(g, 10.2, 0.1, 0.7, x, height(x, z) + 0.75, z, f.rot, C('#ddd6c6')); }
    for (let k = 0; k < 6; k++) {
      const [x, z] = P(15 + (k % 3) * 5.5, 6 + Math.floor(k / 3) * 5), gy = height(x, z);
      g.add(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 5), at(x, gy + 1.2, z), C('#d9d4ca'));
      g.add(new THREE.ConeGeometry(1.6, 0.55, 8), at(x, gy + 2.5, z), C('#eee6d3'));
      g.add(new THREE.CylinderGeometry(0.6, 0.6, 0.05, 12), at(x, gy + 0.75, z), C('#8a6f52'));
      for (const a of [0, 2.1, 4.2]) box(g, 0.45, 0.45, 0.45, x + Math.cos(a) * 1.0, gy, z + Math.sin(a) * 1.0, a, C('#8a6f52'));
    }
    { const [x, z] = P(-10.5, 4), gy = height(x, z); g.add(new THREE.CylinderGeometry(0.07, 0.11, 13, 6), at(x, gy + 6.5, z), C('#dcdcdc')); usFlag(x + Math.cos(f.rot) * 1.35, gy + 11.9, z - Math.sin(f.rot) * 1.35, f.rot); }
    g.add(new THREE.CylinderGeometry(2.7, 2.7, 0.3, 24).rotateX(Math.PI / 2), at(tx + f.nx * 2.6, y + T - 4.5, tz + f.nz * 2.6, f.rot), C('#ece6d8'));
    g.add(new THREE.CylinderGeometry(1.9, 1.9, 0.35, 24).rotateX(Math.PI / 2), at(tx + f.nx * 2.65, y + T - 4.5, tz + f.nz * 2.65, f.rot), C('#b8a27a'));
    box(g, 0.4, 5, 0.4, tx, y + T, tz, f.rot, C('#ece6d8')); box(g, 2.6, 0.4, 0.4, tx, y + T + 3.3, tz, f.rot, C('#ece6d8'));
    solids.push({ p: rect(tx, tz, f.rot, 15, 5), base: b.lo - 3, top: y + T });
    add('augustine', b.p, { r: 20 });
  }

  // ---- St. John Hall: grey fieldstone, windows stacked between stone piers (user's photo of the quad side), stepped tower ----
  {
    const b = byId.get(ID.stjohn), g = chunkOf(...centroid(b.p)), y = b.b, T = 20.2;   // T: measured roof of the central tower
    const wall = C('#8f8f8b');
    g.roofFaces(b.rf, b.lo - 3, wall, 13, flatRoof, flatRoof);
    block(g, rect(80.2, -57.4, Math.atan2(-0.864, -0.504), 13.5, 2), 11.5, 13.3, wall, 15, flatRoof);   // raised end pavilion, seen in the user's photo
    const f = face(b.p, ...toLawn(b.p)), tx = f.mx + f.nx * 1, tz = f.mz + f.nz * 1;
    block(g, rect(tx, tz, f.rot, 20, 8), b.lo - 3, T, wall, 13, flatRoof);
    block(g, rect(tx, tz, f.rot, 14, 6), T, T + 2.3, wall, 15);
    block(g, rect(tx, tz, f.rot, 8, 4), T + 2.3, T + 4.3, wall, 15);
    box(g, 5, 4, 0.5, tx + f.nx * 4, y, tz + f.nz * 4, f.rot, C('#3a3a38'));
    const fx = tx + f.nx * 12, fz = tz + f.nz * 12, fy = height(fx, fz);
    g.add(new THREE.CylinderGeometry(0.08, 0.12, 14, 6), at(fx, fy + 7, fz), C('#dddddd'));
    const flag = textMesh('', 2.4, 1.5, '#c8102e', '#fff'); flag.position.set(fx + 1.25, fy + 12.9, fz); flag.material.side = THREE.DoubleSide; scene.add(flag);
    solids.push({ p: rect(tx, tz, f.rot, 20, 8), base: b.lo - 3, top: T + 4 });
    add('stjohn', b.p, { r: 20 });
  }

  // ---- D'Angelo Center (user's photo of the lawn side): mixed-ashlar stone with limestone trim; three two-storey
  // arched windows, an angled corner arch, a recessed entrance with a tall arched window over glass doors and steps,
  // and a square bell tower at the north corner: limestone belfry with a gold bell, side walls rising as two pylons.
  // Massing and roof levels come from the NYC 3D Model (b.rf); the details are hung on the east (lawn) side.
  {
    const b = byId.get(ID.dangelo), r = b.p, g = chunkOf(...centroid(r)), y = b.b, base = b.lo - 3;
    const stone = C('#d8c7a3'), brick = C('#c7a37b'), lime = C('#e4dccb'), frameC = C('#e9ebe8'), roofC = C('#7c7a76'), dark = C('#2e2a26');
    if (b.rf) g.roofFaces(b.rf, base, stone, 3, roofC, roofC); else block(g, r, base, y + 17, stone, 3, roofC);
    const roofAt = (x, z) => { let t = y + 17; for (const f of b.rf || []) { const q = []; for (let i = 0; i < f.length; i += 3) q.push(f[i], f[i + 1]); if (pointIn(x, z, q)) t = f[2]; } return t; };
    const V = (x, z) => { let best = null, bd = 1e9; for (let i = 0; i < r.length; i += 2) { const d = Math.hypot(r[i] - x, r[i + 1] - z); if (d < bd) { bd = d; best = [r[i], r[i + 1]]; } } return best; };
    const S = (A, B) => {   // a straight run of the east facade, A to B left to right as seen from outside
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, nx = -uz, nz = ux, mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2;
      let o0 = 0;   // the NYC model's walls can stand a little proud of the OSM outline: hang details on the outermost
      for (const f of b.rf || []) for (let i = 0; i < f.length; i += 3) {
        const u = (f[i] - mx) * ux + (f[i + 1] - mz) * uz, o = (f[i] - mx) * nx + (f[i + 1] - mz) * nz;
        if (Math.abs(u) < L / 2 - 0.5 && o > o0 && o < 2.5) o0 = o;
      }
      const P = (u, o) => [mx + u * ux + (o + o0) * nx, mz + u * uz + (o + o0) * nz];
      return { L, rot: Math.atan2(nx, nz), P, gy: height(...P(0, 4)), top: roofAt(...P(0, -3)) };
    };
    const glassM = new THREE.MeshLambertMaterial({ color: '#3d4c55', emissive: '#ffc77a', emissiveIntensity: 0 }), glG = new GB();
    const half = (R, t) => new THREE.CylinderGeometry(R, R, t, 16, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2);
    const bx = (s, w, h, d, u, o, y0, col) => { const [x, z] = s.P(u, o); box(g, w, h, d, x, y0, z, s.rot, col); };
    const skin = (s, u, w) => bx(s, w, s.top - base, 0.2, u, 0.1, base, stone);   // hides the generic windows
    const archWin = (s, u, W, y0, ys) => {   // glass, white mullions, limestone surround and keystone
      const R = W / 2;
      let [x, z] = s.P(u, 0.5); glG.add(new THREE.BoxGeometry(W, ys - y0, 0.2), at(x, (y0 + ys) / 2, z, s.rot), lime); glG.add(half(R, 0.2), at(x, ys, z, s.rot), lime);
      [x, z] = s.P(u, 0.35); g.add(half(R + 0.7, 0.3), at(x, ys, z, s.rot), lime);
      for (const sd of [-1, 1]) bx(s, 0.7, ys - y0 + 0.3, 0.3, u + sd * (R + 0.35), 0.35, y0 - 0.3, lime);
      bx(s, 0.8, 1.1, 0.4, u, 0.45, ys + R - 0.1, lime);
      for (const t of [-0.5, 0, 0.5]) bx(s, 0.14, ys - y0 + Math.sqrt(R * R - (t * R) ** 2), 0.1, u + t * R, 0.65, y0, frameC);
      for (const yy of [y0 + (ys - y0) / 2, ys]) bx(s, W, 0.14, 0.1, u, 0.65, yy, frameC);
    };
    const rectWin = (s, u, W, y0, y1) => {
      bx(s, W + 0.8, y1 - y0 + 0.8, 0.3, u, 0.35, y0 - 0.4, lime);
      const [x, z] = s.P(u, 0.5); glG.add(new THREE.BoxGeometry(W, y1 - y0, 0.2), at(x, (y0 + y1) / 2, z, s.rot), lime);
      for (let k = 1; k < 3; k++) bx(s, 0.14, y1 - y0, 0.1, u - W / 2 + (k * W) / 3, 0.65, y0, frameC);
    };
    const cornice = (s) => { bx(s, s.L + 0.6, 1.5, 1.4, 0, 0.6, s.top - 1.6, lime); bx(s, s.L + 0.2, 0.5, 0.6, 0, 0.3, s.top - 2.6, lime); };
    const fence = (s, u0, u1) => {   // low stone wall, black railing and clipped shrubs along the front
      bx(s, u1 - u0, 0.55, 0.5, (u0 + u1) / 2, 2.8, s.gy - 0.2, stone); bx(s, u1 - u0, 0.06, 0.06, (u0 + u1) / 2, 2.8, s.gy + 1.3, dark);
      for (let u = u0; u <= u1; u += 2) { bx(s, 0.06, 1.0, 0.06, u, 2.8, s.gy + 0.35, dark); if (u + 1 < u1) { const [x, z] = s.P(u + 1, 1.5); g.add(new THREE.IcosahedronGeometry(0.65, 0).scale(1, 0.8, 1), at(x, height(x, z) + 0.45, z), C('#344d2c')); } }
    };
    // arched block: three two-storey arches, a limestone band, an upper row of windows, deep cornice
    const s1 = S(V(-114, -102.7), V(-97.5, -128.4)), H1 = s1.top - s1.gy, ys1 = s1.gy + Math.min(5.9, H1 * 0.3);
    skin(s1, 0, s1.L);
    for (const k of [-1, 0, 1]) { archWin(s1, k * s1.L * 0.315, 6.4, s1.gy + 0.3, ys1); rectWin(s1, k * s1.L * 0.315, 6.4, ys1 + 5.0, Math.min(ys1 + 8.6, s1.top - 2.8)); }
    bx(s1, s1.L, 0.6, 0.5, 0, 0.3, ys1 + 3.9, lime);
    cornice(s1); fence(s1, -s1.L / 2 + 1, s1.L / 2 - 1);
    // angled corner: one more arch
    const s2 = S(V(-97.5, -128.4), V(-105.6, -133.6));
    s2.top = s1.top; skin(s2, 0, s2.L); archWin(s2, 0, 5.4, s1.gy + 0.3, ys1); rectWin(s2, 0, 5.4, ys1 + 5.0, Math.min(ys1 + 8.6, s1.top - 2.8)); cornice(s2);
    // recessed entrance: glass doors up a short flight of steps, tall arched window above, two windows over that
    const s3 = S(V(-105.6, -133.6), V(-97.6, -144.0)), g3 = s3.gy;
    skin(s3, 0, s3.L);
    bx(s3, 5.6, 3.6, 0.3, 0, 0.35, g3 + 0.3, lime);
    { const [x, z] = s3.P(0, 0.5); glG.add(new THREE.BoxGeometry(4.8, 3.0, 0.2), at(x, g3 + 2.1, z, s3.rot), lime); }
    bx(s3, 0.12, 3.0, 0.1, 0, 0.65, g3 + 0.6, frameC); bx(s3, 0.12, 3.0, 0.1, -1.2, 0.65, g3 + 0.6, frameC); bx(s3, 0.12, 3.0, 0.1, 1.2, 0.65, g3 + 0.6, frameC);
    archWin(s3, 0, 7, g3 + 4.3, g3 + 6.8);
    for (const u of [-2.6, 2.6]) rectWin(s3, u, 3.6, g3 + 11.6, Math.min(g3 + 14.6, s3.top - 2.6));
    cornice(s3);
    bx(s3, 8.5, 0.6, 3.4, 0, 1.7, g3, lime); bx(s3, 8.5, 0.3, 1.2, 0, 4.0, g3, lime);
    for (const sd of [-1, 1]) bx(s3, 0.25, 1.0, 4.4, sd * 4.0, 2.2, g3 + 0.6, dark);   // handrails
    fence(s3, -s3.L / 2 + 0.5, -4.5); fence(s3, 4.5, s3.L / 2 - 0.5);
    for (const [A, B] of [[[-97.6, -144.0], [-96.1, -148.1]], [[-96.1, -148.1], [-106.7, -155.8]]]) { const sN = S(V(...A), V(...B)); skin(sN, 0, sN.L + 0.4); cornice(sN); }   // plain stone under the tower
    // south wing next to the arches: limestone pylons rising above the roof, a slim arched window, an arched passage
    const s4 = S(V(-144.9, -50.6), V(-112.2, -101.5)), e4 = s4.L / 2;
    skin(s4, e4 - 7, 14);
    for (const [u, up] of [[e4 - 1.5, 3.2], [e4 - 6.5, 4.4], [e4 - 11.5, 3.2]]) { bx(s4, 1.5, s4.top + up - base, 1.2, u, 0.6, base, lime); bx(s4, 1.9, 0.5, 1.5, u, 0.6, s4.top + up, lime); }
    { let [x, z] = s4.P(e4 - 4, 0.4); g.add(new THREE.BoxGeometry(1.6, 4.5, 0.3), at(x, s4.gy + 10.25, z, s4.rot), dark); g.add(half(0.8, 0.3), at(x, s4.gy + 12.5, z, s4.rot), dark);
      [x, z] = s4.P(e4 - 9, 0.4); g.add(new THREE.BoxGeometry(4, 3.8, 0.3), at(x, s4.gy + 1.9, z, s4.rot), dark); g.add(half(2, 0.3), at(x, s4.gy + 3.8, z, s4.rot), dark);
      [x, z] = s4.P(e4 - 9, 0.3); g.add(half(2.6, 0.3), at(x, s4.gy + 3.8, z, s4.rot), lime); }
    // bell tower on the NYC model's tallest face: stone shaft with limestone-framed brick panels, open belfry, pylons
    let tf = null; for (const f of b.rf || []) if (!tf || f[2] > tf[2]) tf = f;
    let tx = 0, tz = 0; if (tf) { for (let i = 0; i < tf.length; i += 3) { tx += tf[i]; tz += tf[i + 1]; } tx /= tf.length / 3; tz /= tf.length / 3; } else [tx, tz] = s3.P(s3.L / 2 + 3, -3);
    const ts = tf ? tf[2] : y + 28, rot = s1.rot, c = Math.cos(rot), sn = Math.sin(rot), T = 7, tg = height(tx + Math.sin(rot) * 6, tz + Math.cos(rot) * 6);
    const L2 = (u, v) => [tx + u * c + v * sn, tz - u * sn + v * c];   // tower-local: u across the front, v out of the front
    block(g, rect(tx, tz, rot, T, T), base, ts, stone, 0);
    for (let k = 0; k < 4; k++) {
      const rr = rot + k * Math.PI / 2, nx = Math.sin(rr), nz = Math.cos(rr), h0 = tg + 4, h1 = ts - 1.2;
      box(g, 4.6, h1 - h0 + 0.8, 0.2, tx + nx * 3.55, h0 - 0.4, tz + nz * 3.55, rr, lime);
      box(g, 3.8, h1 - h0, 0.3, tx + nx * 3.6, h0, tz + nz * 3.6, rr, brick);
      box(g, 1.5, 1.8, 0.4, tx + nx * 3.65, (h0 + h1) / 2, tz + nz * 3.65, rr, lime);
    }
    box(g, T + 0.4, 0.5, T + 0.4, tx, ts - 0.5, tz, rot, lime);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const [x, z] = L2(u * 2.8, v * 2.8); box(g, 1.4, 4.4, 1.4, x, ts, z, rot, lime); }
    block(g, rect(tx, tz, rot, T, T), ts + 4.4, ts + 5.3, lime, 0);
    for (const sd of [-1, 1]) {   // side walls carry on up as two pylons, open between them
      const [x, z] = L2(sd * 2.75, 0);
      box(g, 1.5, 2.6, T, x, ts + 5.3, z, rot, lime); box(g, 1.1, 5.4, T - 0.8, x, ts + 7.9, z, rot, lime); box(g, 1.4, 0.4, T - 0.5, x, ts + 13.3, z, rot, lime);
    }
    const bel = new THREE.MeshLambertMaterial({ color: '#c99a3a', emissive: '#ffb547', emissiveIntensity: 0 }), belG = new GB();
    belG.add(new THREE.CylinderGeometry(0.75, 1.25, 1.7, 12), at(tx, ts + 2.3, tz), lime);
    belG.add(new THREE.SphereGeometry(0.75, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), at(tx, ts + 3.15, tz), lime);
    nightLit(belG.mesh(bel), 1.6); nightLit(glG.mesh(glassM), 0.9);
    solids.push({ p: rect(tx, tz, rot, T, T), base, top: ts + 13.7 });
    add('dangelo', r, { r: 22 });
  }

  // ---- Sullivan Hall: buff brick block ----
  {
    const b = byId.get(ID.sullivan), g = chunkOf(...centroid(b.p));
    block(g, b.p, b.lo - 3, b.b + b.h, C('#c8aa82'), 1, flatRoof);
    const f = face(b.p, 1, 0);
    sign('SULLIVAN HALL', 9, 1.0, f.mx + f.nx * 0.06, b.b + 4.6, f.mz + f.nz * 0.06, f.rot, '#c8aa82', '#f4efe6');
    add('sullivan', b.p);
  }

  // ---- Sun Yat Sen Memorial Hall: Chinese palace hall, orange tile hip roofs, red columns, stone paifang gate ----
  {
    const b = byId.get(ID.yeh), r = b.p, [cx, cz] = centroid(r), g = chunkOf(cx, cz), y = b.b;
    const tile = C('#d27a30'), red = C('#a8302a'), white = C('#ebe6dc');
    g.walls(r, b.lo - 3, y + 5.5, C('#cbbfa5'), 0);
    const grow = (k) => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(cx + (r[i] - cx) * k, cz + (r[i + 1] - cz) * k); return o; };
    let R = 0; for (let i = 0; i < r.length; i += 2) R += Math.hypot(r[i] - cx, r[i + 1] - cz); R /= r.length / 2;
    g.hip(grow((R + 2) / R), y + 5.3, y + 8.8, tile, 0.55);
    g.walls(grow(0.5), y + 8.8, y + 10, red, 0);
    g.hip(grow(0.62), y + 10, y + 13, tile, 0.18);
    const f = face(r, -0.55, 0.84), c = Math.cos(f.rot), s = Math.sin(f.rot);
    for (let u = -f.L / 2 + 1.5; u <= f.L / 2 - 1.5; u += 3.4)
      g.add(new THREE.CylinderGeometry(0.3, 0.3, 5.4, 8), at(f.mx + u * c + f.nx * 1.3, y + 2.7, f.mz - u * s + f.nz * 1.3), red);
    box(g, 6, 3.6, 0.3, f.mx + f.nx * 0.2, y, f.mz + f.nz * 0.2, f.rot, C('#5a2a22'));
    // paifang gate in front
    const gx = f.mx + f.nx * 16, gz = f.mz + f.nz * 16, gy = height(gx, gz);
    for (const u of [-7, -2.6, 2.6, 7]) {
      box(g, 1.1, 8.2, 1.1, gx + u * c, gy, gz - u * s, f.rot, white);
      box(g, 1.8, 1.2, 1.8, gx + u * c, gy, gz - u * s, f.rot, white);
    }
    box(g, 15.4, 1.6, 0.8, gx, gy + 6.4, gz, f.rot, white);
    const roofAt = (u, w, yy) => g.hip(rect(gx + u * c, gz - u * s, f.rot, w, 2.6), gy + yy, gy + yy + 1.3, tile, 0.25);
    roofAt(0, 6.6, 9.4); roofAt(-4.8, 5.2, 8.2); roofAt(4.8, 5.2, 8.2);
    box(g, 5.6, 1.3, 0.9, gx, gy + 8.1, gz, f.rot, red);
    for (const u of [-4.2, 4.2]) box(g, 0.9, 1.0, 1.6, gx + u * c + f.nx * 2, gy, gz - u * s + f.nz * 2, f.rot, C('#d8d2c6'));
    solids.push(...[-7, -2.6, 2.6, 7].map((u) => ({ p: rect(gx + u * c, gz - u * s, f.rot, 1.1, 1.1), base: gy - 1, top: gy + 9 })));
    add('yeh', r, { r: 26 });
  }

  // ---- Main gate on University Road at Utopia Parkway (from the user's photo): two fieldstone piers with
  //      lanterns, an iron arch with a medallion over the drive, open iron gates, planters, and a long low
  //      stone wall south of the drive with dark metal letters "ST. JOHN'S UNIVERSITY", iron fence behind it,
  //      a round red flower bed and paver plaza in front.
  let spawn = null;
  {
    const gx = GATE.x, gz = 23.5, y = height(gx + 3, gz), g = chunkOf(gx, gz);
    const stone = C('#b5a891'), cap = C('#d8d0c0'), iron = C('#1c1d20'), paver = C('#a59d92');
    const Y = (x, z) => height(x, z);
    // pavers: plaza east of the gate and in front of the wall
    pave(g, gx + 6, gz + 9, 10, 26, paver);
    for (const sd of [-1, 1]) {
      const pz = gz + sd * 4.4, py = Y(gx, pz);
      box(g, 1.5, 4.8, 1.5, gx, py - 0.3, pz, 0, stone);
      box(g, 1.8, 0.3, 1.8, gx, py + 4.5, pz, 0, cap);
      box(g, 1.2, 0.15, 1.2, gx, py + 4.8, pz, 0, cap);
      box(g, 0.45, 0.75, 0.45, gx, py + 4.95, pz, 0, iron);                      // lantern
      box(g, 0.55, 0.1, 0.55, gx, py + 5.7, pz, 0, iron);
      // planter pot east of each pier, with a clipped shrub
      box(g, 1.1, 0.9, 1.1, gx + 1.8, Y(gx + 1.8, pz + sd * 0.6), pz + sd * 0.6, 0, C('#9a7b5c'));
      g.add(new THREE.SphereGeometry(0.62, 8, 6), at(gx + 1.8, Y(gx + 1.8, pz + sd * 0.6) + 1.35, pz + sd * 0.6), C('#3f6a34'));
      // open gate leaf lying back along the drive
      const lz = gz + sd * 3.55;
      box(g, 3.6, 0.1, 0.07, gx - 2, py + 0.25, lz, 0, iron); box(g, 3.6, 0.1, 0.07, gx - 2, py + 2.6, lz, 0, iron);
      for (let k = 0; k <= 14; k++) box(g, 0.05, 2.45, 0.05, gx - 3.8 + k * 0.257, py + 0.2, lz, 0, iron);
      world.solidsLm.push({ p: rect(gx, pz, 0, 1.6, 1.6), base: py - 1, top: py + 6 });
    }
    // iron arch between the piers, pickets under it, medallion at the crown
    const seg = 16, A = (t) => [gz - 3.7 + 7.4 * t, y + 4.55 + Math.sin(t * Math.PI) * 1.25];
    for (let k = 0; k < seg; k++) {
      const [z0, h0] = A(k / seg), [z1, h1] = A((k + 1) / seg), L = Math.hypot(z1 - z0, h1 - h0);
      g.add(new THREE.BoxGeometry(0.12, 0.14, L).rotateX(-Math.atan2(h1 - h0, z1 - z0)), at(gx, (h0 + h1) / 2, (z0 + z1) / 2), iron);
      const [zm, hm] = A((k + 0.5) / seg); if (hm - (y + 4.35) > 0.2) box(g, 0.05, hm - (y + 4.35), 0.05, gx, y + 4.35, zm, 0, iron);
    }
    box(g, 0.1, 0.1, 7.4, gx, y + 4.3, gz, 0, iron);
    const medal = (r, col, off) => g.add(new THREE.CylinderGeometry(r, r, 0.08, 28).rotateZ(Math.PI / 2), at(gx + off, y + 6.45, gz), C(col));
    for (const sd of [1, -1]) { medal(0.82, '#24407a', sd * 0.02); medal(0.66, '#f1eee6', sd * 0.06); medal(0.42, '#c8102e', sd * 0.1); }
    // two low stone walls flaring out from the piers in a V toward Utopia Parkway (from the user): dark metal
    // letters "ST. JOHN'S UNIVERSITY" on the inner faces, iron fence along the outer side, red flowers at the foot
    const WL = 14, ANG = 0.6;   // wall length (m) and angle off the drive (rad)
    for (const sd of [-1, 1]) {
      const ux = Math.cos(ANG), uz = sd * Math.sin(ANG), x0 = gx + 0.8, z0 = gz + sd * 5.2, ro = Math.atan2(ux, uz);
      const [inx, inz] = sd > 0 ? [uz, -ux] : [-uz, ux];   // unit normal of the face toward the drive
      const mx = x0 + ux * WL / 2, mz = z0 + uz * WL / 2, wy = Y(mx, mz), ex = x0 + ux * WL, ez = z0 + uz * WL;
      box(g, 0.7, 1.35, WL, mx, wy - 0.4, mz, ro, stone);
      box(g, 0.85, 0.14, WL + 0.1, mx, wy + 0.95, mz, ro, cap);
      box(g, 1.2, 1.6, 1.2, ex, Y(ex, ez) - 0.4, ez, ro, stone); box(g, 1.35, 0.16, 1.35, ex, Y(ex, ez) + 1.2, ez, ro, cap);
      for (let t = 0.2; t <= WL; t += 0.28) box(g, 0.05, 1.4, 0.05, x0 + ux * t - inx * 0.15, wy + 1.05, z0 + uz * t - inz * 0.15, 0, iron);
      box(g, 0.06, 0.08, WL, mx - inx * 0.15, wy + 2.4, mz - inz * 0.15, ro, iron);
      sign2('ST. JOHN\'S UNIVERSITY', 11.5, 0.85, mx + inx * 0.37, wy + 0.4, mz + inz * 0.37, Math.atan2(inx, inz), null, '#2a2622', 'bold 60px Georgia, serif');
      box(g, 0.9, 0.25, WL - 1, mx + inx * 0.85, wy - 0.05, mz + inz * 0.85, ro, C('#6b4a2e'));
      g.add(new THREE.BoxGeometry(0.75, 0.22, WL - 1.4), at(mx + inx * 0.85, wy + 0.25, mz + inz * 0.85, ro), C('#c41d2b'));
      const ax = x0 + inx * 0.6, az = z0 + inz * 0.6, bx = x0 - inx * 0.6, bz = z0 - inz * 0.6, L = WL + 0.8;
      world.solidsLm.push({ p: [ax, az, bx, bz, bx + ux * L, bz + uz * L, ax + ux * L, az + uz * L], base: wy - 1, top: wy + 2.5 });
    }
    landmarks.push({ key: 'gate', name: INFO.gate[0], info: INFO.gate[1], x: gx + 6, z: gz, ring: [gx - 1, gz - 14, gx + 13, gz - 14, gx + 13, gz + 14, gx - 1, gz + 14], sight: 'gate', r: 14 });
    spawn = { x: gx + 17, z: gz + 1.5, yaw: Math.atan2(-17, -1.5) };   // in the mouth of the V, facing the gate
  }

  // ---- Security booth on University Road, past the parking lot entrances, before the road heads on toward
  //      St. Augustine (from the user): small white booth on the inbound driver's side, red-and-white barrier arm ----
  {
    const bx = 290, bz = 28.6, y = height(bx, bz), g = chunkOf(bx, bz), white = C('#ecebe6'), glass = C('#3d4a52');
    box(g, 2.4, 0.9, 3, bx, y, bz, 0, white);                       // base
    box(g, 2.3, 1.3, 2.9, bx, y + 0.9, bz, 0, glass);                // window band
    for (const [dx, dz] of [[-1.15, -1.45], [1.15, -1.45], [-1.15, 1.45], [1.15, 1.45]]) box(g, 0.12, 1.3, 0.12, bx + dx, y + 0.9, bz + dz, 0, white);
    box(g, 2.4, 0.6, 3, bx, y + 2.2, bz, 0, white);
    box(g, 3.2, 0.18, 3.8, bx, y + 2.8, bz, 0, C('#5d6166'));         // roof overhang
    sign2('PUBLIC SAFETY', 2.3, 0.4, bx + 1.22, y + 2.5, bz, Math.PI / 2, '#ecebe6', '#1f3d73', 'bold 64px Georgia, serif');
    // barrier arm across the inbound lane, pivot on a post by the booth
    const px = bx + 1.6, pz = bz - 1.6, py = height(px, pz);
    box(g, 0.45, 1.0, 0.45, px, py, pz, 0, C('#d9d6cf'));
    for (let k = 0; k < 8; k++) box(g, 0.08, 0.1, 0.7, px, py + 0.92, pz - 0.35 - k * 0.7, 0, C(k % 2 ? '#f2f0ea' : '#c8102e'));
    world.solidsLm.push({ p: rect(bx, bz, 0, 2.6, 3.2), base: y - 1, top: y + 3 });
  }

  // ---- Fountain at the foot of the steps between Marillac and D'Angelo (user's photos 2 and 4):
  //      round fieldstone basin with a centre jet and arcing side jets, paver circle, lamp posts, stair railings ----
  {
    const fx = -21, fz = -96.5, y = height(fx, fz), g = chunkOf(fx, fz), stone = C('#b9ab92'), cap = C('#d6cdbb');
    paveDisc(g, fx, fz, 8.5, C('#bcb3a6'));
    g.add(new THREE.CylinderGeometry(3.3, 3.4, 0.6, 28, 1, true), at(fx, y + 0.3, fz), stone);
    g.add(new THREE.CylinderGeometry(2.95, 3.05, 0.6, 28, 1, true), at(fx, y + 0.3, fz), stone);
    g.add(new THREE.RingGeometry(2.95, 3.45, 28).rotateX(-Math.PI / 2), at(fx, y + 0.62, fz), cap);
    g.add(new THREE.CylinderGeometry(0.35, 0.45, 0.6, 10), at(fx, y + 0.5, fz), stone);
    const water = new THREE.Mesh(new THREE.CircleGeometry(2.98, 28).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#5f8f99' }));
    water.position.set(fx, y + 0.45, fz); water.receiveShadow = true; scene.add(water);
    const jetMat = new THREE.MeshLambertMaterial({ color: '#eaf4f6', transparent: true, opacity: 0.7, emissive: '#7a8f94' });
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 2.4, 8), jetMat); jet.position.set(fx, y + 1.9, fz); scene.add(jet);
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), jetMat); crown.position.set(fx, y + 3.1, fz); scene.add(crown);
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * Math.PI * 2, sx = fx + Math.cos(a) * 2.9, sz = fz + Math.sin(a) * 2.9;
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(sx, y + 0.65, sz), new THREE.Vector3(fx + Math.cos(a) * 2.0, y + 1.9, fz + Math.sin(a) * 2.0), new THREE.Vector3(fx + Math.cos(a) * 1.0, y + 0.5, fz + Math.sin(a) * 1.0));
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.045, 5), jetMat));
    }
    world.solidsLm.push({ p: rect(fx, fz, 0, 6.8, 6.8), base: y - 1, top: y + 0.7 });
    world.lampSpots.push([fx + 6, fz - 6], [fx - 6, fz + 6], [fx + 6, fz + 6], [fx - 6, fz - 6]);
    // railings along both sides of the steps that come down from the archway to the fountain
    for (const r of world.roads) {
      if (r.k !== 'steps' || Math.hypot(r.p[0] - fx, r.p[1] - fz) > 40) continue;
      for (let i = 0; i < r.p.length - 2; i += 2) {
        const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3], L = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / L, nz = (bx - ax) / L, hw = r.w / 2 + 0.15;
        for (const sd of [-1, 1]) {
          const n = Math.ceil(L / 1.6);
          for (let k = 0; k <= n; k++) {
            const t = k / n, x = ax + (bx - ax) * t + nx * hw * sd, z = az + (bz - az) * t + nz * hw * sd;
            const gy = (xx, zz) => Math.max(height(xx, zz), world.stairY(xx, zz, 0.6));
            box(g, 0.06, 1.0, 0.06, x, gy(x, z), z, 0, C('#1c1d20'));
            if (k) {
              const t0 = (k - 1) / n, x0 = ax + (bx - ax) * t0 + nx * hw * sd, z0 = az + (bz - az) * t0 + nz * hw * sd;
              const h0 = gy(x0, z0) + 1.0, h1 = gy(x, z) + 1.0, LL = Math.hypot(Math.hypot(x - x0, z - z0), h1 - h0);
              const m = new THREE.Matrix4().lookAt(new THREE.Vector3(x0, h0, z0), new THREE.Vector3(x, h1, z), new THREE.Vector3(0, 1, 0)).setPosition((x0 + x) / 2, (h0 + h1) / 2, (z0 + z) / 2);
              g.add(new THREE.BoxGeometry(0.06, 0.06, LL), m, C('#1c1d20'));
            }
          }
        }
      }
    }
  }

  // ---- fields (area polygons from OSM) ----
  const fieldKey = { 'The Ballpark at Saint John\'s': 'kaiser', 'Belson Stadium': 'belson', 'DeSilva Memorial Field and Track': 'dasilva', 'Redstorm Field': 'redstorm' };
  for (const a of world.areas) if (fieldKey[a.n]) add(fieldKey[a.n], a.p, { sight: 'fields', r: 6 });

  buildPhotoSpots({ world, height, chunkOf, GB, C, scene, nightLit, textMesh, rect, box, at, add, byId, solids });

  // name plates over doors inside archways (data/overrides.json passages with door_left)
  for (const t of world.passageSigns || []) {
    const m = textMesh(t.text, 3.2, 0.45, '#e9e2d3', '#3b2f25', 'bold 54px Georgia, serif');
    m.position.set(t.x, t.y, t.z); m.rotation.y = t.rot; scene.add(m);
  }

  return { landmarks, solids, spawn };
}

export const SIGHTS = ['marillac', 'church', 'augustine', 'stjohn', 'dangelo', 'sullivan', 'yeh', 'fields'];

// Every other campus building, described from photos and aerial imagery (OSM id -> look). Heights come from
// NYC Open Data measured roof heights in the bake. kind: facade pattern (see patchMat); roof: flat | hip.
const BUFF = '#cdb592', BRICK = '#9b5a3e', LIGHT = '#c3c0b8', SLATE = '#5e646b';
export const CAMPUS = {
  248317356: { name: 'Parking Garage', wall: '#a9a7a1', kind: 7, roofCol: '#8d8b86' },
  248317320: { name: 'Carnesecca Arena', wall: '#c9bfa8', kind: 8, sign: 'CARNESECCA ARENA' },
  248317482: { name: 'Taffner Field House', wall: '#a3a8aa', kind: 8 },
  248317411: { name: 'St. Albert Hall', wall: '#d5cdbb', kind: 6 },
  248317424: { name: 'University Center', wall: '#b9a487', kind: 4 },
  248317326: { name: 'Belson Hall (School of Law)', wall: '#c8b190', kind: 5 },
  1316005416: { name: 'St. Vincent Health Sciences Center', wall: '#dcdedd', kind: 4 },
  248317473: { name: 'Townhouses', wall: '#a2614a', kind: 2, roof: 'hip', roofCol: SLATE },
  248317426: { name: 'Montgoris Dining Hall', wall: BRICK, kind: 4, roof: 'hip', roofCol: SLATE },
  248317322: { name: 'Bent Hall (Tobin College of Business)', wall: '#7d5a47', kind: 9 },
  248317342: { name: 'Donovan Hall', wall: BRICK, kind: 2, roof: 'hip', roofCol: SLATE },
  248317480: { name: 'DaSilva Hall', wall: '#a05f42', kind: 2, roof: 'hip', roofCol: SLATE },
  248317346: { name: 'Hollis Hall', wall: '#975a3f', kind: 2, roof: 'hip', roofCol: SLATE },
  248317408: { name: 'Century Hall', wall: '#a26045', kind: 2, roof: 'hip', roofCol: SLATE },
  248317410: { name: 'Newman Hall', wall: '#c9ad7e', kind: 14 },
  840196755: { name: 'Public Safety', wall: '#b39a7a', kind: 2 },
  248317429: { name: 'John Cardinal O\'Connor Hall', wall: BRICK, kind: 2, roof: 'hip', roofCol: SLATE },
  248317331: { name: 'Helen and Hugh L. Carey Hall', wall: '#9e5d41', kind: 2, roof: 'hip', roofCol: SLATE },
  248317459: { name: 'Maintenance', wall: '#a39d93', kind: 0 },
  840196757: { name: 'Little Theatre', wall: '#c4ae8c', kind: 8 },
  248317479: { name: 'College of Pharmacy', wall: '#d2c8b5', kind: 6 },
  248317338: { name: 'Chiang Ching-kuo Hall', wall: '#c4ab8c', kind: 6 },
  248317339: { name: 'Lourdes Hall', wall: BUFF, kind: 1 },
  840196754: { name: 'ROTC Center', wall: '#b39a7a', kind: 2 },
  248317474: { name: 'Field shed', wall: '#9c968c', kind: 0 },
  248317428: { name: 'Murray House', wall: '#e4ddd0', kind: 2, roof: 'hip', roofCol: '#4f5359' },
  840205819: { name: 'Marillac Terrace', wall: '#cdb592', kind: 4 },
  248317425: { name: 'Belson Press Box', wall: '#8f9398', kind: 4 },
  248317477: { name: 'Kiosk', wall: '#b9a487', kind: 0 },
  248317461: { name: 'Info booth', wall: '#e2dccf', kind: 4 },
  248317476: { name: 'Shed', wall: '#9c968c', kind: 0 },
};
export { LIGHT as CAMPUS_ROOF };
