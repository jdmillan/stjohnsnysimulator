// World: terrain, painted ground, buildings, trees, benches, fields, sky and time of day.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PHOTO_IDS, PHOTO_NAMES } from './photospots.js';
import { buildLandmarks, LANDMARK_IDS, CAMPUS, CAMPUS_ROOF, GATE } from './landmarks.js';

export const LAT0 = 40.7216, LON0 = -73.7946;

// Shared uniforms read by every patched material.
export const U = {
  uNight: { value: 0 },
  uSnow: { value: 0 },
  uGlass: { value: new THREE.Color('#56636d') },
  uNoise: { value: null },
  uTime: { value: 0 },
};

export const DETAIL = {
  low:    { dpr: 1,   shadow: 1024, shadowR: 60,  ground: 2048, trees: 0.3,  far: 1200, particles: 80,  grass: 0, lowShadow: true },
  medium: { dpr: 1.5, shadow: 2048, shadowR: 110, ground: 4096, trees: 0.75, far: 2200, particles: 300, grass: 30 },
  high:   { dpr: 2,   shadow: 4096, shadowR: 150, ground: 4096, trees: 1.0,  far: 3200, particles: 600, grass: 45 },
  ultra:  { dpr: 2,   shadow: 4096, shadowR: 190, ground: 4096, trees: 1.25, far: 3600, particles: 900, grass: 65, post: true },
};

// ---------- small helpers ----------
const rnd = (() => { let s = 1234567; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const hash2 = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return (a + (b - a) * sx) * (1 - sz) + (c + (d - c) * sx) * sz;
}
export function pointInRing(x, z, r) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], zi = r[i + 1], xj = r[j], zj = r[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

// ---------- material patches ----------
// facade: vec4(u along perimeter m, v above base m, wall height m, kind). kind 0 = plain.
export function patchMat(mat, { facade = false, snow = true } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        ${facade ? 'attribute vec4 facade; varying vec4 vFac;' : ''}
        varying vec3 vUpN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${facade ? 'vFac = facade;' : ''}
        vUpN = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight, uSnow; uniform vec3 uGlass;
        varying vec3 vUpN;
        ${facade ? 'varying vec4 vFac;' : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float winMask = 0.0;
        ${facade ? `
        float fwU = fwidth(vFac.x), fwV = fwidth(vFac.y);
        if (vFac.w > 8.9) {   // matched to photos; w = kind + bays / 256, u starts at the first bay, floors count down from the roof
          // 9 Bent: wide dark strips, 10 Marillac: white triple windows + grille, 11 paired sashes, 12 plain brick,
          // 13 fieldstone with spandrel strips, 14 blue-framed windows, 15 plain fieldstone,
          // 16 residence halls: grey stone bands, small windows
          float k = floor(vFac.w + 0.001), nb = floor(fract(vFac.w) * 256.0 + 0.5), u = vFac.x, v = vFac.y, h = vFac.z;
          bool ston = k == 13.0 || k == 15.0;
          vec2 cs = ston ? vec2(0.66, 0.36) : vec2(0.23, 0.08);
          float row = floor(v / cs.y), cx = u / cs.x + (ston ? fract(row * 0.618) : 0.5 * mod(row, 2.0));
          float rn = fract(sin(dot(vec2(floor(cx), row), vec2(12.9898, 78.233))) * 43758.5453);
          float near = 1.0 - smoothstep(0.3, 1.0, max(fwU / cs.x, fwV / cs.y));
          float joint = 1.0 - step(ston ? 0.05 : 0.07, fract(cx)) * step(ston ? 0.09 : 0.15, fract(v / cs.y));
          vec3 wall = diffuseColor.rgb * (1.0 + (rn - 0.5) * (ston ? 0.55 : 0.24) * near);
          if (ston) wall = mix(wall, wall * vec3(1.14, 1.0, 0.82), step(0.62, fract(rn * 7.0)) * near);
          wall = mix(wall, diffuseColor.rgb * 1.22, joint * 0.55 * near);
          wall *= mix(0.93, 1.04, smoothstep(0.0, h, v));
          float bay = k == 9.0 ? 4.9 : k == 13.0 ? 4.2 : k == 14.0 ? 4.3 : k == 16.0 ? 3.6 : 5.0;
          float flo = k == 9.0 ? 4.0 : k == 10.0 ? 3.75 : k == 11.0 ? 3.9 : k == 16.0 ? 3.1 : 3.6;
          float ww = k == 9.0 ? 3.9 : k == 10.0 ? 3.1 : k == 11.0 ? 3.3 : k == 13.0 ? 2.6 : k == 16.0 ? 1.5 : 1.9;
          float wh = k == 9.0 ? 2.2 : k == 11.0 ? 2.2 : k == 16.0 ? 1.6 : 2.0;
          float panes = k == 9.0 || k == 10.0 ? 3.0 : 2.0;
          float tv = h - 1.3 - v, fl = floor(tv / flo), ly = tv - fl * flo - 0.6, lx = (fract(u / bay) - 0.5) * bay;
          float ok = k == 12.0 || k == 15.0 ? 0.0 : step(0.0, u) * step(u, nb * bay) * step(0.0, tv) * step(3.3, h - 1.3 - fl * flo - 0.6 - wh);
          if (k == 13.0) wall = mix(wall, vec3(0.50, 0.52, 0.52), ok * step(abs(lx), ww * 0.5 + 0.05));
          if (k == 16.0) wall = mix(wall, vec3(0.50, 0.51, 0.51), step(0.0, tv) * step(fract(tv / (2.0 * flo)), 0.045));
          float inW = ok * step(abs(lx), ww * 0.5) * step(0.0, ly) * step(ly, wh);
          if (k == 11.0) inW *= step(0.3, abs(lx));
          float pw = ww / panes, ex = min(abs(fract((lx + ww * 0.5) / pw) - 0.5), 0.5);
          float bar = max(step(pw * 0.5 - 0.06, ex * pw), max(step(abs(ly - wh * 0.64), 0.04), max(step(ly, 0.08), step(wh - 0.08, ly))));
          bar = mix(bar, 0.2, smoothstep(0.06, 0.25, fwU));
          float rw = fract(sin(dot(vec2(floor(u / bay), fl), vec2(39.3, 11.7))) * 24634.63);
          vec3 glass = mix(uGlass * 0.6, vec3(0.50, 0.58, 0.64), 0.4 * (1.0 - ly / wh));
          glass = mix(glass, vec3(0.70, 0.71, 0.68), 0.75 * step(ly, wh * (rw * 0.9 - 0.1)));   // roller blinds
          glass *= mix(0.55, 1.0, smoothstep(0.1, 0.3, ly));                                     // shade under the lintel
          vec3 frameC = k == 9.0 ? vec3(0.10, 0.085, 0.075) : k == 14.0 ? vec3(0.16, 0.24, 0.30) : vec3(0.74, 0.75, 0.74);
          diffuseColor.rgb = mix(wall, mix(glass, frameC, bar), inW);
          if (k == 10.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.14, 0.12), ok * step(abs(lx), 0.65) * step(wh + 0.35, ly) * step(ly, wh + 0.75));
          if (v > h - 0.22 && h > 4.0) diffuseColor.rgb = vec3(0.62, 0.62, 0.60);   // metal coping
          winMask = inW * (1.0 - bar) * step(0.4, rw);
        } else if (vFac.w > 0.5) {
          float k = vFac.w, u = vFac.x, v = vFac.y, h = vFac.z;
          // 1 campus brick, 2 house, 3 tall stone (arched), 4 glass wall, 5 vertical piers (art deco)
          float bay = k < 1.5 ? 3.3 : k < 2.5 ? 3.6 : k < 3.5 ? 3.6 : k < 4.5 ? 1.6 : k < 5.5 ? 2.4 : 6.0;
          float flo = k < 1.5 ? 3.8 : k < 2.5 ? 3.0 : k < 3.5 ? 4.4 : k < 4.5 ? 4.0 : k < 5.5 ? 3.8 : k < 6.5 ? 3.9 : k < 7.5 ? 3.1 : 6.0;
          float ww  = k < 1.5 ? 0.38 : k < 2.5 ? 0.30 : k < 3.5 ? 0.5 : k < 4.5 ? 0.92 : 0.5;
          float fu = fract(u / bay), fv = fract(v / flo);
          float win = step(abs(fu - 0.5), ww * 0.5) * step(0.22, fv) * step(fv, 0.80);
          if (k > 2.5 && k < 3.5) win *= step(length(vec2((fu - 0.5) / (ww * 0.5), max(fv - 0.62, 0.0) / 0.18)), 1.0);
          if (k > 4.5 && k < 5.5) win = step(abs(fu - 0.5), 0.25) * step(0.12, fv);
          if (k > 5.5 && k < 6.5) win = step(0.32, fv) * step(fv, 0.76) * step(0.06, fract(u / 1.5));
          if (k > 6.5 && k < 7.5) win = step(0.42, fv) * step(fv, 0.92) * step(0.08, fract(u / 8.0));
          if (k > 7.5) win = step(0.48, fract(u / 9.0)) * step(fract(u / 9.0), 0.52) * step(0.2, fv) * step(fv, 0.8) * step(v, flo * 1.1);
          win *= step(flo * 0.75, v) * step(v, h - 1.1);
          if (k > 7.5) { win = step(abs(fu - 0.5), 0.4) * step(0.2, fv) * step(fv, 0.75) * step(v, flo); diffuseColor.rgb *= 1.0 - 0.06 * (step(fract(u / 6.0), 0.02) + step(fract(v / 3.0), 0.03)); }
          float fw = max(fwidth(u) / bay, fwidth(v) / flo);
          float frame = (k < 4.5) ? step(abs(fu - 0.5), ww * 0.5 + 0.045) * step(0.17, fv) * step(fv, 0.85) * step(flo * 0.75, v) * step(v, h - 1.1) - win : 0.0;
          float sill = (k < 3.5) ? step(abs(fu - 0.5), ww * 0.5 + 0.09) * step(0.15, fv) * step(fv, 0.2) * step(flo * 0.75, v) * step(v, h - 1.1) : 0.0;
          float fade = smoothstep(0.18, 0.55, fw);
          frame *= 1.0 - fade; sill *= 1.0 - fade;
          win = mix(win, ww * 0.5, fade);
          diffuseColor.rgb *= mix(0.9, 1.07, smoothstep(0.0, h, v));
          if (v < 0.9) diffuseColor.rgb *= 0.82;
          if (v > h - 0.8 && k != 2.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.90, 0.84), 0.55);
          if (k > 4.5 && k < 5.5) diffuseColor.rgb *= mix(1.0, 1.12, step(abs(fu - 0.5), 0.3) * (1.0 - step(abs(fu - 0.5), 0.25)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.89, 0.83), max(frame, 0.0) * 0.75 + sill * 0.85);
          vec3 glass = k > 6.5 && k < 7.5 ? vec3(0.16, 0.16, 0.17) : mix(uGlass * 0.8, vec3(0.62, 0.71, 0.80), 0.35 * smoothstep(0.25, 0.8, fv));
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, win);
          float lit = step(0.4, fract(sin(dot(floor(vec2(u / bay, v / flo)), vec2(12.9898, 78.233))) * 43758.5453));
          winMask = win * lit;
        }` : ''}
        ${snow ? `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.99), uSnow * smoothstep(0.55, 0.85, vUpN.y));` : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.72, 0.40) * winMask * uNight * 1.1;`);
  };
  return mat;
}

// photo-matched kinds centre a whole number of bays on every wall: returns [u at the wall's start, encoded kind]
const BAY = { 9: 4.9, 10: 5, 11: 5, 13: 4.2, 14: 4.3, 16: 3.6 };
const bays = (kind, L) => { const b = BAY[kind]; if (!b) return [0, kind]; const n = Math.max(0, Math.floor((L - 0.5) / b)); return [-(L - n * b) / 2, kind + n / 256]; };

// ---------- geometry accumulator (one merged mesh per chunk) ----------
export class GB {
  constructor() { this.p = []; this.n = []; this.c = []; this.f = []; }
  tri(a, b, c, col, fa = [0, 0, 0, 0], fb = fa, fc = fa) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.p.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) { this.n.push(nx, ny, nz); this.c.push(col.r, col.g, col.b); }
    this.f.push(...fa, ...fb, ...fc);
  }
  // add any three.js geometry, transformed, in one colour (facade kind 0)
  add(geo, matrix, col) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(matrix);
    g.computeVertexNormals();
    const P = g.attributes.position.array, N = g.attributes.normal.array;
    for (let i = 0; i < P.length; i++) { this.p.push(P[i]); this.n.push(N[i]); }
    for (let i = 0; i < P.length / 3; i++) { this.c.push(col.r, col.g, col.b); this.f.push(0, 0, 0, 0); }
    g.dispose();
  }
  // vertical walls of a ring (flat [x,z,...], made outward-facing), y0..y1, with facade kind
  walls(r, y0, y1, col, kind) {
    const ring = outward(r); let u = 0; const h = y1 - y0;
    for (let i = 0; i < ring.length; i += 2) {
      const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % ring.length], bz = ring[(i + 3) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      let kd = kind; if (kind >= 9) [u, kd] = bays(kind, L);
      const f = (uu, v) => [uu, v, h, kd];
      this.tri([ax, y0, az], [bx, y0, bz], [bx, y1, bz], col, f(u, 0), f(u + L, 0), f(u + L, h));
      this.tri([ax, y0, az], [bx, y1, bz], [ax, y1, az], col, f(u, 0), f(u + L, h), f(u, h));
      u += Math.ceil(L / 3.3) * 3.3 + 1.65; // restart bays per wall so windows sit centred-ish
    }
  }
  // measured roof (NYC 3D Model): each face is a 3D polygon [x, z, y, ...]. Walls rise from y0 to each face's
  // edges (so stepped and pitched roofs get their gables and upper storeys), then the face itself is drawn.
  roofFaces(faces, y0, wallCol, kind, flatCol, slopeCol) {
    for (const f of faces) {
      let v = []; for (let i = 0; i < f.length; i += 3) v.push([f[i], f[i + 2], f[i + 1]]);   // [x, y, z]
      const r2 = v.flatMap((q) => [q[0], q[2]]);
      if (Math.abs(signedArea(r2)) < 0.5) continue;
      if (signedArea(r2) > 0) v = v.reverse();          // same winding as outward(): (-dz, dx) points out
      let u = 0;
      for (let i = 0; i < v.length; i++) {
        const a = v[i], b = v[(i + 1) % v.length], L = Math.hypot(b[0] - a[0], b[2] - a[2]);
        if (L < 0.05) continue;
        let kd = kind; if (kind >= 9) [u, kd] = bays(kind, L);
        const ha = a[1] - y0, hb = b[1] - y0, F = (uu, h, H) => [uu, h, H, kd];
        this.tri([a[0], y0, a[2]], [b[0], y0, b[2]], [b[0], b[1], b[2]], wallCol, F(u, 0, ha), F(u + L, 0, hb), F(u + L, hb, hb));
        this.tri([a[0], y0, a[2]], [b[0], b[1], b[2]], [a[0], a[1], a[2]], wallCol, F(u, 0, ha), F(u + L, hb, hb), F(u, ha, ha));
        u += Math.ceil(L / 3.3) * 3.3 + 1.65;
      }
      const pts = v.map((q) => new THREE.Vector2(q[0], q[2])), ys = v.map((q) => q[1]), sloped = Math.max(...ys) - Math.min(...ys) > 0.4;
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts, [])) {
        let a = v[i], b = v[j], c = v[k];
        if ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0) [b, c] = [c, b];   // face up
        this.tri(a, b, c, sloped ? slopeCol : flatCol);
      }
    }
  }
  flat(r, y, col, down = false) {   // down: face the ground (ceiling of a passage)
    const pts = []; for (let i = 0; i < r.length; i += 2) pts.push(new THREE.Vector2(r[i], r[i + 1]));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts, [])) {
      let a = [pts[i].x, y, pts[i].y], b = [pts[j].x, y, pts[j].y], c = [pts[k].x, y, pts[k].y];
      if (((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0) !== down) [b, c] = [c, b];
      this.tri(a, b, c, col);
    }
  }
  hip(r, y0, y1, col, shrink = 0) {   // roof from outline up to the centroid (or a shrunken ring)
    const ring = outward(r); let cx = 0, cz = 0; const n = ring.length / 2;
    for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cz += ring[i + 1]; }
    cx /= n; cz /= n;
    const top = [];
    for (let i = 0; i < ring.length; i += 2) top.push(cx + (ring[i] - cx) * shrink, cz + (ring[i + 1] - cz) * shrink);
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const a = [ring[i], y0, ring[i + 1]], b = [ring[j], y0, ring[j + 1]];
      const c = [top[j], y1, top[j + 1]], d = [top[i], y1, top[i + 1]];
      this.tri(a, b, c, col);
      if (shrink > 0) this.tri(a, c, d, col);
    }
    if (shrink > 0) this.flat(top, y1, col);
  }
  hipAxis(r, y0, y1, col) {
    const o = orientedRect(r), c = Math.cos(o.ang), s = Math.sin(o.ang), ring = outward(r);
    const top = [];
    for (let i = 0; i < ring.length; i += 2) {
      const dx = ring[i] - o.cx, dz = ring[i + 1] - o.cz;
      const a = Math.max(-(o.hw - o.hd), Math.min(o.hw - o.hd, dx * c + dz * s));
      top.push(o.cx + a * c, o.cz + a * s);
    }
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const A = [ring[i], y0, ring[i + 1]], B = [ring[j], y0, ring[j + 1]], Cc = [top[j], y1, top[j + 1]], Dd = [top[i], y1, top[i + 1]];
      this.tri(A, B, Cc, col); if (Math.hypot(top[i] - top[j], top[i + 1] - top[j + 1]) > 0.01) this.tri(A, Cc, Dd, col);
    }
  }
  mesh(mat) {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('facade', new THREE.Float32BufferAttribute(this.f, 4));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true;
    return m;
  }
}
// keep the part of ring r where f(x, z) >= 0 (Sutherland-Hodgman against one line)
export function clipHalf(r, f) {
  const o = [], n = r.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1], fa = f(ax, az), fb = f(bx, bz);
    if (fa >= 0) o.push(ax, az);
    if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); o.push(ax + (bx - ax) * t, az + (bz - az) * t); }
  }
  return o;
}
function signedArea(r) { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a / 2; }
export function outward(r) {   // order so that (-dz, dx) points out of the polygon
  if (signedArea(r) <= 0) return r;
  const o = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); return o;
}

// ---------- data ----------
export async function loadData(onProgress) {
  const files = [['data/world.json', 1356000], ['data/height.bin', 289674], ['data/cover.bin', 903372]];
  const total = files.reduce((s, f) => s + f[1], 0); let done = 0;
  const out = [];
  for (const [url] of files) {
    const res = await fetch(`${url}?v=5`);   // v bumps past copies cached under the old 24 h header
    if (!res.ok) throw new Error(`Could not load ${url} (HTTP ${res.status})`);
    const reader = res.body.getReader(); const parts = [];
    for (;;) { const { done: d, value } = await reader.read(); if (d) break; parts.push(value); done += value.length; onProgress(Math.min(1, done / total)); }
    const buf = await new Blob(parts).arrayBuffer();
    out.push(buf);
  }
  const world = JSON.parse(new TextDecoder().decode(out[0]));
  world.heights = new Int16Array(out[1]);
  if (world.cover) world.cover.data = new Uint8Array(out[2]);   // 0 paved, 1 grass, 2 under tree canopy
  const m = (a) => a.map((v) => v / 10);
  for (const b of world.buildings) { b.p = m(b.p); b.h /= 10; b.b /= 10; if (b.mh) b.mh /= 10; if (b.rf) b.rf = b.rf.map(m); }
  for (const q of world.parts || []) { q.p = m(q.p); q.h /= 10; q.mh /= 10; q.b /= 10; }
  for (const q of world.passages || []) { q.p = m(q.p); q.w /= 10; q.h /= 10; }
  for (const a of world.areas) a.p = m(a.p);
  for (const r of world.roads) { r.p = m(r.p); r.w /= 10; }
  world.trees = m(world.trees); world.benches = m(world.benches);
  world.campus = world.areas.find((a) => a.k === 'campus').p;
  // manual fixes (data/overrides.json) are applied when the data is baked: see tools/bake.py and README
  return world;
}

export function makeHeight(world) {
  const { x0, z0, step, nx, nz } = world.height, H = world.heights;
  return (x, z) => {
    const fx = (x - x0) / step, fz = (z - z0) / step;
    const i = Math.max(0, Math.min(nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(nz - 2, Math.floor(fz)));
    const tx = Math.min(1, Math.max(0, fx - i)), tz = Math.min(1, Math.max(0, fz - j));
    const a = H[j * nx + i], b = H[j * nx + i + 1], c = H[(j + 1) * nx + i], d = H[(j + 1) * nx + i + 1];
    return ((a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz) / 100;
  };
}

// ---------- ground painting ----------
const PAL = {
  autumn: {
    base: '#919a52', patchA: '#aa9c56', patchB: '#77884a', wood: '#8a6a3e', grass: '#8e9a4f', yard: '#939655',
    road: '#56585d', sidewalk: '#c4bcae', path: '#d2c9b8', steps: '#bdb3a3', parking: '#626469', plaza: '#cdc4b4',
    turf: '#4d8a46', track: '#a6503f', clay: '#b9774c', court: '#3f6f63', water: '#5d8a95', building: '#7d7468',
    leaves: ['#c46a2c', '#d8a03a', '#9d3f24', '#b8502a', '#e0b448'], line: '#f2efe6',
  },
  winter: {
    base: '#eef2f7', patchA: '#e3e9f1', patchB: '#f7f9fc', wood: '#e6ebf2', grass: '#eff3f8', yard: '#edf1f6',
    road: '#7d8187', sidewalk: '#d6dbe1', path: '#d9dee5', steps: '#cfd5dc', parking: '#8b9096', plaza: '#dde2e8',
    turf: '#4d8a46', track: '#a6503f', clay: '#e9edf3', court: '#e6ebf1', water: '#a9c2cc', building: '#9aa0a8',
    leaves: [], line: '#f2efe6',
  },
};

export function orientedRect(r) {   // longest edge direction, centre and half sizes of a pitch polygon
  let best = 0, ang = 0;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, L = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]);
    if (L > best) { best = L; ang = Math.atan2(r[j + 1] - r[i + 1], r[j] - r[i]); }
  }
  const c = Math.cos(ang), s = Math.sin(ang); let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
  for (let i = 0; i < r.length; i += 2) {
    const a = r[i] * c + r[i + 1] * s, b = -r[i] * s + r[i + 1] * c;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
  }
  const ma = (a0 + a1) / 2, mb = (b0 + b1) / 2;
  return { cx: ma * c - mb * s, cz: ma * s + mb * c, ang, hw: (a1 - a0) / 2, hd: (b1 - b0) / 2 };
}

export function paintGround(ctx, world, season, sizePx, forMap = false) {
  const P = PAL[season], { x0, z0, step, nx, nz } = world.height;
  const W = (nx - 1) * step, H = (nz - 1) * step;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = P.base; ctx.fillRect(0, 0, sizePx, sizePx);
  ctx.setTransform(sizePx / W, 0, 0, sizePx / H, -x0 * sizePx / W, -z0 * sizePx / H);
  const poly = (r) => { ctx.beginPath(); ctx.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) ctx.lineTo(r[i], r[i + 1]); ctx.closePath(); };
  const line = (r) => { ctx.beginPath(); ctx.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) ctx.lineTo(r[i], r[i + 1]); };
  // macro patches
  const R = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (let i = 0; i < 2600; i++) {
    ctx.globalAlpha = 0.10 + R() * 0.12; ctx.fillStyle = R() < 0.5 ? P.patchA : P.patchB;
    ctx.beginPath(); ctx.arc(x0 + R() * W, z0 + R() * H, 8 + R() * 30, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const order = ['grass', 'wood', 'campus', 'parking', 'plaza', 'stadium', 'track', 'hole', 'water'];
  const col = { grass: P.grass, wood: P.wood, parking: P.parking, plaza: P.plaza, stadium: P.grass, track: P.track, hole: P.grass, water: P.water };
  // measured land cover (NAIP imagery + NYC canopy, see tools/bake.py): grass vs paving at 2 m, drawn smoothed
  const cov = world.cover;
  if (cov && cov.data) {
    const cv = new OffscreenCanvas(cov.nx, cov.nz), cx = cv.getContext('2d'), img = cx.createImageData(cov.nx, cov.nz);
    const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const cols = [rgb(P.parking), rgb(P.grass), rgb(P.patchB)];
    for (let i = 0; i < cov.data.length; i++) img.data.set([...cols[cov.data[i]], 255], i * 4);
    cx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(cv, cov.x0 - cov.step / 2, cov.z0 - cov.step / 2, cov.nx * cov.step, cov.nz * cov.step);
  }
  for (const k of order) for (const a of world.areas) {
    if (a.k !== k || !col[k]) continue;
    if (cov && cov.data && (k === 'grass' || k === 'campus' || k === 'parking' || k === 'wood')) continue;   // land cover has them
    ctx.fillStyle = col[k]; poly(a.p); ctx.fill();
  }
  for (const q of world.photoGround || []) { ctx.fillStyle = season === 'winter' && q.k !== 'grass' ? P.plaza : q.k === 'grass' ? P.grass : q.col; poly(q.p); ctx.fill(); }
  // parking aisles: asphalt with stall lines either side. Some lots (the one just inside the Utopia Parkway gate)
  // are mapped only as aisles, with no lot outline.
  ctx.lineCap = 'butt';
  for (const r of world.roads) if (r.pa) { ctx.strokeStyle = P.parking; ctx.lineWidth = 17; line(r.p); ctx.stroke(); }
  ctx.strokeStyle = P.line; ctx.lineWidth = 0.15; ctx.beginPath();
  for (const s of parkingStalls(world)) { ctx.moveTo(s.x + s.nx * 2.7, s.z + s.nz * 2.7); ctx.lineTo(s.x + s.nx * 8, s.z + s.nz * 8); }
  ctx.stroke(); ctx.lineCap = 'round';
  // pitches with markings
  for (const a of world.areas) {
    if (!a.k.startsWith('pitch')) continue;
    const sport = a.k.slice(6);
    const o = orientedRect(a.p);
    if (sport === 'tennis' || sport === 'basketball' || sport === 'american_handball') {
      ctx.fillStyle = sport === 'tennis' ? P.court : P.parking; poly(a.p); ctx.fill();
      ctx.save(); ctx.translate(o.cx, o.cz); ctx.rotate(o.ang); ctx.strokeStyle = P.line; ctx.lineWidth = 0.12;
      ctx.strokeRect(-o.hw * 0.8, -o.hd * 0.7, o.hw * 1.6, o.hd * 1.4);
      ctx.beginPath(); ctx.moveTo(0, -o.hd * 0.7); ctx.lineTo(0, o.hd * 0.7); ctx.stroke(); ctx.restore();
      continue;
    }
    if (sport === 'baseball' || sport === 'softball') {
      ctx.fillStyle = P.grass; poly(a.p); ctx.fill();
      // home plate = sharpest corner; infield clay fan toward the centre
      let best = 9, hx = 0, hz = 0; const r = a.p, n = r.length;
      for (let i = 0; i < n; i += 2) {
        const p0 = [(r[(i - 2 + n) % n]), r[(i - 1 + n) % n]], p2 = [r[(i + 2) % n], r[(i + 3) % n]];
        const a1 = Math.atan2(p0[1] - r[i + 1], p0[0] - r[i]), a2 = Math.atan2(p2[1] - r[i + 1], p2[0] - r[i]);
        let d = Math.abs(a1 - a2); if (d > Math.PI) d = 2 * Math.PI - d;
        if (d < best) { best = d; hx = r[i]; hz = r[i + 1]; }
      }
      const dir = Math.atan2(o.cz - hz, o.cx - hx), R0 = sport === 'baseball' ? 29 : 20;
      ctx.fillStyle = P.clay; ctx.beginPath(); ctx.moveTo(hx, hz); ctx.arc(hx, hz, R0, dir - 0.8, dir + 0.8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = P.grass; ctx.beginPath();
      const s = R0 * 0.62; ctx.moveTo(hx + Math.cos(dir) * 2, hz + Math.sin(dir) * 2);
      ctx.lineTo(hx + Math.cos(dir - 0.785) * s, hz + Math.sin(dir - 0.785) * s);
      ctx.lineTo(hx + Math.cos(dir) * s * 1.41, hz + Math.sin(dir) * s * 1.41);
      ctx.lineTo(hx + Math.cos(dir + 0.785) * s, hz + Math.sin(dir + 0.785) * s); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = P.line; ctx.lineWidth = 0.25; ctx.beginPath();
      ctx.moveTo(hx + Math.cos(dir - 0.785) * 120, hz + Math.sin(dir - 0.785) * 120); ctx.lineTo(hx, hz);
      ctx.lineTo(hx + Math.cos(dir + 0.785) * 120, hz + Math.sin(dir + 0.785) * 120); ctx.save(); poly(a.p); ctx.clip(); ctx.stroke(); ctx.restore();
      continue;
    }
    ctx.fillStyle = P.turf; poly(a.p); ctx.fill();
    ctx.save(); ctx.translate(o.cx, o.cz); ctx.rotate(o.ang);
    ctx.fillStyle = 'rgba(0,0,0,0.05)';
    for (let x = -o.hw; x < o.hw; x += 10) ctx.fillRect(x, -o.hd, 5, o.hd * 2);   // mowing stripes
    ctx.strokeStyle = P.line; ctx.lineWidth = 0.18;
    const w = o.hw * 0.94, d = o.hd * 0.92;
    ctx.strokeRect(-w, -d, w * 2, d * 2);
    ctx.beginPath(); ctx.moveTo(0, -d); ctx.lineTo(0, d); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, Math.min(9, d * 0.3), 0, 7); ctx.stroke();
    for (const sx of [-1, 1]) { ctx.strokeRect(sx > 0 ? w - 16 : -w, -d * 0.45, 16, d * 0.9); }
    ctx.restore();
  }
  // roads: sidewalks, then asphalt; paths on top
  for (const r of world.roads) {
    if (r.u || r.k !== 'road' || r.w < 6) continue;
    ctx.strokeStyle = P.sidewalk; ctx.lineWidth = r.w + 4.5; line(r.p); ctx.stroke();
  }
  for (const r of world.roads) {
    if (r.u && !r.pass) continue;
    ctx.strokeStyle = r.k === 'road' ? P.road : r.k === 'steps' ? P.steps : P.path;
    ctx.lineWidth = r.w; line(r.p); ctx.stroke();
  }
  if (season === 'autumn' && !forMap) {
    for (const r of world.roads) {   // centre lines on bigger roads
      if (r.u || r.k !== 'road' || r.w < 9) continue;
      ctx.strokeStyle = '#d9b84a'; ctx.lineWidth = 0.2; ctx.setLineDash([3, 4]); line(r.p); ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  ctx.fillStyle = P.building;
  for (const b of world.buildings) { poly(b.p); ctx.fill(); }
  // fallen leaves under trees
  if (P.leaves.length && !forMap) {
    const t = world.allTrees || [];
    for (let i = 0; i < t.length; i += 4) {
      const n = 22;
      for (let k = 0; k < n; k++) {
        const a = R() * 7, d = Math.sqrt(R()) * 5 * t[i + 2];
        ctx.globalAlpha = 0.25 + R() * 0.35; ctx.fillStyle = P.leaves[Math.floor(R() * P.leaves.length)];
        ctx.beginPath(); ctx.arc(t[i] + Math.cos(a) * d, t[i + 1] + Math.sin(a) * d, 0.22 + R() * 0.4, 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// class grid for scattering: 0 yard, 1 grass, 2 wood, 3 hard, 4 sport, 5 building, 6 water
function classGrid(world) {
  const { x0, z0, step, nx, nz } = world.height, W = (nx - 1) * step, H = (nz - 1) * step;
  const res = 2, cw = Math.ceil(W / res), ch = Math.ceil(H / res);
  const cv = new OffscreenCanvas(cw, ch), ctx = cv.getContext('2d');
  ctx.fillStyle = 'rgb(0,0,0)'; ctx.fillRect(0, 0, cw, ch);
  ctx.setTransform(1 / res, 0, 0, 1 / res, -x0 / res, -z0 / res);
  const poly = (r) => { ctx.beginPath(); ctx.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) ctx.lineTo(r[i], r[i + 1]); ctx.closePath(); };
  const v = (c) => `rgb(${c * 40},0,0)`;
  for (const a of world.areas) {
    const c = a.k === 'grass' ? 1 : a.k === 'wood' ? 2 : a.k === 'parking' || a.k === 'plaza' ? 3
      : a.k === 'water' ? 6 : a.k.startsWith('pitch') || a.k === 'track' || a.k === 'stadium' ? 4 : -1;
    if (c < 0) continue; ctx.fillStyle = v(c); poly(a.p); ctx.fill();
  }
  ctx.strokeStyle = v(3); ctx.lineCap = 'round';
  for (const r of world.roads) {
    if (r.u && !r.pass) continue; ctx.lineWidth = r.w + (r.k === 'road' ? 5 : 1.5);
    ctx.beginPath(); ctx.moveTo(r.p[0], r.p[1]); for (let i = 2; i < r.p.length; i += 2) ctx.lineTo(r.p[i], r.p[i + 1]); ctx.stroke();
  }
  ctx.fillStyle = v(5); for (const b of world.buildings) { poly(b.p); ctx.fill(); }
  const data = ctx.getImageData(0, 0, cw, ch).data;
  return (x, z) => {
    const i = Math.floor((x - x0) / res), j = Math.floor((z - z0) / res);
    if (i < 0 || j < 0 || i >= cw || j >= ch) return 3;
    return Math.round(data[(j * cw + i) * 4] / 40);
  };
}

// ---------- building collision grid ----------
export function makeCollision(world) {
  const cell = 10, grid = new Map();
  const key = (i, j) => i * 100000 + j;
  world.solids.forEach((s, idx) => {
    const r = s.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); b = Math.max(b, r[i]); c = Math.min(c, r[i + 1]); d = Math.max(d, r[i + 1]); }
    for (let i = Math.floor(a / cell); i <= Math.floor(b / cell); i++)
      for (let j = Math.floor(c / cell); j <= Math.floor(d / cell); j++) {
        const k = key(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(idx);
      }
  });
  const near = (x, z) => grid.get(key(Math.floor(x / cell), Math.floor(z / cell))) || [];
  // push a circle (x,z,rad) out of every footprint it overlaps; returns corrected [x,z]
  function resolve(x, z, rad, y) {
    for (let pass = 0; pass < 2; pass++) for (const idx of near(x, z)) {
      const s = world.solids[idx]; if (y > s.top || y + 2.2 < s.base) continue;   // above it, or walking under a passage ceiling
      const r = s.p, inside = pointInRing(x, z, r);
      let bd = 1e9, bx = 0, bz = 0;
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const ax = r[j], az = r[j + 1], ex = r[i] - ax, ez = r[i + 1] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
        const px = ax + ex * t, pz = az + ez * t, d = Math.hypot(x - px, z - pz);
        if (d < bd) { bd = d; bx = px; bz = pz; }
      }
      if (inside) { const d = bd || 1e-3; x = bx + (bx - x) / d * rad; z = bz + (bz - z) / d * rad; }
      else if (bd < rad) { const d = bd || 1e-3; x = bx + (x - bx) / d * rad; z = bz + (z - bz) / d * rad; }
    }
    return [x, z];
  }
  function blocked(x, z, y) {
    for (const idx of near(x, z)) { const s = world.solids[idx]; if (y < s.top && y > s.base - 1 && pointInRing(x, z, s.p)) return true; }
    return false;
  }
  return { resolve, blocked };
}

// ---------- build everything ----------
export function buildWorld(scene, world, detail, height) {
  const D = DETAIL[detail];
  const { x0, z0, step, nx, nz } = world.height;
  world.solids = [];

  // noise texture for fine ground variation
  const N = 128, nd = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { const v = 200 + Math.floor(rnd() * 55); nd.set([v, v, v, 255], i * 4); }
  const noiseTex = new THREE.DataTexture(nd, N, N); noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearFilter; noiseTex.minFilter = THREE.LinearMipmapLinearFilter; noiseTex.generateMipmaps = true; noiseTex.needsUpdate = true;
  U.uNoise.value = noiseTex;

  // --- trees placement first (leaves are painted under them) ---
  const cls = classGrid(world);
  world.cls = cls;
  const campus = world.campus;
  const inCampus = (x, z) => pointInRing(x, z, campus);
  const trees = []; // x, z, scale, type (0 deciduous, 1 conifer)
  // no trees in grandstands: circles around home plates and around field stands
  const clear = [[GATE.x + 6, GATE.z - 10.5, 24], [GATE.x, GATE.z, 26], [-21, -96.5, 12], [-4, -100, 12]];   // gate, fountain plaza, steps
  for (const a of world.areas) {
    if (!a.k.startsWith('pitch') || !pointInRing(a.p[0], a.p[1], world.campus)) continue;
    const sp = a.k.slice(6), o = orientedRect(a.p);
    if (sp === 'baseball' || sp === 'softball') { const [hx, hz] = homePlate(a.p); clear.push([hx, hz, 45]); }
    else if (/soccer|lacrosse|football/.test(sp)) clear.push([o.cx, o.cz, Math.max(o.hw, o.hd) + 22]);
  }
  const open = (x, z) => clear.every(([cx, cz, r]) => Math.hypot(x - cx, z - cz) > r);
  const keep = (x, z) => { const c = cls(x, z); return c <= 2 && open(x, z); };
  const dens = D.trees;
  if (world.canopy) {   // measured trees: NYC street tree census + crowns found in the 2017 canopy map (tools/bake.py)
    const cn = world.canopy;
    for (let i = 0; i < cn.length; i += 4) {
      const x = cn[i] / 10, z = cn[i + 1] / 10, r = cn[i + 2] / 10;
      if (cls(x, z) === 5 || !open(x, z) || rnd() > dens * (r > 4 ? 1.3 : 1)) continue;   // low detail keeps fewer, big ones first
      trees.push(x, z, Math.max(0.45, r / 4.5) * (0.9 + rnd() * 0.2), cn[i + 3]);
    }
  }
  if (!world.canopy) for (let i = 0; i < world.trees.length; i += 2) {
    const x = world.trees[i], z = world.trees[i + 1];
    if (cls(x, z) !== 5 && open(x, z)) trees.push(x, z, 0.8 + rnd() * 0.5, rnd() < 0.15 ? 1 : 0);
  }
  if (!world.canopy) {
  for (let x = x0 + 4; x < x0 + (nx - 1) * step; x += 7) for (let z = z0 + 4; z < z0 + (nz - 1) * step; z += 7) {
    const jx = x + (rnd() - 0.5) * 6, jz = z + (rnd() - 0.5) * 6, c = cls(jx, jz);
    if (c > 2 || !open(jx, jz)) continue;
    const grove = vnoise(jx / 45, jz / 45);
    const inC = inCampus(jx, jz);
    let p = c === 2 ? 0.75 : inC ? (grove > 0.62 ? 0.5 : grove > 0.45 ? 0.12 : 0.02) : (grove > 0.55 ? 0.22 : 0.07);
    if (rnd() < p * dens && cls(jx + 3, jz) <= 2 && cls(jx - 3, jz) <= 2 && cls(jx, jz + 3) <= 2 && cls(jx, jz - 3) <= 2)
      trees.push(jx, jz, (inC ? 0.85 : 0.7) + rnd() * 0.55, rnd() < (inC ? 0.14 : 0.1) ? 1 : 0);
  }
  for (const r of world.roads) {   // street trees on residential roads
    if (r.k !== 'road' || r.w > 10 || r.u || rnd() > dens) continue;
    for (let i = 0; i < r.p.length - 2; i += 2) {
      const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3], L = Math.hypot(bx - ax, bz - az);
      const nxv = -(bz - az) / (L || 1), nzv = (bx - ax) / (L || 1);
      for (let s = 6; s < L; s += 13) for (const side of [-1, 1]) {
        const x = ax + (bx - ax) * s / L + nxv * side * (r.w / 2 + 3.2), z = az + (bz - az) * s / L + nzv * side * (r.w / 2 + 3.2);
        if (keep(x, z) && rnd() < 0.7) trees.push(x, z, 0.7 + rnd() * 0.45, 0);
      }
    }
  }
  }
  world.allTrees = trees;

  // --- terrain mesh ---
  const W = (nx - 1) * step, H = (nz - 1) * step;
  const tg = new THREE.BufferGeometry();
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i; pos[k * 3] = x0 + i * step; pos[k * 3 + 1] = world.heights[k] / 100 - 0.05; pos[k * 3 + 2] = z0 + j * step;
    uv[k * 2] = i / (nx - 1); uv[k * 2 + 1] = 1 - j / (nz - 1);
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6); let q = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; idx.set([a, c, b, b, c, d], q); q += 6;
  }
  tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  tg.setIndex(new THREE.BufferAttribute(idx, 1)); tg.computeVertexNormals();
  const gcv = document.createElement('canvas'); gcv.width = gcv.height = D.ground;
  const groundTex = new THREE.CanvasTexture(gcv); groundTex.colorSpace = THREE.SRGBColorSpace;
  groundTex.anisotropy = 8;
  const groundMat = new THREE.MeshLambertMaterial({ map: groundTex });
  groundMat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = U.uNoise;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; varying vec3 vWP;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float nA = texture2D(uNoise, vWP.xz / 2.3).r, nB = texture2D(uNoise, vWP.xz / 19.0).r;
        diffuseColor.rgb *= 0.55 + 0.5 * (nA * 0.45 + nB * 0.55);`);
  };
  const terrain = new THREE.Mesh(tg, groundMat); terrain.receiveShadow = true; scene.add(terrain);
  // skirt beyond the data so the horizon is ground, not void
  const skirt = new THREE.Mesh(new THREE.RingGeometry(900, 9000, 48, 1).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: '#8b8f70' }));
  skirt.position.y = -18; scene.add(skirt);

  // --- buildings in 250 m chunks ---
  const bmat = patchMat(new THREE.MeshLambertMaterial({ vertexColors: true }), { facade: true });
  const chunks = new Map();
  const chunkOf = (x, z) => { const k = `${Math.floor(x / 250)},${Math.floor(z / 250)}`; if (!chunks.has(k)) chunks.set(k, new GB()); return chunks.get(k); };
  const C = (h) => new THREE.Color(h);
  const campusWalls = ['#cdb48c', '#c9ae86', '#d3bf9c', '#c2a67f'].map(C);
  const houseWalls = ['#a65a44', '#b56a4c', '#c8b79a', '#e0d9cb', '#9b8f84', '#d8c6a4', '#8e5040', '#b9a58a'].map(C);
  const bigWalls = ['#b8a58a', '#aaa39a', '#c4b59c', '#9e958a'].map(C);
  const houseRoofs = ['#5a4f4a', '#6b5248', '#4f5359', '#7a6a5a', '#5d5550'].map(C);
  const flatRoof = C('#8f8a82');
  // Archways: passages through buildings (baked from OSM building_passage / covered / tunnel footways inside a
  // building, plus "passages" in data/overrides.json). Each cuts a band w wide along A->B: the building is split
  // into the pieces either side (and before/after if the passage stops inside), while the band keeps only the floors
  // above h metres. Floors are level: the higher ground at either end, or a stair top / archway they open onto.
  const levels = planLevels(world, height);
  const passByB = new Map(); for (const q of world.passages || []) passByB.set(q.bid, q);
  const HOUSE = new Set(['house', 'residential', 'detached', 'semidetached_house', 'terrace', 'garage', 'garages', 'shed']);
  const stone = C('#d9cfbb'), M4 = new THREE.Matrix4();
  const arch = (g, x, z, ro, w, y0, hh) => {   // stone spandrel with a semicircular opening w wide; top meets the ceiling
    const R = w / 2, sh = new THREE.Shape(); sh.moveTo(-R - 0.3, 0); sh.lineTo(-R, 0); sh.absarc(0, 0, R, Math.PI, 0, true); sh.lineTo(R + 0.3, 0); sh.lineTo(R + 0.3, R + 0.35); sh.lineTo(-R - 0.3, R + 0.35); sh.closePath();
    g.add(new THREE.ExtrudeGeometry(sh, { depth: 0.75, bevelEnabled: false, curveSegments: 12 }).translate(0, 0, -0.375), M4.makeRotationY(ro).setPosition(x, y0 + hh - R - 0.35, z), stone);
  };
  const pier = (g, x, z, ro, y0, hh) => g.add(new THREE.BoxGeometry(0.9, hh, 0.9), M4.makeRotationY(ro).setPosition(x, y0 + hh / 2, z), stone);
  function cutPassage(b, q, g, wallC, kind) {
    const [ax, az, bx, bz] = q.p, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
    const lx = uz, lz = -ux, hw = q.w / 2, F = q.F, top = b.b + b.h, ro = Math.atan2(ux, uz);
    const T = (x, z) => (x - ax) * lx + (z - az) * lz, S = (x, z) => (x - ax) * ux + (z - az) * uz;
    const band = clipHalf(clipHalf(b.p, (x, z) => hw - T(x, z)), (x, z) => hw + T(x, z));
    const mid = clipHalf(clipHalf(band, S), (x, z) => L - S(x, z));
    const big = (r) => r.length >= 6 && Math.abs(signedArea(r)) > 1;
    const sides = { left: clipHalf(b.p, (x, z) => T(x, z) - hw), right: clipHalf(b.p, (x, z) => -T(x, z) - hw) };
    const pieces = [clipHalf(band, (x, z) => -S(x, z)), clipHalf(band, (x, z) => S(x, z) - L)].filter(big);
    const open = {};
    for (const [k, r] of Object.entries(sides)) {   // a strip thinner than 1.2 m is just the outer wall: make it an arcade
      if (!big(r)) { open[k] = true; continue; }
      if (Math.abs(signedArea(r)) / Math.max(1, L) < 1.2) open[k] = true; else pieces.push(r);
    }
    if (!big(mid)) return null;
    let s0 = 1e9, s1 = -1e9; for (let i = 0; i < mid.length; i += 2) { const sv = S(mid[i], mid[i + 1]); s0 = Math.min(s0, sv); s1 = Math.max(s1, sv); }
    // over the passage: upper floors, ceiling; under its floor: solid plinth down to the ground
    g.walls(mid, F + q.h, top, wallC, kind); g.flat(mid, top, C(CAMPUS_ROOF)); g.flat(mid, F + q.h, C('#bdb3a2'), true);
    if (F > b.b - 3 + 0.1) g.walls(mid, b.b - 3, F, stone, 0);
    g.flat(mid, F + 0.03, C('#b4aa9b'));
    world.solids.push({ p: mid, base: F + q.h, top }, { p: mid, base: b.b - 3, top: F });
    world.floors.push({ p: mid, y: F });
    const P = (sv, tv) => [ax + ux * sv + lx * tv, az + uz * sv + lz * tv];
    // arches where the passage meets the outside; a back wall with doors where it stops inside
    const ends = [[s0, -1], [s1, 1]];
    for (const [sv, dir] of ends) {
      const [x, z] = P(sv, 0), outside = !pointInRing(...P(sv + dir * 1.5, 0), b.p);
      if (outside) {
        arch(g, x, z, ro, q.w - 0.6, F, q.h);
        for (const sd of [-1, 1]) { const [px, pz] = P(sv, sd * (hw - 0.15)); pier(g, px, pz, ro, F, q.h); }
      } else {
        const [px, pz] = P(sv - dir * 0.2, 0);
        g.add(new THREE.BoxGeometry(2.6, 2.8, 0.2), M4.makeRotationY(ro).setPosition(px, F + 1.4, pz), C('#33373b'));
      }
    }
    for (const [k, sd] of [['left', 1], ['right', -1]]) {   // open side: arcade of piers and arches
      if (!open[k]) continue;
      const n = Math.max(2, Math.round((s1 - s0) / 4.2));
      for (let i = 0; i <= n; i++) { const [x, z] = P(s0 + (s1 - s0) * i / n, sd * (hw - 0.45)); pier(g, x, z, ro, F, q.h); }
      for (let i = 0; i < n; i++) { const [x, z] = P(s0 + (s1 - s0) * (i + 0.5) / n, sd * (hw - 0.45)); arch(g, x, z, ro + Math.PI / 2, (s1 - s0) / n - 0.9, F, q.h); }
    }
    if (q.door) {   // doors on the left wall, e.g. into Marillac Hall
      const sv = s0 + (s1 - s0) * 0.6, [x, z] = P(sv, hw - 0.1), rl = ro + Math.PI / 2;
      g.add(new THREE.BoxGeometry(3.2, 3.0, 0.25), M4.makeRotationY(rl).setPosition(x, F + 1.5, z), C('#ddd5c4'));
      g.add(new THREE.BoxGeometry(2.6, 2.6, 0.3), M4.makeRotationY(rl).setPosition(x - lx * 0.05, F + 1.3, z - lz * 0.05), C('#3d4a52'));
      (world.passageSigns ||= []).push({ text: q.door, x: x - lx * 0.2, y: F + 3.3, z: z - lz * 0.2, rot: rl + Math.PI });
    }
    return pieces;
  }
  for (const b of world.buildings) {
    const r0 = b.p; let cx = 0, cz = 0; const n = r0.length / 2;
    for (let i = 0; i < r0.length; i += 2) { cx += r0[i]; cz += r0[i + 1]; }
    cx /= n; cz /= n;
    if (b.b == null) { const hs = []; for (let i = 0; i < r0.length; i += 2) hs.push(height(r0[i], r0[i + 1])); hs.sort((a, c) => a - c); b.b = hs[0]; }
    const g = chunkOf(cx, cz), inC = inCampus(cx, cz), st = CAMPUS[b.id];
    const sx = st || { wall: '#cdb592', kind: 1 };
    if (st && st.name && !b.n) b.n = st.name;
    if (PHOTO_NAMES[b.id]) b.n = PHOTO_NAMES[b.id];   // names read off the signs in the user's photos
    const lift = b.mh || 0, y0 = lift ? b.b + lift : b.b - 3;   // min_height: raised building (bridge, canopy)
    const area0 = Math.abs(signedArea(r0));
    const house = !inC && !st && (HOUSE.has(b.t) || (b.t === 'yes' && area0 < 160 && b.h <= 10));
    const wallC = b.color ? C(b.color) : st || inC ? C(sx.wall) : house ? pick(houseWalls) : pick(bigWalls);
    const q = passByB.get(b.id);
    const pieces = q ? cutPassage(b, q, g, wallC, st || inC ? sx.kind : 1) || [r0] : [r0];
    let first = true;
    for (const r of pieces) {   // collision: the largest piece carries the building's name and id (labels, O key)
      world.solids.push({ p: r, base: lift ? b.b + lift : b.b, top: b.b + b.h, ...(first ? { id: b.id, n: b.n, h: b.h } : {}) });
      first = false;
    }
    b.pieces = pieces;
    if (LANDMARK_IDS.has(b.id) || PHOTO_IDS.has(b.id) || b.parts) continue;   // landmarks are modelled in landmarks.js; parts drawn below
    const roofC = C(sx.roofCol || CAMPUS_ROOF), hRoof = pick(houseRoofs);
    if (b.rf && !q && !lift && !house) {   // measured roof levels (NYC 3D Model; flat faces only, so houses keep pitched roofs)
      g.roofFaces(b.rf, y0, wallC, st || inC ? sx.kind : house ? 2 : 1, st || inC ? roofC : flatRoof, st || inC ? roofC : hRoof);
      continue;
    }
    for (const r of pieces) {
      const area = Math.abs(signedArea(r));
      if (lift) { g.walls(r, y0, b.b + b.h, wallC, sx.kind); g.flat(r, b.b + b.h, roofC); g.flat(r, y0, C('#bdb3a2'), true); continue; }
      if (st || inC) {
        if ((b.roof || sx.roof) === 'hip' && !q) {
          const o = orientedRect(r), rh = sx.rise || Math.min(6, o.hd * 0.55);
          g.walls(r, y0, b.b + b.h - rh, wallC, sx.kind); g.hipAxis(r, b.b + b.h - rh, b.b + b.h, roofC);
        } else {
          g.walls(r, y0, b.b + b.h, wallC, sx.kind); g.flat(r, b.b + b.h, roofC);
          if (b.h > 6 && area > 300) g.walls(r, b.b + b.h, b.b + b.h + 0.9, wallC.clone().multiplyScalar(1.05), 0);   // parapet
        }
      } else if (b.roof === 'hip' || (house && b.roof !== 'flat')) {
        const roofH = Math.min(3.2, Math.sqrt(area) * 0.3);
        g.walls(r, y0, b.b + b.h - roofH, wallC, house ? 2 : 1);
        if (r.length <= 20 || b.roof === 'hip') g.hip(r, b.b + b.h - roofH, b.b + b.h, hRoof);
        else g.flat(r, b.b + b.h - roofH, hRoof);
      } else {
        g.walls(r, y0, b.b + b.h, wallC, house ? 2 : 1);
        g.flat(r, b.b + b.h, flatRoof);
      }
    }
  }
  // building:part blocks (OSM Simple 3D Buildings): from min_height to height above the parent's ground
  for (const pt of world.parts || []) {
    const r = pt.p; let cx = 0, cz = 0; for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i + 1]; } cx /= r.length / 2; cz /= r.length / 2;
    const g = chunkOf(cx, cz), inC = inCampus(cx, cz), st = CAMPUS[pt.parent] || { wall: '#cdb592', kind: 1 };
    const y0 = pt.mh > 0 ? pt.b + pt.mh : pt.b - 3, wallC = C(st.wall);
    g.walls(r, y0, pt.b + pt.h, wallC, inC ? st.kind : 1); g.flat(r, pt.b + pt.h, C(CAMPUS_ROOF));
    if (pt.mh > 0) g.flat(r, y0, C('#bdb3a2'), true);
    world.solids.push({ p: r, base: pt.mh > 0 ? pt.b + pt.mh : pt.b, top: pt.b + pt.h });
  }
  world.paved = pavedIndex();
  buildStairs(world, height, chunkOf, C);
  // landmarks + fields go into the same chunks / material
  const lm = buildLandmarks({ world, height, chunkOf, GB, C, scene, U });
  world.landmarks = lm.landmarks; world.spawn = lm.spawn;
  world.solids.push(...lm.solids);
  buildFields(world, height, chunkOf, C);
  buildRoads(scene, world, height);
  buildDetails(scene, world, height, chunkOf, C);
  buildParking(scene, world, height);
  for (const g of chunks.values()) { const m = g.mesh(bmat); if (m) scene.add(m); }

  // --- trees: instanced ---
  const treeCount = trees.length / 4;
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 4.2, 5).translate(0, 2.1, 0);
  const blobs = [[0, 6.6, 0, 2.9], [1.7, 5.6, 0.9, 2.1], [-1.5, 5.8, -0.9, 2.2], [0.3, 8.2, -0.4, 2.0], [-0.6, 5.4, 1.6, 1.8]]
    .map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, D.trees < 1 ? 0 : 1).translate(x, y, z));   // low/medium: 20-face blobs (13k measured trees)
  const crownGeo = mergeGeometries(blobs);
  const coniferGeo = mergeGeometries([[0, 3.2, 3.0, 4.6], [0, 6.2, 2.3, 4.0], [0, 8.8, 1.5, 3.4]]
    .map(([x, y, r, h]) => new THREE.ConeGeometry(r, h, 7).translate(x, y, 0)));
  const bare = mergeGeometries([
    new THREE.CylinderGeometry(0.08, 0.2, 5.5, 4).translate(0, 6, 0),
    ...[0, 1.3, 2.5, 3.8, 5.1].map((a, i) => new THREE.CylinderGeometry(0.04, 0.12, 4.2, 4)
      .translate(0, 2.1, 0).rotateZ(0.65 + (i % 2) * 0.25).rotateY(a).translate(0, 4 + (i % 3) * 0.8, 0)),
  ]);
  const treeMat = patchMat(new THREE.MeshLambertMaterial({ flatShading: true }));
  const trunkMat = new THREE.MeshLambertMaterial({ color: '#5b4a3e' });
  const nDec = trees.filter((_, i) => i % 4 === 3 && trees[i] === 0).length, nCon = treeCount - nDec;
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crowns = new THREE.InstancedMesh(crownGeo, treeMat, nDec);
  const branches = new THREE.InstancedMesh(bare, trunkMat, nDec);
  const conifers = new THREE.InstancedMesh(coniferGeo, treeMat, nCon);
  const m4 = new THREE.Matrix4(), qn = new THREE.Quaternion(), e = new THREE.Euler(), v3 = new THREE.Vector3(), sc = new THREE.Vector3();
  let iD = 0, iC = 0; const decInfo = [];
  for (let i = 0; i < treeCount; i++) {
    const x = trees[i * 4], z = trees[i * 4 + 1], s = trees[i * 4 + 2], type = trees[i * 4 + 3];
    e.set(0, rnd() * 6.28, 0); qn.setFromEuler(e); v3.set(x, height(x, z) - 0.2, z); sc.set(s, s * (0.9 + rnd() * 0.25), s);
    m4.compose(v3, qn, sc); trunks.setMatrixAt(i, m4);
    if (type === 0) { crowns.setMatrixAt(iD, m4); branches.setMatrixAt(iD, m4); decInfo.push(rnd()); iD++; }
    else { conifers.setMatrixAt(iC, m4); conifers.setColorAt(iC, new THREE.Color().setHSL(0.27 + rnd() * 0.06, 0.32, 0.22 + rnd() * 0.06)); iC++; }
  }
  for (const m of [trunks, crowns, branches, conifers]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }
  branches.receiveShadow = false;
  const autumnCols = ['#b8402a', '#c9512b', '#d9792b', '#e08f2e', '#e0ad3a', '#c99a32', '#8f4a26', '#a83a2c', '#6d7d3a', '#d4a23e'].map(C);
  world.setTreeSeason = (season) => {
    const winter = season === 'winter';
    crowns.visible = !winter; branches.visible = winter;
    if (!winter) {
      decInfo.forEach((r, i) => {
        const c = autumnCols[Math.floor(r * autumnCols.length)].clone();
        c.offsetHSL((hash2(i, 3) - 0.5) * 0.03, (hash2(i, 5) - 0.5) * 0.1, (hash2(i, 7) - 0.5) * 0.08);
        crowns.setColorAt(i, c);
      });
      crowns.instanceColor.needsUpdate = true;
    }
  };

  // --- benches (OSM + along campus paths) ---
  const benches = [];
  for (let i = 0; i < world.benches.length; i += 2) benches.push({ x: world.benches[i], z: world.benches[i + 1], yaw: rnd() * 6.28 });
  benches.push(...(world.extraBenches || []));
  for (const r of world.roads) {
    if (r.k !== 'path' || r.u) continue;
    for (let i = 0; i < r.p.length - 2; i += 2) {
      const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3], L = Math.hypot(bx - ax, bz - az);
      if (L < 18) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L;
      for (let s = 9; s < L - 4; s += 26) {
        const side = ((i / 2 + s) % 2) ? 1 : -1, off = r.w / 2 + 1.0;
        const x = ax + dx * s - dz * side * off, z = az + dz * s + dx * side * off;
        if (!inCampus(x, z) || cls(x, z) > 2 || cls(x - dz * side * 1.5, z + dx * side * 1.5) > 2) continue;
        // seat faces the path: forward vector (dz*side, -dx*side)
        benches.push({ x, z, yaw: Math.atan2(dz * side, -dx * side) });
      }
    }
  }
  // honey-coloured slats on black iron ends, as in the user's plaza photos
  const tint = (geo, col) => { const c = C(col), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); return geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); };
  const slat = (w, h, d, x, y, z) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), '#c99a5b'), iron = (w, h, d, x, y, z) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), '#1b1c1f');
  const benchGeo = mergeGeometries([
    slat(1.8, 0.05, 0.2, 0, 0.45, 0.12), slat(1.8, 0.05, 0.2, 0, 0.45, -0.1), slat(1.8, 0.16, 0.04, 0, 0.62, -0.22), slat(1.8, 0.16, 0.04, 0, 0.82, -0.24),
    ...[-0.86, 0.86].flatMap((x) => [iron(0.06, 0.45, 0.07, x, 0.225, 0.2), iron(0.06, 0.92, 0.07, x, 0.46, -0.24), iron(0.06, 0.05, 0.48, x, 0.66, 0)]),
  ]);
  const benchMesh = new THREE.InstancedMesh(benchGeo, patchMat(new THREE.MeshLambertMaterial({ vertexColors: true })), benches.length);
  benches.forEach((b, i) => {
    b.y = Math.max(height(b.x, b.z), world.paved.at(b.x, b.z));
    e.set(0, b.yaw, 0); qn.setFromEuler(e); m4.compose(v3.set(b.x, b.y, b.z), qn, sc.set(1, 1, 1));
    benchMesh.setMatrixAt(i, m4);
  });
  benchMesh.castShadow = benchMesh.receiveShadow = true; scene.add(benchMesh);
  world.benchList = benches;

  // --- ground paint (season dependent) ---
  const gctx = gcv.getContext('2d');
  world.setGroundSeason = (season) => { paintGround(gctx, world, season, D.ground); groundTex.needsUpdate = true; skirt.material.color.set(season === 'winter' ? '#dfe5ec' : '#8b8f70'); };
  world.terrain = terrain;
  return world;
}

// home plate = the sharpest corner of a diamond-shaped pitch polygon
function homePlate(r) {
  let best = 9, hx = 0, hz = 0; const n = r.length;
  for (let i = 0; i < n; i += 2) {
    const a1 = Math.atan2(r[(i - 1 + n) % n] - r[i + 1], r[(i - 2 + n) % n] - r[i]), a2 = Math.atan2(r[(i + 3) % n] - r[i + 1], r[(i + 2) % n] - r[i]);
    let d = Math.abs(a1 - a2); if (d > Math.PI) d = 2 * Math.PI - d;
    if (d < best) { best = d; hx = r[i]; hz = r[i + 1]; }
  }
  return [hx, hz];
}

// Stadiums: grandstands, roofs, press boxes, dugouts, fences, scoreboards, goals and light towers.
// Roads, walks and pavers are drawn a little above the terrain. This keeps their triangles in 4 m cells so the walker
// can stand on the surface that is drawn: add(flat xyz list), at(x, z) gives the highest one there (or -Infinity).
export function pavedIndex() {
  const S = 4, cells = new Map(), key = (i, j) => i * 65536 + j;
  return {
    add(p) {
      for (let i = 0; i < p.length; i += 9) {
        const t = p.slice(i, i + 9), x0 = Math.min(t[0], t[3], t[6]), x1 = Math.max(t[0], t[3], t[6]), z0 = Math.min(t[2], t[5], t[8]), z1 = Math.max(t[2], t[5], t[8]);
        for (let a = Math.floor(x0 / S); a <= Math.floor(x1 / S); a++) for (let b = Math.floor(z0 / S); b <= Math.floor(z1 / S); b++) {
          const k = key(a, b), c = cells.get(k); if (c) c.push(t); else cells.set(k, [t]);
        }
      }
    },
    at(x, z) {
      let y = -Infinity;
      for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of cells.get(key(Math.floor(x / S), Math.floor(z / S))) || []) {
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-9) continue;
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, w = 1 - u - v;
        if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) y = Math.max(y, u * ay + v * by + w * cy);
      }
      return y;
    },
  };
}

function buildFields(world, height, chunkOf, C) {
  const seat = C('#a9adb3'), seatRed = C('#b0283a'), steel = C('#6d7177'), dark = C('#3c4046'), white = C('#eeeeea'),
    fence = C('#2f4a3a'), brick = C('#9b5a3e'), board = C('#202326');
  const m = new THREE.Matrix4();
  const box = (g, w, h, d, x, y, z, rot, col) => g.add(new THREE.BoxGeometry(w, h, d), m.makeRotationY(rot).setPosition(x, y + h / 2, z), col);
  const pole = (g, x, z, h = 24) => { const y = height(x, z); g.add(new THREE.CylinderGeometry(0.25, 0.35, h, 6), m.makeTranslation(x, y + h / 2, z), steel); box(g, 3.5, 2.2, 0.6, x, y + h, z, Math.atan2(-x, -z), dark); };
  const solid = (pts, y, top) => world.solids.push({ p: pts, base: y - 1, top });
  const scoreboard = (g, x, z, rot, w = 12) => {
    const y = height(x, z);
    for (const s of [-w / 3, w / 3]) box(g, 0.5, 5, 0.5, x + Math.cos(rot) * s, y, z - Math.sin(rot) * s, rot, steel);
    box(g, w, 5.5, 0.8, x, y + 5, z, rot, board); box(g, w + 0.4, 0.8, 1, x, y + 10.5, z, rot, seatRed);
    solid([x - 1, z - 1, x + 1, z - 1, x + 1, z + 1, x - 1, z + 1], y, y + 11);
  };
  // rows of seats rising away from a line: centre (x,z), facing angle rot (towards the field), length len
  const stand = (g, x, z, rot, len, rows, roof) => {
    const y = height(x, z), fx = Math.sin(rot), fz = Math.cos(rot);
    for (let k = 0; k < rows; k++) {
      const bx = x - fx * k * 0.85, bz = z - fz * k * 0.85;
      box(g, len, 0.45 + k * 0.45, 0.85, bx, y, bz, rot, k % 2 ? seat : seatRed);
    }
    const bx = x - fx * rows * 0.85, bz = z - fz * rows * 0.85;
    box(g, len, rows * 0.45 + 2.5, 0.4, bx, y, bz, rot, steel);
    if (roof) {
      const ry = y + rows * 0.45 + 4.5, mx = x - fx * rows * 0.45, mz = z - fz * rows * 0.45;
      box(g, len + 2, 0.4, rows * 0.85 + 3, mx, ry, mz, rot, white);
      for (const s of [-len / 2, 0, len / 2]) box(g, 0.35, ry - y, 0.35, bx + Math.cos(rot) * s, y, bz - Math.sin(rot) * s, rot, steel);
      box(g, Math.min(16, len * 0.4), 3, 4, bx - fx * 2, ry, bz - fz * 2, rot, white);   // press box on the roof
    }
    const c = Math.cos(rot), s = Math.sin(rot), L = len / 2, D = rows * 0.85 + 0.5;
    solid([x - c * L, z + s * L, x + c * L, z - s * L, x + c * L - fx * D, z - s * L - fz * D, x - c * L - fx * D, z + s * L - fz * D], y, y + 12);
  };
  for (const a of world.areas) {
    if (!a.k.startsWith('pitch') || !pointInRing(a.p[0], a.p[1], world.campus)) continue;
    const sport = a.k.slice(6), o = orientedRect(a.p), g = chunkOf(o.cx, o.cz);
    if (sport === 'baseball' || sport === 'softball') {
      const [hx, hz] = homePlate(a.p), dir = Math.atan2(o.cx - hx, o.cz - hz), big = Math.hypot(o.hw, o.hd) > 60;
      // grandstand in sections on an arc behind home plate, facing the diamond
      const R0 = big ? 24 : 16, secs = big ? 7 : 3;
      for (let i = 0; i < secs; i++) {
        const a2 = dir + Math.PI + (i - (secs - 1) / 2) * 0.32, x = hx + Math.sin(a2) * R0, z = hz + Math.cos(a2) * R0;
        stand(g, x, z, a2 + Math.PI, R0 * 0.33, big ? 10 : 5, big);
      }
      for (const sd of [-1, 1]) {   // dugouts along the baselines
        const a2 = dir + sd * 0.785, x = hx + Math.sin(a2) * 22 + Math.sin(a2 + sd * Math.PI / 2) * 9, z = hz + Math.cos(a2) * 22 + Math.cos(a2 + sd * Math.PI / 2) * 9;
        box(g, 14, 2.4, 3, x, height(x, z) - 1, z, a2 + Math.PI / 2, brick);
      }
      // outfield wall along the far edges of the pitch
      const r = a.p, n = r.length, far = big ? 70 : 45;
      for (let i = 0; i < n; i += 2) {
        const j = (i + 2) % n, ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1];
        if (Math.hypot(ax - hx, az - hz) < far || Math.hypot(bx - hx, bz - hz) < far) continue;
        const L = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2;
        box(g, L + 0.3, 3, 0.4, mx, height(mx, mz), mz, Math.atan2(-(bz - az), bx - ax), fence);
      }
      const sx = hx + Math.sin(dir) * (big ? 125 : 75), sz = hz + Math.cos(dir) * (big ? 125 : 75);
      scoreboard(g, sx, sz, dir + Math.PI, big ? 14 : 8);
      for (const k of [-1.1, -0.45, 0.45, 1.1]) pole(g, hx + Math.sin(dir + k) * (big ? 95 : 60), hz + Math.cos(dir + k) * (big ? 95 : 60), big ? 26 : 18);
      continue;
    }
    if (sport === 'tennis') {
      const c = Math.cos(o.ang), s = Math.sin(o.ang);
      box(g, 0.08, 1.0, o.hd * 1.5, o.cx, height(o.cx, o.cz), o.cz, -o.ang, dark);
      box(g, 0.1, 0.08, o.hd * 1.5, o.cx, height(o.cx, o.cz) + 0.95, o.cz, -o.ang, white);
      continue;
    }
    if (!/soccer|lacrosse|football|multi/.test(sport)) continue;
    // field: goals at both ends, a covered grandstand on one long side, scoreboard behind a goal, light towers
    const c = Math.cos(o.ang), s = Math.sin(o.ang), at = (u, v) => [o.cx + u * c - v * s, o.cz + u * s + v * c];
    for (const e of [-1, 1]) {
      const [gx, gz] = at(e * (o.hw * 0.94), 0), gy = height(gx, gz), gw = sport === 'lacrosse' ? 1.8 : 7.3, gh = sport === 'lacrosse' ? 1.8 : 2.44;
      for (const v of [-gw / 2, gw / 2]) { const [px, pz] = at(e * o.hw * 0.94, v); box(g, 0.12, gh, 0.12, px, gy, pz, -o.ang, white); }
      box(g, 0.12, 0.12, gw, gx, gy + gh, gz, -o.ang, white);
    }
    const stadium = world.areas.find((b) => b.k === 'stadium' && pointInRing(o.cx, o.cz, b.p));
    const edge = stadium ? orientedRect(stadium.p).hd + 2 : o.hd + 6;
    const [sx, sz] = at(0, -edge), rot = Math.atan2(-s, c) + Math.PI / 2;
    stand(g, sx, sz, Math.atan2(o.cx - sx, o.cz - sz), Math.min(o.hw * 1.3, 75), 12, true);
    const far = Math.hypot(at(o.hw, 0)[0] - 95, at(o.hw, 0)[1] + 278) < 25 ? -1 : 1;   // Belson: not on the plaza side (its wall and banners are there)
    const [bx, bz] = at(far * (o.hw + (stadium ? 22 : 12)), 0); scoreboard(g, bx, bz, Math.atan2(o.cx - bx, o.cz - bz) , 12);
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const [px, pz] = at(u * (o.hw + 8), v * (edge + 6)); pole(g, px, pz); }
  }
}

// Real stairs for campus 'steps' ways that drop at least half a metre: flights of up to 5 risers (16 cm or so,
// 40 cm treads) separated by landings, stone blocks down to the ground. world.stairY(x, z, margin) gives the
// stair surface under a point (or -Infinity) so the player walks on the treads.
// Levels where archways and stairs meet. Archway floors are flat at the higher ground just outside either end;
// a stair end within 3.5 m of an archway end starts at that floor, and an archway that opens onto a stair top takes
// the stair top's level. A square landing joins them.
function planLevels(world, height) {
  const P = world.passages || [], steps = world.roads.filter((r) => r.k === 'steps' && pointInRing(r.p[0], r.p[1], world.campus));
  world.floors = [];
  for (const q of P) {
    const [ax, az, bx, bz] = q.p, L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L;
    q.F = Math.max(height(ax - ux * 2, az - uz * 2), height(bx + ux * 2, bz + uz * 2));
    q.ends = [[ax, az], [bx, bz]];
  }
  const near = (x, z, q) => q.ends.some(([px, pz]) => Math.hypot(px - x, pz - z) < 3.5);
  for (const r of steps) {
    const n = r.p.length; let hA = height(r.p[0], r.p[1]), hB = height(r.p[n - 2], r.p[n - 1]);
    for (const q of P) { if (near(r.p[0], r.p[1], q)) hA = Math.max(hA, q.F); if (near(r.p[n - 2], r.p[n - 1], q)) hB = Math.max(hB, q.F); }
    r.hA = hA; r.hB = hB;
  }
  for (const q of P) for (const r of steps) {
    const n = r.p.length, [tx, tz, th] = r.hA >= r.hB ? [r.p[0], r.p[1], r.hA] : [r.p[n - 2], r.p[n - 1], r.hB];
    if (near(tx, tz, q)) q.F = Math.max(q.F, th);
  }
  for (const r of steps) {   // landing at a stair top that meets an archway
    const n = r.p.length, [tx, tz, th] = r.hA >= r.hB ? [r.p[0], r.p[1], r.hA] : [r.p[n - 2], r.p[n - 1], r.hB];
    if (P.some((q) => near(tx, tz, q))) { r.landing = [tx, tz, th]; world.floors.push({ p: [tx - 3.2, tz - 3.2, tx + 3.2, tz - 3.2, tx + 3.2, tz + 3.2, tx - 3.2, tz + 3.2], y: th }); }
  }
}

function buildStairs(world, height, chunkOf, C) {
  const stairs = [], stone = C('#c9c2b5'), nose = C('#ddd7cb'), M = new THREE.Matrix4();
  for (const r of world.roads) {
    if (r.k !== 'steps' || !pointInRing(r.p[0], r.p[1], world.campus)) continue;
    let ax = r.p[0], az = r.p[1], bx = r.p[r.p.length - 2], bz = r.p[r.p.length - 1];
    let hT = r.hA ?? height(ax, az), hB = r.hB ?? height(bx, bz);
    if (hB > hT) { [ax, az, bx, bz] = [bx, bz, ax, az]; [hT, hB] = [hB, hT]; }   // a = top
    const D = hT - hB, L = Math.hypot(bx - ax, bz - az); if (D < 0.5 || L < 3) continue;
    const n = Math.max(3, Math.round(D / 0.16)), rise = D / n, tread = Math.min(0.4, L / (n + 1));
    const nf = Math.ceil(n / 5), land = (L - n * tread) / (nf + 1), w = r.w / 10 > 1 ? r.w / 10 : r.w;
    // profile: list of [s0, s1, h]
    const prof = []; let s = 0, h = hT, left = n;
    for (let f = 0; f <= nf; f++) {
      prof.push([s, s + land, h]); s += land;
      if (f === nf) break;
      const k = Math.ceil(left / (nf - f)); left -= k;
      for (let q = 0; q < k; q++) { h -= rise; prof.push([s, s + tread, h]); s += tread; }
    }
    const ux = (bx - ax) / L, uz = (bz - az) / L, rot = Math.atan2(ux, uz), g = chunkOf(ax, az), W = r.w;
    for (const [s0, s1, hh] of prof) {
      const mx = ax + ux * (s0 + s1) / 2, mz = az + uz * (s0 + s1) / 2;
      const low = Math.min(height(ax + ux * s0, az + uz * s0), height(ax + ux * s1, az + uz * s1), height(mx, mz)) - 0.4;
      if (hh - low < 0.05) continue;
      g.add(new THREE.BoxGeometry(W, hh - low, s1 - s0 + 0.01), M.makeRotationY(rot).setPosition(mx, (hh + low) / 2, mz), stone);
      g.add(new THREE.BoxGeometry(W, 0.04, 0.06), M.makeRotationY(rot).setPosition(ax + ux * s0, hh + 0.01, az + uz * s0), nose);   // pale nosing
    }
    // low cheek walls along both sides
    for (const sd of [-1, 1]) for (const [s0, s1, hh] of prof) {
      const ox = uz * sd * (W / 2 + 0.15), oz = -ux * sd * (W / 2 + 0.15), mx = ax + ux * (s0 + s1) / 2 + ox, mz = az + uz * (s0 + s1) / 2 + oz;
      const low = Math.min(height(mx, mz), hh) - 0.4;
      g.add(new THREE.BoxGeometry(0.3, hh + 0.25 - low, s1 - s0 + 0.01), M.makeRotationY(rot).setPosition(mx, (hh + 0.25 + low) / 2, mz), nose);
    }
    r.stair = 1;
    stairs.push({ ax, az, ux, uz, L, W, prof });
    if (r.landing) {   // stone landing joining the archways at the top
      const [lx, lz, ly] = r.landing, low = Math.min(height(lx - 3, lz - 3), height(lx + 3, lz + 3), height(lx, lz)) - 0.4;
      g.add(new THREE.BoxGeometry(6.4, ly - low, 6.4), M.makeRotationY(rot).setPosition(lx, (ly + low) / 2, lz), stone);
    }
  }
  // walkable surface above the terrain under (x, z): stair treads, landings, archway floors (or -Infinity)
  world.stairY = world.floorY = (x, z, margin = 0) => {
    let y = -Infinity;
    for (const st of stairs) {
      const dx = x - st.ax, dz = z - st.az, s = dx * st.ux + dz * st.uz, t = -dx * st.uz + dz * st.ux;
      if (s < 0 || s > st.L || Math.abs(t) > st.W / 2 + margin) continue;
      for (const [s0, s1, h] of st.prof) if (s >= s0 && s <= s1 + 1e-6) { y = Math.max(y, h); break; }
    }
    for (const f of world.floors) if (pointInRing(x, z, f.p)) y = Math.max(y, f.y);
    return y;
  };
}

// Small campus details from the user's photos: entrance doors with stone surrounds and canopies on the
// facade that faces the nearest walkway, and black lamp posts with twin lanterns along campus walks.
// stall boundaries along parking aisles: every 2.7 m on both sides; {x, z, nx, nz} with n pointing out of the aisle
function parkingStalls(world) {
  if (world._stalls) return world._stalls;
  const out = [];
  for (const r of world.roads) {
    if (!r.pa) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3], L = Math.hypot(bx - ax, bz - az);
      if (L < 6) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let t = 3; t <= L - 3; t += 2.7) for (const sd of [-1, 1]) out.push({ x: ax + ux * t, z: az + uz * t, nx: -uz * sd, nz: ux * sd, ux, uz });
    }
  }
  return (world._stalls = out);
}

// parked cars in about half the stalls, kept off buildings and other roads; one instanced mesh
function buildParking(scene, world, height) {
  const stalls = parkingStalls(world), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  const segs = [];
  for (const r of world.roads) if (!r.pa && !r.u) for (let i = 0; i + 3 < r.p.length; i += 2) segs.push([r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w / 2 + 1.2]);
  const segD = (x, z, [ax, az, bx, bz]) => { const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1))); return Math.hypot(x - ax - ex * t, z - az - ez * t); };
  const blocked = (x, z) => segs.some((s) => Math.abs(x - s[0]) < 400 && segD(x, z, s) < s[4]) || world.solids.some((s) => s.id != null && Math.abs(x - s.p[0]) < 150 && Math.abs(z - s.p[1]) < 150 && pointInRing(x, z, s.p));
  let seed = 7; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cars = [];
  for (let i = 0; i + 1 < stalls.length; i++) {
    const a = stalls[i], b = stalls[i + 2]; if (!b || b.ux !== a.ux || R() < 0.45) continue;
    const x = (a.x + b.x) / 2 + a.nx * 5.3, z = (a.z + b.z) / 2 + a.nz * 5.3;
    if (Math.hypot(b.x - a.x, b.z - a.z) > 3 || !pointInRing(x, z, world.campus) || blocked(x, z)) continue;   // campus lots only (cheap on low-end laptops)
    cars.push([x, z, Math.atan2(a.nx, a.nz) + (R() < 0.5 ? Math.PI : 0)]);
  }
  if (!cars.length) return;
  const geo = mergeGeometries([new THREE.BoxGeometry(1.8, 0.75, 4.5).translate(0, 0.62, 0), new THREE.BoxGeometry(1.6, 0.6, 2.3).translate(0, 1.27, -0.2),
    ...[[-0.8, 1.4], [0.8, 1.4], [-0.8, -1.4], [0.8, -1.4]].map(([x, z]) => new THREE.CylinderGeometry(0.34, 0.34, 0.25, 10).rotateZ(Math.PI / 2).translate(x, 0.34, z))]);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), cars.length);
  const cols = ['#e8e8e6', '#1d1f22', '#8c9096', '#5b6066', '#2c3e5c', '#7a1f24', '#c9c3b5', '#3c4a3a'].map((c) => new THREE.Color(c));
  cars.forEach(([x, z, ro], i) => {
    M.compose(V.set(x, height(x, z), z), Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ro), S); mesh.setMatrixAt(i, M);
    mesh.setColorAt(i, cols[Math.floor(R() * cols.length)]);
    const c = Math.cos(ro), s = Math.sin(ro), pt = (u, v) => [x + u * c + v * s, z - u * s + v * c];
    world.solids.push({ p: [...pt(-0.95, -2.3), ...pt(0.95, -2.3), ...pt(0.95, 2.3), ...pt(-0.95, 2.3)], base: height(x, z), top: height(x, z) + 1.5 });
  });
  mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
  world.carCount = cars.length;
}

function buildDetails(scene, world, height, chunkOf, C) {
  const inCampus = (x, z) => pointInRing(x, z, world.campus), M = new THREE.Matrix4();
  const paths = [];
  for (const r of world.roads) if ((r.k === 'path' || r.k === 'steps') && inCampus(r.p[0], r.p[1])) for (let i = 0; i < r.p.length; i += 2) paths.push([r.p[i], r.p[i + 1]]);
  const door = C('#33373b'), frame = C('#ddd5c4'), canopy = C('#e7e2d6');
  for (const s of world.solids) {
    if (s.id == null || LANDMARK_IDS.has(s.id) || PHOTO_IDS.has(s.id) || !inCampus(s.p[0], s.p[1]) || Math.abs(signedArea(s.p)) < 300) continue;
    let best = null, bd = 1e9;
    for (let i = 0, j = s.p.length - 2; i < s.p.length; j = i, i += 2) {
      const ax = s.p[j], az = s.p[j + 1], bx = s.p[i], bz = s.p[i + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 6) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      for (const q of paths) { const d = Math.hypot(q[0] - mx, q[1] - mz); if (d < bd) { bd = d; best = { mx, mz, dx: (bx - ax) / L, dz: (bz - az) / L }; } }
    }
    if (!best || bd > 40) continue;
    // outward normal: away from the footprint centre
    let cx = 0, cz = 0; for (let i = 0; i < s.p.length; i += 2) { cx += s.p[i]; cz += s.p[i + 1]; } cx /= s.p.length / 2; cz /= s.p.length / 2;
    let nx = best.dz, nz = -best.dx; if ((best.mx - cx) * nx + (best.mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
    const rot = Math.atan2(nx, nz), y = height(best.mx + nx * 2, best.mz + nz * 2), g = chunkOf(best.mx, best.mz);
    const P = (o, h, w, d, hgt, col) => g.add(new THREE.BoxGeometry(w, hgt, d), M.makeRotationY(rot).setPosition(best.mx + nx * o, y + h + hgt / 2, best.mz + nz * o), col);
    P(0.12, -0.2, 3.6, 0.3, 3.4, frame);      // stone surround
    P(0.2, 0, 2.6, 0.3, 2.8, door);           // glass doors
    P(1.2, 3.1, 4.4, 2.4, 0.25, canopy);      // canopy
  }
  // lamp posts
  const spots = [...(world.lampSpots || [])], near = (x, z, r) => spots.some((q) => Math.hypot(q[0] - x, q[1] - z) < r);
  for (const r of world.roads) {
    if (r.k !== 'path' || !inCampus(r.p[0], r.p[1])) continue;
    let acc = 9, side = 1;
    for (let i = 0; i < r.p.length - 2; i += 2) {
      const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3], L = Math.hypot(bx - ax, bz - az);
      for (let t = 0; t < L; t += 1) {
        if (++acc < 24) continue;
        const x = ax + (bx - ax) * t / L + -(bz - az) / L * (r.w / 2 + 0.7) * side, z = az + (bz - az) * t / L + (bx - ax) / L * (r.w / 2 + 0.7) * side;
        if (world.cls(x, z) > 3 || near(x, z, 14)) continue;
        spots.push([x, z]); acc = 0; side = -side;
      }
    }
  }
  const n = spots.length;
  const postGeo = mergeGeometries([new THREE.CylinderGeometry(0.2, 0.24, 0.6, 8).translate(0, 0.3, 0), new THREE.CylinderGeometry(0.07, 0.09, 3.6, 6).translate(0, 2.1, 0),
    new THREE.BoxGeometry(1.1, 0.06, 0.06).translate(0, 3.7, 0), new THREE.ConeGeometry(0.22, 0.3, 4).translate(-0.5, 4.25, 0), new THREE.ConeGeometry(0.22, 0.3, 4).translate(0.5, 4.25, 0)]);
  const lampGeo = mergeGeometries([new THREE.CylinderGeometry(0.16, 0.12, 0.45, 6).translate(-0.5, 3.88, 0), new THREE.CylinderGeometry(0.16, 0.12, 0.45, 6).translate(0.5, 3.88, 0)]);
  const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshLambertMaterial({ color: '#1e1f22' }), n);
  const lampMat = new THREE.MeshLambertMaterial({ color: '#f3e7c8', emissive: '#ffcf7a', emissiveIntensity: 0 });
  const lamps = new THREE.InstancedMesh(lampGeo, lampMat, n);
  lamps.onBeforeRender = () => { lampMat.emissiveIntensity = 0.15 + U.uNight.value * 1.6; };
  spots.forEach(([x, z], i) => { M.makeRotationY(i * 1.7).setPosition(x, height(x, z), z); posts.setMatrixAt(i, M); lamps.setMatrixAt(i, M); });
  posts.castShadow = true; scene.add(posts, lamps);
  for (const [x, z] of spots) world.solids.push({ p: [x - 0.25, z - 0.25, x + 0.25, z - 0.25, x + 0.25, z + 0.25, x - 0.25, z + 0.25], base: height(x, z) - 1, top: height(x, z) + 4 });
  world.lampCount = n;
}

// Roads and paths as real surfaces: asphalt with curbs and sidewalks, concrete walks, painted centre lines.
export function buildRoads(scene, world, height) {  // passages (r.pass) are drawn although tagged tunnel
  const asphalt = new GB(), walks = new GB();
  const col = { road: new THREE.Color('#66686c'), line: new THREE.Color('#d9b84a'), walk: new THREE.Color('#cfc7b8'), curb: new THREE.Color('#b9b2a5'), path: new THREE.Color('#d6cdbc'), steps: new THREE.Color('#bdb3a3') };
  const strip = (g, p, off0, off1, lift, c, step = 4) => {   // ribbon between two side offsets, following the terrain
    const pts = [];
    for (let i = 0; i < p.length - 2; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / step));
      for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
    }
    pts.push([p[p.length - 2], p[p.length - 1]]);
    let prev = null;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
      const [x, z] = pts[i];
      const l = [x + nx * off0, z + nz * off0], r = [x + nx * off1, z + nz * off1];
      const cur = [[l[0], height(l[0], l[1]) + lift, l[1]], [r[0], height(r[0], r[1]) + lift, r[1]]];
      if (prev) {
        let [p0, p1] = prev, [c0, c1] = cur;
        // keep the winding upward-facing
        const up = (p1[0] - p0[0]) * (c0[2] - p0[2]) - (p1[2] - p0[2]) * (c0[0] - p0[0]);
        if (up > 0) { g.tri(p0, c0, p1, c); g.tri(p1, c0, c1, c); } else { g.tri(p0, p1, c0, c); g.tri(p1, c1, c0, c); }
      }
      prev = cur;
    }
  };
  for (const r of world.roads) {
    if (r.u || r.pass) continue;
    const hw = r.w / 2;
    if (r.k === 'road') {
      strip(asphalt, r.p, -hw, hw, 0.12, col.road, 5);
      if (r.w >= 6 && r.w < 18) {
        strip(walks, r.p, hw, hw + 0.25, 0.27, col.curb, 5); strip(walks, r.p, -hw - 0.25, -hw, 0.27, col.curb, 5);
        strip(walks, r.p, hw + 0.25, hw + 2.2, 0.27, col.walk, 5); strip(walks, r.p, -hw - 2.2, -hw - 0.25, 0.27, col.walk, 5);
      }
      if (r.w >= 9) strip(asphalt, r.p, -0.08, 0.08, 0.13, col.line, 5);
    } else if (!r.stair) strip(walks, r.p, -hw, hw, r.k === 'steps' ? 0.2 : 0.1, r.k === 'steps' ? col.steps : col.path, 4);
  }
  world.paved.add(asphalt.p); world.paved.add(walks.p);
  const roadMat = patchMat(new THREE.MeshLambertMaterial({ vertexColors: true }), { snow: false });
  const walkMat = patchMat(new THREE.MeshLambertMaterial({ vertexColors: true }));
  for (const m of [asphalt.mesh(roadMat), walks.mesh(walkMat)]) { m.castShadow = false; m.receiveShadow = true; scene.add(m); }
}

// ---------- sky, sun and time of day ----------
const KEYS = [ // elevation deg, top, mid, horizon, horizonSun, sun colour, sun intensity, hemi sky, hemi ground, hemi intensity, night
  [-18, '#070d20', '#0c1834', '#1a2744', '#1f2c48', '#9fb4e0', 0.18, '#4a5f90', '#16161e', 0.45, 1],
  [-6, '#16264a', '#2b3f6c', '#5a6388', '#86708a', '#ffb27a', 0.15, '#5a6fa0', '#2a2630', 0.6, 0.85],
  [0, '#2f4f88', '#6c87b6', '#e3aa80', '#f7b27a', '#ff9e60', 0.7, '#8ea3c8', '#7a6046', 0.8, 0.35],
  [8, '#406ba8', '#89abd2', '#efcfa6', '#f8d4a0', '#ffc98f', 1.35, '#a9bcd8', '#93785a', 0.95, 0],
  [22, '#4c7ebf', '#95b8dc', '#dbe0da', '#f1dfbb', '#ffe8c6', 1.55, '#b4c8e2', '#9c8566', 1.0, 0],
  [50, '#4f86c8', '#9cc1e4', '#dde6ea', '#eee6cf', '#fff5e4', 1.65, '#bed0e8', '#a08a6c', 1.0, 0],
];
const lerpKey = (el) => {
  let i = 0; while (i < KEYS.length - 2 && el > KEYS[i + 1][0]) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = Math.max(0, Math.min(1, (el - a[0]) / (b[0] - a[0])));
  return a.map((v, k) => (k === 0 ? el : typeof v === 'string' ? new THREE.Color(v).lerp(new THREE.Color(b[k]), t) : v + (b[k] - v) * t));
};

export function sunDirection(hour, season) {
  const doy = season === 'winter' ? 20 : 297, tz = season === 'winter' ? -5 : -4, lat = (LAT0 * Math.PI) / 180;
  const decl = (23.44 * Math.PI / 180) * Math.sin((2 * Math.PI * (284 + doy)) / 365);
  const B = (2 * Math.PI * (doy - 81)) / 364, eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const solar = hour + (4 * (LON0 - 15 * tz) + eot) / 60;
  const Hh = ((15 * (solar - 12)) * Math.PI) / 180;
  const el = Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(Hh));
  const az = Math.atan2(Math.sin(Hh), Math.cos(Hh) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) + Math.PI;
  return { el, dir: new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)) };
}

export function makeSky(scene) {
  const uni = {
    uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
    uHorSun: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uNight: U.uNight,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 uTop,uMid,uHor,uHorSun,uSunCol,uSunDir; uniform float uNight; varying vec3 vD;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){
        vec3 d = normalize(vD); float h = clamp(d.y, -0.2, 1.0);
        float toSun = pow(max(dot(normalize(d.xz + 1e-4), normalize(uSunDir.xz + 1e-4)), 0.0), 4.0);
        vec3 hor = mix(uHor, uHorSun, toSun * smoothstep(-0.3, 0.1, uSunDir.y));
        vec3 sky = h < 0.2 ? mix(hor, uMid, smoothstep(0.0, 0.2, h)) : mix(uMid, uTop, smoothstep(0.2, 0.85, h));
        float c = max(dot(d, uSunDir), 0.0);
        sky += uSunCol * (0.22 * pow(c, 8.0) + 0.3 * pow(c, 64.0)) * smoothstep(-0.1, 0.05, uSunDir.y);
        sky = mix(sky, vec3(1.0, 0.97, 0.9), smoothstep(0.9994, 0.9997, c) * step(0.0, uSunDir.y));
        // soft painted cloud bands
        vec2 q = d.xz / max(d.y, 0.08) * 1.4;
        float cl = smoothstep(0.55, 0.85, sin(q.x * 0.9 + sin(q.y * 1.7) * 1.3) * 0.5 + sin(q.y * 0.6 + q.x * 0.3) * 0.5) * smoothstep(0.03, 0.25, d.y) * (1.0 - uNight);
        sky = mix(sky, mix(hor, vec3(1.0), 0.65), cl * 0.55);
        // stars
        vec2 g = floor(d.xz / max(d.y, 0.05) * 90.0);
        sky += vec3(step(0.997, h21(g))) * uNight * smoothstep(0.1, 0.4, d.y) * 0.8;
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), mat);
  dome.frustumCulled = false; dome.renderOrder = -1; scene.add(dome);

  const sun = new THREE.DirectionalLight('#fff', 1.8); sun.castShadow = true;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight('#bcd', '#765', 0.6); scene.add(hemi);
  scene.fog = new THREE.FogExp2('#dde', 0.0012);

  function setTime(hour, season) {
    const { el, dir } = sunDirection(hour, season);
    const k = lerpKey((el * 180) / Math.PI);
    const winter = season === 'winter';
    uni.uTop.value.copy(k[1]); uni.uMid.value.copy(k[2]); uni.uHor.value.copy(k[3]); uni.uHorSun.value.copy(k[4]);
    if (winter) { uni.uHor.value.lerp(new THREE.Color('#d8e6ee'), 0.35 * (1 - k[10])); uni.uMid.value.lerp(new THREE.Color('#b9d0e4'), 0.25 * (1 - k[10])); }
    uni.uSunCol.value.copy(k[5]); uni.uSunDir.value.copy(dir);
    const night = k[10];
    // below the horizon the "sun" light becomes a dim moon from a fixed direction
    const light = el > 0 ? dir : new THREE.Vector3(-0.4, 0.7, 0.3).normalize();
    sun.userData.dir = light.clone();
    sun.color.copy(el > 0 ? k[5] : new THREE.Color('#9fb4e0'));
    sun.intensity = el > 0 ? k[6] * Math.min(1, el * 10) : 0.18;
    hemi.color.copy(k[7]); hemi.groundColor.copy(k[8]); hemi.intensity = k[9] * (winter ? 1.12 : 1);
    if (winter) hemi.color.lerp(new THREE.Color('#a9c3ea'), 0.3);
    U.uNight.value = night;
    scene.fog.color.copy(uni.uHor.value).lerp(uni.uMid.value, 0.15);
    scene.fog.density = (winter ? 0.0016 : 0.0013) + night * 0.0004;
    return { el, night };
  }
  return { setTime, sun, hemi, dome };
}

// ---------- grass tufts near the player (clumped, deterministic per spot so nothing pops) ----------
export function makeGrass(scene, world, height, radius) {
  if (!radius) return { update() {}, setSeason() {} };
  const blades = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + k, lean = 0.05 + (k % 3) * 0.03, hgt = 0.11 + (k % 4) * 0.035, w = 0.03;
    const cx = Math.cos(a), cz = Math.sin(a);
    blades.push(-cz * w, 0, cx * w, cz * w, 0, -cx * w, cx * lean, hgt, cz * lean);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
  const cols = []; for (let i = 0; i < blades.length / 3; i++) { const tip = blades[i * 3 + 1] > 0 ? 1 : 0; cols.push(...(tip ? [1.12, 1.08, 0.86] : [0.86, 0.88, 0.8])); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(blades.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 wp = instanceMatrix[3].xz;
        float gust = sin(uTime * 0.7 + wp.x * 0.05 + wp.y * 0.03) * 0.5 + 0.5;
        transformed.xz += vec2(0.7, 0.4) * position.y * (0.35 * gust + 0.04 * sin(uTime * 3.1 + wp.x * 1.3 + wp.y));`);
  };
  const S = 0.55, max = Math.ceil((2 * radius / S) ** 2 * 0.55);
  const mesh = new THREE.InstancedMesh(geo, mat, max); mesh.frustumCulled = false; mesh.receiveShadow = true; scene.add(mesh);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const base = new THREE.Color('#8f9a52'), c = new THREE.Color();
  let cx = 1e9, cz = 1e9;
  function update(px, pz) {
    if (Math.hypot(px - cx, pz - cz) < 6) return;
    cx = px; cz = pz; let n = 0;
    const i0 = Math.floor((px - radius) / S), i1 = Math.floor((px + radius) / S), j0 = Math.floor((pz - radius) / S), j1 = Math.floor((pz + radius) / S);
    for (let i = i0; i <= i1 && n < max; i++) for (let j = j0; j <= j1 && n < max; j++) {
      const h1 = hash2(i, j), h2 = hash2(j + 17, i - 3);
      const x = (i + h1) * S, z = (j + h2) * S, d = Math.hypot(x - px, z - pz);
      if (d > radius) continue;
      const clump = vnoise(x / 5, z / 5) * 0.7 + vnoise(x / 23, z / 23) * 0.3;
      if (clump < 0.42 + (d / radius) * 0.15 || world.cls(x, z) > 1) continue;
      const s = (0.8 + h1 * 0.6) * Math.min(1, (clump - 0.38) * 4);
      e.set(0, h2 * 6.28, 0); q.setFromEuler(e);
      m4.compose(v.set(x, height(x, z) - 0.03, z), q, sc.set(s, s * (0.8 + h2 * 0.6), s));
      mesh.setMatrixAt(n, m4);
      c.copy(base).offsetHSL((h1 - 0.5) * 0.04, 0, (h2 - 0.5) * 0.08); mesh.setColorAt(n, c);
      n++;
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  return { update, setSeason(sn) { mesh.visible = sn !== 'winter'; } };
}
