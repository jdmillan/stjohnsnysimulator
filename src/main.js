import * as THREE from 'three';
import { loadData, makeHeight, buildWorld, makeSky, makeCollision, DETAIL, paintGround, U, pointInRing, makeGrass } from './world.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { addPhotos } from './photos.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SIGHTS, INFO } from './landmarks.js';
// Vercel Web Analytics (visitor counts, no cookies). Loaded on its own so a content blocker cannot stop the game.
import('@vercel/analytics').then((m) => m.inject()).catch(() => {});

const $ = (id) => document.getElementById(id);
const err = (t) => { const s = document.createElement('span'); s.id = 'err'; s.textContent = t; $('loadmsg').replaceChildren(s); };
const saved = JSON.parse(localStorage.getItem('aou-opts') || '{}');
const opts = { season: saved.season || 'autumn', hour: saved.hour ?? 15.5, detail: saved.detail || 'medium' };
const save = () => localStorage.setItem('aou-opts', JSON.stringify(opts));
const seen = new Set(JSON.parse(localStorage.getItem('aou-seen') || '[]'));
const D = DETAIL[opts.detail] || DETAIL.medium;

// ---------- renderer ----------
const probe = document.createElement('canvas');
if (!probe.getContext('webgl2')) { err('This browser has no WebGL 2, which the campus needs. Try a recent Chrome, Edge, Firefox or Safari.'); throw new Error('no webgl2'); }
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, D.dpr));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = D.lowShadow ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
$('view').appendChild(renderer.domElement);
renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); err('The graphics context was lost. Reload the page to continue.'); $('title').style.display = ''; });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.2, D.far);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); composer && composer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// Ultra: ambient occlusion and a soft vignette. Everything else renders straight to the screen.
let composer = null;
function makePost() {
  if (!D.post) return;
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, innerWidth, innerHeight);
  ao.updateGtaoMaterial({ radius: 1.2, distanceExponent: 1.5, thickness: 2, scale: 1.1 }); ao.blendIntensity = 0.8;
  composer.addPass(ao);
  composer.addPass(new OutputPass());
  composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); float d = length(vUv - 0.5); c.rgb *= 1.0 - 0.32 * smoothstep(0.35, 0.85, d); gl_FragColor = c; }' }));
}

// Auto resolution: if frames run slow, render fewer pixels (down to half) so low-end laptops stay smooth.
let dprScale = 1, slowT = 0, fastT = 0;
function autoResolution(dt) {
  const base = Math.min(devicePixelRatio, D.dpr);
  if (dt > 1 / 40) { slowT += dt; fastT = 0; } else if (dt < 1 / 58) { fastT += dt; slowT = 0; }
  if (slowT > 1.5 && dprScale > 0.5) { dprScale = Math.max(0.5, dprScale * 0.85); slowT = 0; }
  else if (fastT > 6 && dprScale < 1) { dprScale = Math.min(1, dprScale / 0.85); fastT = 0; }
  else return;
  renderer.setPixelRatio(base * dprScale); if (composer) { composer.setPixelRatio(base * dprScale); composer.setSize(innerWidth, innerHeight); }
}

// ---------- title options ----------
const fmtHour = (h) => { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`; };
function syncOptions() {
  document.querySelectorAll('[data-season]').forEach((b) => b.classList.toggle('on', b.dataset.season === opts.season));
  document.querySelectorAll('[data-detail]').forEach((b) => b.classList.toggle('on', b.dataset.detail === opts.detail));
  $('time').value = opts.hour; $('timelabel').textContent = fmtHour(opts.hour);
}
syncOptions();
document.querySelectorAll('[data-season]').forEach((b) => b.onclick = () => { opts.season = b.dataset.season; save(); syncOptions(); applySeason(); });
document.querySelectorAll('[data-detail]').forEach((b) => b.onclick = () => {
  if (b.dataset.detail === opts.detail) return;
  opts.detail = b.dataset.detail; save(); location.reload();
});
$('time').oninput = (e) => { opts.hour = +e.target.value; save(); syncOptions(); sky && sky.setTime(opts.hour, opts.season); };

// ---------- world ----------
let world, height, sky, coll, mapCanvas, grass;
const player = { x: 0, z: 40, y: 0, heading: Math.PI, speed: 0, mode: 'walk', phase: 0, sitY: 0 };
const cam = { yaw: Math.PI, pitch: 0.18, dist: 4.6 };
let state = 'loading';

async function boot() {
  world = await loadData((p) => { $('bar').style.width = `${Math.round(p * 70)}%`; });
  $('loadmsg').textContent = 'Raising buildings and planting trees…';
  await new Promise((r) => setTimeout(r, 30));
  height = makeHeight(world);
  sky = makeSky(scene);
  sky.sun.shadow.mapSize.set(D.shadow, D.shadow);
  const sc = sky.sun.shadow.camera; sc.left = sc.bottom = -D.shadowR; sc.right = sc.top = D.shadowR; sc.near = 1; sc.far = 900; sc.updateProjectionMatrix();
  buildWorld(scene, world, opts.detail, height);
  addPhotos(scene, world, height, renderer);   // facade photos from photos/<building>/<side>.jpg (loads in the background)
  grass = makeGrass(scene, world, height, D.grass);
  makePost();
  coll = makeCollision(world);
  makeLabels();
  $('bar').style.width = '90%';
  makeMap();
  applySeason();
  scene.add(character.root, bike);
  bike.visible = false;
  spawn();
  $('bar').style.width = '100%';
  $('loadmsg').textContent = '';
  $('barwrap').style.display = 'none';
  $('play').disabled = false; $('play').textContent = 'Play';
  state = 'title';
}

function applySeason() {
  if (!world) return;
  const w = opts.season === 'winter';
  world.setGroundSeason(opts.season); world.setTreeSeason(opts.season);
  U.uSnow.value = w ? 1 : 0;
  sky.setTime(opts.hour, opts.season);
  particles.setSeason(opts.season);
  grass.setSeason(opts.season);
  character.setSeason(opts.season);
  makeMap();
}

function spawn() {
  const s = world.spawn || { x: 0, z: 42, yaw: Math.PI };
  player.x = s.x; player.z = s.z; player.heading = s.yaw; cam.yaw = s.yaw; cam.pitch = 0.08;
  for (let i = 0; i < 40 && coll.blocked(player.x, player.z, height(player.x, player.z) + 1); i++) player.z += 3;
  player.y = groundY(player.x, player.z);
}

// ---------- character (built from boxes; limbs swing by distance walked) ----------
const character = (() => {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
  const M = { hoodie: mat('#c8102e'), jeans: mat('#34435e'), skin: mat('#c48a66'), hair: mat('#2b1d14'), shoe: mat('#26262a'), scarf: mat('#f2efe6') };
  const part = (geo, m, parent, x, y, z) => { const p = new THREE.Mesh(geo, m); p.position.set(x, y, z); p.castShadow = true; parent.add(p); return p; };
  body.position.y = 0.92;
  part(new THREE.BoxGeometry(0.44, 0.58, 0.25), M.hoodie, body, 0, 0.3, 0);
  part(new THREE.BoxGeometry(0.4, 0.14, 0.24), M.jeans, body, 0, 0.0, 0);
  const head = part(new THREE.SphereGeometry(0.13, 12, 10), M.skin, body, 0, 0.75, 0.01);
  part(new THREE.SphereGeometry(0.138, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), M.hair, head, 0, 0.01, -0.01);
  part(new THREE.BoxGeometry(0.2, 0.08, 0.16), M.hoodie, body, 0, 0.6, -0.06);   // hood
  const scarf = part(new THREE.TorusGeometry(0.11, 0.045, 6, 12).rotateX(Math.PI / 2), M.scarf, body, 0, 0.6, 0.01);
  const limb = (x, y, upper, lower, mUp, mLow, w) => {
    const hip = new THREE.Group(); hip.position.set(x, y, 0); body.add(hip);
    part(new THREE.BoxGeometry(w, upper, w).translate(0, -upper / 2, 0), mUp, hip, 0, 0, 0);
    const knee = new THREE.Group(); knee.position.y = -upper; hip.add(knee);
    part(new THREE.BoxGeometry(w * 0.92, lower, w * 0.92).translate(0, -lower / 2, 0), mLow, knee, 0, 0, 0);
    return { hip, knee };
  };
  const legL = limb(-0.11, -0.02, 0.45, 0.45, M.jeans, M.jeans, 0.15), legR = limb(0.11, -0.02, 0.45, 0.45, M.jeans, M.jeans, 0.15);
  for (const l of [legL, legR]) part(new THREE.BoxGeometry(0.15, 0.08, 0.26), M.shoe, l.knee, 0, -0.46, 0.05);
  const armL = limb(-0.29, 0.55, 0.3, 0.3, M.hoodie, M.hoodie, 0.11), armR = limb(0.29, 0.55, 0.3, 0.3, M.hoodie, M.hoodie, 0.11);
  for (const a of [armL, armR]) part(new THREE.SphereGeometry(0.055, 8, 6), M.skin, a.knee, 0, -0.32, 0);
  function pose(mode, phase, amt, dt) {
    const s = Math.sin(phase), c = Math.cos(phase);
    body.position.y = 0.92; body.rotation.x = 0;
    if (mode === 'walk') {
      legL.hip.rotation.x = s * 0.55 * amt; legR.hip.rotation.x = -s * 0.55 * amt;
      legL.knee.rotation.x = Math.max(0, -c) * 0.8 * amt; legR.knee.rotation.x = Math.max(0, c) * 0.8 * amt;
      armL.hip.rotation.x = -s * 0.45 * amt; armR.hip.rotation.x = s * 0.45 * amt;
      armL.knee.rotation.x = armR.knee.rotation.x = -0.25 * amt;
      body.position.y = 0.92 + Math.abs(c) * 0.04 * amt; body.rotation.x = 0.06 * amt;
    } else if (mode === 'bike') {
      body.position.y = 1.0; body.rotation.x = 0.28;
      legL.hip.rotation.x = -1.0 + s * 0.45; legR.hip.rotation.x = -1.0 - s * 0.45;
      legL.knee.rotation.x = 1.2 - s * 0.35; legR.knee.rotation.x = 1.2 + s * 0.35;
      armL.hip.rotation.x = armR.hip.rotation.x = -1.05; armL.knee.rotation.x = armR.knee.rotation.x = -0.2;
    } else if (mode === 'bench') {
      body.position.y = 0.5; legL.hip.rotation.x = legR.hip.rotation.x = -1.5; legL.knee.rotation.x = legR.knee.rotation.x = 1.5;
      armL.hip.rotation.x = armR.hip.rotation.x = -0.35; armL.knee.rotation.x = armR.knee.rotation.x = -0.5;
    } else if (mode === 'ground') {
      body.position.y = 0.14; body.rotation.x = -0.12;
      legL.hip.rotation.x = -1.45; legR.hip.rotation.x = -1.25; legL.knee.rotation.x = 0.15; legR.knee.rotation.x = 0.7;
      armL.hip.rotation.x = armR.hip.rotation.x = 0.5; armL.knee.rotation.x = armR.knee.rotation.x = 0;
    }
  }
  return { root, pose, setSeason: (s) => { scarf.visible = s === 'winter'; } };
})();

const bike = (() => {
  const g = new THREE.Group(), frame = new THREE.MeshLambertMaterial({ color: '#c8102e' }), dark = new THREE.MeshLambertMaterial({ color: '#1f1f22' });
  const add = (geo, m, x, y, z, rx = 0) => { const p = new THREE.Mesh(geo, m); p.position.set(x, y, z); p.rotation.x = rx; p.castShadow = true; g.add(p); return p; };
  const wheels = [0.56, -0.56].map((z) => add(new THREE.TorusGeometry(0.33, 0.035, 6, 20).rotateY(Math.PI / 2), dark, 0, 0.35, z));
  add(new THREE.BoxGeometry(0.05, 0.05, 1.0), frame, 0, 0.72, 0.02, -0.08);
  add(new THREE.BoxGeometry(0.05, 0.62, 0.05), frame, 0, 0.6, -0.18, -0.35);
  add(new THREE.BoxGeometry(0.05, 0.7, 0.05), frame, 0, 0.62, 0.48, 0.3);
  add(new THREE.BoxGeometry(0.05, 0.05, 0.5), frame, 0, 0.4, -0.3, 0.3);
  add(new THREE.BoxGeometry(0.5, 0.04, 0.04), dark, 0, 1.0, 0.38);
  add(new THREE.BoxGeometry(0.14, 0.05, 0.24), dark, 0, 0.92, -0.26);
  g.userData.wheels = wheels;
  return g;
})();

// ---------- falling leaves / snow ----------
const particles = (() => {
  const n = D.particles, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), spd = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos.set([(Math.random() - 0.5) * 70, Math.random() * 30, (Math.random() - 0.5) * 70], i * 3); spd[i] = 0.6 + Math.random() * 0.9; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size: 0.16, vertexColors: true });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
  const leaf = ['#c46a2c', '#d8a03a', '#9d3f24', '#e08f2e'].map((c) => new THREE.Color(c));
  let t = 0;
  return {
    setSeason(s) {
      const w = s === 'winter'; mat.size = w ? 0.1 : 0.17;
      for (let i = 0; i < n; i++) { const c = w ? new THREE.Color('#ffffff') : leaf[i % leaf.length]; col.set([c.r, c.g, c.b], i * 3); }
      geo.attributes.color.needsUpdate = true;
    },
    update(dt, cx, cy, cz) {
      t += dt;
      for (let i = 0; i < n; i++) {
        let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        y -= spd[i] * dt; x += Math.sin(t * 1.3 + i) * dt * 0.6 + dt * 0.4; z += Math.cos(t * 0.9 + i * 1.7) * dt * 0.5;
        if (y < cy - 3) y += 30;
        if (x - cx > 35) x -= 70; if (x - cx < -35) x += 70; if (z - cz > 35) z -= 70; if (z - cz < -35) z += 70;
        pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
})();

// ---------- input ----------
const keys = new Set();
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (state !== 'play') return;
  if (e.code === 'KeyE') toggleSit();
  if (e.code === 'KeyB') toggleBike();
  if (e.code === 'KeyM') { if (mapOpen()) closeMap(); else openMap(); }
  if (e.code === 'Escape' && mapOpen()) closeMap(true);
  if (e.code === 'KeyO') inspect();
  if (e.code === 'KeyL') { labelsOn = !labelsOn; $('labels').style.display = labelsOn ? '' : 'none'; }
  if (e.code === 'KeyI') { if ($('info').style.display === 'block') hideInfo(); else if (here) showInfo(here); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
addEventListener('mousemove', (e) => {
  if (state !== 'play' || document.pointerLockElement !== renderer.domElement) return;
  cam.yaw -= e.movementX * 0.0022; cam.pitch = Math.max(-0.5, Math.min(1.25, cam.pitch + e.movementY * 0.0022));
});
addEventListener('wheel', (e) => { if (state === 'play' && !mapOpen()) cam.dist = Math.max(2, Math.min(14, cam.dist * (1 + Math.sign(e.deltaY) * 0.1))); });
renderer.domElement.addEventListener('click', () => { if (state === 'play') renderer.domElement.requestPointerLock(); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && state === 'play' && !mapOpen()) pause(); });
$('play').onclick = () => {
  state = 'play'; $('title').style.display = 'none'; $('flyname').style.display = 'none'; $('tcredit').style.display = 'none'; $('hud').style.display = 'block';
  renderer.domElement.requestPointerLock();
};
function pause() {
  state = 'paused'; $('title').style.display = ''; $('play').textContent = 'Resume'; $('hud').style.display = 'none'; keys.clear();
}

function toggleSit() {
  if (player.mode === 'bench' || player.mode === 'ground') { player.mode = 'walk'; $('prompt').style.display = 'none'; return; }
  if (player.mode === 'bike') toggleBike();
  let best = null, bd = 2.8;
  for (const b of world.benchList) { const d = Math.hypot(b.x - player.x, b.z - player.z); if (d < bd) { bd = d; best = b; } }
  if (best) { player.mode = 'bench'; player.x = best.x + Math.sin(best.yaw) * 0.05; player.z = best.z + Math.cos(best.yaw) * 0.05; player.heading = best.yaw; player.y = best.y; }
  else player.mode = 'ground';
  player.speed = 0; cam.dist = Math.max(cam.dist, 4);
  $('prompt').textContent = 'Sitting · look around with the mouse · E to stand'; $('prompt').style.display = 'block';
}
// O: name, OSM id and height of the building in front of you (to report or fix it in data/overrides.json).
function inspect() {
  const ax = player.x + Math.sin(player.heading) * 6, az = player.z + Math.cos(player.heading) * 6;
  let best = null, bd = 30;
  for (const s of world.solids) {
    if (s.id == null || Math.abs(s.p[0] - ax) > 200 || Math.abs(s.p[1] - az) > 200) continue;
    let d = pointInRing(ax, az, s.p) ? 0 : 1e9;
    if (d) for (let i = 0, j = s.p.length - 2; i < s.p.length; j = i, i += 2) {
      const x0 = s.p[j], z0 = s.p[j + 1], ex = s.p[i] - x0, ez = s.p[i + 1] - z0;
      const t = Math.max(0, Math.min(1, ((ax - x0) * ex + (az - z0) * ez) / (ex * ex + ez * ez || 1)));
      d = Math.min(d, Math.hypot(ax - x0 - ex * t, az - z0 - ez * t));
    }
    if (d < bd) { bd = d; best = s; }
  }
  const p = $('prompt');
  p.textContent = best ? `${best.n || 'Unnamed building'} · OSM id ${best.id} · ${Math.round(best.h ?? best.top - best.base)} m tall` : 'No building in front of you';
  p.style.display = 'block'; clearTimeout(inspect.t); inspect.t = setTimeout(() => { if (player.mode === 'walk' || player.mode === 'bike') p.style.display = 'none'; }, 6000);
}
function toggleBike() {
  if (player.mode === 'bench' || player.mode === 'ground') { player.mode = 'walk'; $('prompt').style.display = 'none'; }
  player.mode = player.mode === 'bike' ? 'walk' : 'bike';
  bike.visible = player.mode === 'bike';
  cam.dist = player.mode === 'bike' ? 6.5 : 4.6;
}

// ---------- places, sights and info cards ----------
let here = null, lastCheck = 0, infoFor = null;
function nearestLandmark() {
  let best = null, bd = 1e9;
  for (const l of world.landmarks) {
    if (Math.hypot(l.x - player.x, l.z - player.z) > 160) continue;
    let d = pointInRing(player.x, player.z, l.ring) ? 0 : 1e9;
    if (d) for (let i = 0, j = l.ring.length - 2; i < l.ring.length; j = i, i += 2) {
      const ax = l.ring[j], az = l.ring[j + 1], ex = l.ring[i] - ax, ez = l.ring[i + 1] - az;
      const t = Math.max(0, Math.min(1, ((player.x - ax) * ex + (player.z - az) * ez) / (ex * ex + ez * ez || 1)));
      d = Math.min(d, Math.hypot(player.x - ax - ex * t, player.z - az - ez * t));
    }
    if (d < l.r && d < bd) { bd = d; best = l; }
  }
  return best;
}
function placeName() {
  if (here) return here.name;
  let best = null, bd = 25;
  for (const s of world.solids) {
    if (!s.n || Math.abs(s.p[0] - player.x) > 150 || Math.abs(s.p[1] - player.z) > 150) continue;
    const d = Math.hypot(s.p[0] - player.x, s.p[1] - player.z); if (d < bd) { bd = d; best = s.n; }
  }
  return best || (pointInRing(player.x, player.z, world.campus) ? 'St. John\'s University' : 'Hillcrest, Queens');
}
let bannerTimer = 0;
function banner(text) { $('banner').textContent = text; $('banner').style.opacity = 1; clearTimeout(bannerTimer); bannerTimer = setTimeout(() => ($('banner').style.opacity = 0), 3200); }
function showInfo(l) { $('infoname').textContent = l.name; $('infotext').textContent = l.info; $('info').style.display = 'block'; infoFor = l; }
function hideInfo() { $('info').style.display = 'none'; infoFor = null; }
function updateSights() { $('sights').textContent = `Sights seen ${SIGHTS.filter((s) => seen.has(s)).length} of ${SIGHTS.length}`; }
function checkPlace() {
  const l = nearestLandmark();
  if (l !== here) {
    here = l;
    if (l) {
      banner(l.name);
      const firstVisit = !seen.has(l.key);
      seen.add(l.key); seen.add(l.sight); localStorage.setItem('aou-seen', JSON.stringify([...seen]));
      if (firstVisit) showInfo(l);
    } else if (infoFor) hideInfo();
  }
  $('place').textContent = placeName();
  updateSights();
}

// ---------- minimap and full map ----------
function makeMap() {
  if (!world) return;
  const S = 1536; mapCanvas = mapCanvas || document.createElement('canvas'); mapCanvas.width = mapCanvas.height = S;
  const ctx = mapCanvas.getContext('2d');
  paintGround(ctx, world, opts.season, S, true);
  const { x0, z0, step, nx, nz } = world.height, W = (nx - 1) * step, H = (nz - 1) * step;
  ctx.setTransform(S / W, 0, 0, S / H, -x0 * S / W, -z0 * S / H);
  const lmIds = new Set(world.landmarks.map((l) => l.ring));
  for (const b of world.buildings) {
    const inC = pointInRing(b.p[0], b.p[1], world.campus);
    ctx.fillStyle = inC ? '#b58d62' : opts.season === 'winter' ? '#b9bec6' : '#a89c8c';
    ctx.beginPath(); ctx.moveTo(b.p[0], b.p[1]); for (let i = 2; i < b.p.length; i += 2) ctx.lineTo(b.p[i], b.p[i + 1]); ctx.closePath(); ctx.fill();
  }
  for (const l of world.landmarks) {
    if (l.sight === 'fields') continue;
    ctx.fillStyle = '#c8102e';
    ctx.beginPath(); ctx.moveTo(l.ring[0], l.ring[1]); for (let i = 2; i < l.ring.length; i += 2) ctx.lineTo(l.ring[i], l.ring[i + 1]); ctx.closePath(); ctx.fill();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  mapCanvas.toMap = (x, z) => [(x - x0) / W * S, (z - z0) / H * S];
  mapCanvas.pxPerM = S / W;
}
const mini = $('mini').getContext('2d');
function drawMini() {
  const s = mini.canvas.width, [px, pz] = mapCanvas.toMap(player.x, player.z), zoom = (s / 260) / mapCanvas.pxPerM;
  mini.save(); mini.clearRect(0, 0, s, s);
  mini.beginPath(); mini.arc(s / 2, s / 2, s / 2, 0, 7); mini.clip();
  mini.translate(s / 2, s / 2); mini.rotate(-Math.PI / 2 - Math.atan2(Math.cos(cam.yaw), Math.sin(cam.yaw))); mini.scale(zoom, zoom); mini.translate(-px, -pz);
  mini.drawImage(mapCanvas, 0, 0);
  mini.restore();
  arrow(mini, s / 2, s / 2, player.heading - cam.yaw, 14);
}
function arrow(ctx, x, y, a, r) {   // a: 0 = up
  ctx.save(); ctx.translate(x, y); ctx.rotate(-a); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#c8102e'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.7, r * 0.75); ctx.lineTo(0, r * 0.35); ctx.lineTo(-r * 0.7, r * 0.75); ctx.closePath(); ctx.stroke(); ctx.fill(); ctx.restore();
}
// Big map (M, or click the minimap): scroll to zoom, drag to pan, click a spot or a place name to go there.
const mv = { cx: 0, cz: 0, span: 800, drag: null, moved: false, hits: [] };
const mapOpen = () => $('map').style.display === 'block';
function openMap() {
  mv.cx = player.x; mv.cz = player.z; mv.span = 800;
  $('map').style.display = 'block';
  if (document.pointerLockElement) document.exitPointerLock();
}
function closeMap(stay) {
  $('map').style.display = 'none';
  if (!stay && state === 'play') renderer.domElement.requestPointerLock();
}
function mapView() {
  const c = $('mapc'), w = c.width, h = c.height, K = Math.min(w, h) / mv.span;
  return { c, w, h, K, X: (x) => (x - mv.cx) * K + w / 2, Y: (z) => (z - mv.cz) * K + h / 2,
    toWorld: (sx, sy) => [(sx - w / 2) / K + mv.cx, (sy - h / 2) / K + mv.cz] };
}
function drawMap() {
  const c = $('mapc'), w = c.clientWidth * devicePixelRatio, h = c.clientHeight * devicePixelRatio;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const v = mapView(), ctx = c.getContext('2d'), { x0, z0, step, nx, nz } = world.height;
  ctx.fillStyle = '#2a1d16'; ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(mapCanvas, v.X(x0), v.Y(z0), (nx - 1) * step * v.K, (nz - 1) * step * v.K);
  const dp = devicePixelRatio;
  ctx.font = `600 ${15 * dp}px Fraunces, Georgia, serif`; ctx.textAlign = 'center';
  mv.hits = [];
  for (const l of world.landmarks) {
    const x = v.X(l.x), y = v.Y(l.z), ok = seen.has(l.key);
    if (x < -200 || y < -50 || x > w + 200 || y > h + 50) continue;
    const label = (ok ? '✓ ' : '') + l.name, tw = ctx.measureText(label).width, box = [x - tw / 2 - 6, y - 26 * dp, tw + 12, 21 * dp];
    ctx.fillStyle = 'rgba(30,20,15,0.75)'; ctx.fillRect(...box);
    ctx.fillStyle = ok ? '#f6eee3' : 'rgba(246,238,227,0.7)'; ctx.fillText(label, x, y - 10 * dp);
    mv.hits.push({ box, l });
  }
  if (mv.hover) {   // travel marker under the cursor
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * dp; ctx.beginPath(); ctx.arc(mv.hover[0], mv.hover[1], 7 * dp, 0, 7); ctx.stroke();
  }
  arrow(ctx, v.X(player.x), v.Y(player.z), player.heading + Math.PI, 12 * dp);
  // scale bar
  const m = mv.span > 1200 ? 200 : mv.span > 500 ? 100 : 50, bw = m * v.K;
  ctx.fillStyle = 'rgba(30,20,15,0.75)'; ctx.fillRect(12 * dp, h - 34 * dp, bw + 16 * dp, 24 * dp);
  ctx.fillStyle = '#f6eee3'; ctx.fillRect(20 * dp, h - 18 * dp, bw, 3 * dp);
  ctx.font = `${12 * dp}px Fraunces, Georgia, serif`; ctx.textAlign = 'left'; ctx.fillText(`${m} m`, 20 * dp, h - 22 * dp);
}
// what you stand on at (x, z): terrain, stairs and floors, or paving
const groundY = (x, z) => Math.max(height(x, z), world.stairY(x, z), world.paved.at(x, z));
// a free spot near (x, z): outside buildings and other solids, searching outward in rings
function freeSpot(x, z) {
  const blockedAt = (px, pz) => { const y = groundY(px, pz);
    return world.solids.some((s) => y + 1 > s.base && y < s.top && pointInRing(px, pz, s.p)); };
  for (let r = 0; r <= 60; r += 2) for (let a = 0; a < (r ? 16 : 1); a++) {
    const px = x + Math.cos(a / 16 * 6.283) * r, pz = z + Math.sin(a / 16 * 6.283) * r;
    if (!blockedAt(px, pz)) return [px, pz];
  }
  return [x, z];
}
function travel(x, z) {
  if (player.mode === 'bench' || player.mode === 'ground') toggleSit();   // stand up first
  const [fx, fz] = freeSpot(x, z);
  player.x = fx; player.z = fz; player.y = groundY(fx, fz);
  closeMap();
}
{
  const c = $('mapc'), pos = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * devicePixelRatio, (e.clientY - r.top) * devicePixelRatio]; };
  c.addEventListener('wheel', (e) => {
    e.preventDefault(); const v = mapView(), [sx, sy] = pos(e), [wx, wz] = v.toWorld(sx, sy);
    mv.span = Math.max(120, Math.min(2200, mv.span * (e.deltaY > 0 ? 1.15 : 1 / 1.15)));
    const K = Math.min(v.w, v.h) / mv.span; mv.cx = wx - (sx - v.w / 2) / K; mv.cz = wz - (sy - v.h / 2) / K;   // zoom about the cursor
  }, { passive: false });
  c.addEventListener('pointerdown', (e) => { mv.drag = pos(e); mv.moved = false; c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', (e) => {
    const p = pos(e); mv.hover = p;
    if (!mv.drag) return;
    const K = mapView().K, dx = p[0] - mv.drag[0], dy = p[1] - mv.drag[1];
    if (Math.hypot(dx, dy) > 4 * devicePixelRatio) mv.moved = true;
    if (mv.moved) { mv.cx -= dx / K; mv.cz -= dy / K; mv.drag = p; c.style.cursor = 'grabbing'; }
  });
  c.addEventListener('pointerleave', () => { mv.hover = null; });
  c.addEventListener('pointerup', (e) => {
    const p = pos(e), was = mv.moved; mv.drag = null; c.style.cursor = '';
    if (was) return;
    const hit = mv.hits.findLast(({ box: [bx, by, bw, bh] }) => p[0] >= bx && p[0] <= bx + bw && p[1] >= by && p[1] <= by + bh);
    if (hit) travel(hit.l.x, hit.l.z); else travel(...mapView().toWorld(...p));
  });
  $('mini').addEventListener('click', () => { if (state === 'play') openMap(); });
  $('mapx').onclick = () => closeMap();
}

// ---------- floating building names ----------
let labels = [], labelsOn = true;
function makeLabels() {
  const byRing = new Map(world.landmarks.map((l) => [l.ring, l.name]));
  const items = [], paths = [];
  for (const r of world.roads) if (r.k === 'path' && pointInRing(r.p[0], r.p[1], world.campus)) for (let i = 0; i < r.p.length; i += 2) paths.push([r.p[i], r.p[i + 1]]);
  for (const s of world.solids) {
    if (!s.n || s.id == null || !pointInRing(s.p[0], s.p[1], world.campus)) continue;
    let A = 0; for (let i = 0, j = s.p.length - 2; i < s.p.length; j = i, i += 2) A += s.p[j] * s.p[i + 1] - s.p[i] * s.p[j + 1];
    if (Math.abs(A) / 2 < 300 && !byRing.has(s.p)) continue;   // no labels on sheds and kiosks
    let x = 0, z = 0; for (let i = 0; i < s.p.length; i += 2) { x += s.p[i]; z += s.p[i + 1]; }
    x /= s.p.length / 2; z /= s.p.length / 2;
    if (s.top - height(x, z) > 14) {   // tall: label over the door, on the facade nearest a footpath
      let best = null, bd = 1e9;
      for (let i = 0, j = s.p.length - 2; i < s.p.length; j = i, i += 2) {
        const mx = (s.p[i] + s.p[j]) / 2, mz = (s.p[i + 1] + s.p[j + 1]) / 2, L = Math.hypot(s.p[i] - s.p[j], s.p[i + 1] - s.p[j + 1]);
        if (L < 4) continue;
        for (const pt of paths) { const d = Math.hypot(pt[0] - mx, pt[1] - mz); if (d < bd) { bd = d; best = [mx, mz]; } }
      }
      if (best) { const dx = best[0] - x, dz = best[1] - z, l = Math.hypot(dx, dz) || 1; x = best[0] + dx / l * 1.5; z = best[1] + dz / l * 1.5; }
      items.push({ name: byRing.get(s.p) || s.n, x, z, y: height(x, z) + 4.2 });
    } else items.push({ name: byRing.get(s.p) || s.n, x, z, y: s.top + 3 });
  }
  for (const l of world.landmarks) if (l.sight === 'fields' || l.key === 'gate') items.push({ name: l.name, x: l.x, z: l.z, y: height(l.x, l.z) + (l.key === 'gate' ? 7 : 14) });
  const box = $('labels'); box.replaceChildren();
  labels = items.map((it) => { const d = document.createElement('div'); d.textContent = it.name; box.appendChild(d); return { ...it, el: d, v: new THREE.Vector3(it.x, it.y, it.z) }; });
}
const pv = new THREE.Vector3();
let occT = 0;
const MAXD = 220;
function drawLabels() {
  if (!labelsOn) return;
  const w = innerWidth, h = innerHeight, placed = [];
  // every 0.25 s: is a building between the camera and the label? (sampled along the sight line)
  if (performance.now() - occT > 250) {
    occT = performance.now();
    for (const l of labels) {
      l.hidden = false; const d = camera.position.distanceTo(l.v); if (d > MAXD) continue;
      for (let k = 1; k < 12; k++) {
        const t = k / 12; if (d * (1 - t) < 6) break;
        const x = camera.position.x + (l.x - camera.position.x) * t, y = camera.position.y + (l.y - camera.position.y) * t, z = camera.position.z + (l.z - camera.position.z) * t;
        if (coll.blocked(x, z, y)) { l.hidden = true; break; }
      }
    }
  }
  const order = labels.map((l) => [camera.position.distanceTo(l.v), l]).sort((a, b) => a[0] - b[0]);
  for (const [d, l] of order) {
    pv.copy(l.v).project(camera);
    if (l.hidden || pv.z > 1 || d > MAXD || Math.abs(pv.x) > 1.1 || Math.abs(pv.y) > 1.1) { l.el.style.display = 'none'; continue; }
    const sx = (pv.x + 1) / 2 * w, sy = (1 - pv.y) / 2 * h, sc = Math.max(0.75, Math.min(1.15, 80 / d + 0.6));
    const bw = (l.name.length * 7.6 + 20) * sc, bh = 24 * sc;
    if (placed.some((r) => Math.abs(r[0] - sx) * 2 < r[2] + bw && Math.abs(r[1] - sy) * 2 < r[3] + bh)) { l.el.style.display = 'none'; continue; }
    placed.push([sx, sy, bw, bh]);
    l.el.style.display = '';
    l.el.style.opacity = Math.min(1, (MAXD - d) / 60).toFixed(2);
    l.el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%) scale(${sc.toFixed(2)})`;
  }
}

// ---------- per-frame ----------
const v = new THREE.Vector3(), target = new THREE.Vector3();
function updatePlayer(dt) {
  const sitting = player.mode === 'bench' || player.mode === 'ground';
  let ix = 0, iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) iz -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1; if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  if (state !== 'play') ix = iz = 0;
  if (sitting && (ix || iz)) { player.mode = 'walk'; $('prompt').style.display = 'none'; }
  const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), rx = -Math.cos(cam.yaw), rz = Math.sin(cam.yaw);
  let mx = fx * iz + rx * ix, mz = fz * iz + rz * ix; const ml = Math.hypot(mx, mz);
  const biking = player.mode === 'bike', run = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const want = ml ? (biking ? (run ? 13 : 9) : run ? 6.2 : 3.0) : 0;
  player.speed += (want - player.speed) * Math.min(1, dt * (biking ? 2.2 : 8));
  if (ml) {
    mx /= ml; mz /= ml;
    const th = Math.atan2(mx, mz); let d = th - player.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
    player.heading += d * Math.min(1, dt * (biking ? 4 : 10));
  }
  if (!sitting) {
    const dist = player.speed * dt;
    const hx = Math.sin(player.heading), hz = Math.cos(player.heading);
    let nx = player.x + hx * dist, nz = player.z + hz * dist;
    [nx, nz] = coll.resolve(nx, nz, biking ? 0.55 : 0.35, player.y + 0.6);
    const moved = Math.hypot(nx - player.x, nz - player.z);
    player.x = nx; player.z = nz; player.y = groundY(nx, nz);
    player.phase += moved / (biking ? 0.9 : 0.75) * Math.PI * 0.5;
  }
  const r = character.root; r.position.set(player.x, player.y, player.z); r.rotation.set(0, player.heading, 0);
  if (biking) {
    bike.position.copy(r.position); bike.rotation.set(0, player.heading, 0);
    bike.userData.wheels.forEach((w) => (w.rotation.x -= player.speed * dt / 0.33));
    r.position.y += 0.02;
  }
  character.pose(player.mode, player.phase, Math.min(1, player.speed / 3), dt);
}

function updateCamera(dt) {
  const sitting = player.mode === 'bench' || player.mode === 'ground';
  target.set(player.x, player.y + (sitting ? (player.mode === 'bench' ? 1.15 : 0.8) : player.mode === 'bike' ? 1.75 : 1.55), player.z);
  const want = cam.dist * (player.mode === 'bike' ? 1 + Math.min(0.25, player.speed / 50) : 1);
  const dir = v.set(Math.sin(cam.yaw) * Math.cos(cam.pitch), -Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch));
  let d = want;
  for (let s = 0.4; s <= want; s += 0.3) {   // pull in when a wall or the ground is in the way
    const x = target.x - dir.x * s, y = target.y - dir.y * s, z = target.z - dir.z * s;
    if (y < height(x, z) + 0.3 || coll.blocked(x, z, y)) { d = Math.max(0.6, s - 0.4); break; }
  }
  camera.position.set(target.x - dir.x * d, target.y - dir.y * d, target.z - dir.z * d);
  character.root.visible = bike.visible = d > 1.3; if (player.mode !== 'bike') bike.visible = false;
  camera.fov += ((player.speed > 5 ? 62 : 55) - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix();
  camera.lookAt(target);
}

let fly = { i: 0, t: 0 };
function updateFlyover(dt) {
  const L = world.landmarks.filter((l) => l.sight !== 'fields' || l.key === 'dasilva');
  fly.t += dt; if (fly.t > 13) { fly.t = 0; fly.i = (fly.i + 1) % L.length; }
  const l = L[fly.i], a = fly.t * 0.09 + fly.i * 1.7, R = 95, gy = height(l.x, l.z);
  camera.position.set(l.x + Math.sin(a) * R, gy + 42, l.z + Math.cos(a) * R);
  camera.fov = 50; camera.updateProjectionMatrix();
  camera.lookAt(l.x, gy + 12, l.z);
  $('flyname').textContent = l.name;
}

// shadow map follows the view, snapped to texels so edges do not crawl
const lightBasis = { r: new THREE.Vector3(), u: new THREE.Vector3() };
function updateSun() {
  const dir = sky.sun.userData.dir; if (!dir) return;
  const focus = new THREE.Vector3();
  if (state === 'play' || state === 'paused') focus.set(player.x + Math.sin(cam.yaw) * D.shadowR * 0.45, player.y, player.z + Math.cos(cam.yaw) * D.shadowR * 0.45);
  else focus.copy(camera.position).lerp(new THREE.Vector3(camera.position.x, 0, camera.position.z), 0.8);
  lightBasis.r.set(0, 1, 0).cross(dir).normalize(); lightBasis.u.copy(dir).cross(lightBasis.r).normalize();
  const texel = (2 * D.shadowR) / D.shadow;
  const a = Math.round(focus.dot(lightBasis.r) / texel) * texel, b = Math.round(focus.dot(lightBasis.u) / texel) * texel, c = focus.dot(dir);
  focus.copy(lightBasis.r).multiplyScalar(a).addScaledVector(lightBasis.u, b).addScaledVector(dir, c);
  sky.sun.target.position.copy(focus); sky.sun.position.copy(focus).addScaledVector(dir, 400);
  sky.dome.position.copy(camera.position);
}

const clock = new THREE.Clock();
let frameMs = 0;
function frame() {
  const raw = clock.getDelta(), dt = Math.min(0.05, raw);
  if (state !== 'loading') autoResolution(raw);
  step(dt);
  requestAnimationFrame(frame);
}
function step(dt) {
  if (state === 'loading') return;
  const t0 = performance.now();
  if (state === 'title') updateFlyover(dt);
  else {
    updatePlayer(dt); updateCamera(dt);
    if (performance.now() - lastCheck > 250) { lastCheck = performance.now(); checkPlace(); }
    drawMini(); drawLabels(); if ($('map').style.display === 'block') drawMap();
  }
  particles.update(dt, camera.position.x, camera.position.y, camera.position.z);
  grass.update(state === 'title' ? camera.position.x : player.x, state === 'title' ? camera.position.z : player.z);
  U.uTime.value += dt;
  updateSun();
  if (composer) composer.render(); else renderer.render(scene, camera);
  frameMs = frameMs * 0.95 + (performance.now() - t0) * 0.05;
}

// Debug handles for snapshots and benchmarks (an agent cannot judge what it cannot see).
window.sim = {
  tp(x, z, yaw = cam.yaw, pitch = cam.pitch) { player.x = x; player.z = z; player.y = groundY(x, z); cam.yaw = yaw; cam.pitch = pitch; },
  play() { state = 'play'; $('title').style.display = 'none'; $('flyname').style.display = 'none'; $('tcredit').style.display = 'none'; $('hud').style.display = 'block'; },
  step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) step(dt); },
  bench(n = 60) { const gl = renderer.getContext(); const t0 = performance.now(); for (let i = 0; i < n; i++) { step(1 / 60); } gl.finish(); return { ms: (performance.now() - t0) / n, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; },
  get state() { return { state, player: { ...player }, cam: { ...cam }, frameMs, glError: renderer.getContext().getError() }; },
  setOpts(o) { Object.assign(opts, o); syncOptions(); applySeason(); },
  world: () => world,
  gfx: () => ({ renderer, scene, camera, THREE }),
};

boot().catch((e) => { console.error(e); err(`Could not build the campus: ${e.message}. Try reloading.`); });
requestAnimationFrame(frame);
