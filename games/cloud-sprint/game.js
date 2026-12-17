/* Cloud Sprint - an original 3D endless runner on the clouds.
   three.js r128 (global THREE), plain JS, no build step.
   Sections: config, setup, sky/world, player, particles, obstacles & pickups, track generator,
   bosses & attacks, audio, HUD, gameplay, input, loop. */
(function () {
'use strict';

const $ = (id) => document.getElementById(id);
if (typeof THREE === 'undefined') {
  const e = $('err');
  if (e) { e.hidden = false; e.textContent = 'Could not load three.js. Check your connection and reload.'; }
  return;
}

/* ============================== CONFIG ============================== */
const LANES = 5, LANE_W = 2.3, ROW_LEN = 4;              // 5 lanes, track planned in 4 m rows
const ROWS_BEHIND = 4, ROWS_AHEAD = 44, LOOK = 5, RING = 64;
const SPEED_START = 13, SPEED_MAX = 27, SPEED_RAMP = 210; // m/s, seconds to reach max
const PTS_PER_M = 1.5;                                    // ~1000 pts in ~50 s at the start
const LANE_SPEED = LANE_W / 0.12;                         // one lane in ~0.12 s
const JUMP_V = 11, GRAVITY = 30, SLAM_V = -24, ROLL_TIME = 0.6;
const STAND_H = 1.75, ROLL_H = 0.9;
const GAP_MIN = 7, GAP_MAX = 12;                          // long gaps: 28-48 m (a jump covers <= ~20 m)
const RUNWAY_M = 70;
const BOSS_EVERY = 2000, BOSS_WARN = 3.2, BOSS_FIGHT = 22, BOSS_LEAVE = 2.2, BOSS_BONUS = 500;
const DAY_STAGE = 1800;                                   // points per day-cycle stage
const GROUND = 0.12;
const BEST_KEY = 'cloud-sprint-best', MUTE_KEY = 'cloud-sprint-muted';
const OB_LOW = 1, OB_HIGH = 2, OB_FULL = 3;
const BOSS_NAMES = ['STORM TITAN', 'HAIL SERPENT', 'GALE WITCH', 'SOLAR SENTINEL'];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const smooth = (t) => t * t * (3 - 2 * t);
const laneX = (l) => (l - 2) * LANE_W;
function hash2(a, b) {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }

/* ============================== DOM ============================== */
const elScore = $('score'), elBest = $('best'), elBoss = $('bossbar'), elBossName = $('bossName'), elBossTime = $('bossTime'),
  elBossFill = $('bossFill'), elBanner = $('banner'), elBannerTop = $('bannerTop'), elBannerSub = $('bannerSub'),
  elHint = $('hint'), elPopup = $('popup'), elFlash = $('flash'), elTitle = $('title'), elPause = $('pause'), elOver = $('over'),
  elOverScore = $('overScore'), elOverBest = $('overBest'), elNewBest = $('newBest'), elOverTitle = $('overTitle'),
  elOverReason = $('overReason'), elMute = $('muteIco'), elShield = $('shieldIco'), elTitleBest = $('titleBest');

let best = parseInt(lsGet(BEST_KEY), 10) || 0;

/* ============================== SETUP ============================== */
const canvas = $('game');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  const e = $('err');
  if (e) { e.hidden = false; e.textContent = 'WebGL is not available in this browser.'; }
  return;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xc6e7ff, 50, 260);
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 900);
camera.position.set(0, 4.4, 7.6);

const hemi = new THREE.HemisphereLight(0xe4f3ff, 0x8ea4cc, 0.8);
scene.add(hemi);
const sunLight = new THREE.DirectionalLight(0xffffff, 0.95);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
(function () {
  const sc = sunLight.shadow.camera;
  sc.left = -4; sc.right = 4; sc.top = 4; sc.bottom = -4; sc.near = 1; sc.far = 40;
})();
sunLight.shadow.bias = -0.001;
sunLight.shadow.normalBias = 0.03;
scene.add(sunLight);
scene.add(sunLight.target);

// Shared geometries
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sph: new THREE.SphereGeometry(1, 14, 10),
  sphLo: new THREE.SphereGeometry(1, 10, 7),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  cyl6: new THREE.CylinderGeometry(0.85, 1, 1, 6),
  cone: new THREE.ConeGeometry(1, 1, 10),
  oct: new THREE.OctahedronGeometry(1, 0),
  ico: new THREE.IcosahedronGeometry(1, 0),
  torus: new THREE.TorusGeometry(1, 0.08, 6, 28),
  ring: new THREE.TorusGeometry(1, 0.2, 8, 28),
  ringThin: new THREE.TorusGeometry(1, 0.09, 6, 28),
  flat: (function () { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g; })(),
};
function mk(geo, mat, sx, sy, sz, x, y, z) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x || 0, y || 0, z || 0);
  return m;
}
function additive(color, opacity) {
  return new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: opacity, blending: THREE.AdditiveBlending, depthWrite: false });
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return new THREE.CanvasTexture(c);
}
const glowTex = canvasTex(64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
const laneTex = canvasTex(64, 8, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, w, 0);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
const chevTex = canvasTex(64, 64, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, w, 0);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.35)');
  gr.addColorStop(0.8, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 7; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(14, 20); g.lineTo(32, 42); g.lineTo(50, 20); g.stroke();
});
chevTex.wrapS = chevTex.wrapT = THREE.RepeatWrapping;
const stripeTex = canvasTex(64, 64, (g, w, h) => {
  g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 6;
  for (let k = -64; k < 128; k += 16) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 28, 64); g.stroke(); }
});
stripeTex.wrapS = stripeTex.wrapT = THREE.RepeatWrapping;

const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(),
  _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function writeMat(arr, n, x, y, z, sx, sy, sz) {
  const o = n * 16;
  arr[o] = sx; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
  arr[o + 4] = 0; arr[o + 5] = sy; arr[o + 6] = 0; arr[o + 7] = 0;
  arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = sz; arr[o + 11] = 0;
  arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
}
function makeInstanced(geo, mat, cap, withColor) {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (withColor) {
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }
  m.frustumCulled = false;
  m.count = 0;
  scene.add(m);
  return m;
}

/* ============================== SKY & DAY CYCLE ============================== */
const skyU = {
  uTop: { value: new THREE.Color(0x3a86e8) }, uHor: { value: new THREE.Color(0xc6e7ff) }, uBot: { value: new THREE.Color(0xf2faff) },
  uSunDir: { value: new THREE.Vector3(-0.35, 0.42, -1).normalize() }, uSunCol: { value: new THREE.Color(0xfff1d0) },
};
const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false,
  vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: [
    'uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uBot; uniform vec3 uSunDir; uniform vec3 uSunCol;',
    'varying vec3 vDir;',
    'void main(){',
    '  vec3 d = normalize(vDir);',
    '  float h = d.y;',
    '  vec3 c = h > 0.0 ? mix(uHor, uTop, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(uHor, uBot, pow(clamp(-h * 2.5, 0.0, 1.0), 0.6));',
    '  float s = max(dot(d, normalize(uSunDir)), 0.0);',
    '  c += uSunCol * (smoothstep(0.9974, 0.9986, s) * 1.25 + pow(s, 14.0) * 0.32 + pow(s, 3.0) * 0.08);',
    '  gl_FragColor = vec4(c, 1.0);',
    '}',
  ].join('\n'),
}));
sky.renderOrder = -10;
sky.frustumCulled = false;
scene.add(sky);

const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
const stars = (function () {
  const n = 700, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = Math.random() * Math.PI * 2, y = rand(0.04, 1), rr = Math.sqrt(1 - y * y);
    arr[i * 3] = Math.cos(th) * rr * 560; arr[i * 3 + 1] = y * 560; arr[i * 3 + 2] = Math.sin(th) * rr * 560;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const p = new THREE.Points(g, starMat);
  p.frustumCulled = false;
  scene.add(p);
  return p;
})();

// morning -> golden afternoon -> pink sunset -> starry night -> dawn -> (loop)
const PAL = [
  { top: 0x3a86e8, hor: 0xc6e7ff, bot: 0xf2faff, sun: 0xfff1d0, elev: 0.42, li: 0xffffff, liI: 0.95, hs: 0xe4f3ff, hg: 0x8ea4cc, hI: 0.8, em: 0x262c3a, star: 0, bg: 0xffffff, bgEm: 0x3a4660, cc: 0x9ea3ad },
  { top: 0x4a78c8, hor: 0xffd59a, bot: 0xfff0d6, sun: 0xffc060, elev: 0.2, li: 0xffd8a0, liI: 1.0, hs: 0xffe4bc, hg: 0x9a8494, hI: 0.78, em: 0x3a2a14, star: 0, bg: 0xfff0da, bgEm: 0x5a4020, cc: 0x9c9ea6 },
  { top: 0x3e3584, hor: 0xff8ea4, bot: 0xffb8a8, sun: 0xff6a48, elev: 0.05, li: 0xff9c8a, liI: 0.85, hs: 0xffb4c4, hg: 0x5e4e86, hI: 0.75, em: 0x3e1e2c, star: 0.15, bg: 0xffc6d0, bgEm: 0x5a2a3a, cc: 0xa8a8b2 },
  { top: 0x050920, hor: 0x1a2452, bot: 0x28336a, sun: 0xd6e4ff, elev: 0.48, li: 0x9fb4ff, liI: 0.5, hs: 0x5060a4, hg: 0x141a36, hI: 0.62, em: 0x121840, star: 1, bg: 0x55669e, bgEm: 0x141c40, cc: 0xd2d6e0 },
  { top: 0x3a4e98, hor: 0xffc4a8, bot: 0xf4d6e4, sun: 0xffd4a0, elev: 0.12, li: 0xffd8c4, liI: 0.8, hs: 0xffd8d4, hg: 0x76789e, hI: 0.75, em: 0x302230, star: 0.25, bg: 0xffe2e0, bgEm: 0x4a3040, cc: 0xaeaeb8 },
].map((p) => ({
  top: new THREE.Color(p.top), hor: new THREE.Color(p.hor), bot: new THREE.Color(p.bot), sun: new THREE.Color(p.sun), elev: p.elev,
  li: new THREE.Color(p.li), liI: p.liI, hs: new THREE.Color(p.hs), hg: new THREE.Color(p.hg), hI: p.hI, em: new THREE.Color(p.em),
  star: p.star, bg: new THREE.Color(p.bg), bgEm: new THREE.Color(p.bgEm), cc: new THREE.Color(p.cc),
}));

/* ============================== CLOUD TRACK VISUALS ============================== */
const PUFF_CAP = 2000, STRIP_CAP = 320, DROP_CAP = 400;
// cloud albedo is per palette (PAL.cc): white albedo under these lights clipped the whole deck to flat white
const cloudMat = new THREE.MeshLambertMaterial({ color: 0x9ea3ad, emissive: 0x262c3a });
const puffMesh = makeInstanced(G.sph, cloudMat, PUFF_CAP, true);
puffMesh.receiveShadow = true;
const stripMat = new THREE.MeshBasicMaterial({ color: 0x6fb0ff, map: laneTex, transparent: true, opacity: 0.6, depthWrite: false });
const stripGeo = new THREE.PlaneGeometry(1.0, ROW_LEN * 0.98);
stripGeo.rotateX(-Math.PI / 2);
const stripMesh = makeInstanced(stripGeo, stripMat, STRIP_CAP, false);
stripMesh.renderOrder = 1;

// 16 puff templates per cell: [x, y, z, rx, ry, rz, shade]
const TPL = [];
for (let t = 0; t < 16; t++) {
  const a = [];
  for (let k = 0; k < 4; k++) a.push([rand(-0.42, 0.42), rand(-0.58, -0.48), 0.55 + k * 0.98 + rand(-0.15, 0.15), rand(1.0, 1.2), rand(0.56, 0.68), rand(1.0, 1.25), rand(0.95, 1.0)]);
  for (let k = 0; k < 3; k++) a.push([rand(-0.5, 0.5), rand(-1.45, -1.15), 0.7 + k * 1.3 + rand(-0.2, 0.2), rand(0.9, 1.15), rand(0.7, 0.9), rand(0.9, 1.2), rand(0.76, 0.85)]);
  TPL.push(a);
}

/* ============================== BACKGROUND (parallax) ============================== */
const bgFarMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x3a4660, fog: false });
const bgLowMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x3a4660 });
function makeBgLayer(n, mat, cfg) {
  const clusters = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const k = randi(cfg.pmin, cfg.pmax), puffs = [];
    for (let j = 0; j < k; j++) puffs.push([rand(-1.5, 1.5), rand(-0.25, 0.45), rand(-0.6, 0.6), rand(0.5, 1.0)]);
    const c = { x: 0, y: 0, z: rand(cfg.zMin, cfg.zMax), s: rand(cfg.smin, cfg.smax), puffs: puffs };
    cfg.place(c);
    clusters.push(c);
    total += k;
  }
  const mesh = makeInstanced(G.sphLo, mat, total, false);
  return { mesh: mesh, clusters: clusters, cfg: cfg };
}
const bgFar = makeBgLayer(16, bgFarMat, {
  pmin: 5, pmax: 8, smin: 10, smax: 22, zMin: -470, zMax: -80, f: 0.035,
  place: (c) => { const side = Math.random() < 0.5 ? -1 : 1; c.x = side * rand(40, 190); c.y = rand(-40, 14); },
});
const bgLow = makeBgLayer(14, bgLowMat, {
  pmin: 4, pmax: 7, smin: 6, smax: 12, zMin: -240, zMax: 30, f: 0.5,
  place: (c) => { c.x = rand(-70, 70); c.y = rand(-36, -20); },
});
function updateBgLayer(L, dt) {
  const cfg = L.cfg, arr = L.mesh.instanceMatrix.array, range = cfg.zMax - cfg.zMin;
  let n = 0;
  for (let i = 0; i < L.clusters.length; i++) {
    const c = L.clusters[i];
    c.z += (curSpeed * cfg.f + 0.7) * dt;
    if (c.z > cfg.zMax) { c.z -= range; cfg.place(c); }
    for (let j = 0; j < c.puffs.length; j++) {
      const p = c.puffs[j], r = p[3] * c.s;
      writeMat(arr, n++, c.x + p[0] * c.s, c.y + p[1] * c.s * 0.6, c.z + p[2] * c.s, r, r * 0.58, r);
    }
  }
  L.mesh.count = n;
  L.mesh.instanceMatrix.needsUpdate = true;
}

// Floating islands far away
// fog:false like the far cloud layer (scene fog would hide them); applyPalette hazes them toward the horizon instead
const islandMats = {
  rock: new THREE.MeshPhongMaterial({ color: 0x8a7a8e, emissive: 0x1a1420, flatShading: true, shininess: 6, fog: false }),
  grass: new THREE.MeshPhongMaterial({ color: 0x6fcf7a, emissive: 0x10301a, flatShading: true, shininess: 6, fog: false }),
  tree: new THREE.MeshPhongMaterial({ color: 0x3f9a5c, emissive: 0x0c2414, flatShading: true, shininess: 6, fog: false }),
  trunk: new THREE.MeshLambertMaterial({ color: 0x6a4a3a, fog: false }),
};
const islandList = [islandMats.rock, islandMats.grass, islandMats.tree, islandMats.trunk];
const islandBase = islandList.map((m) => m.color.clone());
const islandCone = new THREE.ConeGeometry(2.2, 3.4, 7);
const islandTop = new THREE.CylinderGeometry(2.3, 2.15, 0.5, 9);
const islands = [];
for (let i = 0; i < 4; i++) {
  const g = new THREE.Group();
  const rock = mk(islandCone, islandMats.rock, 1, 1, 1, 0, -1.7, 0); rock.rotation.x = Math.PI; g.add(rock);
  g.add(mk(islandTop, islandMats.grass, 1, 1, 1, 0, 0.25, 0));
  for (let k = 0; k < 3; k++) {
    const tx = rand(-1.3, 1.3), tz = rand(-1.3, 1.3), ts = rand(0.6, 1.1);
    g.add(mk(G.cyl, islandMats.trunk, 0.1 * ts, 0.6 * ts, 0.1 * ts, tx, 0.5 + 0.3 * ts, tz));
    g.add(mk(G.cone, islandMats.tree, 0.5 * ts, 1.4 * ts, 0.5 * ts, tx, 0.8 + 0.9 * ts, tz));
  }
  g.userData.spin = rand(-0.05, 0.05);
  placeIsland(g, true);
  scene.add(g);
  islands.push(g);
}
function placeIsland(g, initial) {
  const side = Math.random() < 0.5 ? -1 : 1;
  g.position.set(side * rand(95, 170), rand(-22, 12), initial ? rand(-330, -170) : rand(-340, -300));
  g.scale.setScalar(rand(4, 8));
  g.rotation.y = rand(0, 6.28);
}

// Distant birds
const birdMat = new THREE.MeshLambertMaterial({ color: 0x3a3f5a, emissive: 0x10121c });
const birds = [];
for (let i = 0; i < 7; i++) {
  const g = new THREE.Group();
  g.add(mk(G.sphLo, birdMat, 0.25, 0.2, 0.6));
  const wl = new THREE.Group(), wr = new THREE.Group();
  wl.add(mk(G.box, birdMat, 1.1, 0.05, 0.4, -0.55, 0, 0)); wr.add(mk(G.box, birdMat, 1.1, 0.05, 0.4, 0.55, 0, 0));
  g.add(wl); g.add(wr);
  g.userData = { wl: wl, wr: wr, vx: 0, ph: rand(0, 6) };
  placeBird(g, true);
  scene.add(g);
  birds.push(g);
}
function placeBird(g, initial) {
  const dir = Math.random() < 0.5 ? -1 : 1;
  g.userData.vx = dir * rand(3, 7);
  g.position.set(initial ? rand(-80, 80) : -dir * 90, rand(10, 34), rand(-160, -60));
  g.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
  g.scale.setScalar(rand(0.8, 1.4));
}

/* ============================== PLAYER ============================== */
const PM = {
  suit: new THREE.MeshLambertMaterial({ color: 0x23b7aa, emissive: 0x06302c }),
  suitDark: new THREE.MeshLambertMaterial({ color: 0x1a7f87, emissive: 0x05252a }),
  white: new THREE.MeshLambertMaterial({ color: 0xf4f7ff, emissive: 0x2a2f3a }),
  skin: new THREE.MeshLambertMaterial({ color: 0xffc9a0, emissive: 0x3a2010 }),
  hair: new THREE.MeshLambertMaterial({ color: 0x3a2850, emissive: 0x0e0818 }),
  boot: new THREE.MeshLambertMaterial({ color: 0xff7a45, emissive: 0x3a1000 }),
  frame: new THREE.MeshLambertMaterial({ color: 0x272b40 }),
  lens: new THREE.MeshBasicMaterial({ color: 0x8ff6ff }),
  scarf: new THREE.MeshLambertMaterial({ color: 0xff4d7d, emissive: 0x4a0a1f }),
};
const player = {
  lane: 2, x: 0, vx: 0, y: 0, vy: 0, air: false, coyote: 0, rollT: 0, rollQueued: false, jumpBuf: 0, h: STAND_H,
  phase: 0, squash: 0, invuln: 0, shield: false, falling: false, dead: false, runPuff: 0, offEdge: false,
};
const pRoot = new THREE.Group(), pTilt = new THREE.Group(), pSpin = new THREE.Group(), pRig = new THREE.Group();
pRoot.add(pTilt); pTilt.add(pSpin); pSpin.position.y = 0.85; pSpin.add(pRig); pRig.position.y = -0.85;
scene.add(pRoot);
function addP(geo, mat, sx, sy, sz, x, y, z, parent) {
  const m = mk(geo, mat, sx, sy, sz, x, y, z);
  m.castShadow = true;
  (parent || pRig).add(m);
  return m;
}
addP(G.sph, PM.suit, 0.42, 0.48, 0.36, 0, 1.08, 0);                // torso
addP(G.sph, PM.white, 0.28, 0.2, 0.2, 0, 1.2, -0.2);               // chest panel
addP(G.box, PM.white, 0.46, 0.5, 0.22, 0, 1.12, 0.32);              // glider pack
addP(G.box, PM.boot, 0.47, 0.08, 0.23, 0, 1.22, 0.33);              // pack stripe
addP(G.cyl, PM.scarf, 0.25, 0.12, 0.25, 0, 1.42, 0);                // scarf wrap
const pHead = new THREE.Group(); pHead.position.set(0, 1.64, 0); pRig.add(pHead);
addP(G.sph, PM.skin, 0.32, 0.32, 0.32, 0, 0, 0, pHead);
(function () {
  const capGeo = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const cap = addP(capGeo, PM.hair, 0.34, 0.34, 0.34, 0, 0.02, 0.03, pHead);
  cap.rotation.x = 0.4;
  const strap = addP(G.torus, PM.frame, 0.335, 0.335, 0.6, 0, 0.05, 0, pHead);
  strap.rotation.x = Math.PI / 2;
  for (let s = -1; s <= 1; s += 2) {
    const f = addP(G.cyl, PM.frame, 0.13, 0.07, 0.13, s * 0.13, 0.06, -0.27, pHead); f.rotation.x = Math.PI / 2;
    const l = addP(G.cyl, PM.lens, 0.1, 0.075, 0.1, s * 0.13, 0.06, -0.285, pHead); l.rotation.x = Math.PI / 2;
  }
})();
function limb(x, y, len, rad, mat, endMat, ex, ey, ez, eoz) {
  const piv = new THREE.Group();
  piv.position.set(x, y, 0);
  pRig.add(piv);
  addP(G.cyl, mat, rad, len, rad, 0, -len / 2, 0, piv);
  addP(G.sph, endMat, ex, ey, ez, 0, -len - 0.02, eoz, piv);
  return piv;
}
const armL = limb(-0.46, 1.32, 0.5, 0.085, PM.suit, PM.white, 0.11, 0.11, 0.11, 0);
const armR = limb(0.46, 1.32, 0.5, 0.085, PM.suit, PM.white, 0.11, 0.11, 0.11, 0);
const legL = limb(-0.18, 0.72, 0.56, 0.11, PM.suitDark, PM.boot, 0.14, 0.11, 0.2, -0.06);
const legR = limb(0.18, 0.72, 0.56, 0.11, PM.suitDark, PM.boot, 0.14, 0.11, 0.2, -0.06);
armL.rotation.z = -0.12; armR.rotation.z = 0.12;
const scarf = [];
for (let k = 0; k < 7; k++) scarf.push(addP(G.box, PM.scarf, 0.17 - k * 0.012, 0.04, 0.3, 0, 1.4, 0.25 + k * 0.25));
const shieldMat = additive(0x7fe9ff, 0.22);
const shieldBubble = mk(G.sph, shieldMat, 1.15, 1.15, 1.15, 0, 0.9, 0);
shieldBubble.visible = false;
pRoot.add(shieldBubble);

/* ============================== PARTICLES ============================== */
const PMAX = 600;
const pPos = new Float32Array(PMAX * 3), pCol = new Float32Array(PMAX * 3), pSize = new Float32Array(PMAX), pAlpha = new Float32Array(PMAX);
const pVel = new Float32Array(PMAX * 3), pLife = new Float32Array(PMAX), pMax = new Float32Array(PMAX), pS0 = new Float32Array(PMAX),
  pS1 = new Float32Array(PMAX), pA0 = new Float32Array(PMAX), pAnch = new Uint8Array(PMAX), pGrav = new Float32Array(PMAX), pDrag = new Float32Array(PMAX);
let pNext = 0;
const pGeo = new THREE.BufferGeometry();
const pPosAttr = new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage);
const pColAttr = new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage);
const pSizeAttr = new THREE.BufferAttribute(pSize, 1).setUsage(THREE.DynamicDrawUsage);
const pAlphaAttr = new THREE.BufferAttribute(pAlpha, 1).setUsage(THREE.DynamicDrawUsage);
pGeo.setAttribute('position', pPosAttr);
pGeo.setAttribute('aColor', pColAttr);
pGeo.setAttribute('aSize', pSizeAttr);
pGeo.setAttribute('aAlpha', pAlphaAttr);
const pMatU = { uScale: { value: 600 } };
const pMat = new THREE.ShaderMaterial({
  uniforms: pMatU, transparent: true, depthWrite: false,
  vertexShader: [
    'attribute float aSize; attribute float aAlpha; attribute vec3 aColor; uniform float uScale;',
    'varying float vA; varying vec3 vC;',
    'void main(){ vC = aColor; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0);',
    '  gl_PointSize = aSize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }',
  ].join('\n'),
  fragmentShader: [
    'varying float vA; varying vec3 vC;',
    'void main(){ if (vA < 0.004) discard; vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard;',
    '  float a = smoothstep(0.5, 0.05, r); gl_FragColor = vec4(vC, a * vA); }',
  ].join('\n'),
});
const pts = new THREE.Points(pGeo, pMat);
pts.frustumCulled = false;
pts.renderOrder = 5;
scene.add(pts);
// anch: 1 = drifts with the world (ground puffs), 0 = free
function emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, anch, grav, drag) {
  const i = pNext;
  pNext = (pNext + 1) % PMAX;
  pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
  pVel[i * 3] = vx; pVel[i * 3 + 1] = vy; pVel[i * 3 + 2] = vz;
  pCol[i * 3] = r; pCol[i * 3 + 1] = g; pCol[i * 3 + 2] = b;
  pLife[i] = life; pMax[i] = life; pS0[i] = s0; pS1[i] = s1; pA0[i] = a; pAnch[i] = anch; pGrav[i] = grav; pDrag[i] = drag;
  pSize[i] = s0; pAlpha[i] = 0;
}
function updateParticles(dt) {
  const dz = curSpeed * dt;
  for (let i = 0; i < PMAX; i++) {
    if (pLife[i] <= 0) { pAlpha[i] = 0; continue; }
    pLife[i] -= dt;
    if (pLife[i] <= 0) { pAlpha[i] = 0; continue; }
    const t = 1 - pLife[i] / pMax[i], dr = Math.max(0, 1 - pDrag[i] * dt);
    pVel[i * 3] *= dr; pVel[i * 3 + 1] = pVel[i * 3 + 1] * dr - pGrav[i] * dt; pVel[i * 3 + 2] *= dr;
    pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt + (pAnch[i] ? dz : 0);
    pSize[i] = lerp(pS0[i], pS1[i], t);
    let al = pA0[i] * (t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88);
    if (pAnch[i]) {                                       // world puffs drifting at the camera: fade, then cull
      const zz = pPos[i * 3 + 2];
      if (zz > 4) { pLife[i] = 0; pAlpha[i] = 0; continue; }
      if (zz > 1) al *= (4 - zz) / 3;
    }
    pAlpha[i] = al;
  }
  pPosAttr.needsUpdate = true; pSizeAttr.needsUpdate = true; pAlphaAttr.needsUpdate = true; pColAttr.needsUpdate = true;
}
function clearParticles() { for (let i = 0; i < PMAX; i++) { pLife[i] = 0; pAlpha[i] = 0; } }
function puffBurst(x, y, z, n, spread, power) {
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2;
    emit(x + Math.cos(a) * spread * 0.3, y + rand(0, 0.2), z + Math.sin(a) * spread * 0.3,
      Math.cos(a) * power * rand(0.5, 1), rand(0.4, 1.6), Math.sin(a) * power * rand(0.5, 1),
      rand(0.45, 0.8), rand(0.35, 0.6), rand(0.9, 1.5), 0.85, 0.9, 1, 0.75, 1, 0, 3);
  }
}
function sparkle(x, y, z, n, r, g, b, power) {
  for (let k = 0; k < n; k++) {
    emit(x, y, z, rand(-1, 1) * power, rand(-0.5, 1.4) * power, rand(-1, 1) * power,
      rand(0.3, 0.6), rand(0.18, 0.3), 0.02, r, g, b, 1, 0, 2, 2);
  }
}

// Speed lines: thin instanced streaks (GL lines are always 1px, too faint)
const SL = 40;
const slData = [];
const slMat = new THREE.MeshBasicMaterial({ color: 0xb4d6ff, transparent: true, opacity: 0, depthWrite: false, fog: false });
const speedLines = makeInstanced(new THREE.BoxGeometry(0.035, 0.035, 1), slMat, SL, false);
speedLines.renderOrder = 4;
for (let i = 0; i < SL; i++) slData.push({ x: 0, y: 0, z: rand(-50, 8) });
function respawnLine(d) {
  const side = Math.random() < 0.5 ? -1 : 1;
  d.x = side * rand(3, 10); d.y = rand(0.4, 7); d.z = rand(-60, -30);
}
for (let i = 0; i < SL; i++) respawnLine(slData[i]);

/* ============================== OBSTACLES & PICKUPS ============================== */
const M = {
  post: new THREE.MeshLambertMaterial({ color: 0x50567a, emissive: 0x15172a }),
  amber: new THREE.MeshLambertMaterial({ color: 0xffb21e, emissive: 0x7a4200 }),
  amberDark: new THREE.MeshLambertMaterial({ color: 0x8a5a14, emissive: 0x2a1500 }),
  amberGlow: new THREE.MeshBasicMaterial({ color: 0xffe07a }),
  amberHalo: additive(0xffa020, 0.35),
  // high obstacles: saturated mid blues so they read against the white cloud deck
  blue: new THREE.MeshBasicMaterial({ color: 0x1e8fff }),
  blueCore: new THREE.MeshBasicMaterial({ color: 0xbff4ff }),
  blueGlow: new THREE.MeshBasicMaterial({ color: 0x2a9dff, transparent: true, opacity: 0.35, depthWrite: false }),
  goose: new THREE.MeshLambertMaterial({ color: 0x1f6fd6, emissive: 0x0a2a60 }),
  gooseWing: new THREE.MeshLambertMaterial({ color: 0x3a9cff, emissive: 0x0a3060 }),
  purple: new THREE.MeshPhongMaterial({ color: 0x3b2060, emissive: 0x1a0933, flatShading: true, shininess: 6 }),
  rune: new THREE.MeshBasicMaterial({ color: 0xc77dff }),
  runeGlow: additive(0xa04dff, 0.45),
  storm: new THREE.MeshLambertMaterial({ color: 0x40435c, emissive: 0x101222 }),
};
const obPools = {};
function buildObstacle(type, v) {
  const g = new THREE.Group();
  const an = { glow: null, wings: null, rings: null, arcs: null, cap: null };
  if (type === OB_LOW && v === 0) {            // storm-crystal fence
    g.add(mk(G.box, M.post, 2.0, 0.16, 0.32, 0, 0.1, 0));
    g.add(mk(G.box, M.post, 0.14, 0.85, 0.14, -0.98, 0.42, 0));
    g.add(mk(G.box, M.post, 0.14, 0.85, 0.14, 0.98, 0.42, 0));
    for (let k = 0; k < 5; k++) { const c = mk(G.oct, M.amber, 0.2, 0.36, 0.2, -0.66 + k * 0.33, 0.5, 0); c.rotation.y = k * 0.7; g.add(c); }
    an.glow = mk(G.box, M.amberGlow, 1.9, 0.05, 0.05, 0, 0.82, 0); g.add(an.glow);
    g.add(mk(G.box, M.amberHalo, 2.1, 0.5, 0.5, 0, 0.6, 0));
  } else if (type === OB_LOW) {                // row of hail spikes
    g.add(mk(G.box, M.amberDark, 2.0, 0.14, 0.8, 0, 0.07, 0));
    for (let r = 0; r < 2; r++) for (let k = 0; k < 5; k++) {
      g.add(mk(G.cone, M.amber, 0.17, 0.72, 0.17, -0.76 + k * 0.38 + r * 0.18, 0.48, r ? 0.18 : -0.18));
    }
    an.glow = mk(G.box, M.amberGlow, 2.02, 0.04, 0.82, 0, 0.15, 0); g.add(an.glow);
    g.add(mk(G.box, M.amberHalo, 2.1, 0.6, 0.9, 0, 0.45, 0));
  } else if (type === OB_HIGH && v === 0) {    // thunder arc bar at head height
    g.add(mk(G.cyl, M.post, 0.09, 2.3, 0.09, -1.02, 1.15, 0));
    g.add(mk(G.cyl, M.post, 0.09, 2.3, 0.09, 1.02, 1.15, 0));
    g.add(mk(G.sph, M.blue, 0.16, 0.16, 0.16, -1.02, 2.32, 0));
    g.add(mk(G.sph, M.blue, 0.16, 0.16, 0.16, 1.02, 2.32, 0));
    const bar = mk(G.cyl, M.blue, 0.18, 2.0, 0.18, 0, 1.7, 0); bar.rotation.z = Math.PI / 2; g.add(bar);
    an.glow = mk(G.cyl, M.blueGlow, 0.38, 2.05, 0.38, 0, 1.7, 0); an.glow.rotation.z = Math.PI / 2; g.add(an.glow);
    an.arcs = [];
    for (let k = 0; k < 3; k++) { const a = mk(G.box, M.blueCore, 0.5, 0.04, 0.04, 0, 1.7, 0.2); g.add(a); an.arcs.push(a); }
  } else if (type === OB_HIGH) {               // a line of sky-geese at head height
    an.wings = [];
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Group();
      b.position.set(-0.68 + k * 0.68, 1.72 + (k === 1 ? 0.08 : 0), k === 1 ? -0.25 : 0);
      b.add(mk(G.sph, M.goose, 0.17, 0.15, 0.34));
      b.add(mk(G.sph, M.goose, 0.1, 0.1, 0.12, 0, 0.08, -0.32));
      const beak = mk(G.cone, M.amberGlow, 0.04, 0.12, 0.04, 0, 0.07, -0.45); beak.rotation.x = -Math.PI / 2; b.add(beak);
      const wl = new THREE.Group(), wr = new THREE.Group();
      wl.position.set(-0.1, 0.04, 0); wr.position.set(0.1, 0.04, 0);
      wl.add(mk(G.box, M.gooseWing, 0.42, 0.03, 0.2, -0.21, 0, 0)); wr.add(mk(G.box, M.gooseWing, 0.42, 0.03, 0.2, 0.21, 0, 0));
      b.add(wl); b.add(wr);
      an.wings.push(wl, wr);
      g.add(b);
    }
    an.glow = mk(G.box, M.blueGlow, 2.1, 0.55, 0.3, 0, 1.72, 0); g.add(an.glow);
  } else {                                     // dark storm pillar - go around
    g.add(mk(G.cyl6, M.purple, 1, 6.5, 1, 0, 3.25, 0));
    an.rings = [];
    for (let k = 0; k < 3; k++) {
      const r = mk(G.torus, M.rune, 1.02 - k * 0.05, 1.02 - k * 0.05, 1.5, 0, 1.2 + k * 1.7, 0);
      r.rotation.x = Math.PI / 2; g.add(r); an.rings.push(r);
    }
    an.cap = new THREE.Group(); an.cap.position.y = 6.7;
    an.cap.add(mk(G.sphLo, M.storm, 1.3, 0.8, 1.3, 0, 0, 0));
    an.cap.add(mk(G.sphLo, M.storm, 0.9, 0.6, 0.9, 0.9, 0.1, 0.3));
    an.cap.add(mk(G.sphLo, M.storm, 0.9, 0.6, 0.9, -0.8, 0.15, -0.3));
    g.add(an.cap);
    an.glow = mk(G.cyl, M.runeGlow, 1.4, 0.06, 1.4, 0, 0.12, 0); g.add(an.glow);
    g.add(mk(G.cyl, M.runeGlow, 1.12, 6.6, 1.12, 0, 3.3, 0));
  }
  g.userData.an = an;
  g.userData.type = type;
  g.userData.key = type * 10 + v;
  g.userData.ph = rand(0, 6);
  g.visible = false;
  scene.add(g);
  return g;
}
function obAcquire(type, v) {
  const key = type * 10 + v;
  const pool = obPools[key] || (obPools[key] = []);
  const o = pool.pop() || buildObstacle(type, v);
  o.visible = true;
  return o;
}
function obRelease(o) { o.visible = false; obPools[o.userData.key].push(o); }
function animObstacle(o) {
  const an = o.userData.an, t = elapsed + o.userData.ph;
  if (an.glow) an.glow.visible = Math.random() > 0.1;
  if (an.wings) for (let k = 0; k < an.wings.length; k++) an.wings[k].rotation.z = (k % 2 ? -1 : 1) * Math.sin(t * 13 + k) * 0.6;
  if (an.rings) for (let k = 0; k < an.rings.length; k++) an.rings[k].rotation.z = t * (0.8 + k * 0.4);
  if (an.cap) an.cap.rotation.y = t * 0.6;
  if (an.arcs) for (let k = 0; k < an.arcs.length; k++) {
    const a = an.arcs[k];
    a.position.set(rand(-0.8, 0.8), 1.7 + rand(-0.12, 0.12), 0.2);
    a.rotation.z = rand(-1, 1);
    a.visible = Math.random() < 0.6;
  }
}

// Sun-drops (instanced) + halos
const dropMat = new THREE.MeshLambertMaterial({ color: 0xffd23a, emissive: 0xb07400 });
const dropMesh = makeInstanced(new THREE.OctahedronGeometry(0.24, 0), dropMat, DROP_CAP, false);
const haloMat = new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffcf5a, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
const haloMesh = makeInstanced(new THREE.PlaneGeometry(1.15, 1.15), haloMat, DROP_CAP, false);
haloMesh.renderOrder = 3;

// Shield pickup
const shieldPick = new THREE.Group();
shieldPick.add(mk(G.sph, additive(0x7fe9ff, 0.35), 0.6, 0.6, 0.6));
shieldPick.add(mk(G.ico, new THREE.MeshBasicMaterial({ color: 0xc8fbff }), 0.26, 0.26, 0.26));
shieldPick.add(mk(G.torus, new THREE.MeshBasicMaterial({ color: 0x7fe9ff }), 0.7, 0.7, 1));
shieldPick.visible = false;
scene.add(shieldPick);

/* ============================== TRACK GENERATOR ==============================
   The track is a ring of 4 m rows. Stage A lays clouds/gaps LOOK rows ahead; stage B adds obstacles
   and then runs a fairness pass: for every lane the player could occupy (reach mask), either the lane
   stays passable or a neighbour lane is solid in both this row and the previous one (a sidestep exists).
   Otherwise the blocking gap cell / tower is removed. Lane changes are modelled as one lane per row,
   which is slower than the real tween even at top speed (4 m / 27 m/s = 0.148 s > 0.12 s). */
const rows = [];
for (let i = 0; i < RING; i++) {
  rows.push({ idx: -999999, cloud: new Int8Array(5), obs: new Int8Array(5), ovar: new Int8Array(5), oobj: [null, null, null, null, null],
    pick: new Int8Array(5), shield: -1, done: false, reach: 31 });
}
function rowAt(i) { const r = rows[((i % RING) + RING) % RING]; return r.idx === i ? r : null; }
const gen = { cloudFront: 0, finalFront: 0, gapLeft: new Int16Array(5), gapShort: new Uint8Array(5), cloudRun: new Int16Array(5),
  lastObs: new Int32Array(5), lineLane: -1, lineLeft: 0, sinceShield: 0 };

function genReset(startRow) {
  gen.cloudFront = startRow; gen.finalFront = startRow;
  for (let L = 0; L < 5; L++) { gen.gapLeft[L] = 0; gen.gapShort[L] = 0; gen.cloudRun[L] = 10; gen.lastObs[L] = -1000; }
  gen.lineLane = -1; gen.lineLeft = 0; gen.sinceShield = 0;
}
function releaseRow(r) {
  for (let L = 0; L < 5; L++) if (r.oobj[L]) { obRelease(r.oobj[L]); r.oobj[L] = null; }
}
function difficulty() { return clamp((score - 300) / 9000, 0, 1); }
function isCalm(i) {
  if (gameState !== 'play') return true;
  if (i * ROW_LEN - runStart < RUNWAY_M) return true;
  if (boss.state !== 'none') return true;
  const est = score + (i * ROW_LEN - dist) * PTS_PER_M;   // estimated score when the player reaches row i
  return est >= boss.next - 160;
}
function solid(r, L) { return r.cloud[L] === 1 && r.obs[L] !== OB_FULL; }
function passable(r, L) { return r.cloud[L] !== 0 && r.obs[L] !== OB_FULL; }

function layClouds(i) {
  const r = rows[((i % RING) + RING) % RING];
  releaseRow(r);
  r.idx = i; r.done = false; r.shield = -1; r.reach = 31;
  for (let L = 0; L < 5; L++) { r.obs[L] = 0; r.ovar[L] = 0; r.pick[L] = 0; }
  const calm = isCalm(i);
  let active = 0;
  for (let L = 0; L < 5; L++) {
    if (gen.gapLeft[L] > 0 && !calm) {
      r.cloud[L] = gen.gapShort[L] ? 2 : 0;
      gen.gapLeft[L]--;
      gen.cloudRun[L] = 0;
    } else {
      gen.gapLeft[L] = 0;
      r.cloud[L] = 1;
      gen.cloudRun[L]++;
    }
    if (gen.gapLeft[L] > 0) active++;
  }
  if (calm) return;
  const df = difficulty();
  const maxGaps = df < 0.25 ? 2 : 3;
  const pGap = 0.014 + 0.022 * df;
  const start = randi(0, 4);
  for (let k = 0; k < 5 && active < maxGaps; k++) {
    const L = (start + k) % 5;
    if (r.cloud[L] !== 1 || gen.cloudRun[L] < 7 || gen.gapLeft[L] > 0) continue;
    if (Math.random() < pGap) {
      const short = Math.random() < 0.28;
      gen.gapShort[L] = short ? 1 : 0;
      gen.gapLeft[L] = short ? 2 : randi(GAP_MIN, GAP_MAX);   // short = 2 rows: must be jumped, can't be walked
      active++;
    }
  }
}
function canPlace(i, L, minSp) {
  if (i - gen.lastObs[L] < minSp) return false;
  for (let k = -1; k <= 3; k++) {
    const r = rowAt(i + k);
    if (!r) { if (k > 0) return false; continue; }
    if (r.cloud[L] !== 1) return false;
  }
  for (let k = -4; k <= -2; k++) { const r = rowAt(i + k); if (r && r.cloud[L] === 2) return false; }
  return true;
}
function placeObstacles(i, r, df) {
  const spd = Math.min(SPEED_MAX, speed + 1.5);
  const minSp = Math.ceil(spd * 1.15 / ROW_LEN) + 1;      // room to land from a jump and react again
  if (Math.random() < 0.03 + 0.05 * df) {                 // a "wall" row across several lanes (jump or roll)
    const t = Math.random() < 0.5 ? OB_LOW : OB_HIGH, v = randi(0, 1);
    const w = randi(2, df > 0.45 ? 5 : 3), s = randi(0, 5 - w);
    for (let L = s; L < s + w; L++) if (canPlace(i, L, minSp)) { r.obs[L] = t; r.ovar[L] = v; }
    return;
  }
  const pObs = 0.045 + 0.075 * df;
  let fulls = 0;
  for (let L = 0; L < 5; L++) {
    if (Math.random() >= pObs || !canPlace(i, L, minSp)) continue;
    const u = Math.random();
    let t = u < 0.36 ? OB_LOW : u < 0.72 ? OB_HIGH : OB_FULL;
    if (t === OB_FULL && fulls >= 2) t = OB_LOW;
    if (t === OB_FULL) fulls++;
    r.obs[L] = t;
    r.ovar[L] = t === OB_FULL ? 0 : randi(0, 1);
  }
}
function finalizeRow(i) {
  const r = rowAt(i);
  if (!r) return;
  const p = rowAt(i - 1);
  const calm = isCalm(i);
  if (!calm) placeObstacles(i, r, difficulty());

  // ---- fairness pass ----
  const havePrev = !!(p && p.done);
  const reachPrev = havePrev ? p.reach : 31;
  let solidPrev = 31;
  if (havePrev) { solidPrev = 0; for (let L = 0; L < 5; L++) if (solid(p, L)) solidPrev |= 1 << L; }
  for (let L = 0; L < 5; L++) {
    if (!((reachPrev >> L) & 1) || passable(r, L)) continue;
    let ok = false;
    if (L > 0 && ((solidPrev >> (L - 1)) & 1) && solid(r, L - 1)) ok = true;
    if (L < 4 && ((solidPrev >> (L + 1)) & 1) && solid(r, L + 1)) ok = true;
    if (!ok) { if (r.obs[L] === OB_FULL) r.obs[L] = 0; if (r.cloud[L] === 0) r.cloud[L] = 1; }
  }
  let passMask = 0;
  for (let L = 0; L < 5; L++) if (passable(r, L)) passMask |= 1 << L;
  // reach over-approximates where the player can be (sidesteps mid-row past a tower count too)
  let reach = passMask & (reachPrev | (reachPrev << 1) | (reachPrev >> 1)) & 31;
  if (!reach) {                                            // defensive: should never happen
    for (let L = 0; L < 5; L++) if ((reachPrev >> L) & 1) { r.cloud[L] = 1; if (r.obs[L] === OB_FULL) r.obs[L] = 0; }
    reach = reachPrev;
  }
  r.reach = reach;
  r.done = true;
  for (let L = 0; L < 5; L++) if (r.obs[L]) gen.lastObs[L] = i;

  // ---- sun-drop lines (bit0/1 = two drops, bit2 = raised (jump), bit3 = low (roll)) ----
  if (gen.lineLeft <= 0 && Math.random() < (calm ? 0.12 : 0.07)) { gen.lineLane = randi(0, 4); gen.lineLeft = randi(5, 10); }
  if (gen.lineLeft > 0 && i * ROW_LEN - runStart > 20) {
    gen.lineLeft--;
    const L = gen.lineLane;
    if (r.cloud[L] === 2) r.pick[L] = 3 | 4;
    else if (r.cloud[L] === 1) {
      if (r.obs[L] === 0) r.pick[L] = 3;
      else if (r.obs[L] === OB_LOW) r.pick[L] = 3 | 4;
      else if (r.obs[L] === OB_HIGH) r.pick[L] = 3 | 8;
    }
    if (Math.random() < 0.12) gen.lineLane = clamp(gen.lineLane + (Math.random() < 0.5 ? -1 : 1), 0, 4);
  }
  // ---- rare shield bubble ----
  gen.sinceShield++;
  if (!calm && gen.sinceShield > 140 && Math.random() < 0.006) {
    const L = randi(0, 4);
    if (solid(r, L) && r.obs[L] === 0 && r.pick[L] === 0) { r.shield = L; gen.sinceShield = 0; }
  }
  for (let L = 0; L < 5; L++) if (r.obs[L]) r.oobj[L] = obAcquire(r.obs[L], r.ovar[L]);
}
// Re-plan rows past the runway (used when a run starts so the calm attract-mode track gets content).
function regenAhead(fromRow) {
  for (let i = fromRow; i < gen.cloudFront; i++) { const r = rowAt(i); if (r) { releaseRow(r); r.idx = -999999; r.done = false; } }
  gen.cloudFront = fromRow; gen.finalFront = fromRow;
  for (let L = 0; L < 5; L++) { gen.gapLeft[L] = 0; gen.cloudRun[L] = 10; }
  ensureRows();
}
function ensureRows() {
  const need = Math.floor(dist / ROW_LEN) + ROWS_AHEAD;
  while (gen.finalFront <= need) {
    while (gen.cloudFront <= gen.finalFront + LOOK) layClouds(gen.cloudFront++);
    finalizeRow(gen.finalFront++);
  }
}
function cellCloud(s, x) {
  const r = rowAt(Math.floor(s / ROW_LEN));
  if (!r) return true;
  return r.cloud[clamp(Math.round(x / LANE_W + 2), 0, 4)] === 1;
}
function groundUnder() { return cellCloud(dist + 0.45, player.x) || cellCloud(dist - 0.75, player.x); }

/* Write all instanced track visuals for the visible window (no allocations). */
function updateTrackVisuals() {
  const base = Math.floor(dist / ROW_LEN), r0 = base - ROWS_BEHIND, r1 = base + ROWS_AHEAD;
  const pa = puffMesh.instanceMatrix.array, ca = puffMesh.instanceColor.array, sa = stripMesh.instanceMatrix.array;
  const da = dropMesh.instanceMatrix.array, ha = haloMesh.instanceMatrix.array;
  const far = ROWS_AHEAD * ROW_LEN + 2;
  let n = 0, sn = 0, dn = 0;
  shieldPick.visible = false;
  for (let i = r0; i <= r1; i++) {
    const r = rowAt(i);
    if (!r) continue;
    const z0 = dist - i * ROW_LEN;
    const g = smooth(clamp((z0 + far) / 26, 0, 1));
    const gs = Math.max(0.001, g);
    const sink = (1 - g) * 2.5;
    for (let L = 0; L < 5; L++) {
      const lx = laneX(L);
      if (r.cloud[L] === 1) {
        const tpl = TPL[hash2(i, L) & 15];
        const bob = Math.sin(elapsed * 1.3 + i * 0.7 + L * 1.9) * 0.05;
        for (let k = 0; k < tpl.length && n < PUFF_CAP; k++) {
          const p = tpl[k];
          writeMat(pa, n, lx + p[0], p[1] + bob - sink, z0 - p[2], p[3] * gs, p[4] * gs, p[5] * gs);
          const c = p[6];
          ca[n * 3] = c; ca[n * 3 + 1] = c; ca[n * 3 + 2] = Math.min(1, c + 0.04);
          n++;
        }
        if (sn < STRIP_CAP) writeMat(sa, sn++, lx, GROUND + 0.15 - sink, z0 - ROW_LEN / 2, gs, 1, gs);
      }
      const o = r.oobj[L];
      if (o) {
        o.position.set(lx, GROUND - sink, z0 - ROW_LEN / 2);
        o.scale.setScalar(gs);
        animObstacle(o);
      }
      const pk = r.pick[L];
      if ((pk & 3) && dn < DROP_CAP - 1) {
        const y = (pk & 4) ? 2.45 : (pk & 8) ? 0.55 : 1.05;
        for (let slot = 0; slot < 2; slot++) {
          if (!(pk & (1 << slot))) continue;
          const z = z0 - 1 - slot * 2;
          _v.set(lx, GROUND + y + Math.sin(elapsed * 4 + i + slot) * 0.08 - sink, z);
          _q.setFromAxisAngle(_up, elapsed * 3 + i * 0.5 + slot);
          _s.set(gs, gs * 1.3, gs);
          _m4.compose(_v, _q, _s); _m4.toArray(da, dn * 16);
          _s.set(gs, gs, gs);
          _m4.compose(_v, camera.quaternion, _s); _m4.toArray(ha, dn * 16);
          dn++;
        }
      }
    }
    if (r.shield >= 0) {
      shieldPick.visible = true;
      shieldPick.position.set(laneX(r.shield), GROUND + 1.25 + Math.sin(elapsed * 3) * 0.15 - sink, z0 - 2);
      shieldPick.rotation.y = elapsed * 1.5;
      shieldPick.scale.setScalar(gs);
    }
  }
  puffMesh.count = n; puffMesh.instanceMatrix.needsUpdate = true; puffMesh.instanceColor.needsUpdate = true;
  stripMesh.count = sn; stripMesh.instanceMatrix.needsUpdate = true;
  dropMesh.count = dn; dropMesh.instanceMatrix.needsUpdate = true;
  haloMesh.count = dn; haloMesh.instanceMatrix.needsUpdate = true;
}

/* ============================== BOSSES (visual rigs) ============================== */
function buildTitan() {
  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body);
  const mDark = new THREE.MeshLambertMaterial({ color: 0x474d6e, emissive: 0x161a2e });
  const mMid = new THREE.MeshLambertMaterial({ color: 0x5d6590, emissive: 0x1d2140 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfff07a });
  const boltMat = additive(0xbfe8ff, 0.9);
  const P = [[0, 0, 0, 4.6, mDark], [-3.6, 0.8, 0.6, 3.3, mMid], [3.6, 0.8, 0.6, 3.3, mMid], [0, 3.4, -0.4, 3.6, mMid],
    [-2.2, -2.6, 0.8, 2.8, mDark], [2.2, -2.6, 0.8, 2.8, mDark], [-5.6, -0.6, -1, 2.4, mDark], [5.6, -0.6, -1, 2.4, mDark],
    [0, -3.2, 0.4, 2.6, mMid], [-1.8, 2.6, 1.6, 2.2, mDark], [1.8, 2.6, 1.6, 2.2, mDark]];
  for (let k = 0; k < P.length; k++) { const q = P[k]; body.add(mk(G.sph, q[4], q[3], q[3] * 0.85, q[3], q[0], q[1], q[2])); }
  const eyes = [];
  for (let s = -1; s <= 1; s += 2) {
    const e = mk(G.sph, eyeMat, 0.8, 0.5, 0.4, s * 1.5, 0.9, 4.15); body.add(e); eyes.push(e);
    body.add(mk(G.sph, additive(0xfff07a, 0.35), 1.4, 1.0, 0.6, s * 1.5, 0.9, 4.0));
    const brow = mk(G.box, mDark, 1.7, 0.4, 0.6, s * 1.5, 1.65, 4.2); brow.rotation.z = s * 0.35; body.add(brow);
  }
  body.add(mk(G.box, additive(0xfff07a, 0.6), 2.4, 0.22, 0.3, 0, -1.0, 4.3));
  const arms = [];
  for (let s = -1; s <= 1; s += 2) {
    const piv = new THREE.Group(); piv.position.set(s * 5.8, 0.5, 0.5); body.add(piv);
    piv.add(mk(G.sph, mMid, 1.6, 1.4, 1.6, s * 1.4, -0.8, 0.6));
    piv.add(mk(G.sph, mDark, 1.4, 1.2, 1.4, s * 2.6, -2.2, 1.2));
    piv.add(mk(G.sph, mMid, 2.0, 1.8, 2.0, s * 3.2, -3.9, 1.8));
    piv.add(mk(G.sph, boltMat, 1.0, 1.0, 1.0, s * 3.2, -3.9, 3.0));
    piv.userData.side = s;
    arms.push(piv);
  }
  const crackle = [];
  for (let k = 0; k < 6; k++) {
    const b = mk(G.box, boltMat, 0.12, rand(1.5, 3), 0.12, rand(-5, 5), rand(-3, 3), rand(3, 4.5));
    b.rotation.z = rand(-1, 1); body.add(b); crackle.push(b);
  }
  return {
    g: g,
    update: function (dt, t, ch) {
      body.position.y = Math.sin(t * 1.1) * 0.4;
      body.rotation.z = Math.sin(t * 0.6) * 0.05;
      for (let k = 0; k < arms.length; k++) {
        const a = arms[k];
        a.rotation.z = a.userData.side * (0.15 + Math.sin(t * 1.4 + k) * 0.12 + ch * 1.15);
      }
      const es = 1 + ch * 0.6;
      eyes[0].scale.set(0.8 * es, 0.5 * es, 0.4); eyes[1].scale.set(0.8 * es, 0.5 * es, 0.4);
      for (let k = 0; k < crackle.length; k++) {
        crackle[k].visible = Math.random() < 0.12 + ch * 0.5;
        if (crackle[k].visible) crackle[k].rotation.z = rand(-1.2, 1.2);
      }
    },
  };
}
function buildSerpent() {
  const g = new THREE.Group();
  const mIce = new THREE.MeshPhongMaterial({ color: 0x8fd8ff, emissive: 0x1a4060, flatShading: true, shininess: 6 });
  const mBelly = new THREE.MeshLambertMaterial({ color: 0xe6f7ff, emissive: 0x2a4a5a });
  const mSpike = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x406a88 });
  const mEye = new THREE.MeshBasicMaterial({ color: 0xff4f9a });
  const segs = [];
  for (let i = 0; i < 16; i++) {
    const r = 1.5 * (1 - i / 19), s = new THREE.Group();
    s.add(mk(G.ico, mIce, r, r * 0.9, r));
    s.add(mk(G.cone, mSpike, r * 0.35, r * 1.1, r * 0.35, 0, r * 0.95, 0));
    if (i % 3 === 1) {
      const f1 = mk(G.cone, mSpike, r * 0.25, r * 1.3, r * 0.25, -r * 0.9, r * 0.3, 0); f1.rotation.z = 1.1; s.add(f1);
      const f2 = mk(G.cone, mSpike, r * 0.25, r * 1.3, r * 0.25, r * 0.9, r * 0.3, 0); f2.rotation.z = -1.1; s.add(f2);
    }
    g.add(s); segs.push(s);
  }
  const head = new THREE.Group(); g.add(head);
  head.add(mk(G.sph, mIce, 1.7, 1.3, 2.2));
  head.add(mk(G.sph, mBelly, 1.2, 0.7, 1.5, 0, -0.35, 1.5));
  const jaw = new THREE.Group(); jaw.position.set(0, -0.6, 0.6); head.add(jaw);
  jaw.add(mk(G.sph, mBelly, 1.1, 0.4, 1.6, 0, -0.1, 0.9));
  for (let s = -1; s <= 1; s += 2) {
    head.add(mk(G.sph, mEye, 0.32, 0.22, 0.2, s * 0.95, 0.45, 1.45));
    head.add(mk(G.sph, additive(0xff4f9a, 0.35), 0.6, 0.45, 0.3, s * 0.95, 0.45, 1.4));
    const h = mk(G.cone, mSpike, 0.3, 1.8, 0.3, s * 0.8, 1.2, -0.7); h.rotation.x = -0.9; h.rotation.z = -s * 0.3; head.add(h);
    const fang = mk(G.cone, mSpike, 0.1, 0.4, 0.1, s * 0.5, -0.75, 2.6); fang.rotation.x = Math.PI; head.add(fang);
  }
  g.scale.setScalar(1.5);
  return {
    g: g,
    update: function (dt, t, ch) {
      const hx = Math.sin(t * 1.3) * 5.5, hy = Math.sin(t * 0.9) * 1.3 + ch * 2.2, hz = -ch * 3;
      head.position.set(hx, hy, hz);
      head.rotation.y = Math.cos(t * 1.3) * 0.35;
      head.rotation.x = -ch * 0.35;
      jaw.rotation.x = 0.15 + ch * 0.6 + Math.sin(t * 3) * 0.05;
      for (let i = 0; i < segs.length; i++) {
        const k = i + 1;
        segs[i].position.set(Math.sin(t * 1.3 - k * 0.42) * (5.5 + k * 0.25), Math.sin(t * 0.9 - k * 0.5) * 1.3 + k * 0.3 + ch * 1.5 * Math.max(0, 1 - k / 6),
          hz * Math.max(0, 1 - k / 5) - k * 1.55);
        segs[i].rotation.y = Math.cos(t * 1.3 - k * 0.42) * 0.6;
      }
    },
  };
}
function buildWitch() {
  const g = new THREE.Group();
  const mCloak = new THREE.MeshLambertMaterial({ color: 0x2c3570, emissive: 0x10143a, side: THREE.DoubleSide });
  const mVoid = new THREE.MeshBasicMaterial({ color: 0x05060f });
  const mEye = new THREE.MeshBasicMaterial({ color: 0x7ffcff });
  const mWind = additive(0xcff6ff, 0.45);
  g.add(mk(new THREE.ConeGeometry(3.0, 7.5, 20, 1, true), mCloak, 1, 1, 1, 0, -1.5, 0));
  const hem = [];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const c = mk(G.cone, mCloak, 0.5, 1.5, 0.5, Math.cos(a) * 2.8, -5.8, Math.sin(a) * 2.8);
    c.rotation.x = Math.PI; g.add(c); hem.push(c);
  }
  g.add(mk(G.sph, mCloak, 2.0, 1.0, 2.0, 0, 1.6, 0));
  g.add(mk(G.sph, mCloak, 1.55, 1.7, 1.55, 0, 3.0, 0));
  const peak = mk(G.cone, mCloak, 0.9, 2.4, 0.9, 0, 4.6, -0.9); peak.rotation.x = -0.8; g.add(peak);
  g.add(mk(G.sph, mVoid, 1.1, 1.25, 0.6, 0, 2.9, 1.0));
  const eyes = [];
  for (let s = -1; s <= 1; s += 2) {
    const e = mk(G.sph, mEye, 0.22, 0.13, 0.1, s * 0.42, 3.05, 1.55); g.add(e); eyes.push(e);
    g.add(mk(G.sph, additive(0x7ffcff, 0.3), 0.45, 0.3, 0.2, s * 0.42, 3.05, 1.5));
  }
  const arms = [];
  for (let s = -1; s <= 1; s += 2) {
    const piv = new THREE.Group(); piv.position.set(s * 1.9, 1.6, 0.2); g.add(piv);
    const sl = mk(G.cone, mCloak, 0.7, 3.2, 0.7, 0, -1.6, 0); sl.rotation.x = Math.PI; piv.add(sl);
    piv.add(mk(G.sph, mEye, 0.3, 0.3, 0.3, 0, -3.3, 0));
    piv.add(mk(G.sph, additive(0x9ffbff, 0.4), 0.7, 0.7, 0.7, 0, -3.3, 0));
    piv.userData.side = s;
    arms.push(piv);
  }
  const rings = [];
  const ringGeo = new THREE.TorusGeometry(4.2, 0.07, 6, 60, Math.PI * 1.4);
  for (let k = 0; k < 3; k++) {
    const holder = new THREE.Group(); holder.rotation.x = Math.PI / 2 + (k - 1) * 0.35; holder.rotation.z = k * 0.6;
    holder.position.y = -1 + k * 1.2;
    const r = new THREE.Mesh(ringGeo, mWind); holder.add(r); g.add(holder);
    rings.push(r);
  }
  return {
    g: g,
    update: function (dt, t, ch) {
      g.rotation.y = Math.sin(t * 0.7) * 0.12;
      for (let k = 0; k < rings.length; k++) rings[k].rotation.z = t * (1.2 + k * 0.5) * (1 + ch * 2.5) * (k % 2 ? -1 : 1);
      for (let k = 0; k < arms.length; k++) arms[k].rotation.z = arms[k].userData.side * (0.3 + ch * 1.7 + Math.sin(t * 1.6 + k) * 0.12);
      for (let k = 0; k < hem.length; k++) hem[k].rotation.z = Math.sin(t * 3 + k * 1.3) * 0.25;
      const es = 1 + ch * 0.8;
      eyes[0].scale.set(0.22 * es, 0.13 * es, 0.1); eyes[1].scale.set(0.22 * es, 0.13 * es, 0.1);
    },
  };
}
function buildSentinel() {
  const g = new THREE.Group();
  const mStone = new THREE.MeshPhongMaterial({ color: 0x9a8f7c, emissive: 0x2a2014, flatShading: true, shininess: 6 });
  const mStoneDark = new THREE.MeshPhongMaterial({ color: 0x6a6152, emissive: 0x1a140c, flatShading: true, shininess: 6 });
  const mRune = new THREE.MeshBasicMaterial({ color: 0xff9a3c });
  const mCore = new THREE.MeshBasicMaterial({ color: 0xfff2c0 });
  const mIris = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
  const mPupil = new THREE.MeshBasicMaterial({ color: 0x1a0500 });
  const mFlame = additive(0xff7a2a, 0.45);
  const ring = new THREE.Group(); g.add(ring);
  ring.add(mk(new THREE.TorusGeometry(5, 0.9, 8, 32), mStone, 1, 1, 1));
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const b = mk(G.box, mStoneDark, 0.9, 1.4, 1.3, Math.cos(a) * 5, Math.sin(a) * 5, 0); b.rotation.z = a; ring.add(b);
    const rr = mk(G.box, mRune, 0.3, 0.7, 0.1, Math.cos(a) * 5, Math.sin(a) * 5, 0.7); rr.rotation.z = a; ring.add(rr);
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const sp = mk(G.box, mStoneDark, 0.4, 2.4, 0.4, Math.cos(a) * 3.2, Math.sin(a) * 3.2, -0.2); sp.rotation.z = a + Math.PI / 2; ring.add(sp);
  }
  const eye = new THREE.Group(); g.add(eye);
  const core = mk(G.sph, mCore, 1.8, 1.8, 1.8); eye.add(core);
  eye.add(mk(G.sph, mIris, 0.95, 0.95, 0.3, 0, 0, 1.62));
  eye.add(mk(G.sph, mPupil, 0.45, 0.45, 0.2, 0, 0, 1.82));
  const halo = mk(new THREE.TorusGeometry(2.6, 0.45, 8, 32), mFlame, 1, 1, 1); g.add(halo);
  const outer = mk(new THREE.TorusGeometry(6.3, 0.35, 6, 40), additive(0xffa040, 0.22), 1, 1, 1); g.add(outer);
  const glow = mk(G.sph, additive(0xffb060, 0.25), 3.0, 3.0, 3.0); g.add(glow);
  return {
    g: g,
    update: function (dt, t, ch) {
      ring.rotation.z += dt * (0.3 + ch * 2.2);
      eye.rotation.y = clamp((player.x - boss.x) * 0.03, -0.45, 0.45);
      eye.rotation.x = 0.22;
      const pulse = 1 + Math.sin(t * 6) * 0.06 + ch * 0.25;
      halo.scale.setScalar(pulse); glow.scale.setScalar(3 * pulse);
      outer.rotation.z = -t * 0.4;
      core.scale.setScalar(1.8 * (1 + ch * 0.12));
    },
  };
}
const bosses = [buildTitan(), buildSerpent(), buildWitch(), buildSentinel()];
for (let k = 0; k < bosses.length; k++) { bosses[k].g.visible = false; scene.add(bosses[k].g); }
const boss = { state: 'none', type: 0, last: -1, faced: 0, t: 0, next: BOSS_EVERY, cd: 0, lastPat: -1, streak: 0, charge: 0, x: 0, y: 40, z: -190,
  sx: 0, sy: 40, sz: -190 };

/* ============================== BOSS ATTACKS ============================== */
const K_STRIKE = 1, K_LASER = 2, K_WAVE = 3, K_TAIL = 4, K_BOULDER = 5, K_TORN = 6, K_RINGL = 7, K_RINGH = 8, K_GUST = 9;
const C_RED = 0xff3b3b, C_AMBER = 0xffb21e, C_BLUE = 0x3cc8ff, C_WHITE = 0xffffff, C_ORANGE = 0xff7a1a;
const AM = {
  bolt: additive(0xe0f4ff, 0.95), boltGlow: additive(0x6fb8ff, 0.35),
  laserCore: additive(0xfff6d8, 1.0), laserGlow: additive(0xff7a1a, 0.5),
  waveCore: additive(0xfff3b0, 0.95), waveGlow: additive(0x59c8ff, 0.4),
  ice: new THREE.MeshPhongMaterial({ color: 0xa8e4ff, emissive: 0x1c4a66, flatShading: true, shininess: 6 }),
  boulder: new THREE.MeshPhongMaterial({ color: 0x4f9ee0, emissive: 0x0c2a48, flatShading: true, shininess: 30 }),
  iceSpike: new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x3a6a88 }),
  fire: additive(0xff7a1a, 0.95), fireCore: new THREE.MeshBasicMaterial({ color: 0xffe9a0 }), fireHigh: additive(0xff4f8a, 0.95),
  torn: new THREE.MeshBasicMaterial({ color: 0x7d8fb8, map: stripeTex, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
  torn2: new THREE.MeshBasicMaterial({ color: 0x3c4870, map: stripeTex, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }),
};
function Pool(build) { this.build = build; this.free = []; }
Pool.prototype.get = function () { const m = this.free.pop() || this.build(); m.visible = true; return m; };
Pool.prototype.put = function (m) { if (m) { m.visible = false; this.free.push(m); } };
function addHidden(g) { g.visible = false; scene.add(g); return g; }
const boltPool = new Pool(function () {
  const g = new THREE.Group(), seg = [];
  for (let k = 0; k < 7; k++) {
    const a = new THREE.Mesh(G.box, AM.bolt), b = new THREE.Mesh(G.box, AM.boltGlow);
    g.add(a); g.add(b); seg.push(a, b);
  }
  g.add(mk(G.sph, AM.boltGlow, 1.4, 0.4, 1.4, 0, 0.2, 0));
  g.userData.seg = seg;
  return addHidden(g);
});
function shapeBolt(g) {
  const seg = g.userData.seg;
  let x = 0, y = 26;
  for (let k = 0; k < 7; k++) {
    const nx = k === 6 ? 0 : rand(-1, 1), ny = 26 - (k + 1) * 26 / 7;
    const dx = nx - x, dy = ny - y, len = Math.sqrt(dx * dx + dy * dy), rz = Math.atan2(-dx, dy);
    const mx = (x + nx) / 2, my = (y + ny) / 2, a = seg[k * 2], b = seg[k * 2 + 1];
    a.position.set(mx, my, 0); a.rotation.set(0, 0, rz); a.scale.set(0.16, len + 0.1, 0.16);
    b.position.set(mx, my, 0); b.rotation.set(0, 0, rz); b.scale.set(0.65, len + 0.2, 0.65);
    x = nx; y = ny;
  }
}
const laserPool = new Pool(function () {
  const g = new THREE.Group();
  g.add(mk(G.cyl, AM.laserCore, 0.16, 1, 0.16));
  g.add(mk(G.cyl, AM.laserGlow, 0.5, 1, 0.5));
  return addHidden(g);
});
const wavePool = new Pool(function () {
  const g = new THREE.Group();
  g.add(mk(G.box, AM.waveCore, LANE_W * 5 + 1.2, 0.26, 0.24, 0, 0.42, 0));
  g.add(mk(G.box, AM.waveGlow, LANE_W * 5 + 1.6, 0.8, 0.9, 0, 0.4, 0));
  const arcs = [];
  for (let k = 0; k < 6; k++) { const a = mk(G.box, AM.bolt, 1.2, 0.05, 0.05, 0, 0.5, 0); g.add(a); arcs.push(a); }
  g.userData.arcs = arcs;
  return addHidden(g);
});
const tailPool = new Pool(function () {
  const g = new THREE.Group();
  const c = mk(G.cyl, AM.ice, 0.42, LANE_W * 5 + 1.4, 0.42, 0, 1.82, 0); c.rotation.z = Math.PI / 2; g.add(c);
  for (let k = 0; k < 9; k++) g.add(mk(G.cone, AM.iceSpike, 0.18, 0.62, 0.18, -5.6 + k * 1.4, 2.4, 0));
  g.add(mk(G.box, AM.waveGlow, LANE_W * 5 + 1.4, 0.14, 0.6, 0, 1.38, 0));
  g.add(mk(G.sph, AM.ice, 0.7, 0.55, 0.55, LANE_W * 2.5 + 0.9, 1.82, 0));
  return addHidden(g);
});
const boulderPool = new Pool(function () {
  const g = new THREE.Group();
  const rock = mk(G.ico, AM.boulder, 0.95, 0.95, 0.95, 0, 0.95, 0); g.add(rock);
  g.add(mk(G.sph, additive(0x2a7fd0, 0.25), 1.5, 1.5, 1.5, 0, 0.95, 0));
  rock.add(mk(G.cone, AM.iceSpike, 0.25, 0.6, 0.25, 0, 0.9, 0));
  const sp = mk(G.cone, AM.iceSpike, 0.25, 0.6, 0.25, 0, -0.9, 0); sp.rotation.x = Math.PI; rock.add(sp);
  g.userData.rock = rock;
  return addHidden(g);
});
const tornCone = new THREE.ConeGeometry(1.6, 5.4, 18, 1, true);
const tornPool = new Pool(function () {
  const g = new THREE.Group();
  const a = mk(tornCone, AM.torn, 1, 1, 1, 0, 2.7, 0); a.rotation.x = Math.PI; g.add(a);
  const b = mk(tornCone, AM.torn2, 0.62, 1.02, 0.62, 0, 2.7, 0); b.rotation.x = Math.PI; g.add(b);
  const base = mk(G.torus, AM.torn2, 1.2, 1.2, 2, 0, 0.2, 0); base.rotation.x = Math.PI / 2; g.add(base);
  g.userData.a = a; g.userData.b = b;
  return addHidden(g);
});
const ringLPool = new Pool(function () {
  const g = new THREE.Group();
  g.add(mk(G.ring, AM.fire, 0.42, 0.42, 0.42, 0, 0.5, 0));
  g.add(mk(G.ringThin, AM.fireCore, 0.42, 0.42, 0.42, 0, 0.5, 0));
  g.add(mk(G.sph, additive(0xff9a3c, 0.25), 0.9, 0.9, 0.3, 0, 0.5, 0));
  return addHidden(g);
});
const ringHPool = new Pool(function () {
  const g = new THREE.Group();
  const a = mk(G.ring, AM.fireHigh, 0.9, 0.9, 0.9, 0, 1.78, 0); a.rotation.x = Math.PI / 2; g.add(a);
  const b = mk(G.ringThin, AM.fireCore, 0.9, 0.9, 0.9, 0, 1.78, 0); b.rotation.x = Math.PI / 2; g.add(b);
  return addHidden(g);
});

const attacks = [];
for (let i = 0; i < 28; i++) {
  attacks.push({ on: false, kind: 0, lane: 0, lane2: 0, t: 0, tele: 1, z: 0, pz: 0, v: 0, x: 0, sw: -24, dir: 1,
    done: false, fired: false, beeped: false, m: null, bolts: [null, null, null] });
}
function newAttack(kind, lane, tele, delay) {
  for (let i = 0; i < attacks.length; i++) {
    const a = attacks[i];
    if (a.on) continue;
    a.on = true; a.kind = kind; a.lane = lane; a.lane2 = lane; a.t = -(delay || 0); a.tele = tele;
    a.z = -56; a.pz = -56; a.v = 30; a.x = lane >= 0 ? laneX(lane) : 0; a.sw = -24; a.dir = 1;
    a.done = false; a.fired = false; a.beeped = false; a.m = null;
    a.bolts[0] = a.bolts[1] = a.bolts[2] = null;
    return a;
  }
  return null;
}
function poolFor(kind) {
  switch (kind) {
    case K_LASER: return laserPool;
    case K_WAVE: return wavePool;
    case K_TAIL: return tailPool;
    case K_BOULDER: return boulderPool;
    case K_TORN: return tornPool;
    case K_RINGL: return ringLPool;
    case K_RINGH: return ringHPool;
    default: return null;
  }
}
function releaseAttack(a) {
  const pool = poolFor(a.kind);
  if (pool && a.m) pool.put(a.m);
  for (let k = 0; k < 3; k++) if (a.bolts[k]) { boltPool.put(a.bolts[k]); a.bolts[k] = null; }
  a.m = null; a.on = false;
}
function clearAttacks() { for (let i = 0; i < attacks.length; i++) if (attacks[i].on) releaseAttack(attacks[i]); }

// Telegraph strips: one glowing chevron strip per lane, rewritten each frame.
const tStrips = [], tI = new Float32Array(5), tZ0 = new Float32Array(5), tZ1 = new Float32Array(5), tC = new Int32Array(5);
for (let L = 0; L < 5; L++) {
  const tex = chevTex.clone(); tex.needsUpdate = true;
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const m = new THREE.Mesh(G.flat, mat);
  m.visible = false; m.renderOrder = 2;
  scene.add(m);
  tStrips.push(m);
}
function stripSet(L, col, inten, z0, z1) {
  if (L < 0 || L > 4 || inten <= tI[L]) return;
  tI[L] = inten; tC[L] = col; tZ0[L] = Math.min(z0, z1); tZ1[L] = Math.max(z0, z1);
}
function applyStrips() {
  for (let L = 0; L < 5; L++) {
    const m = tStrips[L];
    if (tI[L] < 0.02) { m.visible = false; }
    else {
      const len = Math.max(0.5, tZ1[L] - tZ0[L]);
      m.visible = true;
      m.position.set(laneX(L), GROUND + 0.34, (tZ0[L] + tZ1[L]) / 2);
      m.scale.set(1.95, 1, len);
      m.material.color.setHex(tC[L]);
      m.material.opacity = Math.min(1, tI[L]);
      m.material.map.repeat.set(1, len / 3);
      m.material.map.offset.y = (elapsed * 1.8) % 1;
    }
    tI[L] = 0;
  }
}
function laneOverlap(L) { return Math.abs(player.x - laneX(L)) < 1.05; }
// Is lane L about to be hit by something (used so gusts never shove you into an attack)?
function laneDanger(L) {
  for (let i = 0; i < attacks.length; i++) {
    const a = attacks[i];
    if (!a.on || a.t < 0) continue;
    if ((a.kind === K_STRIKE || a.kind === K_LASER) && a.lane === L) return true;
    if (a.kind === K_BOULDER || a.kind === K_RINGL || a.kind === K_RINGH) { if (a.lane === L && a.z < 2) return true; }
    if (a.kind === K_TORN && (a.lane === L || a.lane2 === L) && a.z < 2) return true;
  }
  return false;
}
function laneHasCloud(L) {
  for (let k = -1; k <= 3; k++) { const r = rowAt(Math.floor(dist / ROW_LEN) + k); if (r && r.cloud[L] !== 1) return false; }
  return true;
}
let hintKind = 0, hintEta = 99, lastBeep = 0, lastThunder = 0;
function considerHint(kind, eta) { if (eta < hintEta && eta < 1.5) { hintEta = eta; hintKind = kind; } }
function crossing(a, hd) { return a.pz <= hd && a.z >= -hd; }

function updateAttacks(dt) {
  hintKind = 0; hintEta = 99;
  const P = player, live = gameState === 'play';
  for (let i = 0; i < attacks.length; i++) {
    const a = attacks[i];
    if (!a.on) continue;
    a.t += dt;
    if (a.t < 0) continue;
    if (!a.beeped) { a.beeped = true; if (elapsed - lastBeep > 0.12) { lastBeep = elapsed; SFX.beep(); } }
    const tele = a.t < a.tele;
    const blink = 0.5 + 0.38 * Math.sin(a.t * 24);
    const mine = a.lane < 0 || a.lane === P.lane || a.lane2 === P.lane;
    switch (a.kind) {
      case K_STRIKE: {
        if (tele) { stripSet(a.lane, C_RED, blink, -36, 4); if (mine) considerHint(K_STRIKE, a.tele - a.t); break; }
        const at = a.t - a.tele;
        if (!a.fired) {
          a.fired = true;
          for (let k = 0; k < 3; k++) {
            const b = boltPool.get(); shapeBolt(b);
            b.position.set(laneX(a.lane), GROUND, -3 - k * 11 - rand(0, 3));
            a.bolts[k] = b;
            sparkle(laneX(a.lane), GROUND + 0.3, b.position.z, 10, 0.8, 0.95, 1, 6);
          }
          if (elapsed - lastThunder > 0.15) { lastThunder = elapsed; SFX.thunder(); }
          addShake(0.35); flash(0.22);
        }
        stripSet(a.lane, C_WHITE, Math.max(0, 1 - at * 2.4), -36, 4);
        for (let k = 0; k < 3; k++) if (a.bolts[k]) a.bolts[k].visible = at < 0.4 && ((elapsed * 40) | 0) % 3 !== 0;
        if (live && !a.done && at < 0.25 && laneOverlap(a.lane)) hitPlayer('Struck by lightning');
        if (at > 0.45) releaseAttack(a);
        break;
      }
      case K_LASER: {
        if (tele) { stripSet(a.lane, C_ORANGE, blink, -48, 4); if (mine) considerHint(K_LASER, a.tele - a.t); break; }
        const at = a.t - a.tele;
        if (!a.fired) { a.fired = true; a.m = laserPool.get(); SFX.laser(); addShake(0.25); }
        orientBeam(a.m, boss.x, boss.y, boss.z + 1.9, laneX(a.lane), GROUND, 6);
        a.m.children[1].scale.set(0.5 + Math.random() * 0.15, 1, 0.5 + Math.random() * 0.15);
        stripSet(a.lane, C_ORANGE, 0.95, -48, 4);
        if (Math.random() < 0.6) sparkle(laneX(a.lane) + rand(-0.6, 0.6), GROUND + 0.2, rand(-20, 2), 2, 1, 0.6, 0.2, 4);
        if (live && !a.done && at < 1.0 && laneOverlap(a.lane)) hitPlayer('Burned by a solar beam');
        if (at > 1.05) releaseAttack(a);
        break;
      }
      case K_GUST: {
        if (tele) { considerHint(a.dir < 0 ? -1 : -2, a.tele - a.t); gustWisps(a.dir); break; }
        if (live) {
          const tl = P.lane + a.dir;
          if (tl >= 0 && tl <= 4 && !laneDanger(tl) && laneHasCloud(tl)) { P.lane = tl; addShake(0.22); }
          SFX.gust();
          for (let k = 0; k < 14; k++) emit(P.x - a.dir * 3, GROUND + rand(0.3, 2.5), rand(-3, 2), a.dir * rand(14, 24), rand(-1, 1), 0, 0.5, 0.25, 0.6, 0.85, 0.97, 1, 0.7, 0, 0, 1);
        }
        releaseAttack(a);
        break;
      }
      default: updateMover(a, dt, tele, blink, live, mine);
    }
  }
  setHint(hintKind);
}
function gustWisps(dir) {
  if (Math.random() < 0.5) {
    emit(camX - dir * 9, rand(0.5, 5), rand(-6, 3), dir * rand(16, 26), rand(-0.5, 0.5), 0, 0.7, 0.2, 0.5, 0.85, 0.97, 1, 0.55, 0, 0, 0.5);
  }
}
function orientBeam(g, ax, ay, az, bx, by, bz) {
  _v.set(bx - ax, by - ay, bz - az);
  const len = _v.length();
  g.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  _v.divideScalar(len);
  g.quaternion.setFromUnitVectors(_up, _v);
  g.scale.set(1, len, 1);
}
function updateMover(a, dt, tele, blink, live, mine) {
  const P = player;
  const col = (a.kind === K_WAVE || a.kind === K_RINGL) ? C_AMBER : (a.kind === K_TAIL || a.kind === K_RINGH) ? C_BLUE : C_RED;
  const hintK = (a.kind === K_WAVE || a.kind === K_RINGL) ? K_WAVE : (a.kind === K_TAIL || a.kind === K_RINGH) ? K_TAIL : K_BOULDER;
  if (tele) {
    const eta = (a.tele - a.t) + 56 / a.v;
    if (a.lane < 0) { for (let L = 0; L < 5; L++) stripSet(L, col, blink, -58, 3); }
    else if (a.kind === K_TORN) { stripSet(a.lane, col, blink, -58, a.sw); stripSet(a.lane2, col, blink, a.sw, 3); }
    else stripSet(a.lane, col, blink, -58, 3);
    if (mine) considerHint(hintK, eta);
    return;
  }
  if (!a.fired) {
    a.fired = true;
    a.m = poolFor(a.kind).get();
    a.z = -56; a.pz = -56;
    if (a.kind === K_BOULDER) SFX.rumble(); else SFX.whoosh();
    if (a.kind === K_WAVE || a.kind === K_TAIL) addShake(0.25);
  }
  a.pz = a.z;
  a.z += a.v * dt;
  // lateral position (tornadoes slide one lane at a.sw)
  if (a.kind === K_TORN) {
    const k = smooth(clamp((a.z - a.sw) / 7, 0, 1));
    a.x = lerp(laneX(a.lane), laneX(a.lane2), k);
  }
  const m = a.m;
  m.position.set(a.lane < 0 ? 0 : a.x, GROUND, a.z);
  switch (a.kind) {
    case K_WAVE: {
      const arcs = m.userData.arcs;
      for (let k = 0; k < arcs.length; k++) { arcs[k].position.set(rand(-6, 6), 0.4 + rand(-0.3, 0.3), rand(-0.3, 0.3)); arcs[k].rotation.z = rand(-0.6, 0.6); }
      m.children[1].scale.y = 0.8 * (0.8 + Math.random() * 0.4);
      break;
    }
    case K_BOULDER: m.userData.rock.rotation.x += dt * a.v / 0.95; break;
    case K_TORN:
      m.userData.a.rotation.y += dt * 9; m.userData.b.rotation.y -= dt * 12;
      if (Math.random() < 0.5) emit(a.x + rand(-1, 1), GROUND + rand(0, 3), a.z + rand(-1, 1), rand(-3, 3), rand(1, 4), rand(-3, 3), 0.5, 0.25, 0.1, 0.85, 0.9, 1, 0.8, 0, -1, 1);
      break;
    case K_RINGL: m.rotation.z += dt * 8; break;
    case K_RINGH: m.rotation.y += dt * 5; break;
    default: break;
  }
  if (a.z < 1.5) {
    if (a.lane < 0) { for (let L = 0; L < 5; L++) stripSet(L, col, 0.55, a.z, 3); }
    else if (a.kind === K_TORN) { stripSet(a.lane, col, 0.55, a.z, Math.max(a.z, a.sw)); stripSet(a.lane2, col, 0.55, Math.min(-0.01, Math.max(a.z, a.sw)), 3); }
    else stripSet(a.lane, col, 0.55, a.z, 3);
    if (mine && !a.done) considerHint(hintK, -a.z / a.v);
  }
  // collision as it sweeps past the player (z = 0)
  if (live && !a.done) {
    let hit = false, why = '';
    switch (a.kind) {
      case K_WAVE: if (crossing(a, 0.45) && P.y < 0.62) { hit = true; why = 'Zapped by a lightning wave'; } break;
      case K_TAIL: if (crossing(a, 0.5) && P.y + P.h > 1.42) { hit = true; why = 'Swept by the serpent\'s tail'; } break;
      case K_BOULDER: if (crossing(a, 0.7) && Math.abs(P.x - a.x) < 1.15 && P.y < 1.0) { hit = true; why = 'Flattened by a hail boulder'; } break;
      case K_TORN: if (crossing(a, 0.8) && Math.abs(P.x - a.x) < 1.2) { hit = true; why = 'Swept away by a tornado'; } break;
      case K_RINGL: if (crossing(a, 0.3) && Math.abs(P.x - a.x) < 1.0 && P.y < 0.7) { hit = true; why = 'Scorched by a fire ring'; } break;
      case K_RINGH: if (crossing(a, 0.3) && Math.abs(P.x - a.x) < 1.0 && P.y + P.h > 1.5) { hit = true; why = 'Scorched by a fire ring'; } break;
      default: break;
    }
    if (hit) { a.done = true; hitPlayer(why); }
  }
  if (a.z > 16) releaseAttack(a);
}

function pickLanes(n, includePlayer) {
  const ls = [0, 1, 2, 3, 4];
  for (let i = 4; i > 0; i--) { const j = randi(0, i); const t = ls[i]; ls[i] = ls[j]; ls[j] = t; }
  if (includePlayer) { const k = ls.indexOf(player.lane); ls[k] = ls[0]; ls[0] = player.lane; }
  return ls.slice(0, n);
}
function bossPattern() {
  const d = boss.faced, tele = Math.max(0.8, 1.0 - 0.05 * d), v = Math.min(46, 30 + 3.5 * d), rnd = Math.random;
  let pick = rnd() < 0.5 ? 0 : 1;
  if (pick === boss.lastPat) { boss.streak++; if (boss.streak >= 2) { pick = 1 - pick; boss.streak = 0; } } else boss.streak = 0;
  boss.lastPat = pick;
  let dur = 2;
  const T = boss.type;
  if (T === 0) {                                   // STORM TITAN
    if (pick === 0) {
      const n = Math.min(3, 1 + (rnd() < 0.55 + 0.1 * d ? 1 : 0) + (d >= 1 && rnd() < 0.35 + 0.1 * d ? 1 : 0));
      pickLanes(n, rnd() < 0.8).forEach((l) => newAttack(K_STRIKE, l, tele, 0));
      dur = tele + 0.5;
      if (d >= 1 && rnd() < 0.35 + 0.1 * d) {
        pickLanes(Math.min(3, n), rnd() < 0.6).forEach((l) => newAttack(K_STRIKE, l, tele, tele + 0.35));
        dur = tele * 2 + 0.9;
      }
    } else {
      const n = 1 + (d >= 1 && rnd() < 0.5 ? 1 : 0) + (d >= 3 && rnd() < 0.4 ? 1 : 0);
      for (let k = 0; k < n; k++) { const a = newAttack(K_WAVE, -1, tele, k * 1.05); if (a) a.v = v * 0.85; }
      dur = tele + (n - 1) * 1.05 + 1.2;
    }
  } else if (T === 1) {                            // HAIL SERPENT
    if (pick === 0) {
      const n = Math.min(4, 2 + (rnd() < 0.3 + 0.15 * d ? 1 : 0) + (d >= 2 ? 1 : 0));
      pickLanes(n, true).forEach((l, k) => { const a = newAttack(K_BOULDER, l, tele, k * 0.3); if (a) a.v = v; });
      dur = tele + (n - 1) * 0.3 + 1.2;
    } else {
      const a = newAttack(K_TAIL, -1, tele, 0); if (a) a.v = v * 0.8;
      dur = tele + 1.4;
      if (d >= 2 && rnd() < 0.5) {
        pickLanes(2, true).forEach((l, k) => { const b = newAttack(K_BOULDER, l, tele, tele + 1.0 + k * 0.3); if (b) b.v = v; });
        dur += 1.6;
      }
    }
  } else if (T === 2) {                            // GALE WITCH
    if (pick === 0) {
      const a = newAttack(K_GUST, -1, tele + 0.1, 0);
      if (a) a.dir = player.lane <= 1 ? 1 : player.lane >= 3 ? -1 : (rnd() < 0.5 ? -1 : 1);
      dur = tele + 0.5;
      if (d >= 1) { spawnTornadoes(1, tele, v, tele + 0.5); dur += tele + 1.2; }
    } else {
      const n = Math.min(3, 1 + (rnd() < 0.5 + 0.15 * d ? 1 : 0) + (d >= 2 && rnd() < 0.4 ? 1 : 0));
      spawnTornadoes(n, tele, v, 0);
      dur = tele + 1.6;
    }
  } else {                                         // SOLAR SENTINEL
    if (pick === 0) {
      const n = Math.min(3, 1 + (rnd() < 0.55 ? 1 : 0) + (d >= 1 && rnd() < 0.4 ? 1 : 0));
      pickLanes(n, rnd() < 0.8).forEach((l) => newAttack(K_LASER, l, tele, 0));
      dur = tele + 1.15;
    } else {
      const n = Math.min(4, 2 + (rnd() < 0.4 + 0.1 * d ? 1 : 0) + (d >= 2 ? 1 : 0));
      pickLanes(n, true).forEach((l, k) => { const a = newAttack(rnd() < 0.5 ? K_RINGL : K_RINGH, l, tele, k * 0.45); if (a) a.v = v * 0.9; });
      dur = tele + (n - 1) * 0.45 + 1.2;
    }
  }
  boss.cd = dur + Math.max(0.45, 1.25 - 0.15 * d);
}
function spawnTornadoes(n, tele, v, delay) {
  let cov = 0, made = 0;
  const used = [false, false, false, false, false];
  for (let tries = 0; tries < 40 && made < n; tries++) {
    const l = made === 0 && Math.random() < 0.7 ? player.lane : randi(0, 4);
    if (used[l]) continue;
    const l2 = l === 0 ? 1 : l === 4 ? 3 : (Math.random() < 0.5 ? l - 1 : l + 1);
    const nc = cov | (1 << l) | (1 << l2);
    if (nc === 31) continue;                       // always leave a free lane
    const a = newAttack(K_TORN, l, tele, delay + made * 0.25);
    if (!a) break;
    a.lane2 = l2; a.v = v * 0.8; a.sw = -24;
    cov = nc; used[l] = true; made++;
  }
}
let forcedBoss = -1;   // debug only
function bossStartWarning() {
  let tp = randi(0, 3);
  if (tp === boss.last) tp = (tp + randi(1, 3)) % 4;
  if (forcedBoss >= 0) { tp = forcedBoss; forcedBoss = -1; }
  boss.type = tp; boss.last = tp; boss.state = 'warn'; boss.t = 0; boss.charge = 0; boss.lastPat = -1; boss.streak = 0;
  boss.x = 0; boss.y = 48; boss.z = -190;
  bosses[tp].g.visible = true;
  showBanner('WARNING', BOSS_NAMES[tp] + ' INCOMING', 'warn', BOSS_WARN);
  SFX.warn();
  addShake(0.3);
}
// Cancel attacks still being telegraphed; movers already in flight finish as harmless visuals.
function defuseAttacks() {
  for (let i = 0; i < attacks.length; i++) {
    const a = attacks[i];
    if (!a.on) continue;
    if (a.fired && a.m && a.kind !== K_LASER) a.done = true;
    else releaseAttack(a);
  }
}
function bossLeave() {
  boss.state = 'leave'; boss.t = 0;
  boss.sx = boss.x; boss.sy = boss.y; boss.sz = boss.z;
}
function bossEnd() {
  bossLeave(); boss.faced++; boss.next += BOSS_EVERY;
  defuseAttacks();
  bonus += BOSS_BONUS;
  showBanner('SURVIVED!', '+' + BOSS_BONUS + ' BONUS', 'good', 2.4);
  flash(0.75); SFX.survive();
  elBoss.hidden = true;
}
let bossTimeShown = -1, bossFillShown = -1;
function setBossFill(p) {
  if (Math.abs(p - bossFillShown) < 0.002) return;
  bossFillShown = p;
  elBossFill.style.transform = 'scaleX(' + p.toFixed(4) + ')';
}
function updateBoss(dt) {
  if (boss.state === 'none') {
    if (gameState === 'play' && score >= boss.next) bossStartWarning();
    return;
  }
  const B = bosses[boss.type];
  boss.t += dt;
  const ax = Math.sin(elapsed * 0.45) * 3.2, ay = 11 + Math.sin(elapsed * 0.9) * 0.6, az = -50;
  if (boss.state === 'warn') {
    const k = smooth(clamp(boss.t / BOSS_WARN, 0, 1));
    boss.x = lerp(0, ax, k); boss.y = lerp(48, ay, k); boss.z = lerp(-190, az, k);
    if (boss.t >= BOSS_WARN && gameState === 'play') {   // never start a fight on the death / game-over screen
      boss.state = 'fight'; boss.t = 0; boss.cd = 0.5;
      elBossName.textContent = BOSS_NAMES[boss.type];
      elBoss.hidden = false; bossTimeShown = -1; bossFillShown = -1; setBossFill(0);
      addShake(0.4);
    }
  } else if (boss.state === 'fight') {
    boss.x = ax; boss.y = ay; boss.z = az;
    boss.cd -= dt;
    if (gameState === 'play' && boss.cd <= 0 && boss.t < BOSS_FIGHT - 4.0) bossPattern();
    if (gameState === 'play') {
      setBossFill(clamp(boss.t / BOSS_FIGHT, 0, 1));
      const left = Math.max(0, Math.ceil(BOSS_FIGHT - boss.t));
      if (left !== bossTimeShown) { bossTimeShown = left; elBossTime.textContent = 'SURVIVE ' + left + 's'; }
      if (boss.t >= BOSS_FIGHT) bossEnd();
    }
  } else if (boss.state === 'leave') {
    const k = clamp(boss.t / BOSS_LEAVE, 0, 1), kk = k * k;
    boss.x = boss.sx + kk * 25 * (boss.type % 2 ? 1 : -1); boss.y = boss.sy + kk * 45; boss.z = boss.sz - kk * 140;
    if (boss.t >= BOSS_LEAVE) { B.g.visible = false; boss.state = 'none'; }
  }
  let ch = 0;
  for (let i = 0; i < attacks.length; i++) { const a = attacks[i]; if (a.on && a.t >= 0 && a.t < a.tele) { ch = 1; break; } }
  boss.charge += (ch - boss.charge) * Math.min(1, dt * 6);
  B.g.position.set(boss.x, boss.y, boss.z);
  B.update(dt, elapsed, boss.charge);
}
function hideBoss() {
  for (let k = 0; k < bosses.length; k++) bosses[k].g.visible = false;
  boss.state = 'none'; boss.faced = 0; boss.next = BOSS_EVERY; boss.last = -1; boss.charge = 0;
  elBoss.hidden = true;
}

/* ============================== AUDIO (WebAudio synth) ============================== */
const AU = { ctx: null, master: null, noise: null, windG: null, muted: lsGet(MUTE_KEY) === '1' };
function audioStart() {
  if (AU.ctx) { if (AU.ctx.state === 'suspended') AU.ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try { AU.ctx = new AC(); } catch (e) { AU.ctx = null; return; }
  const c = AU.ctx;
  AU.master = c.createGain();
  AU.master.gain.value = AU.muted ? 0 : 0.8;
  const comp = c.createDynamicsCompressor();
  AU.master.connect(comp); comp.connect(c.destination);
  const len = Math.floor(c.sampleRate * 2), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  AU.noise = buf;
  const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
  const g = c.createGain(); g.gain.value = 0;
  src.connect(f); f.connect(g); g.connect(AU.master); src.start();
  AU.windG = g;
}
function tone(f0, f1, dur, type, vol, delay) {
  const c = AU.ctx;
  if (!c || AU.muted) return;
  const t = c.currentTime + (delay || 0);
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(AU.master);
  o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, vol, ftype, f0, f1, q, delay) {
  const c = AU.ctx;
  if (!c || AU.muted || !AU.noise) return;
  const t = c.currentTime + (delay || 0);
  const s = c.createBufferSource(); s.buffer = AU.noise;
  const f = c.createBiquadFilter(); f.type = ftype; f.Q.value = q || 1;
  f.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(AU.master);
  s.loop = true;                                   // random offset into a looping buffer: long sounds never run out
  s.start(t, Math.random() * 1.2); s.stop(t + dur + 0.05);
}
const SFX = {
  jump() { tone(420, 820, 0.16, 'square', 0.045); tone(840, 1250, 0.12, 'sine', 0.05, 0.02); },
  roll() { noise(0.3, 0.16, 'lowpass', 1400, 250, 1); },
  slam() { noise(0.18, 0.14, 'bandpass', 600, 2400, 1); },
  land(v) { tone(150, 55, 0.14, 'sine', 0.22 * v); noise(0.12, 0.08 * v, 'lowpass', 800, 200, 1); },
  lane() { noise(0.12, 0.07, 'bandpass', 2200, 800, 1.4); },
  bump() { tone(120, 90, 0.08, 'sine', 0.12); },
  pick(n) { const f = 880 * Math.pow(2, Math.min(n, 12) / 12); tone(f, f, 0.08, 'triangle', 0.07); tone(f * 1.5, f * 1.5, 0.12, 'sine', 0.05, 0.05); },
  shield() { tone(500, 1000, 0.3, 'sine', 0.12); tone(750, 1500, 0.3, 'triangle', 0.06, 0.05); },
  pop() { noise(0.25, 0.2, 'highpass', 3000, 800, 0.8); tone(900, 200, 0.25, 'sine', 0.12); },
  warn() {
    for (let k = 0; k < 3; k++) { tone(220, 200, 0.38, 'sawtooth', 0.08, k * 0.45); tone(110, 100, 0.38, 'square', 0.05, k * 0.45); }
    tone(55, 38, 1.6, 'sine', 0.3); noise(1.3, 0.14, 'lowpass', 400, 60, 1);
  },
  beep() { tone(1040, 1040, 0.07, 'square', 0.03); },
  thunder() { noise(1.3, 0.45, 'lowpass', 2400, 70, 0.7); tone(70, 32, 0.9, 'sine', 0.35); noise(0.08, 0.3, 'highpass', 4000, 2000, 1); },
  laser() { tone(1200, 300, 1.0, 'sawtooth', 0.045); tone(150, 140, 1.0, 'square', 0.05); noise(1.0, 0.06, 'bandpass', 3000, 1500, 3); },
  gust() { noise(0.8, 0.28, 'bandpass', 250, 1600, 0.9); },
  whoosh() { noise(0.5, 0.16, 'bandpass', 500, 2200, 1); },
  rumble() { noise(0.6, 0.22, 'lowpass', 300, 80, 1); },
  death() { tone(600, 70, 0.8, 'square', 0.08); noise(0.6, 0.25, 'lowpass', 1800, 100, 0.8); },
  fall() { tone(900, 120, 1.3, 'sine', 0.12); noise(1.2, 0.12, 'bandpass', 1200, 300, 1); },
  survive() { const f = [523, 659, 784, 1046]; for (let k = 0; k < 4; k++) tone(f[k], f[k], 0.25, 'triangle', 0.09, k * 0.1); tone(1046, 1046, 0.6, 'sine', 0.06, 0.4); },
  start() { tone(523, 523, 0.1, 'triangle', 0.08); tone(784, 784, 0.18, 'triangle', 0.08, 0.09); },
};
function setMuted(m) {
  AU.muted = m;
  lsSet(MUTE_KEY, m ? '1' : '0');
  if (AU.master) AU.master.gain.value = m ? 0 : 0.8;
  elMute.hidden = !m;
}

/* ============================== HUD / EFFECTS ============================== */
let flashV = 0, flashShown = -1, shake = 0, bannerT = 0, popupT = 0, hintShown = 0;
function flash(v) { flashV = Math.max(flashV, v); }
function addShake(v) { shake = Math.max(shake, v); }
function showBanner(top, sub, cls, dur) {
  elBannerTop.textContent = top; elBannerSub.textContent = sub;
  elBanner.className = 'show ' + cls;
  bannerT = dur;
}
function showPopup(text) { elPopup.textContent = text; elPopup.className = ''; void elPopup.offsetWidth; elPopup.className = 'show'; popupT = 0.9; }
function setHint(k) {
  if (k === hintShown) return;
  hintShown = k;
  if (!k || gameState !== 'play') { elHint.className = ''; return; }
  if (k === K_WAVE) { elHint.textContent = 'JUMP!'; elHint.className = 'show jump'; }
  else if (k === K_TAIL) { elHint.textContent = 'ROLL!'; elHint.className = 'show roll'; }
  else if (k === -1) { elHint.textContent = '← GUST'; elHint.className = 'show gust'; }
  else if (k === -2) { elHint.textContent = 'GUST →'; elHint.className = 'show gust'; }
  else if (k === K_BOULDER) { elHint.textContent = 'DODGE!'; elHint.className = 'show move'; }
  else { elHint.textContent = 'MOVE!'; elHint.className = 'show move'; }
}
let lastScoreShown = -1;
function updateHUD(rdt) {
  const s = Math.floor(score);
  if (s !== lastScoreShown) { lastScoreShown = s; elScore.textContent = s; }
  flashV = Math.max(0, flashV - rdt * 2.2);
  const fq = Math.round(flashV * 200) / 200;           // only touch the DOM when the value changes
  if (fq !== flashShown) { flashShown = fq; elFlash.style.opacity = fq; }
  if (gameState !== 'paused') {                        // banners / popups hold while paused
    if (bannerT > 0) { bannerT -= rdt; if (bannerT <= 0) elBanner.className = ''; }
    if (popupT > 0) { popupT -= rdt; if (popupT <= 0) elPopup.className = ''; }
  }
  if (elShield.hidden === player.shield) elShield.hidden = !player.shield;
  if (AU.windG && AU.ctx) {
    const w = gameState === 'play' ? 0.03 + (speed - SPEED_START) / (SPEED_MAX - SPEED_START) * 0.06 : gameState === 'title' ? 0.02 : 0.005;
    AU.windG.gain.setTargetAtTime(w, AU.ctx.currentTime, 0.3);
  }
}

/* ============================== GAME STATE ============================== */
let gameState = 'title';
let dist = 0, prevDist = 0, runStart = 0, runT = 0, speed = SPEED_START, curSpeed = 9, score = 0, bonus = 0;
let elapsed = 0, deathT = 0, slowT = 0, overT = 0, camX = 0, camY = 4.6, fov = 62, dropCombo = 0, lastDropT = -9;
let deathReason = '';

function resetPlayer() {
  const P = player;
  P.lane = 2; P.x = 0; P.vx = 0; P.y = 0; P.vy = 0; P.air = false; P.coyote = 0; P.rollT = 0; P.rollQueued = false;
  P.jumpBuf = 0; P.h = STAND_H; P.squash = 0; P.invuln = 0; P.shield = false; P.falling = false; P.dead = false; P.offEdge = false;
  pSpin.rotation.set(0, 0, 0); pSpin.position.y = 0.85; pSpin.scale.setScalar(1); pRig.visible = true;
}
function resetWorld() {
  for (let i = 0; i < RING; i++) { releaseRow(rows[i]); rows[i].idx = -999999; rows[i].done = false; }
  clearAttacks();
  hideBoss();
  clearParticles();
  dist = 0; prevDist = 0; runStart = 0; runT = 0; score = 0; bonus = 0; speed = SPEED_START;
  genReset(-ROWS_BEHIND - 2);
  resetPlayer();
  camX = 0;
  ensureRows();
}
function startRun() {
  gameState = 'play';
  runStart = dist; runT = 0; bonus = 0; score = 0; speed = SPEED_START;
  boss.next = BOSS_EVERY;
  regenAhead(Math.floor((runStart + RUNWAY_M) / ROW_LEN) + 1);
  elTitle.hidden = true; elOver.hidden = true; elPause.hidden = true;
  SFX.start();
}
function restart() {
  resetWorld();
  flash(0.6);
  startRun();
}
function togglePause() {
  if (gameState === 'play') { gameState = 'paused'; elPause.hidden = false; setHint(0); }
  else if (gameState === 'paused') { gameState = 'play'; elPause.hidden = true; }
}
let god = false;   // debug only (?debug)
function hitPlayer(why) {
  const P = player;
  if (gameState !== 'play' || P.invuln > 0 || god) return;
  if (P.shield) {
    P.shield = false; P.invuln = 1.3;
    SFX.pop(); flash(0.35); addShake(0.4);
    sparkle(P.x, GROUND + 1, 0, 24, 0.6, 0.95, 1, 7);
    return;
  }
  die(why || 'Wiped out');
}
function die(why) {
  const P = player;
  gameState = 'dying';
  deathReason = why; deathT = 0; slowT = 0.55;
  P.dead = true; P.air = true; P.vy = 7; P.rollT = 0;
  SFX.death(); flash(1); addShake(0.8);
  sparkle(P.x, GROUND + 1, 0, 30, 1, 0.85, 0.5, 8);
  puffBurst(P.x, GROUND, 0, 14, 1.2, 4);
  setHint(0);
}
function startFall() {
  const P = player;
  if (gameState !== 'play') return;
  if (god) { P.y = 0; P.vy = 0; P.air = false; P.offEdge = false; return; }
  gameState = 'dying';
  deathReason = 'You ran off the edge of the clouds';
  deathT = 0; P.falling = true; P.air = true;
  SFX.fall();
  setHint(0);
}
function gameOver() {
  gameState = 'over'; overT = 0;
  const s = Math.floor(score), isBest = s > best;
  if (isBest) { best = s; lsSet(BEST_KEY, String(best)); }
  elBest.textContent = best; elTitleBest.textContent = best;
  elOverScore.textContent = s; elOverBest.textContent = best;
  elNewBest.hidden = !isBest;
  elOverTitle.textContent = player.falling ? 'Lost in the sky' : 'Knocked out';
  elOverReason.textContent = deathReason;
  elOver.hidden = false;
  elBoss.hidden = true;
  clearAttacks();                                         // nothing keeps firing on the game-over screen
  if (boss.state === 'warn' || boss.state === 'fight') bossLeave();   // no bonus
  setHint(0);
}

/* ============================== PLAYER UPDATE ============================== */
function doJump() {
  const P = player;
  P.air = true; P.vy = JUMP_V; P.rollT = 0; P.jumpBuf = 0; P.coyote = 0; P.offEdge = false;
  SFX.jump();
  puffBurst(P.x, GROUND, 0.2, 6, 0.8, 2);
}
function land() {
  const P = player, impact = -P.vy;
  P.air = false; P.y = 0; P.vy = 0; P.offEdge = false;
  P.squash = clamp(impact / 40, 0.12, 0.38);
  puffBurst(P.x, GROUND, 0.2, impact > 15 ? 14 : 8, 1, impact > 15 ? 4 : 2.5);
  if (impact > 4) SFX.land(clamp(impact / 20, 0.3, 1));
  if (P.rollQueued) { P.rollQueued = false; P.rollT = ROLL_TIME; SFX.roll(); }
  if (P.jumpBuf > 0) doJump();
}
function moveLane(d) {
  const P = player, nl = P.lane + d;
  if (nl < 0 || nl > 4) { SFX.bump(); addShake(0.05); return; }
  P.lane = nl;
  SFX.lane();
}
function actJump() {
  const P = player;
  if (!P.air) doJump(); else P.jumpBuf = 0.14;
}
function actRoll() {
  const P = player;
  if (!P.air) { if (P.rollT <= 0) SFX.roll(); P.rollT = ROLL_TIME; }
  else { P.vy = Math.min(P.vy, SLAM_V); P.rollQueued = true; P.jumpBuf = 0; SFX.slam(); }
}
function updatePlayer(dt) {
  const P = player;
  // lateral tween toward target lane
  const tx = laneX(P.lane), d = tx - P.x;
  if (Math.abs(d) > 0.002) {
    const v = Math.max(LANE_SPEED * 0.35, Math.min(LANE_SPEED, Math.abs(d) * 28));
    P.x += Math.sign(d) * Math.min(Math.abs(d), v * dt);
    P.vx = Math.sign(d) * v;
  } else { P.x = tx; P.vx = 0; }
  if (P.invuln > 0) P.invuln -= dt;
  if (P.falling) { P.vy -= GRAVITY * dt; P.y += P.vy * dt; return; }
  const py = P.y;                                     // height before this step (landing is judged from it)
  if (P.dead) {
    P.vy -= GRAVITY * dt; P.y += P.vy * dt;
    if (P.y < 0 && (py >= 0 || P.y > -0.6) && groundUnder()) { P.y = 0; P.vy = 0; }
    return;
  }
  if (P.air) {
    P.vy -= GRAVITY * dt * (P.vy < 0 ? 1.15 : 1);
    P.y += P.vy * dt;
    if (P.y <= 0) {
      // Came down from above onto cloud: always land, however big the step. Walked off an edge: only a
      // tiny tolerance, so 2-row "jump" gaps can't be run across. Jump landings keep a 0.4 m edge grace.
      const tol = P.offEdge ? 0.05 : 0.4;
      if (groundUnder() && (py > 0 || P.y > -tol)) land();
      else if (P.y < -tol && gameState === 'play') startFall();
    }
  } else {
    P.y = 0;
    if (!groundUnder()) {
      P.coyote += dt;
      if (P.coyote > 0.08) { P.air = true; P.vy = 0; P.offEdge = true; }
    } else P.coyote = 0;
  }
  if (P.jumpBuf > 0) P.jumpBuf -= dt;
  if (P.rollT > 0) P.rollT -= dt;
  P.h = P.rollT > 0 ? ROLL_H : STAND_H;
  // running dust
  if (!P.air && curSpeed > 1) {
    P.runPuff -= dt;
    if (P.runPuff <= 0) {
      P.runPuff = P.rollT > 0 ? 0.03 : 0.07;
      emit(P.x + rand(-0.25, 0.25), GROUND + 0.05, 0.35, rand(-0.6, 0.6), rand(0.3, 1), rand(0.5, 1.5), rand(0.35, 0.55), 0.3, rand(0.8, 1.2), 0.85, 0.9, 1, 0.55, 1, 0, 2);
    }
  }
}
function checkObstacles() {
  const P = player;
  const a = Math.floor((prevDist - 1.5) / ROW_LEN), b = Math.floor((dist + 1.5) / ROW_LEN);
  const lo = prevDist - 0.3, hi = dist + 0.3;
  for (let i = a; i <= b; i++) {
    const r = rowAt(i);
    if (!r) continue;
    for (let L = 0; L < 5; L++) {
      const t = r.obs[L];
      if (!t) continue;
      const sC = i * ROW_LEN + ROW_LEN / 2, hd = t === OB_FULL ? 0.85 : 0.3;
      if (hi < sC - hd || lo > sC + hd) continue;
      if (Math.abs(P.x - laneX(L)) > (t === OB_FULL ? 1.0 : 1.05)) continue;
      let hit = false, why = '';
      if (t === OB_LOW) { hit = P.y < 0.72; why = 'Tripped on a storm barrier'; }
      else if (t === OB_HIGH) { hit = P.y + P.h > 1.42; why = r.ovar[L] ? 'Clipped by a flock of sky-geese' : 'Zapped by a thunder bar'; }
      else { hit = true; why = 'Ran into a storm tower'; }
      if (hit) { hitPlayer(why); return; }
    }
  }
}
function collectPickups() {
  const P = player;
  const a = Math.floor((prevDist - 1.5) / ROW_LEN), b = Math.floor((dist + 1.5) / ROW_LEN);
  for (let i = a; i <= b; i++) {
    const r = rowAt(i);
    if (!r) continue;
    for (let L = 0; L < 5; L++) {
      const pk = r.pick[L];
      if (!(pk & 3) || Math.abs(P.x - laneX(L)) > 1.0) continue;
      const y = (pk & 4) ? 2.45 : (pk & 8) ? 0.55 : 1.05;
      if (y < P.y - 0.45 || y > P.y + P.h + 0.45) continue;
      for (let slot = 0; slot < 2; slot++) {
        if (!(r.pick[L] & (1 << slot))) continue;
        const s = i * ROW_LEN + 1 + slot * 2;
        if (s >= prevDist - 0.9 && s <= dist + 0.9) { r.pick[L] &= ~(1 << slot); gotDrop(laneX(L), GROUND + y, dist - s); }
      }
    }
    if (r.shield >= 0 && Math.abs(P.x - laneX(r.shield)) < 1.1) {
      const s = i * ROW_LEN + 2;
      if (s >= prevDist - 1 && s <= dist + 1 && P.y < 2.2) { r.shield = -1; gotShield(); }
    }
  }
}
function gotDrop(x, y, z) {
  bonus += 10;
  if (elapsed - lastDropT < 0.7) dropCombo++; else dropCombo = 0;
  lastDropT = elapsed;
  SFX.pick(dropCombo);
  sparkle(x, y, z, 8, 1, 0.85, 0.3, 4);
}
function gotShield() {
  player.shield = true;
  SFX.shield(); flash(0.25);
  sparkle(player.x, GROUND + 1.2, 0, 20, 0.6, 0.95, 1, 5);
  showPopup('SHIELD!');
}
function animatePlayer(dt) {
  const P = player;
  pRoot.position.set(P.x, GROUND + P.y, 0);
  P.squash = Math.max(0, P.squash - dt * 3.2);
  const sq = P.squash;
  pRoot.scale.set(1 + sq * 0.55, 1 - sq, 1 + sq * 0.55);
  pTilt.rotation.z = lerp(pTilt.rotation.z, clamp(-P.vx * 0.012, -0.35, 0.35), Math.min(1, dt * 12));
  const k = Math.min(1, dt * 16);
  let spinY = 0.85, spinS = 1;
  if (P.dead) {
    pSpin.rotation.x += dt * 7;
    legL.rotation.x = lerp(legL.rotation.x, 0.6, k); legR.rotation.x = lerp(legR.rotation.x, -0.4, k);
    armL.rotation.x = lerp(armL.rotation.x, 2.6, k); armR.rotation.x = lerp(armR.rotation.x, 2.2, k);
  } else if (P.falling) {
    pSpin.rotation.x = lerp(pSpin.rotation.x, 0.6, k * 0.3);
    const f = Math.sin(elapsed * 20) * 0.5;
    armL.rotation.x = 2.6 + f; armR.rotation.x = 2.6 - f; legL.rotation.x = 0.4 - f; legR.rotation.x = 0.4 + f;
  } else if (P.rollT > 0) {
    pSpin.rotation.x -= dt * 17;
    spinY = 0.5; spinS = 0.72;
    legL.rotation.x = lerp(legL.rotation.x, 2.0, k); legR.rotation.x = lerp(legR.rotation.x, 2.0, k);
    armL.rotation.x = lerp(armL.rotation.x, 2.4, k); armR.rotation.x = lerp(armR.rotation.x, 2.4, k);
  } else {
    let rx = pSpin.rotation.x % (Math.PI * 2);
    if (rx > Math.PI) rx -= Math.PI * 2;
    if (rx < -Math.PI) rx += Math.PI * 2;
    pSpin.rotation.x = lerp(rx, P.air ? -0.3 : -0.12, k);
    if (P.air) {
      legL.rotation.x = lerp(legL.rotation.x, 1.25, k); legR.rotation.x = lerp(legR.rotation.x, 0.8, k);
      armL.rotation.x = lerp(armL.rotation.x, 2.5, k); armR.rotation.x = lerp(armR.rotation.x, 2.3, k);
    } else {
      P.phase += dt * (curSpeed * 0.62 + 3);
      const s = Math.sin(P.phase);
      legL.rotation.x = lerp(legL.rotation.x, s * 0.95, Math.min(1, dt * 30));
      legR.rotation.x = lerp(legR.rotation.x, -s * 0.95, Math.min(1, dt * 30));
      armL.rotation.x = lerp(armL.rotation.x, -s * 0.85, Math.min(1, dt * 30));
      armR.rotation.x = lerp(armR.rotation.x, s * 0.85, Math.min(1, dt * 30));
    }
  }
  pRig.position.y = -0.85 + (!P.air && P.rollT <= 0 && !P.dead ? Math.abs(Math.cos(P.phase)) * 0.07 : 0);
  pSpin.position.y = lerp(pSpin.position.y, spinY, k);
  pSpin.scale.setScalar(lerp(pSpin.scale.x, spinS, k));
  for (let j = 0; j < scarf.length; j++) {
    const w = elapsed * 13 - j * 0.9;
    scarf[j].position.set(Math.sin(elapsed * 8 - j * 0.7) * 0.012 * (j + 1), 1.4 - j * 0.015 + Math.sin(w) * 0.022 * (j + 1) + (P.air ? j * 0.03 : 0), 0.25 + j * 0.25);
    scarf[j].rotation.x = Math.cos(w) * 0.25;
  }
  shieldBubble.visible = P.shield;
  if (P.shield) shieldBubble.scale.setScalar(1.15 + Math.sin(elapsed * 5) * 0.04);
  pRig.visible = !(P.invuln > 0 && ((elapsed * 18) | 0) % 2 === 0);
}

/* ============================== CAMERA / WORLD FX ============================== */
const _look = new THREE.Vector3();
// Narrow / portrait screens: widen the vertical FOV so all 5 lanes stay in view, and pull the camera back.
let baseFov = 62, camPush = 0, viewH = 600;
function setFov(f) {
  fov = f; camera.fov = f; camera.updateProjectionMatrix();
  pMatU.uScale.value = viewH / (2 * Math.tan((f * Math.PI) / 360));
}
function updateCamera(dt) {
  const P = player;
  camX += (P.x * 0.8 - camX) * Math.min(1, dt * 7);
  let ty = (gameState === 'title' ? 4.9 : 4.4) + camPush * 0.8, lookY = 1.2;
  if (P.falling) { ty = Math.max(P.y + 6, -6); lookY = P.y; }
  else if (P.y > 0) { ty += P.y * 0.35; lookY += P.y * 0.3; }
  camY += (ty - camY) * Math.min(1, dt * 6);
  shake *= Math.exp(-dt * 6);
  const sx = (Math.random() - 0.5) * shake * 0.9, sy = (Math.random() - 0.5) * shake * 0.9;
  camera.position.set(camX + sx, camY + sy, (gameState === 'title' ? 8.6 : 7.6) + camPush * 1.9);
  _look.set(camX * 0.9, lookY, -10);
  camera.lookAt(_look);
  const tf = Math.min(112, baseFov + clamp((curSpeed - SPEED_START) / (SPEED_MAX - SPEED_START), 0, 1) * 12);
  if (Math.abs(tf - fov) > 0.02) setFov(fov + (tf - fov) * Math.min(1, dt * 3));
  sky.position.copy(camera.position);
  stars.position.copy(camera.position);
  sunLight.position.set(P.x + 4, 12, 7);
  sunLight.target.position.set(P.x, 0, -1);
}
function updateSpeedLines(dt) {
  const k = clamp((curSpeed - 17) / 9, 0, 1);
  slMat.opacity = k * 0.6;
  speedLines.visible = k > 0.01;
  if (!speedLines.visible) return;
  const len = curSpeed * 0.14, arr = speedLines.instanceMatrix.array;
  for (let i = 0; i < SL; i++) {
    const d = slData[i];
    d.z += curSpeed * 2.2 * dt;
    if (d.z > 10) respawnLine(d);
    writeMat(arr, i, d.x + camX, d.y, d.z - len / 2, 1, 1, len);
  }
  speedLines.count = SL;
  speedLines.instanceMatrix.needsUpdate = true;
}
function updateBackground(dt) {
  updateBgLayer(bgFar, dt);
  updateBgLayer(bgLow, dt);
  for (let i = 0; i < islands.length; i++) {
    const g = islands[i];
    g.position.z += (curSpeed * 0.06 + 0.6) * dt;
    g.rotation.y += g.userData.spin * dt;
    if (g.position.z > -110) placeIsland(g, false);
  }
  for (let i = 0; i < birds.length; i++) {
    const b = birds[i], u = b.userData;
    b.position.x += u.vx * dt;
    b.position.z += curSpeed * 0.12 * dt;
    const f = Math.sin(elapsed * 9 + u.ph) * 0.7;
    u.wl.rotation.z = f; u.wr.rotation.z = -f;
    if (Math.abs(b.position.x) > 100 || b.position.z > -30) placeBird(b, false);
  }
}
const _ca = new THREE.Color(), _cb = new THREE.Color();
function applyPalette() {
  const ds = gameState === 'title' ? 0 : score;
  const ph = (ds / DAY_STAGE) % 5, i = Math.floor(ph), j = (i + 1) % 5;
  const f = smooth(clamp((ph - i - 0.55) / 0.45, 0, 1));
  const A = PAL[i], B = PAL[j];
  skyU.uTop.value.copy(A.top).lerp(B.top, f);
  skyU.uHor.value.copy(A.hor).lerp(B.hor, f);
  skyU.uBot.value.copy(A.bot).lerp(B.bot, f);
  skyU.uSunCol.value.copy(A.sun).lerp(B.sun, f);
  skyU.uSunDir.value.set(-0.35, lerp(A.elev, B.elev, f), -1).normalize();
  scene.fog.color.copy(skyU.uHor.value);
  starMat.opacity = lerp(A.star, B.star, f);
  stars.visible = starMat.opacity > 0.01;
  hemi.color.copy(A.hs).lerp(B.hs, f);
  hemi.groundColor.copy(A.hg).lerp(B.hg, f);
  hemi.intensity = lerp(A.hI, B.hI, f);
  sunLight.color.copy(A.li).lerp(B.li, f);
  sunLight.intensity = lerp(A.liI, B.liI, f);
  cloudMat.emissive.copy(A.em).lerp(B.em, f);
  cloudMat.color.copy(A.cc).lerp(B.cc, f);
  _ca.copy(A.bg).lerp(B.bg, f); _cb.copy(A.bgEm).lerp(B.bgEm, f);
  bgFarMat.color.copy(_ca); bgFarMat.emissive.copy(_cb);
  bgLowMat.emissive.copy(_cb);
  for (let k = 0; k < islandList.length; k++) islandList[k].color.copy(islandBase[k]).lerp(skyU.uHor.value, 0.4);
}

/* ============================== INPUT ============================== */
const PREVENT = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Space: 1 };
window.addEventListener('keydown', (e) => {
  const k = e.code;
  if (PREVENT[k]) e.preventDefault();
  audioStart();
  if (k === 'KeyM') { setMuted(!AU.muted); return; }
  if (gameState === 'title') {
    if ((k === 'Space' || k === 'Enter' || k === 'ArrowUp') && !e.repeat) startRun();
    return;
  }
  if (gameState === 'over') {
    if ((k === 'Space' || k === 'Enter' || k === 'KeyR') && !e.repeat && overT > 0.45) restart();
    return;
  }
  if (k === 'KeyP' || k === 'Escape') { togglePause(); return; }
  if (gameState === 'paused') { if (k === 'Space' || k === 'Enter') togglePause(); return; }
  if (gameState !== 'play' || e.repeat) return;
  if (k === 'ArrowLeft' || k === 'KeyA') moveLane(-1);
  else if (k === 'ArrowRight' || k === 'KeyD') moveLane(1);
  else if (k === 'ArrowUp' || k === 'KeyW' || k === 'Space') actJump();
  else if (k === 'ArrowDown' || k === 'KeyS') actRoll();
}, { passive: false });

let tsx = 0, tsy = 0, tActive = false, tUsed = false;
function isUi(t) { return t && t.closest && t.closest('a,button'); }
window.addEventListener('touchstart', (e) => {
  if (isUi(e.target)) return;
  const t = e.changedTouches[0];
  tsx = t.clientX; tsy = t.clientY; tActive = true; tUsed = false;
  audioStart();
}, { passive: true });
window.addEventListener('touchmove', (e) => {
  if (!isUi(e.target)) e.preventDefault();
  if (!tActive || tUsed) return;
  const t = e.changedTouches[0], dx = t.clientX - tsx, dy = t.clientY - tsy;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 32) return;
  tUsed = true;
  if (gameState !== 'play') return;
  if (Math.abs(dx) > Math.abs(dy)) moveLane(dx > 0 ? 1 : -1);
  else if (dy < 0) actJump();
  else actRoll();
}, { passive: false });
window.addEventListener('touchend', (e) => {
  if (!tActive) return;
  tActive = false;
  if (tUsed || isUi(e.target)) return;
  if (gameState === 'title') startRun();
  else if (gameState === 'over' && overT > 0.45) restart();
  else if (gameState === 'paused') togglePause();
}, { passive: true });
elTitle.addEventListener('click', () => { audioStart(); if (gameState === 'title') startRun(); });
$('againBtn').addEventListener('click', (e) => { e.stopPropagation(); audioStart(); if (gameState === 'over') restart(); });
$('resumeBtn').addEventListener('click', (e) => { e.stopPropagation(); if (gameState === 'paused') togglePause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && gameState === 'play') togglePause(); });
window.addEventListener('blur', () => { if (gameState === 'play') togglePause(); });
function onResize() {
  const w = window.innerWidth, h = window.innerHeight, asp = w / Math.max(1, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(w, h);
  camera.aspect = asp;
  viewH = h * renderer.getPixelRatio();
  // keep at least ~72 deg of horizontal view (62 deg vertical is plenty on landscape screens)
  baseFov = asp >= 1.2 ? 62 : Math.min(100, 2 * THREE.MathUtils.radToDeg(Math.atan(0.72 / asp)));
  camPush = clamp((1.2 - asp) / 0.6, 0, 1);
  setFov(fov);
}
window.addEventListener('resize', onResize);

/* ============================== LOOP ============================== */
function update(dt, rdt) {
  elapsed += dt;
  if (gameState === 'play') {
    runT += dt;
    speed = SPEED_START + (SPEED_MAX - SPEED_START) * Math.min(1, runT / SPEED_RAMP);
    curSpeed = speed;
  } else if (gameState === 'title') curSpeed = 9;
  else if (gameState === 'dying') curSpeed *= Math.exp(-dt * (player.falling ? 0.8 : 3));
  else curSpeed = 0;
  prevDist = dist;
  dist += curSpeed * dt;
  ensureRows();
  if (gameState !== 'over') updatePlayer(dt);
  if (gameState === 'play') {
    checkObstacles();
    if (gameState === 'play') collectPickups();
    score = (dist - runStart) * PTS_PER_M + bonus;
  }
  updateBoss(dt);
  updateAttacks(dt);
  updateCamera(dt);
  updateTrackVisuals();
  animatePlayer(dt);
  updateBackground(dt);
  updateParticles(dt);
  updateSpeedLines(dt);
  applyStrips();
  applyPalette();
  updateHUD(rdt);
  if (gameState === 'dying') {
    deathT += rdt;
    if (deathT > (player.falling ? 1.5 : 1.6)) gameOver();
  } else if (gameState === 'over') overT += rdt;
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let rdt = (now - last) / 1000;
  last = now;
  if (!(rdt > 0)) rdt = 0;
  if (rdt > 0.05) rdt = 0.05;
  if (gameState !== 'paused') {
    let ts = 1;
    if (slowT > 0) { slowT -= rdt; ts = 0.22; }
    update(rdt * ts, rdt);
  } else {
    updateHUD(rdt);
  }
  renderer.render(scene, camera);
}

// debug hook for testing: add ?debug to the URL
if (/[?&]debug/.test(location.search)) {
  window.CS = { boss: boss, player: player, attacks: attacks, rowAt: rowAt,
    addScore: (v) => { bonus += v; }, forceBoss: (t) => { forcedBoss = t; boss.next = score + 1; }, god: (v) => { god = v; },
    get state() { return gameState; }, get score() { return score; }, get dist() { return dist; },
    step: (n, keys, sdt) => { const d = sdt || 1 / 60; for (let i = 0; i < n; i++) { if (keys) keys(i); update(d, d); } renderer.render(scene, camera); },
    act: { left: () => moveLane(-1), right: () => moveLane(1), jump: actJump, roll: actRoll }, get reason() { return deathReason; },
    scene: scene, camera: camera, mats: { cloud: cloudMat, strip: stripMat, hemi: hemi, sun: sunLight }, PAL: PAL };
}

// Shader / buffer warm-up: pre-build pooled obstacles and attack meshes and show every boss once, so the
// first obstacle or attack of a run doesn't stall a frame compiling programs.
function warmUp() {
  const obs = [], parts = [];
  const kinds = [[OB_LOW, 0], [OB_LOW, 1], [OB_HIGH, 0], [OB_HIGH, 1], [OB_FULL, 0]];
  for (let k = 0; k < kinds.length; k++) for (let n = 0; n < 3; n++) obs.push(obAcquire(kinds[k][0], kinds[k][1]));
  const fill = [[boltPool, 9], [laserPool, 3], [wavePool, 3], [tailPool, 1], [boulderPool, 5], [tornPool, 3], [ringLPool, 4], [ringHPool, 4]];
  for (let k = 0; k < fill.length; k++) for (let n = 0; n < fill[k][1]; n++) parts.push(fill[k][0], fill[k][0].get());
  for (let k = 0; k < bosses.length; k++) bosses[k].g.visible = true;
  for (let L = 0; L < 5; L++) tStrips[L].visible = true;
  shieldPick.visible = true; shieldBubble.visible = true; speedLines.visible = true; stars.visible = true;
  try { renderer.compile(scene, camera); renderer.render(scene, camera); } catch (e) { /* best effort */ }
  for (let k = 0; k < obs.length; k++) obRelease(obs[k]);
  for (let k = 0; k < parts.length; k += 2) parts[k].put(parts[k + 1]);
  for (let k = 0; k < bosses.length; k++) bosses[k].g.visible = false;
  for (let L = 0; L < 5; L++) tStrips[L].visible = false;
  shieldPick.visible = false; shieldBubble.visible = false; speedLines.visible = false;
}

// boot
elBest.textContent = best;
elTitleBest.textContent = best;
elMute.hidden = !AU.muted;
onResize();
setFov(baseFov);
warmUp();
resetWorld();
requestAnimationFrame(frame);
})();
