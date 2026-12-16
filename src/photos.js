// Facade photos: photos/<building>/<side>.jpg (listed in data/photos.json by tools/photos.py) are wrapped onto that
// side of the building, from the ground up to the roof line, left to right as seen from outside.
// A building's walls are grouped into its four sides by its own orientation (campus buildings sit at an angle to
// north). A photo named "south" goes on the side that best faces south, favouring long sides: people photograph the
// main facade, and on a building turned 45-60 degrees the short end can face "south" more squarely than the front.
import * as THREE from 'three';
import { outward, orientedRect } from './world.js';
import { ID } from './landmarks.js';

const COMPASS = { east: [1, 0], south: [0, 1], west: [-1, 0], north: [0, -1] };

export async function addPhotos(scene, world, height, renderer) {
  const list = await fetch('data/photos.json?v=1').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const byId = new Map(world.buildings.map((b) => [b.id, b]));
  const passages = new Set((world.passages || []).map((q) => q.bid));
  const loader = new THREE.TextureLoader(), aniso = renderer.capabilities.getMaxAnisotropy();
  let count = 0;
  for (const [key, sides] of Object.entries(list)) {
    const b = byId.get(ID[key] ?? Number(key));
    if (!b) { console.warn(`photos/${key}: no building with that key or OSM id`); continue; }
    const ring = outward(b.p), o = orientedRect(b.p);
    const axes = [0, 1, 2, 3].map((k) => { const a = o.ang + k * Math.PI / 2; return { n: [Math.cos(a), Math.sin(a)], edges: [], len: 0, url: null }; });
    for (let i = 0; i < ring.length; i += 2) {
      const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % ring.length], bz = ring[(i + 3) % ring.length];
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;   // outward normal
      let best = axes[0], bd = -2;
      for (const s of axes) { const d = s.n[0] * nx + s.n[1] * nz; if (d > bd) { bd = d; best = s; } }
      best.edges.push([ax, az, bx, bz, nx, nz]); best.len += L;
    }
    // named photos claim sides, best match first (direction x sqrt of relative length); "all" fills what is left
    const maxLen = Math.max(...axes.map((s) => s.len)), pairs = [];
    for (const [name, url] of Object.entries(sides)) if (COMPASS[name]) for (const s of axes) {
      const d = s.n[0] * COMPASS[name][0] + s.n[1] * COMPASS[name][1];
      if (d > 0.2) pairs.push([d * Math.sqrt(s.len / maxLen), name, url, s]);
    }
    const used = new Set();
    for (const [, name, url, s] of pairs.sort((p, q) => q[0] - p[0])) if (!used.has(name) && !s.url) { s.url = url; s.name = name; used.add(name); }
    for (const s of axes) if (!s.url && sides.all) { s.url = sides.all; s.name = 'all'; }
    for (const s of axes) {
      const url = s.url;
      if (!url || !s.edges.length || passages.has(b.id)) continue;
      const rx = s.n[1], rz = -s.n[0];                 // left to right for someone facing the wall from outside
      let u0 = 1e9, u1 = -1e9, gy = 0;
      for (const [ax, az, bx, bz] of s.edges) {
        for (const [x, z] of [[ax, az], [bx, bz]]) { const u = x * rx + z * rz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
        gy += height((ax + bx) / 2, (az + bz) / 2);
      }
      const yb = gy / s.edges.length, top = b.b + b.h; if (top - yb < 1 || u1 - u0 < 1) continue;
      const P = [], UV = [];
      for (const [ax, az, bx, bz, nx, nz] of s.edges) {
        const o2 = 0.06, A = [ax + nx * o2, az + nz * o2], B = [bx + nx * o2, bz + nz * o2];
        const ua = ((ax * rx + az * rz) - u0) / (u1 - u0), ub = ((bx * rx + bz * rz) - u0) / (u1 - u0);
        const ya = Math.min(yb, height(ax, az)) - 0.3, yB = Math.min(yb, height(bx, bz)) - 0.3, v = (y) => (y - yb) / (top - yb);
        P.push(A[0], ya, A[1], B[0], yB, B[1], B[0], top, B[1], A[0], ya, A[1], B[0], top, B[1], A[0], top, A[1]);
        UV.push(ua, v(ya), ub, v(yB), ub, 1, ua, v(ya), ub, 1, ua, 1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
      geo.computeVertexNormals();
      const tex = loader.load(url);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = aniso; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2 }));
      mesh.receiveShadow = true; mesh.name = `photo ${key} ${s.name}`;
      scene.add(mesh); count++;
    }
  }
  world.photoCount = count;
}
