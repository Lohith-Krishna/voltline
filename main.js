// VOLTLINE: Moto Brawl (3D)
// An original motorcycle combat racer: ride through city, coast, mountains and forest,
// fight rival riders with a club and kicks, dodge traffic, grab nitro.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, p) => a + (b - a) * p;
const UP = V(0, 1, 0);

// ---------------------------------------------------------------- renderer, camera, light
const glCanvas = document.getElementById('gl');
const hud = document.getElementById('hud');
const ctx = hud.getContext('2d');
let W = 960, H = 540, hudScale = 1, DPR = 1;

const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.6;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 7000);

function resize() {
  const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio, 2); DPR = dpr;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  hud.width = Math.round(w * dpr); hud.height = Math.round(h * dpr);
  hudScale = Math.min(hud.height / 540, hud.width / 960); H = hud.height / hudScale; W = hud.width / hudScale;
}
addEventListener('resize', resize);
resize();
// ---- camera effects (computers only; phones skip them to stay smooth): light glow, speed blur and a soft vignette
const FX = !(matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
let composer = null, speedPass = null;
if (FX) {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.22, 0.5, 0.92));
  speedPass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amount: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float amount; varying vec2 vUv;
      void main() {
        vec2 c = vec2(0.5, 0.55), d = vUv - c; float r = length(d);
        vec4 acc = vec4(0.0);
        for (int k = 0; k < 8; k++) acc += texture2D(tDiffuse, vUv - d * amount * float(k) * 0.012 * smoothstep(0.15, 0.7, r));
        vec4 col = acc / 8.0;
        col.rgb *= 1.0 - 0.35 * smoothstep(0.45, 0.95, r);      // vignette
        gl_FragColor = col;
      }`
  });
  composer.addPass(speedPass);
  composer.addPass(new OutputPass());
  addEventListener('resize', () => { composer.setPixelRatio(Math.min(devicePixelRatio, 2)); composer.setSize(innerWidth, innerHeight); });
}

const SUN_DIR = V().setFromSphericalCoords(1, THREE.MathUtils.degToRad(52), THREE.MathUtils.degToRad(150));
function makeSky() {
  const s = new Sky(); s.scale.setScalar(5000);
  const u = s.material.uniforms;
  u.turbidity.value = 5; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(SUN_DIR);
  return s;
}
const sky = makeSky(); scene.add(sky);
let HDR = null, HDR_ENV = null;          // a photographed sky with real clouds (Poly Haven, CC0)
new RGBELoader().load('assets/tex/sky_1k.hdr', t => {
  t.mapping = THREE.EquirectangularReflectionMapping; HDR = t;
  HDR_ENV = pmrem.fromEquirectangular(t).texture;
  if (typeof applyConditions === 'function' && headlight) applyConditions();
});
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene(), envSky = makeSky(); envScene.add(envSky);
scene.environment = pmrem.fromScene(envScene).texture;
scene.fog = new THREE.Fog(0xbfd0e0, 150, 1900);

const sun = new THREE.DirectionalLight(0xfff0dc, 3.1);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 400 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xc4dcff, 0x56663a, 0.6); scene.add(hemi);

const std = (color, rough = 0.9, extra = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough }, extra));

// ---------------------------------------------------------------- the track
// A closed loop ~6 km long. Zones along it: city -> coast & beaches -> mountain pass -> forest -> back to town.
const DS = 2;                         // metres between track samples
const ROAD = 7;                       // half width of the tarmac
const LANES = [-4.6, 0, 4.6];
const P = [], T = [], TF = [], R = [], PUSH = [], ZONE = [], BW = [];
let N = 0, L = 0;

const ZONES = ['city', 'coast', 'mountain', 'forest'];
function zoneAt(u) { return u < 0.14 ? 'city' : u < 0.4 ? 'coast' : u < 0.66 ? 'mountain' : u < 0.88 ? 'forest' : 'city'; }
const gauss = (u, c, w) => Math.exp(-((((u - c) / w)) ** 2));
function elev(u) {
  return 5 + 1.5 * Math.sin(u * Math.PI * 2 * 11) + 55 * gauss(u, 0.53, 0.085)
       + 9 * gauss(u, 0.77, 0.06) * (1 + Math.sin(u * Math.PI * 2 * 24));
}

function buildTrack() {
  const pts = [], M = 96;
  for (let i = 0; i < M; i++) {
    const th = i / M * Math.PI * 2;
    const r = 590 + 125 * Math.sin(3 * th) + 55 * Math.sin(5 * th + 1) + 18 * Math.sin(8 * th + 2);   // ~3.7 km lap
    pts.push(V(Math.cos(th) * r, 0, -Math.sin(th) * r));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
  N = Math.round(curve.getLength() / DS); L = N * DS;
  for (let i = 0; i < N; i++) { const u = i / N; const p = curve.getPointAt(u); p.y = elev(u); P.push(p); ZONE.push(zoneAt(u)); }
  for (let i = 0; i < N; i++) {
    const a = P[(i - 1 + N) % N], b = P[(i + 1) % N];
    T.push(V().subVectors(b, a).normalize());
    const f = V(b.x - a.x, 0, b.z - a.z).normalize();
    TF.push(f); R.push(V().crossVectors(f, UP).normalize());
  }
  for (let i = 0; i < N; i++) {
    const d = V().subVectors(TF[(i + 1) % N], TF[(i - 1 + N) % N]).divideScalar(2 * DS);
    PUSH.push(-d.dot(R[i]));                      // centrifugal: away from the inside of the bend
    const w = { city: 0, coast: 0, mountain: 0, forest: 0 };
    for (let k = -50; k <= 50; k += 5) w[ZONE[(i + k + N) % N]] += 1 / 21;
    BW.push(w);
  }
}
const wrapS = s => ((s % L) + L) % L;
const sIdx = s => Math.floor(wrapS(s) / DS) % N;
function trackPos(s, x, out = V()) {
  const s2 = wrapS(s), i = Math.floor(s2 / DS) % N, f = s2 / DS - Math.floor(s2 / DS), j = (i + 1) % N;
  out.lerpVectors(P[i], P[j], f);
  return out.addScaledVector(R[i], x);
}
// Height of the land beside the road, relative to the road
function latZ(z, s, x) {
  const ax = Math.abs(x);
  if (z === 'city') return ax < 9 ? 0 : 0.2;
  if (z === 'coast') {
    if (x < 0) return ax < 11 ? 0 : Math.min(55, (ax - 11) * 0.2 * (1 + 0.45 * Math.sin(s / 47)));
    return ax < 10 ? 0 : -Math.min(30, (ax - 10) * 0.16);
  }
  if (z === 'mountain') return ax < 10 ? 0 : Math.min(150, (ax - 10) * (0.42 + 0.2 * Math.sin(s / 61 + x * 0.02)) + 12 * Math.sin(s / 23 + x / 17));
  return ax < 10 ? 0 : Math.min(40, (ax - 10) * 0.09 + 5 * (1 + Math.sin(s / 43 + x / 37)));
}
function groundY(i, x) {
  const w = BW[i], s = i * DS;
  let h = 0;
  for (const z of ZONES) if (w[z] > 0) h += w[z] * latZ(z, s, x);
  return P[i].y + h;
}

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
const roadTex = canvasTex(512, 1024, (g, w, h) => {
  g.fillStyle = '#4b4c50'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 60000; i++) { const v = 55 + Math.random() * 60 | 0; g.fillStyle = `rgba(${v},${v},${v + 4},0.45)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  g.fillStyle = 'rgba(15,15,15,0.18)';
  for (const c of [1, 3, 5]) for (const o of [-34, 34]) g.fillRect(w * c / 6 + o - 14, 0, 28, h); // tyre tracks
  g.fillStyle = '#ecebe4'; g.fillRect(16, 0, 9, h); g.fillRect(w - 25, 0, 9, h);
  for (const c of [1, 2]) for (const y of [0, h / 2]) g.fillRect(w * c / 3 - 5, y, 10, h * 0.25);
  for (let i = 0; i < 25; i++) { g.strokeStyle = 'rgba(20,20,20,0.35)'; g.lineWidth = 2; g.beginPath(); let x = Math.random() * w, y = Math.random() * h; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rand(-20, 20); y += rand(5, 30); g.lineTo(x, y); } g.stroke(); }
}, true);
roadTex.wrapS = THREE.ClampToEdgeWrapping;
const kerbTex = canvasTex(16, 64, (g, w, h) => { g.fillStyle = '#c63a2e'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#eeeeee'; g.fillRect(0, h / 2, w, h / 2); }, true);
const checkerTex = canvasTex(256, 32, (g, w, h) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4'; g.fillRect(x * 16, y * 16, 16, 16); } });
const windowTex = canvasTex(128, 256, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 10; r++) for (let c = 0; c < 4; c++) {
    const lit = Math.random() < 0.15;
    g.fillStyle = lit ? '#9fb0c0' : '#3d4b5a'; g.fillRect(8 + c * 30, 10 + r * 24, 20, 15);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(8 + c * 30, 10 + r * 24, 20, 2);
  }
  g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(0, h - 30, w, 30);
});
const windowGlow = canvasTex(128, 256, (g, w, h) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 10; r++) for (let c = 0; c < 4; c++) if (Math.random() < 0.4) { g.fillStyle = pick(['#ffd28a', '#fff1c9', '#ffbf6b']); g.fillRect(8 + c * 30, 10 + r * 24, 20, 15); }
});
// Sea ripples: a small tiling normal map
function rippleNormals() {
  const n = 128, data = new Uint8Array(n * n * 4);
  const hgt = (x, y) => Math.sin(x * 0.3 + y * 0.1) + 0.6 * Math.sin(x * 0.11 - y * 0.37) + 0.4 * Math.sin((x + y) * 0.53);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const sx = (x / n) * Math.PI * 2 * 6, sy = (y / n) * Math.PI * 2 * 6;
    const dx = hgt(sx + 0.1, sy) - hgt(sx - 0.1, sy), dy = hgt(sx, sy + 0.1) - hgt(sx, sy - 0.1);
    const v = V(-dx * 2, -dy * 2, 1).normalize(), k = (y * n + x) * 4;
    data[k] = (v.x * 0.5 + 0.5) * 255; data[k + 1] = (v.y * 0.5 + 0.5) * 255; data[k + 2] = (v.z * 0.5 + 0.5) * 255; data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}

// ---------------------------------------------------------------- world meshes
function ribbon(offsets, yFn, colorFn, uvFn, material, splatFn) {
  const K = offsets.length, pos = new Float32Array(N * K * 3), col = colorFn ? new Float32Array(N * K * 3) : null;
  const spl = splatFn ? new Float32Array(N * K * 4) : null;
  const uv = uvFn ? new Float32Array(N * K * 2) : null, idx = [];
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) {
    const o = offsets[k], p = P[i], q = (i * K + k);
    const y = yFn(i, o);
    pos[q * 3] = p.x + R[i].x * o; pos[q * 3 + 1] = y; pos[q * 3 + 2] = p.z + R[i].z * o;
    if (col) { colorFn(i, o, y - p.y, c); col[q * 3] = c.r; col[q * 3 + 1] = c.g; col[q * 3 + 2] = c.b; }
    if (uv) { const [a, b] = uvFn(i, k); uv[q * 2] = a; uv[q * 2 + 1] = b; }
    if (spl) spl.set(splatFn(i, o, y - p.y), q * 4);
  }
  for (let i = 0; i < N; i++) { const j = (i + 1) % N; for (let k = 0; k < K - 1; k++) { const a = i * K + k, b = a + 1, c2 = j * K + k, d = c2 + 1; idx.push(a, b, c2, b, d, c2); } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (spl) g.setAttribute('splat', new THREE.BufferAttribute(spl, 4));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, material); m.receiveShadow = true; return m;
}

const GROUND_OFFS = [-420, -280, -190, -130, -90, -62, -44, -31, -22, -16, -12, -9.5, -7.8, 7.8, 9.5, 12, 16, 22, 31, 44, 62, 90, 130, 190, 280, 420];
const COLS = {
  grass: new THREE.Color('#5f8a3a'), dry: new THREE.Color('#8f9a55'), sand: new THREE.Color('#d9c793'), wetSand: new THREE.Color('#b3a06f'),
  pave: new THREE.Color('#9b9a95'), rock: new THREE.Color('#7b766e'), snow: new THREE.Color('#f1f4f8'), forest: new THREE.Color('#4a7d2d'), pine: new THREE.Color('#3f6a35')
};
// ---- real photo textures (free CC0 from Poly Haven), loaded from assets/tex
const texLoader = new THREE.TextureLoader();
function photo(name, srgb = true) {
  const t = texLoader.load('assets/tex/' + name);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const PHOTO = { grass: photo('grass_diff.jpg'), sand: photo('sand_diff.jpg'), rock: photo('rock_diff.jpg'), forest: photo('forest_diff.jpg') };
// How much of each texture a ground point gets: [grass, sand, rock, forest]. Whatever is left uses the plain colour (pavement, snow).
function groundSplat(i, o, rel) {
  const w = BW[i], ax = Math.abs(o), out = [0, 0, 0, 0];
  const add = (k, v) => { out[k] += v; };
  for (const z of ZONES) {
    const f = w[z]; if (f <= 0) continue;
    if (z === 'city') { if (ax >= 13) add(0, f); }
    else if (z === 'coast') add(o > 8 ? 1 : 0, f);
    else if (z === 'mountain') { if (rel > 125) {} else if (rel > 55) add(2, f); else if (rel > 30) { add(2, f * 0.5); add(0, f * 0.5); } else add(0, f); }
    else add(3, f);
  }
  return out;
}
// Ground material: blends the photo textures by those weights, in world space so they never stretch.
function groundMaterial() {
  const m = std('#ffffff', 1, { vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { tGrass: { value: PHOTO.grass }, tSand: { value: PHOTO.sand }, tRock: { value: PHOTO.rock }, tForest: { value: PHOTO.forest } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 splat;\nvarying vec4 vSplat;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat = splat;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tGrass, tSand, tRock, tForest;\nvarying vec4 vSplat;\nvarying vec3 vWPos;')
      .replace('#include <color_fragment>', `
        vec2 tuv = vWPos.xz / 14.0;
        vec2 tuv2 = vWPos.xz / 61.0 + 0.37;            // a second, larger scale hides the tiling
        float tot = vSplat.x + vSplat.y + vSplat.z + vSplat.w;
        vec3 tA = texture2D(tGrass, tuv).rgb * vSplat.x + texture2D(tSand, tuv * 1.6).rgb * vSplat.y
                + texture2D(tRock, tuv * 0.7).rgb * vSplat.z + texture2D(tForest, tuv * 1.4).rgb * vSplat.w;
        vec3 tB = texture2D(tGrass, tuv2).rgb * vSplat.x + texture2D(tSand, tuv2 * 1.6).rgb * vSplat.y
                + texture2D(tRock, tuv2 * 0.7).rgb * vSplat.z + texture2D(tForest, tuv2 * 1.4).rgb * vSplat.w;
        vec3 tex = mix(tA, tB, 0.35) / max(tot, 0.001);
        diffuseColor.rgb = mix(diffuseColor.rgb * vColor, tex, clamp(tot, 0.0, 1.0));`);
  };
  return m;
}
function groundColor(i, o, rel, out) {
  const w = BW[i], tmp = new THREE.Color(); out.setRGB(0, 0, 0);
  const ax = Math.abs(o), n = 0.9 + 0.2 * Math.random();
  for (const z of ZONES) {
    if (w[z] <= 0) continue;
    if (z === 'city') tmp.copy(ax < 13 ? COLS.pave : COLS.grass);
    else if (z === 'coast') tmp.copy(o > 8 ? (P[i].y + rel < 0.8 ? COLS.wetSand : COLS.sand) : COLS.dry);
    else if (z === 'mountain') tmp.copy(rel > 125 ? COLS.snow : rel > 55 ? COLS.rock : COLS.pine).lerp(COLS.rock, rel > 30 && rel <= 55 ? 0.5 : 0);
    else tmp.copy(COLS.forest);
    out.r += tmp.r * w[z]; out.g += tmp.g * w[z]; out.b += tmp.b * w[z];
  }
  return out.multiplyScalar(n);
}

function buildWorld() {
  scene.add(ribbon(GROUND_OFFS, (i, o) => Math.abs(o) < 8 ? P[i].y - 0.05 : groundY(i, o), groundColor, null,
    groundMaterial(), groundSplat));
  world.roadMat = std('#ffffff', 1, { map: roadTex, polygonOffset: true, polygonOffsetFactor: -1 });
  const aN = photo('asphalt_nor.jpg', false), aR = photo('asphalt_rough.jpg', false);
  aN.repeat.set(5, 8); aR.repeat.set(5, 8);
  world.roadMat.normalMap = aN; world.roadMat.normalScale.set(0.6, 0.6); world.roadMat.roughnessMap = aR;
  const img = new Image();
  img.onload = () => {                         // repaint the road: photo asphalt, then the lines on top
    const cv = roadTex.image, g = cv.getContext('2d'), w = cv.width, h = cv.height, tw = w / 5, th = h / 8;
    for (let x = 0; x < w; x += tw) for (let y = 0; y < h; y += th) g.drawImage(img, x, y, tw, th);
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(10,10,10,0.16)';
    for (const c of [1, 3, 5]) for (const o of [-34, 34]) g.fillRect(w * c / 6 + o - 14, 0, 28, h);
    g.fillStyle = '#e8e6dc'; g.fillRect(16, 0, 9, h); g.fillRect(w - 25, 0, 9, h);
    for (const c of [1, 2]) for (const y of [0, h / 2]) g.fillRect(w * c / 3 - 5, y, 10, h * 0.25);
    roadTex.needsUpdate = true;
  };
  img.src = 'assets/tex/asphalt_diff.jpg';
  const road = ribbon([-ROAD, ROAD], i => P[i].y + 0.02, null, (i, k) => [k, i * DS / 24], world.roadMat);
  scene.add(road);
  for (const side of [-1, 1]) {
    const offs = side < 0 ? [-ROAD - 0.9, -ROAD] : [ROAD, ROAD + 0.9];
    scene.add(ribbon(offs, i => P[i].y + 0.05, null, (i, k) => [k, i * DS / 4], std('#ffffff', 0.7, { map: kerbTex })));
  }
  // sea
  const seaN = rippleNormals();
  seaN.repeat.set(500, 500);
  const sea = new THREE.Mesh(new THREE.CircleGeometry(7000, 64), new THREE.MeshStandardMaterial({ color: 0x1c5a86, roughness: 0.08, metalness: 0.1, normalMap: seaN, normalScale: new THREE.Vector2(0.35, 0.35) }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = 0; sea.receiveShadow = true; scene.add(sea);
  world.seaN = seaN;
  // distant mountain range: rough, irregular peaks with real rock texture and snow only on the highest parts
  const rockTex = photo('rock_diff.jpg'); rockTex.repeat.set(6, 3);
  const rockM = std('#ffffff', 1, { fog: false, map: rockTex, vertexColors: true });
  const snowC = new THREE.Color('#f2f5f8'), rockC = new THREE.Color('#9aa0a6'), tmpC = new THREE.Color();
  for (let k = 0; k < 40; k++) {
    const a = k / 40 * Math.PI * 2 + rand(-0.05, 0.05), r = rand(2600, 3300), hgt = rand(380, 950), rad = rand(600, 1000);
    const geo = new THREE.ConeGeometry(rad, hgt, 40, 14, true);
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), sd = rand(0, 100);
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v), t = (y + hgt / 2) / hgt;   // 0 at the base, 1 at the tip
      const ang = Math.atan2(z, x);
      // ridges and gullies, stronger lower down, plus a lumpy skyline
      const n = 1 + 0.22 * Math.sin(ang * 5 + sd) + 0.12 * Math.sin(ang * 11 + sd * 2 + t * 6) + 0.07 * Math.sin(ang * 23 + t * 15);
      const lift = 1 + 0.18 * Math.sin(ang * 3 + sd) * t;
      pos.setXYZ(v, x * n, (y + hgt / 2) * lift * (0.9 + 0.1 * Math.sin(ang * 7 + sd)) - hgt / 2, z * n);
      const snow = clamp((t - 0.62 - 0.08 * Math.sin(ang * 9 + sd)) / 0.1, 0, 1) * (hgt > 600 ? 1 : 0.5);
      tmpC.copy(rockC).lerp(snowC, snow); col.set([tmpC.r, tmpC.g, tmpC.b], v * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
    const mtn = new THREE.Mesh(geo, rockM);
    mtn.position.set(Math.cos(a) * r, hgt / 2 - 30, Math.sin(a) * r); mtn.rotation.y = rand(0, 6); scene.add(mtn);
  }
  // start/finish line and gantry
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(ROAD * 2, 2), std('#ffffff', 0.8, { map: checkerTex, polygonOffset: true, polygonOffsetFactor: -2 }));
  const p0 = trackPos(0, 0);
  fl.position.copy(p0).y += 0.04; fl.rotation.set(-Math.PI / 2, 0, Math.atan2(TF[0].x, TF[0].z)); fl.receiveShadow = true; scene.add(fl);
  const gantry = new THREE.Group(), gm = std('#3a3d44', 0.5, { metalness: 0.7 });
  for (const sx of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7, 0.5), gm); post.position.set(sx * (ROAD + 1.5), 3.5, 0); post.castShadow = true; gantry.add(post); }
  const banner = new THREE.Mesh(new THREE.BoxGeometry(2 * ROAD + 3.5, 1.4, 0.4), [gm, gm, gm, gm,
    std('#ffffff', 0.6, { map: canvasTex(1024, 96, g => { g.fillStyle = '#121418'; g.fillRect(0, 0, 1024, 96); g.fillStyle = '#ffd84f'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center'; g.fillText('VOLTLINE · START / FINISH', 512, 72); }) }), gm]);
  banner.position.y = 7; banner.castShadow = true; gantry.add(banner);
  gantry.position.copy(p0); gantry.rotation.y = Math.atan2(TF[0].x, TF[0].z) + Math.PI; scene.add(gantry);
}
const world = { parts: {} };

// ---------------------------------------------------------------- roadside props (instanced)
const MAT = {
  bark: std('#4f3a2c', 0.95), pine: std('#284a2b', 0.9, { flatShading: true }), leaf: std('#3d7329', 0.85, { flatShading: true }),
  leaf2: std('#5a8a32', 0.85, { flatShading: true }), palmLeaf: std('#4a8530', 0.8, { side: THREE.DoubleSide }), palmTrunk: std('#8a6c4a', 0.95),
  rock: std('#7f7a73', 1, { flatShading: true }), metal: std('#a2a8ae', 0.35, { metalness: 0.85 }), dark: std('#3a3d42', 0.5, { metalness: 0.6 }),
  lampHead: std('#e8ecef', 0.4, { emissive: '#ffe2a8', emissiveIntensity: 0 }), wood: std('#7a5a3a', 0.9), building: std('#ffffff', 0.85, { map: windowTex, emissiveMap: windowGlow, emissive: '#ffffff', emissiveIntensity: 0 }), canopy: std('#ffffff', 0.75, { side: THREE.DoubleSide })
};
function palmLeafGeo() {
  const g = new THREE.PlaneGeometry(0.9, 4.4, 1, 8);
  g.translate(0, 2.2, 0); g.rotateX(-Math.PI / 2);                // lies flat, pointing +z
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) { const z = p.getZ(k); p.setY(k, -0.12 * z * z); p.setX(k, p.getX(k) * (1 - z / 5)); }
  g.computeVertexNormals(); return g;
}
// foliage texture: painted leaves/needles with light and shade, so canopies aren't flat colour
const foliageTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 2600; k++) { const v = 0.55 + Math.random() * 0.45; g.fillStyle = `rgba(${150 * v | 0},${200 * v | 0},${120 * v | 0},0.9)`;
    g.save(); g.translate(Math.random() * w, Math.random() * h); g.rotate(Math.random() * 6.3); g.fillRect(-1, -5, 3, 10); g.restore(); }
  for (let k = 0; k < 160; k++) { g.fillStyle = 'rgba(20,35,15,0.35)'; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 4 + Math.random() * 10, 0, 7); g.fill(); }
}, true);
foliageTex.repeat.set(3, 3);
for (const k of ['pine', 'leaf', 'leaf2']) { MAT[k].map = foliageTex; MAT[k].flatShading = false; }
MAT.rock.map = (() => { const t = new THREE.TextureLoader().load('assets/tex/rock_diff.jpg'); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })();
MAT.rock.color.set('#cfcac2'); MAT.rock.flatShading = false;
// lumpy, irregular shapes instead of perfect cones and balls
function lumpy(geo, amt, seed) {
  const p = geo.attributes.position, v = V();
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k);
    const n = 1 + amt * (Math.sin(v.x * 3.1 + seed) * Math.sin(v.y * 2.3 + seed * 2) + 0.5 * Math.sin(v.z * 4.7 + v.y * 1.3 + seed));
    p.setXYZ(k, v.x * n, v.y * (1 + amt * 0.3 * Math.sin(v.x * 5 + seed)), v.z * n);
  }
  geo.computeVertexNormals(); return geo;
}
const M4 = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(s, s, s));
const leafG = palmLeafGeo();
const PARTS = {
  pine: [[new THREE.CylinderGeometry(0.16, 0.3, 3, 7), MAT.bark, M4(0, 1.5, 0)],
         [lumpy(new THREE.ConeGeometry(2.6, 3.4, 14, 3), 0.16, 1), MAT.pine, M4(0, 3.3, 0)],
         [lumpy(new THREE.ConeGeometry(2.1, 3.1, 14, 3), 0.16, 2), MAT.pine, M4(0, 4.9, 0, 0, 0.4)],
         [lumpy(new THREE.ConeGeometry(1.6, 2.8, 12, 3), 0.15, 3), MAT.pine, M4(0, 6.4, 0, 0, 0.8)],
         [lumpy(new THREE.ConeGeometry(0.95, 2.4, 10, 2), 0.12, 4), MAT.pine, M4(0, 7.9, 0, 0, 1.2)]],
  tree: [[new THREE.CylinderGeometry(0.2, 0.38, 3.6, 8), MAT.bark, M4(0, 1.8, 0)],
         [new THREE.CylinderGeometry(0.08, 0.13, 1.8, 6), MAT.bark, M4(0.55, 3.9, 0, 0, 0, -0.6)],
         [lumpy(new THREE.IcosahedronGeometry(2.4, 3), 0.18, 1), MAT.leaf, M4(0, 4.9, 0)],
         [lumpy(new THREE.IcosahedronGeometry(1.8, 3), 0.2, 2), MAT.leaf2, M4(1.2, 5.6, 0.5)],
         [lumpy(new THREE.IcosahedronGeometry(1.7, 3), 0.2, 3), MAT.leaf, M4(-1.2, 5.3, -0.6)],
         [lumpy(new THREE.IcosahedronGeometry(1.4, 3), 0.2, 4), MAT.leaf2, M4(0.2, 6.5, -0.3)]],
  palm: [[new THREE.CylinderGeometry(0.17, 0.26, 4.4, 8), MAT.palmTrunk, M4(0.15, 2.2, 0, 0, 0, -0.07)],
         [new THREE.CylinderGeometry(0.13, 0.17, 3.6, 8), MAT.palmTrunk, M4(0.6, 5.9, 0, 0, 0, -0.2)],
         ...Array.from({ length: 9 }, (_, k) => [leafG, MAT.palmLeaf, M4(0.95, 7.6, 0, 0.25 + (k % 2) * 0.2, k / 9 * Math.PI * 2, 0)])],
  rock: [[lumpy(new THREE.IcosahedronGeometry(1.3, 2), 0.25, 5), MAT.rock, M4(0, 0.4, 0)]],
  lamp: [[new THREE.CylinderGeometry(0.09, 0.14, 8.5, 8), MAT.dark, M4(0, 4.25, 0)], [new THREE.BoxGeometry(2.4, 0.12, 0.12), MAT.dark, M4(-1.1, 8.4, 0)],
         [new THREE.BoxGeometry(0.75, 0.16, 0.36), MAT.lampHead, M4(-2.2, 8.3, 0)]],
  building: [[new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), MAT.building, M4(0, 0, 0), true]],
  umbrella: [[new THREE.CylinderGeometry(0.035, 0.035, 2.4, 6), MAT.metal, M4(0, 1.2, 0)], [new THREE.ConeGeometry(1.5, 0.55, 14, 1, true), MAT.canopy, M4(0, 2.5, 0), true]],
  rail: [[new THREE.BoxGeometry(0.07, 0.34, 4.05), MAT.metal, M4(0, 0.62, 0)], [new THREE.BoxGeometry(0.12, 0.75, 0.12), MAT.dark, M4(0.08, 0.37, 0)]],
  fence: [[new THREE.BoxGeometry(0.08, 0.1, 4.05), MAT.wood, M4(0, 0.55, 0)], [new THREE.BoxGeometry(0.08, 0.1, 4.05), MAT.wood, M4(0, 1.0, 0)], [new THREE.BoxGeometry(0.14, 1.25, 0.14), MAT.wood, M4(0, 0.62, 0)]]
};
const placements = {}; for (const k in PARTS) placements[k] = [];
const colliders = new Map();             // bucket (10 m) -> [{s, x, r, msg}]
function place(type, s, x, opt = {}) {
  const i = sIdx(s), pos = trackPos(s, x);
  pos.y = groundY(i, x) - (opt.sink || 0.15);
  const fw = TF[i].clone(), left = R[i].clone().negate();
  const m = new THREE.Matrix4();
  if (opt.faceRoad && x > 0) m.makeBasis(R[i], UP, fw.clone().negate()); else m.makeBasis(left, UP, fw);
  if (opt.yaw) m.multiply(new THREE.Matrix4().makeRotationY(opt.yaw));
  const sc = opt.scale || [1, 1, 1];
  m.scale(V(...sc)); m.setPosition(pos);
  placements[type].push({ m, color: opt.color ? new THREE.Color(opt.color) : null });
  if (opt.solid && Math.abs(x) < 18) {
    const b = Math.floor(wrapS(s) / 10);
    if (!colliders.has(b)) colliders.set(b, []);
    colliders.get(b).push({ s: wrapS(s), x, r: opt.r || 0.4, msg: opt.solid });
  }
}
// grass: thousands of small clumps of blades beside the road, wherever the ground is grassy
function buildGrass() {
  const tex = canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let k = 0; k < 70; k++) {
      const x = Math.random() * w, ht = h * (0.45 + Math.random() * 0.55), bend = (Math.random() - 0.5) * 30, v = 0.6 + Math.random() * 0.4;
      g.strokeStyle = `rgb(${90 * v | 0},${140 * v | 0},${50 * v | 0})`; g.lineWidth = 1.5 + Math.random() * 2;
      g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + bend * 0.3, h - ht * 0.6, x + bend, h - ht); g.stroke();
    }
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const blade = new THREE.PlaneGeometry(1.3, 0.7).translate(0, 0.35, 0), b2 = blade.clone().rotateY(Math.PI / 2);
  const geo = mergeTwo(blade, b2);
  const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, color: '#c8d8a8' });
  const list = [], step = TOUCH ? 2.2 : 1.2;
  for (let s = 0; s < L; s += step) {
    const i = sIdx(s);
    for (let n = 0; n < 4; n++) {
      const x = (Math.random() < 0.5 ? -1 : 1) * rand(ROAD + 2.2, ROAD + 26);
      const w = groundSplat(i, x, groundY(i, x) - P[i].y);
      if (w[0] + w[3] < 0.6 || ZONE[i] === 'city' && Math.abs(x) < 13) continue;
      const pos = trackPos(s + rand(-0.6, 0.6), x); pos.y = groundY(i, x) - 0.05;
      const sc = rand(0.7, 1.4);
      list.push(new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand(0, 6.3), 0)), V(sc, sc * rand(0.8, 1.3), sc)));
    }
  }
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((m, k) => im.setMatrixAt(k, m));
  im.receiveShadow = true; scene.add(im);
  world.grassCards = im; world.grassSpots = list.map(m => { const p = V(), q = new THREE.Quaternion(), sc = V(); m.decompose(p, q, sc); return new THREE.Matrix4().compose(p, q, V(1, 1, 1)); });
}
function mergeTwo(a, b) {
  const g = new THREE.BufferGeometry(), na = a.attributes.position.count;
  for (const name of ['position', 'normal', 'uv']) {
    const A = a.attributes[name].array, B = b.attributes[name].array, out = new Float32Array(A.length + B.length);
    out.set(A); out.set(B, A.length); g.setAttribute(name, new THREE.BufferAttribute(out, a.attributes[name].itemSize));
  }
  const ia = a.index.array, ib = b.index.array, idx = new Uint16Array(ia.length + ib.length);
  idx.set(ia); for (let k = 0; k < ib.length; k++) idx[ia.length + k] = ib[k] + na;
  g.setIndex(new THREE.BufferAttribute(idx, 1)); return g;
}
// ---- celebration: fireworks in the sky ahead and confetti over the screen
const FW = { list: [], geo: null, pts: null };
{
  const N = 1800, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  const mat = new THREE.PointsMaterial({ size: 1.4, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  FW.geo = geo; FW.pts = new THREE.Points(geo, mat); FW.pts.frustumCulled = false; scene.add(FW.pts);
  for (let k = 0; k < N; k++) FW.list.push({ p: V(), v: V(), c: new THREE.Color(), life: 0 });
}
let fwNext = 0;
function launchFirework() {
  const pl = player, i = sIdx(pl.s + 60), side = rand(-1, 1) * 25;
  const centre = trackPos(pl.s + rand(40, 90), side).add(V(0, rand(28, 50), 0));
  const col = new THREE.Color().setHSL(Math.random(), 1, 0.6), col2 = new THREE.Color().setHSL(Math.random(), 1, 0.7);
  for (let n = 0; n < 150; n++) {
    const f = FW.list[fwNext]; fwNext = (fwNext + 1) % FW.list.length;
    const d = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(10, 17));
    f.p.copy(centre); f.v.copy(d); f.c.copy(n % 3 ? col : col2); f.life = rand(1.4, 2.2);
  }
}
function updateFireworks(dt) {
  const pos = FW.geo.attributes.position, col = FW.geo.attributes.color;
  FW.list.forEach((f, k) => {
    if (f.life > 0) { f.life -= dt; f.v.y -= 6 * dt; f.v.multiplyScalar(1 - 1.2 * dt); f.p.addScaledVector(f.v, dt); }
    const a = clamp(f.life, 0, 1);
    pos.setXYZ(k, f.p.x, f.life > 0 ? f.p.y : -9999, f.p.z); col.setXYZ(k, f.c.r * a, f.c.g * a, f.c.b * a);
  });
  pos.needsUpdate = col.needsUpdate = true;
}
function spawnConfetti(n) {
  const cols = ['#ffd84f', '#ff5a5a', '#5ab4ff', '#7dff7d', '#ff8af0', '#ffffff'];
  for (let k = 0; k < n; k++) confetti.push({ x: rand(0, 1), y: rand(-0.5, -0.02), vy: rand(0.12, 0.3), vx: rand(-0.05, 0.05), r: rand(0, 6), vr: rand(-8, 8), w: rand(5, 10), c: pick(cols) });
}
function drawConfetti(dt) {
  for (let k = confetti.length - 1; k >= 0; k--) {
    const c = confetti[k]; c.y += c.vy * dt; c.x += (c.vx + Math.sin(time * 3 + k) * 0.03) * dt; c.r += c.vr * dt;
    if (c.y > 1.1) { confetti.splice(k, 1); continue; }
    ctx.save(); ctx.translate(c.x * W, c.y * H); ctx.rotate(c.r); ctx.scale(1, Math.abs(Math.cos(c.r * 1.7)) + 0.15);
    ctx.fillStyle = c.c; ctx.fillRect(-c.w / 2, -c.w * 0.3, c.w, c.w * 0.6); ctx.restore();
  }
}
// ---- people: walkers on the city pavements and the beach; they cheer when riders fly past
const people = [];
const PG = {
  leg: new THREE.CapsuleGeometry(0.07, 0.42, 3, 8).translate(0, -0.28, 0),
  arm: new THREE.CapsuleGeometry(0.05, 0.36, 3, 8).translate(0, -0.22, 0),
  torso: new THREE.CapsuleGeometry(0.17, 0.32, 4, 10),
  head: new THREE.SphereGeometry(0.11, 14, 10),
  hair: new THREE.SphereGeometry(0.115, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
  shoe: new THREE.BoxGeometry(0.1, 0.07, 0.22).translate(0, -0.03, 0.04)
};
function buildPerson(beach) {
  const skin = std(pick(['#f1c7a5', '#d9a27c', '#b47a55', '#8a5a3b', '#5e3b26']), 0.7);
  const top = std(beach ? pick(['#ffffff', '#ff7a59', '#3fa7d6', '#ffd166', '#7bd389', '#f4a7c3']) : pick(['#2b2f36', '#4a5568', '#8b2e2e', '#2f5d8a', '#d8d2c4', '#3b6b4c', '#c27c2c']), 0.85);
  const legs = beach ? skin : std(pick(['#23314d', '#2a2a2a', '#5b4a3a', '#6b7280', '#1f3b2d']), 0.9);
  const hair = std(pick(['#1c1410', '#3b2414', '#6b4423', '#c9a36b', '#888888']), 0.8);
  const shoe = std(beach ? '#c9a36b' : '#1a1a1a', 0.6);
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const torso = new THREE.Mesh(PG.torso, top); torso.position.y = 1.2; body.add(torso);
  if (beach) { const shorts = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.2, 10), std(pick(['#1d4e89', '#e63946', '#2a9d8f', '#f4a261']), 0.9)); shorts.position.y = 0.93; body.add(shorts); }
  const head = new THREE.Mesh(PG.head, skin); head.position.y = 1.62; body.add(head);
  const hr = new THREE.Mesh(PG.hair, hair); hr.position.y = 1.64; hr.rotation.x = -0.25; body.add(hr);
  const limbs = {};
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 0.09, 0.95, 0); body.add(hip);
    const leg = new THREE.Mesh(PG.leg, legs); hip.add(leg);
    const sh = new THREE.Mesh(PG.shoe, shoe); sh.position.y = -0.6; hip.add(sh);
    const shoulder = new THREE.Group(); shoulder.position.set(side * 0.24, 1.42, 0); body.add(shoulder);
    const arm = new THREE.Mesh(PG.arm, beach ? skin : top); shoulder.add(arm);
    const hand = new THREE.Mesh(PG.head, skin); hand.scale.setScalar(0.38); hand.position.y = -0.47; shoulder.add(hand);
    limbs[side] = { hip, shoulder };
  }
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  root.scale.setScalar(rand(0.9, 1.08));
  scene.add(root);
  return { root, body, limbs };
}
function buildPeople() {
  const spots = [];
  for (let s = 60; s < L - 60; s += 9) {
    const z = ZONE[sIdx(s)];
    if (z === 'city' && Math.random() < 0.55) spots.push({ s, beach: false, x: (Math.random() < 0.5 ? -1 : 1) * rand(ROAD + 2.4, ROAD + 4.6) });
    if (z === 'coast' && Math.random() < 0.45) spots.push({ s, beach: true, x: rand(14, 30) });
  }
  const max = TOUCH ? 45 : 80;
  while (spots.length > max) spots.splice(Math.floor(Math.random() * spots.length), 1);
  for (const sp of spots) {
    const rig = buildPerson(sp.beach);
    const walking = Math.random() < 0.75;
    people.push({ ...rig, s: sp.s, x: sp.x, home: sp.s, zone: ZONE[sIdx(sp.s)], dir: Math.random() < 0.5 ? 1 : -1,
      v: walking ? rand(1.1, 1.6) : 0, phase: rand(0, 6), cheer: 0, turn: 0, yaw0: rand(-1, 1) });
  }
}
function updatePeople(dt) {
  const ps = player.s;
  for (const p of people) {
    const g = gapOf(p.s, ps), near = Math.abs(g) < 320;
    p.root.visible = near; if (!near) continue;
    // walk up and down their stretch of pavement / beach
    if (p.v > 0) {
      p.s += p.v * p.dir * dt; p.phase += p.v * 4.2 * dt;
      if (Math.abs(p.s - p.home) > 60 || ZONE[sIdx(p.s)] !== p.zone) { p.dir *= -1; p.s += p.v * p.dir * dt * 2; }
    }
    // step out of the way of a bike coming at them
    for (const rr of [player, ...rivals]) {
      const gg = gapOf(p.s, rr.s);
      if (gg > 0 && gg < 18 && Math.abs(rr.x - p.x) < 2.5 && rr.speed > 8) p.x += Math.sign(p.x - rr.x || 1) * 6 * dt;
    }
    // cheer when riders go past close by
    if (Math.abs(g) < 22 && player.speed > 25 && p.cheer <= 0 && Math.random() < dt * 2) p.cheer = rand(1.2, 2.2);
    p.cheer = Math.max(0, p.cheer - dt);
    const i = sIdx(p.s), pos = trackPos(p.s, p.x); pos.y = groundY(i, p.x) - 0.02;
    p.root.position.copy(pos);
    const face = p.cheer > 0 ? Math.atan2(R[i].x * -Math.sign(p.x), R[i].z * -Math.sign(p.x)) : Math.atan2(TF[i].x * p.dir, TF[i].z * p.dir) + (p.v ? 0 : p.yaw0);
    let dy = face - p.root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); p.root.rotation.y += dy * Math.min(1, dt * 6);
    const sw = p.v > 0 && p.cheer <= 0 ? Math.sin(p.phase) : 0, br = Math.sin(time * 1.6 + p.phase) * 0.02;
    p.limbs[1].hip.rotation.x = sw * 0.5; p.limbs[-1].hip.rotation.x = -sw * 0.5;
    p.body.position.y = Math.abs(Math.sin(p.phase)) * 0.04 * (p.v > 0 ? 1 : 0) + br;
    for (const side of [-1, 1]) {
      const sh = p.limbs[side].shoulder;
      if (p.cheer > 0) { sh.rotation.x = Math.PI * 0.95; sh.rotation.z = side * (0.25 + 0.2 * Math.sin(time * 12 + side)); }
      else { sh.rotation.x = -sw * 0.45 * side; sh.rotation.z = side * 0.06; }
    }
  }
}
function populate() {
  const side = () => (Math.random() < 0.5 ? -1 : 1);
  for (let s = 40; s < L - 20; s += 3) {
    const z = ZONE[sIdx(s)], k = Math.round(s / 3);
    if (z === 'city') {
      if (k % 10 === 0) { place('lamp', s, -ROAD - 1.9, { solid: 'LAMP POST!', r: 0.3, faceRoad: true }); place('lamp', s, ROAD + 1.9, { solid: 'LAMP POST!', r: 0.3, faceRoad: true }); }
      if (k % 5 === 0) for (const sd of [-1, 1]) if (Math.random() < 0.8) {
        const w = rand(10, 18), h = rand(12, 55);
        place('building', s, sd * rand(22, 34), { scale: [w, h, rand(10, 18)], color: pick(['#c9b8a0', '#a9b2bb', '#d4c8b3', '#9c8e83', '#b7c2c6', '#e0d7c8']), sink: 0.3, solid: 'WALL!', r: w / 2 });
      }
      if (k % 7 === 3) place('tree', s, side() * rand(11, 13), { scale: [0.7, 0.7, 0.7], solid: 'TREE!', r: 0.4, yaw: rand(0, 6) });
    } else if (z === 'coast') {
      if (k % 3 === 0) place('palm', s, -rand(10.5, 14), { solid: 'PALM TREE!', r: 0.35, yaw: rand(0, 6), scale: Array(3).fill(rand(0.85, 1.25)) });
      if (k % 2 === 0) place('palm', s, -rand(18, 90), { yaw: rand(0, 6), scale: Array(3).fill(rand(0.8, 1.3)) });
      if (k % 7 === 0) place('palm', s, rand(10.5, 13), { solid: 'PALM TREE!', r: 0.35, yaw: rand(0, 6) });
      if (k % 4 === 0) place('umbrella', s, rand(15, 32), { color: pick(['#e94b3c', '#2f80ed', '#f2c94c', '#27ae60', '#ffffff']), yaw: rand(0, 6) });
      if (k % 13 === 0) place('rock', s, -rand(11, 20), { solid: 'ROCKS!', r: 1.2, yaw: rand(0, 6), scale: [rand(0.8, 1.8), rand(0.6, 1.2), rand(0.8, 1.6)] });
    } else if (z === 'mountain') {
      if (k % 4 === 0) { place('rail', s, -ROAD - 1.6, { solid: 'BARRIER!', r: 0.25, sink: 0 }); place('rail', s, ROAD + 1.6, { solid: 'BARRIER!', r: 0.25, sink: 0 }); }
      for (let n = 0; n < 2; n++) place('pine', s, side() * rand(12, 200), { yaw: rand(0, 6), scale: Array(3).fill(rand(0.8, 1.7)) });
      if (k % 5 === 2) place('rock', s, side() * rand(10.5, 16), { solid: 'ROCKS!', r: 1.3, yaw: rand(0, 6), scale: Array(3).fill(rand(0.8, 1.5)) });
      if (k % 7 === 0) place('rock', s, side() * rand(11, 40), { yaw: rand(0, 6), scale: [rand(1, 3), rand(0.8, 2), rand(1, 2.5)] });
    } else {
      place('tree', s, side() * rand(12, 170), { yaw: rand(0, 6), scale: Array(3).fill(rand(0.8, 1.4)) });
      if (k % 2 === 0) place('pine', s, side() * rand(14, 170), { yaw: rand(0, 6), scale: Array(3).fill(rand(0.8, 1.4)) });
      if (k % 4 === 0) { place('fence', s, -ROAD - 2.6, { solid: 'FENCE!', r: 0.25, sink: 0 }); place('fence', s, ROAD + 2.6, { solid: 'FENCE!', r: 0.25, sink: 0 }); }
      if (k % 17 === 0) place('tree', s, side() * rand(10.5, 12), { solid: 'TREE!', r: 0.45, yaw: rand(0, 6) });
    }
  }
  buildGrass();
  const tmp = new THREE.Matrix4();
  for (const type in PARTS) {
    const list = placements[type]; if (!list.length) continue;
    for (const [geo, mat, local, tint] of PARTS[type]) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((p, k) => { tmp.multiplyMatrices(p.m, local); im.setMatrixAt(k, tmp); if (tint && p.color) im.setColorAt(k, p.color); });
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
      scene.add(im); (world.parts[type] = world.parts[type] || []).push(im);
    }
  }
  loadRealModels();
}
// ---- real scanned models (Poly Haven, CC0): they replace the simple rocks and grass once downloaded
function loadRealModels() {
  const gl = new GLTFLoader(), tmp = new THREE.Matrix4();
  const meshesOf = gltf => { const out = []; gltf.scene.updateMatrixWorld(true); gltf.scene.traverse(o => { if (o.isMesh) out.push(o); }); return out; };
  gl.load('assets/models/boulder_01/boulder_low.glb', gltf => {
    // a light copy of the scanned boulder (about 1,200 triangles), with the scan's own photo textures
    const list = placements.rock; if (!list.length) return;
    const tl = new THREE.TextureLoader(), T = f => { const t = tl.load('assets/models/boulder_01/textures/boulder_01_' + f + '_1k.jpg'); t.flipY = false; return t; };
    const diff = T('diff'); diff.colorSpace = THREE.SRGBColorSpace; const arm = T('arm');
    const rockMat = new THREE.MeshStandardMaterial({ map: diff, normalMap: T('nor_gl'), roughnessMap: arm, aoMap: arm, metalnessMap: arm, roughness: 1, metalness: 1 });
    for (const m of meshesOf(gltf)) {
      m.material = rockMat; if (!m.geometry.attributes.uv1) m.geometry.setAttribute('uv1', m.geometry.attributes.uv);
      const im = new THREE.InstancedMesh(m.geometry, m.material, list.length), fix = new THREE.Matrix4().makeScale(1.9, 1.9, 1.9).multiply(new THREE.Matrix4().makeTranslation(0, -0.25, 0));
      list.forEach((p, k) => { tmp.multiplyMatrices(p.m, fix); im.setMatrixAt(k, tmp); });
      im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
    }
    for (const im of world.parts.rock || []) im.visible = false;
  });
  gl.load('assets/models/grass_medium_01/grass_medium_01.gltf', gltf => {
    // only the lighter tufts, so thousands of them stay smooth to draw
    const tufts = meshesOf(gltf).filter(m => m.geometry.index.count / 3 <= 900);
    for (const m of tufts) {
      Object.assign(m.material, { transparent: false, alphaTest: 0.45, depthWrite: true, side: THREE.DoubleSide });
    }
    const spots = world.grassSpots, keep = TOUCH ? 3 : 2, buckets = tufts.map(() => []);
    spots.forEach((mtx, k) => { if (k % keep === 0) buckets[k % tufts.length].push(mtx); });
    tufts.forEach((m, n) => {
      const list = buckets[n]; if (!list.length) return;
      const im = new THREE.InstancedMesh(m.geometry, m.material, list.length), sc = new THREE.Matrix4();
      list.forEach((mtx, k) => { const f = rand(3.5, 6); tmp.multiplyMatrices(mtx, sc.makeScale(f, f * rand(0.9, 1.4), f)); im.setMatrixAt(k, tmp); });
      im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
    });
    world.grassCards.visible = false;
  });
}

// ---------------------------------------------------------------- vehicles and riders
function addMesh(parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
  m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
const BIKE_M = {
  rubber: std('#0c0c0d', 0.92), alloy: std('#2b2c30', 0.35, { metalness: 0.85 }), chrome: std('#dcdfe3', 0.16, { metalness: 1 }),
  black: std('#161616', 0.55), seat: std('#1b1b1b', 0.75), plate: std('#ebe7d6', 0.6),
  tail: std('#ff2a2a', 0.4, { emissive: '#ff1010', emissiveIntensity: 2.2 }), glass: new THREE.MeshPhysicalMaterial({ color: '#283038', roughness: 0.05, transmission: 0, opacity: 0.55, transparent: true, metalness: 0.2 })
};
// A sport motorcycle. Model faces +z; local +x is the rider's left.
function buildBike(paint) {
  const g = new THREE.Group();
  const paintM = new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.45, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06 });
  for (const [z, r] of [[0.76, 0.3], [-0.7, 0.31]]) {
    const y = r + 0.09;
    addMesh(g, new THREE.TorusGeometry(r, 0.09, 16, 44), BIKE_M.rubber, 0, y, z, 0, Math.PI / 2, 0);
    addMesh(g, new THREE.CylinderGeometry(r - 0.02, r - 0.02, 0.07, 32), BIKE_M.alloy, 0, y, z, 0, 0, Math.PI / 2);
    for (let k = 0; k < 5; k++) addMesh(g, new THREE.BoxGeometry(0.03, r * 1.9, 0.035), BIKE_M.black, 0.04, y, z, k / 5 * Math.PI, 0, 0);
    addMesh(g, new THREE.CylinderGeometry(0.21, 0.21, 0.012, 32), BIKE_M.chrome, 0.07, y, z, 0, 0, Math.PI / 2);
    addMesh(g, new THREE.CylinderGeometry(0.05, 0.05, 0.22, 12), BIKE_M.chrome, 0, y, z, 0, 0, Math.PI / 2);
  }
  for (const sx of [-0.11, 0.11]) addMesh(g, new THREE.CylinderGeometry(0.03, 0.032, 0.82, 12), BIKE_M.chrome, sx, 0.78, 0.63, -0.36, 0, 0);
  addMesh(g, new THREE.BoxGeometry(0.34, 0.36, 0.52), BIKE_M.alloy, 0, 0.55, 0.06);
  addMesh(g, new THREE.BoxGeometry(0.3, 0.24, 0.26), BIKE_M.alloy, 0, 0.82, 0.2, 0.3, 0, 0);
  for (const sx of [-0.17, 0.17]) addMesh(g, new THREE.BoxGeometry(0.05, 0.1, 0.8), BIKE_M.alloy, sx, 0.86, 0.1, 0.22, 0, 0);
  for (const sx of [-0.12, 0.12]) addMesh(g, new THREE.BoxGeometry(0.045, 0.07, 0.66), BIKE_M.alloy, sx, 0.46, -0.38, -0.12, 0, 0);
  addMesh(g, new THREE.SphereGeometry(0.5, 28, 18), paintM, 0, 1.0, 0.27, 0, 0, 0, 0.27, 0.2, 0.38);           // tank
  addMesh(g, new THREE.SphereGeometry(0.5, 28, 18), paintM, 0, 0.98, 0.64, 0.25, 0, 0, 0.28, 0.27, 0.32);      // front fairing
  addMesh(g, new THREE.BoxGeometry(0.5, 0.34, 0.6), paintM, 0, 0.66, 0.2, 0, 0, 0, 0.9, 1, 1);                  // side panels
  addMesh(g, new THREE.SphereGeometry(0.5, 20, 12), BIKE_M.glass, 0, 1.2, 0.68, -0.5, 0, 0, 0.36, 0.08, 0.3);  // screen
  addMesh(g, new THREE.BoxGeometry(0.26, 0.07, 0.5), BIKE_M.seat, 0, 0.98, -0.22, 0.06, 0, 0);
  addMesh(g, new THREE.BoxGeometry(0.22, 0.09, 0.4), paintM, 0, 1.0, -0.66, -0.12, 0, 0); // tail cowl: flat seat tail
  addMesh(g, new THREE.BoxGeometry(0.2, 0.08, 0.36), BIKE_M.black, 0, 0.93, -0.55, 0.12, 0, 0);                       // under-tail
  addMesh(g, new THREE.BoxGeometry(0.17, 0.045, 0.03), BIKE_M.tail, 0, 1.02, -0.9);
  addMesh(g, new THREE.BoxGeometry(0.17, 0.11, 0.012), BIKE_M.plate, 0, 0.8, -0.95, 0.35, 0, 0);
  addMesh(g, new THREE.BoxGeometry(0.08, 0.02, 0.4), BIKE_M.black, 0, 0.86, -0.8, -0.35, 0, 0);
  addMesh(g, new THREE.CylinderGeometry(0.075, 0.065, 0.5, 18), BIKE_M.alloy, -0.18, 0.66, -0.55, -(Math.PI / 2 - 0.28), 0, 0);
  addMesh(g, new THREE.CylinderGeometry(0.06, 0.06, 0.02, 14), BIKE_M.chrome, -0.18, 0.73, -0.8, -(Math.PI / 2 - 0.28), 0, 0);
  addMesh(g, new THREE.CylinderGeometry(0.018, 0.018, 0.68, 8), BIKE_M.black, 0, 1.06, 0.43, 0, 0, Math.PI / 2);
  for (const sx of [-0.3, 0.3]) {
    addMesh(g, new THREE.CylinderGeometry(0.028, 0.028, 0.12, 10), BIKE_M.rubber, sx, 1.06, 0.43, 0, 0, Math.PI / 2);
    addMesh(g, new THREE.CylinderGeometry(0.008, 0.008, 0.2, 6), BIKE_M.black, sx * 0.95, 1.15, 0.5);
    addMesh(g, new THREE.BoxGeometry(0.11, 0.055, 0.02), BIKE_M.black, sx * 1.05, 1.25, 0.5);
  }
  for (const sx of [-0.19, 0.19]) addMesh(g, new THREE.CylinderGeometry(0.015, 0.015, 0.12, 6), BIKE_M.chrome, sx, 0.42, -0.14, 0, 0, Math.PI / 2);
  return { group: g, paintM };
}

const Y_AXIS = V(0, 1, 0);
function limb(r, len, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mat);
  m.castShadow = true; m.userData.len = len + 2 * r; return m;
}
const _d = V();
function setLimb(m, a, b) {
  _d.subVectors(b, a); const l = Math.max(0.001, _d.length());
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(Y_AXIS, _d.divideScalar(l));
  m.scale.set(1, l / m.userData.len, 1);
}
// Two-bone IK: returns [joint, end] for a limb from a toward b with bone lengths l1, l2, bending toward hint.
function ik2(a, b, l1, l2, hint) {
  const d = V().subVectors(b, a); let len = d.length();
  const dir = d.clone().divideScalar(len || 1);
  len = Math.min(len, l1 + l2 - 0.002);
  const end = a.clone().addScaledVector(dir, len);
  const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), hgt = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const perp = hint.clone().addScaledVector(dir, -hint.dot(dir)).normalize();
  return [a.clone().addScaledVector(dir, x).addScaledVector(perp, hgt), end];
}
function buildRider(jacketCol, pantsCol, helmetCol) {
  const g = new THREE.Group();
  const jacket = new THREE.MeshPhysicalMaterial({ color: jacketCol, roughness: 0.5, metalness: 0.05, clearcoat: 0.3, clearcoatRoughness: 0.5 });
  const pants = std(pantsCol, 0.95), boot = std('#121212', 0.5), glove = std('#151515', 0.6);
  const helmet = new THREE.MeshPhysicalMaterial({ color: helmetCol, roughness: 0.25, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 });
  const visor = new THREE.MeshPhysicalMaterial({ color: '#0b0d12', roughness: 0.03, metalness: 0.9, clearcoat: 1 });
  const rd = { g, jacket,
    torso: limb(0.17, 0.3, jacket), pelvis: new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), pants),
    neck: limb(0.065, 0.06, std('#1b1b1b', 0.8)), helmet: new THREE.Group(),
    upper: [limb(0.06, 0.2, jacket), limb(0.06, 0.2, jacket)], fore: [limb(0.05, 0.2, jacket), limb(0.05, 0.2, jacket)],
    thigh: [limb(0.082, 0.3, pants), limb(0.082, 0.3, pants)], shin: [limb(0.066, 0.3, pants), limb(0.066, 0.3, pants)],
    hand: [new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), glove), new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), glove)],
    boot: [new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.28), boot), new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.28), boot)],
    club: limb(0.028, 0.6, std('#6b4a2b', 0.8)) };
  rd.pelvis.scale.set(1.25, 0.8, 1.05); rd.pelvis.castShadow = true;
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.155, 24, 18), helmet); shell.scale.set(0.95, 1, 1.12); shell.castShadow = true;
  const vis = new THREE.Mesh(new THREE.SphereGeometry(0.158, 24, 12, -0.9, 1.8, 1.1, 0.75), visor); vis.scale.set(0.95, 1, 1.12);
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.156, 0.018, 6, 24, Math.PI), std(jacketCol, 0.4)); stripe.rotation.y = Math.PI / 2; stripe.scale.set(1, 1, 1.12);
  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), helmet); chin.position.set(0, -0.09, 0.08); chin.scale.set(1.1, 0.7, 1);
  rd.helmet.add(shell, vis, stripe, chin);
  for (const k of ['torso', 'pelvis', 'neck', 'helmet', 'club']) g.add(rd[k]);
  for (const k of ['upper', 'fore', 'thigh', 'shin', 'hand', 'boot']) rd[k].forEach(m => { m.castShadow = true; g.add(m); });
  return rd;
}
// Pose the rider each frame. Track side convention: +1 = right of the road. Model local +x = rider's left.
function poseRider(rd, o, time) {
  const tuck = clamp(o.tuck || 0, 0, 1), hang = clamp(o.hang || 0, -1, 1), look = clamp(o.look || 0, -1, 1);
  const bob = Math.sin(time * 15 + o.seed) * 0.004 + Math.sin(time * 1.7 + o.seed) * 0.006;
  const Hc = V(-hang * 0.1, 0.99 + bob, -0.24);
  const phi = 0.74 + 0.5 * tuck;
  const S = V(Hc.x - hang * 0.1, Hc.y + Math.cos(phi) * 0.56, Hc.z + Math.sin(phi) * 0.56);
  setLimb(rd.torso, Hc, S); rd.torso.scale.x = 1.35; rd.torso.scale.z = 0.88;
  rd.pelvis.position.copy(Hc);
  const head = o.shrug ? V(S.x + Math.sin(time * 3) * 0.04, S.y + 0.2, S.z + 0.08) : o.slump ? V(S.x, S.y + 0.13, S.z + 0.15) : V(S.x - look * 0.03, S.y + 0.2 - 0.06 * tuck, S.z + 0.08 + 0.05 * tuck);
  setLimb(rd.neck, S, head);
  rd.helmet.position.copy(head);
  rd.helmet.rotation.set(o.shrug ? -0.05 : o.slump ? 0.7 : -0.15 + 0.25 * tuck, o.slump ? Math.sin(time * 1.3) * 0.25 : -look * 0.8, o.shrug ? Math.sin(time * 3) * 0.25 : hang * 0.2);
  const act = o.swing || o.kick ? -(o.dir || 1) : 0;           // local side doing the move
  const p = clamp(o.t || 0, 0, 1), e = Math.sin(p * Math.PI);
  rd.club.visible = false;
  [1, -1].forEach((side, k) => {
    const sh = V(S.x + side * 0.2, S.y - 0.03, S.z - 0.02);
    let elbow, hand;
    if (o.facepalm && side === 1) {
      [elbow, hand] = ik2(sh, V(S.x + 0.04, S.y + 0.16, S.z + 0.2), 0.3, 0.3, V(1, -0.6, 0.2));
    } else if (o.shrug) {
      const up = 0.06 * Math.abs(Math.sin(time * 3));
      sh.y += up;
      [elbow, hand] = ik2(sh, V(side * 0.52, S.y - 0.08 + up, S.z + 0.28), 0.3, 0.3, V(side, -0.8, -0.2));
    } else if (o.surrender) {
      [elbow, hand] = ik2(sh, V(side * 0.5, S.y + 0.5, S.z - 0.02), 0.3, 0.3, V(side, -0.2, -0.3));
    } else if (o.slump) {
      [elbow, hand] = ik2(sh, V(side * 0.3, S.y - 0.5, S.z + 0.12), 0.3, 0.3, V(side, 0, -0.4));
    } else if (o.cheer && (side === -1 || o.cheer === 2)) {
      // celebrating: punch the air (both arms once stopped)
      const pump = Math.abs(Math.sin(time * 5 + (side > 0 ? 1.2 : 0)));
      [elbow, hand] = ik2(sh, V(side * 0.42, S.y + 0.42 + 0.14 * pump, S.z + 0.05), 0.3, 0.3, V(side, 0, -0.6));
    } else if (o.swing && side === act) {
      [elbow, hand] = ik2(sh, V(side * (0.55 + 0.15 * e), S.y + 0.1 - 0.15 * e, S.z + 0.12), 0.3, 0.3, V(side, -0.3, -0.5));
      const a = lerp(-2.3, 0.5, p), cd = V(side * Math.cos(a), -Math.sin(a), 0.2).normalize();
      setLimb(rd.club, hand, hand.clone().addScaledVector(cd, 0.7)); rd.club.visible = true;
    } else {
      [elbow, hand] = ik2(sh, V(side * 0.32, 1.07, 0.42), 0.3, 0.3, V(side * (1 + tuck), -0.6, -0.5));
    }
    setLimb(rd.upper[k], sh, elbow); setLimb(rd.fore[k], elbow, hand); rd.hand[k].position.copy(hand);
    const hip = V(Hc.x + side * 0.11, Hc.y - 0.03, Hc.z);
    const inside = Math.sign(-hang) === side ? Math.abs(hang) : 0;
    let foot = V(side * 0.18, 0.43, -0.12), hint = V(side * (0.5 + inside * 1.4), 0.2, 1);
    if (o.footDown && side === 1) { foot = V(0.46, 0.02, 0.08); hint = V(1, 0.4, 1); }
    if (o.kick && side === act) { foot = V(side * (0.35 + 0.7 * e), 0.62 + 0.28 * e, 0.08); hint = V(side * 0.3, 1, 0.7); }
    const [knee, fp] = ik2(hip, foot, 0.46, 0.46, hint);
    setLimb(rd.thigh[k], hip, knee); setLimb(rd.shin[k], knee, fp);
    rd.boot[k].position.set(fp.x, fp.y - 0.03, fp.z + 0.06);
  });
  rd.jacket.emissive.set(o.flash ? '#ffffff' : '#000000'); rd.jacket.emissiveIntensity = o.flash ? 0.6 : 0;
}
function buildRiderBike(paint, jacket, pants, helmet) {
  const root = new THREE.Group(), lean = new THREE.Group();
  const bike = buildBike(paint), rider = buildRider(jacket, pants, helmet);
  lean.add(bike.group, rider.g); root.add(lean); scene.add(root);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.7, 12), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.85 }));
  flame.rotation.x = -Math.PI / 2 - 0.28; flame.position.set(-0.18, 0.8, -1.12); flame.visible = false; lean.add(flame);
  return { root, lean, rider, flame };
}
const CAR_M = { glass: std('#1d2730', 0.1, { metalness: 0.5 }), tyre: std('#0d0d0d', 0.9), black: std('#141414', 0.6),
  tail: std('#ff2020', 0.4, { emissive: '#ff0000', emissiveIntensity: 1.6 }), plate: std('#ebe7d6', 0.6), chrome: std('#cfd3d8', 0.2, { metalness: 1 }) };
function buildCar(color, van) {
  const g = new THREE.Group(), paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const len = van ? 4.9 : 4.4, w = 1.86;
  if (van) {
    addMesh(g, new THREE.BoxGeometry(w, 1.95, len), paint, 0, 1.2, 0);
    for (const sx of [-0.45, 0.45]) addMesh(g, new THREE.BoxGeometry(0.75, 0.55, 0.02), CAR_M.glass, sx, 1.7, -len / 2 - 0.01);
    addMesh(g, new THREE.BoxGeometry(0.02, 1.7, 0.02), CAR_M.black, 0, 1.2, -len / 2 - 0.012);
    for (const sx of [-0.85, 0.85]) addMesh(g, new THREE.BoxGeometry(0.14, 0.4, 0.03), CAR_M.tail, sx, 1.05, -len / 2 - 0.01);
    addMesh(g, new THREE.BoxGeometry(w * 0.98, 0.7, 0.8), CAR_M.glass, 0, 1.75, len / 2 - 0.35);
  } else {
    addMesh(g, new THREE.BoxGeometry(w, 0.66, len), paint, 0, 0.68, 0);
    addMesh(g, new THREE.BoxGeometry(w * 0.86, 0.58, len * 0.5), CAR_M.glass, 0, 1.28, -0.15);
    addMesh(g, new THREE.BoxGeometry(w * 0.88, 0.07, len * 0.46), paint, 0, 1.6, -0.15);
    for (const sx of [-0.8, 0.8]) addMesh(g, new THREE.BoxGeometry(0.06, 0.58, len * 0.08), paint, sx, 1.28, -0.15 - len * 0.22);
    for (const sx of [-0.62, 0.62]) addMesh(g, new THREE.BoxGeometry(0.42, 0.13, 0.03), CAR_M.tail, sx, 0.86, -len / 2 - 0.01);
  }
  addMesh(g, new THREE.BoxGeometry(w + 0.02, 0.2, 0.14), CAR_M.black, 0, 0.42, -len / 2);
  addMesh(g, new THREE.BoxGeometry(0.5, 0.12, 0.01), CAR_M.plate, 0, 0.62, -len / 2 - 0.02);
  for (const sx of [-w / 2 + 0.12, w / 2 - 0.12]) for (const sz of [-len * 0.32, len * 0.32]) {
    addMesh(g, new THREE.CylinderGeometry(0.34, 0.34, 0.24, 22), CAR_M.tyre, sx, 0.34, sz, 0, 0, Math.PI / 2);
    addMesh(g, new THREE.CylinderGeometry(0.2, 0.2, 0.25, 16), CAR_M.chrome, sx, 0.34, sz, 0, 0, Math.PI / 2);
  }
  scene.add(g); return g;
}

// ---------------------------------------------------------------- nitro canisters
const cans = [];
let canMesh, capMesh;
function buildCans() {
  for (let s = 260; s < L - 60; s += 330) { const lane = pick(LANES); for (let k = 0; k < 3; k++) cans.push({ s: s + k * 9, x: lane, gone: 0 }); }
  canMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 18), new THREE.MeshPhysicalMaterial({ color: '#1f6fe0', metalness: 0.6, roughness: 0.25, clearcoat: 1, emissive: '#0a2a70', emissiveIntensity: 0.6 }), cans.length);
  capMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.1, 0.14, 12), BIKE_M.chrome, cans.length);
  canMesh.castShadow = true; scene.add(canMesh, capMesh);
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = V(), _s = V();
function updateCans(time) {
  cans.forEach((c, k) => {
    trackPos(c.s, c.x, _p); _p.y += 0.9 + Math.sin(time * 3 + k) * 0.08;
    _q.setFromEuler(new THREE.Euler(0.25, time * 2 + k, 0));
    _s.setScalar(c.gone > 0 ? 0 : 1);
    canMesh.setMatrixAt(k, _m.compose(_p, _q, _s));
    _p.y += 0.36; capMesh.setMatrixAt(k, _m.compose(_p, _q, _s));
  });
  canMesh.instanceMatrix.needsUpdate = true; capMesh.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- game state
const MAX = 64, ACCEL = MAX / 4.5, BRAKE = -MAX * 1.1, DECEL = -MAX / 6, OFF_DECEL = -MAX / 1.6, OFF_LIMIT = MAX / 3.5, CENT = 0.32, LAPS = 3;
const RIVALS = [
  ['Kestrel', '#c0392b'], ['Jinx Varga', '#e67e22'], ['Static Mo', '#27ae60'], ['Rook', '#6c3483'],
  ['Nova Pell', '#2471a3'], ['Grinder', '#7b241c'], ['Tamsin Hex', '#d0d3d4']
];
const player = {}, rivals = [], traffic = [], police = [];
let hudDt = 0, lastHud = 0, sadT = -1, sadMsg = '';
let winT = -1, nextFirework = 0; const confetti = [];
let lapStart = 0, lastLap = 0, bestLapRun = 0, recordMsg = '';
let headlight = null, gear = 1, slowmo = 0, crashCam = 0, mirrorOn = true, replay = null;
const COND = { tod: 'day', rain: false };
// Difficulty: rival pace, how often rivals attack, how much hits hurt, how hard a bump must be to crash you,
// steering grip, and how much rough riding it takes before the police come.
const LEVELS = {
  beginner:     { rival: 0.8,  attack: 0.35, dmg: 0.5,  wall: 0.6,  car: 24, grip: 1.3,  heat: 65, cop: 1.12, label: 'BEGINNER' },
  intermediate: { rival: 0.9,  attack: 0.65, dmg: 0.75, wall: 0.47, car: 18, grip: 1.12, heat: 50, cop: 1.22, label: 'INTERMEDIATE' },
  expert:       { rival: 1,    attack: 1,    dmg: 1,    wall: 0.35, car: 14, grip: 1,    heat: 40, cop: 1.32, label: 'EXPERT' }
};
let LV = LEVELS.beginner;
function pickLevel(v) { const k = v || document.getElementById('clevel').value; LV = LEVELS[k] || LEVELS.beginner; localStorage.setItem('voltline.level', k); return k; }
const REC = [];                         // last ~6 s of the race, for the instant replay
let heat = 0, pursuit = false;
let state = 'title', countdown = 3.5, raceTime = 0, kos = 0, rank = 8, finishPlace = 0, shake = 0, messages = [], sparks = [];
const keys = {};
let playerRig;

function setupActors() {
  playerRig = buildRiderBike('#f2b705', '#1d1f24', '#2b3a55', '#f2f2f2');
  headlight = new THREE.SpotLight(0xfff4e0, 0, 0, 0.55, 0.45, 2);
  headlight.position.set(0, 1.0, 0.95); headlight.target.position.set(0, -1.5, 30);
  playerRig.lean.add(headlight, headlight.target);
  RIVALS.forEach(([name, col], i) => {
    const rig = buildRiderBike(col, pick(['#1b1b1f', col, '#3a3a3a', '#5a3b22']), pick(['#2b3a55', '#1c1e26', '#3a3a3a', '#4a3b2b']), pick(['#15151a', '#f0f0f0', col, '#1d3f8a']));
    rivals.push({ name, rig, color: col });
  });
  for (let i = 0; i < 3; i++) {
    const rig = buildRiderBike('#f4f6f8', '#1b2a4a', '#141a26', '#f4f6f8');
    const red = std('#ff2020', 0.4, { emissive: '#ff0000', emissiveIntensity: 0.2 }), blue = std('#2050ff', 0.4, { emissive: '#1040ff', emissiveIntensity: 0.2 });
    addMesh(rig.lean, new THREE.BoxGeometry(0.06, 0.34, 0.04), BIKE_M.black, 0, 1.17, -0.8);
    addMesh(rig.lean, new THREE.BoxGeometry(0.46, 0.05, 0.08), BIKE_M.black, 0, 1.33, -0.8);
    addMesh(rig.lean, new THREE.BoxGeometry(0.18, 0.09, 0.1), red, -0.13, 1.4, -0.8);
    addMesh(rig.lean, new THREE.BoxGeometry(0.18, 0.09, 0.1), blue, 0.13, 1.4, -0.8);
    const white = std('#f4f6f8', 0.35), stripe = std('#1d4ed8', 0.4);
    for (const sx of [-0.31, 0.31]) {
      addMesh(rig.lean, new THREE.BoxGeometry(0.17, 0.34, 0.48), white, sx, 0.74, -0.56);
      addMesh(rig.lean, new THREE.BoxGeometry(0.175, 0.07, 0.485), stripe, sx, 0.72, -0.56);
    }
    police.push({ name: 'POLICE', rig, red, blue, color: '#4aa8ff' });
  }
  for (let i = 0; i < 20; i++) {
    const van = Math.random() < 0.3;
    traffic.push({ obj: buildCar(pick(['#b03a2e', '#1f4e79', '#d4ac0d', '#e5e7e9', '#1c2833', '#196f3d', '#7d3c98']), van), van });
  }
}
let songMsg = '';
let paused = false;
const pauseEl = document.getElementById('pause');
function setPause(on) {
  if (on && (mp.on || !(state === 'race' || state === 'countdown'))) { if (mp.on && on) say('NO PAUSING IN AN ONLINE RACE', '#fb4'); return; }
  paused = on; pauseEl.style.display = on ? 'flex' : 'none';
  for (const k in keys) keys[k] = false;
  if (on && !TOUCH) setTimeout(() => pauseEl.querySelector('button').focus(), 30);
}
pauseEl.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const a = b.dataset.a; setPause(false);
  if (a === 'restart') { if (replay) endReplay(); pickLevel(); resetRace(); pickConditions(); state = 'countdown'; }
  if (a === 'menu') { if (replay) endReplay(); heat = 0; pursuit = false; Sound.siren(false); resetRace(); state = 'title'; showPage('main'); }
});
function resetRace() {
  songMsg = '♪  ' + Sound.nextSong(true);
  Object.assign(player, { s: 0, x: 0, vx: 0, speed: 0, hp: 100, nitro: 40, lean: 0, invul: 0, cd: 0, act: null, boosting: false,
    down: 0, crashDir: 1, crashSpeed: 0, wheelie: 0, wheelieT: 0, wheelieDone: false });
  REC.length = 0; replay = null; slowmo = 0; crashCam = 0; lapStart = 0; lastLap = 0; bestLapRun = 0; recordMsg = ''; winT = -1; sadT = -1; confetti.length = 0; for (const f of FW.list) f.life = 0;
  raceTime = 0; kos = 0; finishPlace = 0; shake = 0; messages = []; sparks = [];
  rivals.forEach((r, i) => Object.assign(r, {
    s: 6 + i * 6, x: LANES[i % 3] + rand(-0.6, 0.6), speed: 0, base: MAX * LV.rival, hp: 100, down: 0, cd: rand(1, 3),
    aggr: rand(0.6, 1.4), targetX: LANES[i % 3], laneT: rand(1, 4), act: 0, actKick: false, actDir: 1, flash: 0, seed: rand(0, 9)
  }));
  traffic.forEach((c, i) => { const x = pick(LANES); Object.assign(c, { s: 120 + i * (L - 200) / traffic.length, x, tx: x, laneT: rand(4, 12), speed: MAX * rand(0.22, 0.38) }); });
  cans.forEach(c => c.gone = 0);
  police.forEach((c, i) => Object.assign(c, { s: L * (0.18 + i * 0.3), x: LANES[i], targetX: LANES[i], speed: MAX * 0.5, hp: 150, down: 0,
    chasing: false, grab: 0, act: 0, actDir: 1, flash: 0, laneT: rand(4, 8) }));
  player.bust = 0; heat = 0; pursuit = false; Sound.siren(false);
  countdown = 3.5;
}
function say(text, color) { messages.push({ text, color: color || '#fff', t: 1.8 }); }
const gapOf = (a, b) => { let d = wrapS(a) - wrapS(b); if (d > L / 2) d -= L; if (d < -L / 2) d += L; return d; };

// ---------------------------------------------------------------- input
const nameBox = document.getElementById('menu'), nameInput = document.getElementById('pname');
// ---- touch controls (phones and tablets)
const TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
const touchEl = document.getElementById('touch'), tStart = document.getElementById('tstart'), rotateEl = document.getElementById('rotate');
const pressEnter = () => dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
tStart.onclick = () => { readName(); pressEnter(); };
for (const b of touchEl.querySelectorAll('button')) {
  const k = b.dataset.k, a = b.dataset.a;
  const down = e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (err) {} b.classList.add('on');
    if (k === 'KeyP') { setPause(!paused); return; }
    if (k === 'KeyN') { say('♪  ' + Sound.nextSong(false), '#ffd9a0'); return; }
    if (k) keys[k] = true; else { const [dir, kick] = a.split(','); attack(+dir, kick === '1'); } };
  const up = e => { e.preventDefault(); b.classList.remove('on'); if (k) keys[k] = false; };
  b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
}
function touchUi() {
  const playing = state === 'race' || state === 'countdown';
  touchEl.style.display = TOUCH && playing ? 'block' : 'none';
  const showStart = state === 'finished' || state === 'wrecked';
  tStart.style.display = showStart && !(mp.on && !mp.host && state === 'title') ? 'block' : 'none';
  tStart.textContent = state === 'title' ? (mp.on ? 'START RACE ▶' : 'START ▶') : mp.on && !mp.host ? 'ASK FOR REMATCH ▶' : 'RIDE AGAIN ▶';
  tStart.classList.toggle('low', state !== 'title'); tStart.classList.toggle('side', state === 'title' && TOUCH);
  rotateEl.style.display = TOUCH && innerHeight > innerWidth ? 'flex' : 'none';
}
document.getElementById('mphost').onclick = () => hostRace();
{ const saved = localStorage.getItem('voltline.level'); if (saved && LEVELS[saved]) document.getElementById('clevel').value = saved; }
document.getElementById('mpjoin').onclick = () => joinRace();
let playerName = (localStorage.getItem('voltline.name') || '').toUpperCase();
nameInput.value = playerName;
function readName() {
  playerName = nameInput.value.trim().toUpperCase().slice(0, 12) || 'YOU';
  localStorage.setItem('voltline.name', playerName === 'YOU' ? '' : playerName);
  nameInput.blur();
}
// ---------------------------------------------------------------- main menu
const menuEl = document.getElementById('menu');
let menuPage = 'main';
function showPage(p) {
  menuPage = p;
  for (const el of menuEl.querySelectorAll('.page')) el.classList.toggle('on', el.dataset.p === p);
  document.getElementById('riderchip').style.display = p === 'rider' ? 'none' : '';
  document.getElementById('ridername').textContent = playerName || '—';
  if (p === 'records') fillRecords();
  if (p === 'help') fillHelp();
  if (p === 'main') fillSummary();
  const first = menuEl.querySelector('.page.on ' + (p === 'rider' ? 'input' : '.big'));
  if (first && !TOUCH) setTimeout(() => first.focus(), 30);
}
function startQuickRace() {
  Sound.start(); if (mp.on) return;
  pickLevel(); pickConditions(); resetRace(); state = 'countdown';
}
menuEl.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  Sound.start(); Sound.click && Sound.click();
  const go = b.dataset.go;
  if (go === 'race') startQuickRace();
  else if (go) showPage(go);
});
document.getElementById('riderchip').onclick = () => showPage('rider');
document.getElementById('saverider').onclick = () => { readName(); showPage('main'); };
// segmented pickers drive the hidden selects
for (const seg of menuEl.querySelectorAll('.seg[data-for]')) {
  const sel = document.getElementById(seg.dataset.for);
  for (const o of sel.options) { const b = document.createElement('button'); b.textContent = o.text; b.dataset.v = o.value; seg.appendChild(b); }
  const mark = () => seg.querySelectorAll('button').forEach(b => b.classList.toggle('sel', b.dataset.v === sel.value));
  seg.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; sel.value = b.dataset.v;
    if (sel.id === 'clevel') pickLevel(); else localStorage.setItem('voltline.' + sel.id, sel.value); mark(); });
  const saved = localStorage.getItem('voltline.' + sel.id); if (saved && sel.id !== 'clevel' && [...sel.options].some(o => o.value === saved)) sel.value = saved;
  mark();
}
{ const seg = document.getElementById('musicseg'), mark = () => seg.querySelectorAll('button').forEach(b => b.classList.toggle('sel', (b.dataset.v === 'off') === !!Sound.isMuted?.()));
  seg.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if ((b.dataset.v === 'off') !== !!Sound.isMuted?.()) Sound.toggleMute(); mark(); }); mark(); }
function fillSummary() {
  const v = id => document.getElementById(id).selectedOptions[0].text.toUpperCase();
  document.getElementById('summary').textContent = v('clevel') + '  ·  ' + v('ctime') + '  ·  ' + v('cweather') + '  ·  ' + LAPS + ' LAPS';
}
function fillRecords() {
  const rows = ['<tr><th>LEVEL</th><th>BEST LAP</th><th>BEST RACE</th></tr>'];
  for (const k in LEVELS) {
    const lab = LEVELS[k].label, bl = +localStorage.getItem('voltline.bestlap.' + lab) || 0, br = +localStorage.getItem('voltline.bestrace.' + lab) || 0;
    rows.push(`<tr><td>${lab}</td><td>${bl ? fmt(bl) : '—'}</td><td>${br ? fmt(br) : '—'}</td></tr>`);
  }
  document.getElementById('rectable').innerHTML = rows.join('');
}
function fillHelp() {
  document.getElementById('helptext').innerHTML = TOUCH ?
    '<b>GAS</b> and <b>BRAKE</b> on the right, <b>◀ ▶</b> steer on the left.<br><b>Club</b> and <b>kick</b> buttons hit riders beside you. <b>NITRO</b> for a burst of speed.<br>Ride right behind a rider to <b>slipstream</b>. Grab blue cans for nitro.<br>Ride rough and the <b>police</b> will chase you. Get caught and you are busted.<br>' + LAPS + ' laps against 7 riders. Finish on top for the trophy.'
  : '<b>↑ / W</b> throttle &nbsp; <b>↓ / S</b> brake &nbsp; <b>← → / A D</b> steer<br><b>J / K</b> club left / right &nbsp; <b>Q / E</b> kick left / right<br><b>SPACE or SHIFT</b> (with throttle) nitro<br><b>M</b> music on/off &nbsp; <b>N</b> next song &nbsp; <b>P / Esc</b> pause &nbsp; <b>V</b> mirror &nbsp; <b>R</b> instant replay<br>Ride right behind a rider to <b>slipstream</b>. Grab blue cans for nitro.<br>Ride rough and the <b>police</b> will chase you. Get caught and you are busted.<br>' + LAPS + ' laps against 7 riders. Finish on top for the trophy.';
}
showPage(playerName ? 'main' : 'rider');
addEventListener('keydown', e => {
  if (state === 'title' && menuEl.contains(e.target)) {          // menu: buttons and fields handle their own keys
    if (e.code === 'Enter' && e.target === nameInput) { e.preventDefault(); readName(); showPage('main'); }
    else if (e.code === 'Enter' && e.target === mpCodeEl) joinRace();
    else if (e.code === 'Escape' && menuPage !== 'main') showPage('main');
    else if (['ArrowDown', 'ArrowUp'].includes(e.code)) {
      const bs = [...menuEl.querySelectorAll('.page.on .big')], k = bs.indexOf(e.target);
      if (bs.length) { e.preventDefault(); bs[(k + (e.code === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length].focus(); }
    }
    return;
  }
  if (state === 'title' && e.code === 'Escape' && menuPage !== 'main') { showPage('main'); return; }
  if ((e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'BUTTON') && e.code !== 'Enter') return;   // typing doesn't drive the bike
  if (e.code === 'Enter' && e.target === mpCodeEl) { joinRace(); return; }
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Enter') {
    Sound.start();
    if (mp.on) {                       // online: the host starts every race
      if (state === 'title' || state === 'finished' || state === 'wrecked') { if (mp.host) startMp(); else mpSend({ t: 'restart' }); }
    }
    else if (state === 'title') { if (menuPage === 'main') startQuickRace(); }
    else if (state === 'finished' || state === 'wrecked') { if (replay) endReplay(); pickLevel(); resetRace(); pickConditions(); state = 'countdown'; }
  }
  if (e.code === 'Escape' || e.code === 'KeyP') { setPause(!paused); return; }
  if (paused) return;
  if (e.code === 'KeyV') mirrorOn = !mirrorOn;
  if (e.code === 'KeyR') { if (replay) endReplay(); else startReplay(); }
  if (e.code === 'KeyN') say('♪  ' + Sound.nextSong(false), '#ffd9a0');
  if (e.code === 'KeyM') say(Sound.toggleMute() ? 'MUSIC OFF' : 'MUSIC ON', '#ccf');
  if (e.code === 'KeyJ' || e.code === 'KeyZ') attack(-1, false);
  if (e.code === 'KeyK' || e.code === 'KeyX') attack(1, false);
  if (e.code === 'KeyQ') attack(-1, true);
  if (e.code === 'KeyE') attack(1, true);
});
addEventListener('keyup', e => { keys[e.code] = false; });
const key = {
  left: () => keys.ArrowLeft || keys.KeyA, right: () => keys.ArrowRight || keys.KeyD,
  gas: () => keys.ArrowUp || keys.KeyW, brake: () => keys.ArrowDown || keys.KeyS,
  boost: () => keys.ShiftLeft || keys.ShiftRight || keys.Space
};

// ---------------------------------------------------------------- combat
function burstAt(pos, color, n) {
  const v = pos.clone().project(camera);
  if (v.z > 1) return;
  const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
  for (let i = 0; i < n; i++) sparks.push({ x, y, vx: rand(-260, 260), vy: rand(-300, 60), t: rand(0.3, 0.7), color });
}
function attack(dir, kick) {
  if (state !== 'race' || player.cd > 0 || player.down > 0) return;
  player.cd = kick ? 0.5 : 0.42;
  player.act = { dir, kick, t: 0 };
  const reach = kick ? 2.6 : 3.1;
  let best = null, bg = 1e9;
  const targets = [...rivals, ...police];
  if (mp.on && mp.remote.down <= 0) targets.push(mp.remote);
  for (const r of targets) {
    if (r.down > 0) continue;
    const g = gapOf(r.s, player.s), side = (r.x - player.x) * dir;
    if (g > -3 && g < 5 && side > 0.25 && side < reach && Math.abs(g) < bg) { best = r; bg = Math.abs(g); }
  }
  if (!best) return;
  const dmg = kick ? (player.boosting ? 26 : 18) : (player.boosting ? 40 : 28);
  shake = Math.max(shake, 0.25); Sound.hit();
  burstAt(trackPos(best.s, best.x).add(V(0, 1.3, 0)), '#ffe9a8', 16);
  if (best === mp.remote) {                       // hitting your friend: their own game applies the damage
    mpSend({ t: 'hit', dmg, dir, push: kick ? 6 : 3.5, kick, by: playerName });
    best.flash = 0.2; say((kick ? 'KICKED  ' : 'HIT  ') + best.name.toUpperCase(), '#ffd84f'); return;
  }
  const isCop = police.includes(best);
  heat = Math.min(100, heat + (isCop ? 35 : 12));
  if (mp.on && !mp.host) {                         // the host runs the AI riders, so tell it
    mpSend({ t: 'hitAI', cop: isCop, i: (isCop ? police : rivals).indexOf(best), dmg, dir, kick });
    best.flash = 0.2;
    if (best.hp - dmg <= 0) { kos++; if (!isCop) player.nitro = Math.min(100, player.nitro + 35); say(isCop ? 'COP DOWN!' : 'KNOCKOUT  ' + best.name.toUpperCase(), '#7cf'); Sound.ko(); }
    else if (kick) say('KICKED  ' + best.name.toUpperCase(), '#ffd84f');
    return;
  }
  const out = hitAI(best, dmg, dir, kick);
  if (out === 'copdown') { kos++; say('COP DOWN!', '#4aa8ff'); Sound.ko(); shake = 0.45; }
  else if (out === 'cop') say(kick ? 'YOU KICKED A COP!' : 'YOU HIT A COP!', '#4aa8ff');
  else if (out === 'ko') { kos++; player.nitro = Math.min(100, player.nitro + 35); say('KNOCKOUT  ' + best.name.toUpperCase(), '#7cf'); Sound.ko(); shake = 0.45; }
  else if (kick) say('KICKED  ' + best.name.toUpperCase(), '#ffd84f');
}
function hitAI(best, dmg, dir, kick) {
  best.hp -= dmg; best.x += dir * (kick ? 3.4 : 1.4); best.targetX = best.x; best.speed *= kick ? 0.8 : 0.85; best.flash = 0.2;
  const isCop = police.includes(best);
  if (isCop && best.hp <= 0) { best.down = 6; best.chasing = false; return 'copdown'; }
  if (isCop) return 'cop';
  if (best.hp <= 0) { best.down = 3.2; return 'ko'; }
  return 'hit';
}
// A real crash: the bike slides on its side, the rider tumbles down the road, then gets back on.
function crash(msg, dir) {
  const pl = player;
  if (pl.down > 0 || state !== 'race') return;
  pl.down = 3; pl.crashDir = dir || 1; pl.crashSpeed = pl.speed; pl.invul = 99; pl.wheelie = 0; pl.boosting = false;
  shake = 0.9; slowmo = 0.9; crashCam = 3; say(msg, '#ff5a3c'); Sound.crash();
}
function remount() {
  const pl = player;
  pl.down = 0; pl.speed = 0; pl.vx = 0; pl.lean = 0; pl.x = clamp(pl.x, -ROAD + 1.2, ROAD - 1.2); pl.invul = 1.6;
  if (pl.hp <= 0) { pl.hp = 50; say('BIKE PATCHED UP', '#7f7'); } else say('BACK ON THE BIKE', '#cfe');
}
function hurt(amount, dir, push) {
  if (player.invul > 0) return;
  Sound.hurt();
  amount = Math.max(1, Math.round(amount * LV.dmg));
  player.hp -= amount; player.vx += dir * (push || 3.5); shake = Math.max(shake, 0.35); player.invul = 0.35;
  burstAt(trackPos(player.s, player.x).add(V(0, 1.2, 0)), '#ff7a7a', 14);
  if (player.hp <= 0) { player.hp = 0; crash('WIPED OUT', dir); }
}

// ---------------------------------------------------------------- two players online, peer to peer (free)
// One player hosts and gets a 5-letter code; the other joins with it. The free PeerJS server only introduces the
// two devices; after that, the game data goes straight between them. The host runs the AI riders, police and traffic.
const mp = { on: false, host: false, peer: null, conn: null, code: '', rig: null, sendT: 0, aiT: 0,
  remote: { s: 0, x: 0, lean: 0, speed: 0, down: 0, crashDir: 1, crashSpeed: 0, wheelie: 0, boosting: false, act: null, hp: 100, name: 'FRIEND', color: '#e63946', flash: 0, fin: false } };
const mpStatusEl = document.getElementById('mpstatus'), mpCodeEl = document.getElementById('mpcode');
function mpStatus(t) { mpStatusEl.textContent = t; }
function mpSend(m) { if (mp.on && mp.conn && mp.conn.open) mp.conn.send(m); }
function mpClose() { if (mp.peer) mp.peer.destroy(); mp.peer = null; mp.conn = null; mp.on = false; if (mp.rig) mp.rig.root.visible = false; }
function newCode() { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let c = ''; for (let k = 0; k < 5; k++) c += A[Math.floor(Math.random() * A.length)]; return c; }
function hostRace() {
  if (typeof Peer === 'undefined') return mpStatus('Online play needs an internet connection.');
  readName(); mpClose(); mp.host = true; mp.code = newCode();
  mp.peer = new Peer('voltline-race-' + mp.code);
  mpStatus('Setting up…');
  mp.peer.on('open', () => mpStatus('RACE CODE:  ' + mp.code + '   ·  waiting for your friend to join…'));
  mp.peer.on('connection', c => { if (mp.conn) { c.close(); return; } wire(c); });
  mp.peer.on('error', e => mpStatus(e.type === 'unavailable-id' ? 'Code clash, press HOST again' : 'Online problem: ' + e.type));
}
function joinRace() {
  const code = mpCodeEl.value.trim().toUpperCase();
  if (code.length < 5) return mpStatus('Type the 5-letter race code first');
  if (typeof Peer === 'undefined') return mpStatus('Online play needs an internet connection.');
  readName(); mpClose(); mp.host = false; mp.code = code;
  mp.peer = new Peer(); mpStatus('Connecting…');
  mp.peer.on('open', () => wire(mp.peer.connect('voltline-race-' + code, { reliable: true })));
  mp.peer.on('error', e => mpStatus(e.type === 'peer-unavailable' ? 'No race with that code. Check it and try again.' : 'Online problem: ' + e.type));
}
function wire(c) {
  mp.conn = c;
  c.on('open', () => {
    mp.on = true; c.send({ t: 'hello', name: playerName });
    mpStatus(mp.host ? 'Friend joined! Starting…' : 'Connected! Waiting for the host to start…');
    if (mp.host) setTimeout(startMp, 800);
  });
  c.on('data', onNet);
  c.on('close', mpLost); c.on('error', mpLost);
}
function mpLost() {
  if (!mp.on) return;
  mp.on = false; mp.conn = null; if (mp.rig) mp.rig.root.visible = false;
  say('YOUR FRIEND LEFT THE RACE', '#fb4'); mpStatus('Disconnected.');
}
function beginRace(x) {
  if (replay) endReplay();
  resetRace(); player.x = x; state = 'countdown';
  if (!mp.rig) mp.rig = buildRiderBike('#e63946', '#f1f1f1', '#1d1d1d', '#e63946');
  Object.assign(mp.remote, { s: 0, x: -x, speed: 0, down: 0, hp: 100, act: null, fin: false });
  mp.rig.root.visible = true;
}
function startMp() {                               // host only
  if (!mp.on || !mp.host) return;
  const lv = pickLevel(); pickConditions();
  mpSend({ t: 'start', cond: { tod: COND.tod, rain: COND.rain }, lv });
  beginRace(-2.3);
}
function onNet(m) {
  const rm = mp.remote;
  if (m.t === 'hello') rm.name = (m.name || 'FRIEND').toUpperCase().slice(0, 12);
  else if (m.t === 'start' && !mp.host) { LV = LEVELS[m.lv] || LV; COND.tod = m.cond.tod; COND.rain = m.cond.rain; applyConditions(); beginRace(2.3); }
  else if (m.t === 'restart' && mp.host) startMp();
  else if (m.t === 'p') Object.assign(rm, m.d);
  else if (m.t === 'hit') { if (player.down <= 0 && state === 'race') { hurt(m.dmg, m.dir, m.push); say((m.kick ? 'KICKED BY ' : 'HIT BY ') + rm.name, '#ff9a8a'); } }
  else if (m.t === 'hitAI' && mp.host) { const o = (m.cop ? police : rivals)[m.i]; if (o && o.down <= 0) hitAI(o, m.dmg, m.dir, m.kick); }
  else if (m.t === 'ai' && !mp.host) {
    m.r.forEach((v, k) => { const o = rivals[k]; [o.s, o.x, o.targetX, o.down, o.act, o.actKick, o.actDir, o.speed, o.hp, o.flash, o.boostT] = v; });
    m.c.forEach((v, k) => { const o = police[k]; [o.s, o.x, o.targetX, o.down, o.chasing, o.speed, o.act, o.actDir] = v; });
    m.tr.forEach((v, k) => { const o = traffic[k]; [o.s, o.x, o.speed] = v; });
  }
}
function netTick(dt) {
  if (!mp.on) return;
  const pl = player, rm = mp.remote;
  rm.s += rm.speed * dt; rm.flash = Math.max(0, rm.flash - dt);   // move the friend smoothly between messages
  mp.sendT += dt;
  if (mp.sendT >= 1 / 15) {
    mp.sendT = 0;
    mpSend({ t: 'p', d: { s: pl.s, x: pl.x, lean: pl.lean, speed: pl.speed, down: pl.down, crashDir: pl.crashDir, crashSpeed: pl.crashSpeed,
      wheelie: pl.wheelie, boosting: pl.boosting, act: pl.act, hp: pl.hp, fin: state === 'finished' } });
  }
  if (mp.host) {
    mp.aiT += dt;
    if (mp.aiT >= 1 / 10) {
      mp.aiT = 0;
      mpSend({ t: 'ai', r: rivals.map(o => [o.s, o.x, o.targetX, o.down, o.act, o.actKick, o.actDir, o.speed, o.hp, o.flash, o.boostT || 0]),
        c: police.map(o => [o.s, o.x, o.targetX, o.down, o.chasing, o.speed, o.act, o.actDir]),
        tr: traffic.map(o => [o.s, o.x, o.speed]) });
    }
  }
}
const aiHere = () => !(mp.on && !mp.host);      // false on the joining device: it shows the host's AI instead

// ---------------------------------------------------------------- police
function endPursuit() { pursuit = false; police.forEach(c => { c.chasing = false; c.grab = 0; }); Sound.siren(false); }
function bust(c) {
  player.bust = 3; raceTime += 5; heat = 0; endPursuit();
  say('BUSTED!  +5 SEC PENALTY', '#4aa8ff'); Sound.crash(); Sound.sad();
  sadMsg = pick(['PULL OVER, RIDER.', 'LICENCE AND REGISTRATION.', 'NOT SO FAST, HOTSHOT.', 'YOU HAVE THE RIGHT TO REMAIN SLOW.']);
  c.speed = 0; c.down = 0;
}
function updatePolice(c, dt) {
  c.flash = Math.max(0, c.flash - dt); c.act = Math.max(0, c.act - dt);
  if (state !== 'race' && state !== 'finished') return;
  const g = gapOf(c.s, player.s);
  if (c.down > 0) {
    c.down -= dt; c.speed = Math.max(0, c.speed - MAX * 1.5 * dt);
    if (c.down <= 0) { c.hp = 150; c.x = clamp(c.x, -6, 6); }
  } else if (c.chasing && state === 'race') {
    const target = g < -6 ? Math.min(MAX * LV.cop, player.speed + 22) : g > 4 ? Math.max(0, player.speed - 10) : player.speed + 1;
    c.speed += clamp(target - c.speed, -MAX * 1.2 * dt, ACCEL * 1.7 * dt);
    c.targetX = player.x + (c.x > player.x ? 1.6 : -1.6);
    if (Math.abs(g) < 3.2 && Math.abs(c.x - player.x) < 2.6 && player.bust <= 0 && player.down <= 0) {
      c.grab += dt;
      if (c.act <= 0 && Math.random() < dt * 1.5) { c.act = 0.25; c.actDir = c.x > player.x ? -1 : 1; }
    } else c.grab = Math.max(0, c.grab - dt * 0.5);
    if (c.grab > 1.6) bust(c);
  } else {
    c.speed += clamp(MAX * 0.5 - c.speed, -MAX * dt, ACCEL * dt);
    c.laneT -= dt; if (c.laneT <= 0) { c.laneT = rand(4, 8); c.targetX = pick(LANES); }
  }
  for (const t of traffic) { const tg = gapOf(t.s, c.s); if (tg > 0 && tg < 40 && Math.abs(t.x - c.x) < 2.2) c.targetX = t.x > 0 ? t.x - 4.4 : t.x + 4.4; }
  c.targetX = clamp(c.targetX, -6.3, 6.3);
  c.x += clamp(c.targetX - c.x, -dt * 7, dt * 7);
  c.s = wrapS(c.s + c.speed * dt);
}

// ---------------------------------------------------------------- update
function updateRival(r, dt) {
  r.flash = Math.max(0, r.flash - dt); r.act = Math.max(0, r.act - dt);
  if (state === 'title' || state === 'countdown') return;
  if (r.down > 0) {
    r.down -= dt; r.speed = Math.max(0, r.speed - MAX * 1.5 * dt);
    if (r.down <= 0) { r.hp = 100; r.x = clamp(r.x, -6, 6); }
  } else {
    let target = r.base; const gap = gapOfTotal(r.s, player.s);
    // keep the race close: riders far behind you push harder, riders far ahead ease off a little
    target *= 1 + clamp(-gap / 500, -0.12, 0.3);
    if (player.s > (LAPS - 1) * L) target *= 1.04;                  // everyone pushes on the last lap
    // nitro bursts when chasing you down or defending a lead
    r.boostT = Math.max(0, (r.boostT || 0) - dt);
    if (state === 'race' && r.boostT <= 0 && Math.abs(gap) < 70 && Math.random() < dt * 0.06 * LV.attack + dt * 0.02) r.boostT = rand(1.5, 2.8);
    // every rider has the same bike: the same top speed as you, and the same nitro top speed
    target = Math.min(target, MAX);
    if (r.boostT > 0) target = MAX * 1.4;
    if (Math.abs(r.x) > ROAD + 0.9) target = OFF_LIMIT;
    r.speed += (r.speed < target ? ACCEL * 0.8 : DECEL) * dt; r.speed = clamp(r.speed, 0, r.boostT > 0 ? MAX * 1.4 : MAX);
    r.laneT -= dt;
    if (r.laneT <= 0) { r.laneT = rand(2, 5); r.targetX = pick(LANES) + rand(-0.8, 0.8); }
    for (const c of traffic) { const g = gapOf(c.s, r.s); if (g > 0 && g < 45 && Math.abs(c.x - r.x) < 2.2) r.targetX = c.x > 0 ? c.x - 4.4 : c.x + 4.4; }
    if (state === 'race' && Math.abs(gap) < 25 && r.aggr > 1) r.targetX = player.x + (r.x > player.x ? 1.7 : -1.7);
    r.targetX = clamp(r.targetX, -6.3, 6.3);
    r.x += clamp(r.targetX - r.x, -dt * 6, dt * 6);
    for (const c of traffic) if (Math.abs(gapOf(c.s, r.s)) < 2.6 && Math.abs(c.x - r.x) < 1.3 && r.speed > c.speed) { r.down = 2.5; r.hp = 0; }
    if (state === 'race') {
      const side = r.x - player.x, g = gapOf(r.s, player.s);
      if (Math.abs(g) < 4 && Math.abs(side) < 2.7 && Math.abs(side) > 0.35) {
        r.cd -= dt;
        if (r.cd <= 0) {
          r.cd = rand(1.0, 2.6) / (r.aggr * LV.attack); r.act = 0.25; r.actDir = side > 0 ? -1 : 1; r.actKick = Math.random() < 0.4;
          if (r.actKick) hurt(Math.round(rand(5, 9)), r.actDir, 6); else hurt(Math.round(rand(7, 12)), r.actDir);
        }
      }
    }
  }
  r.s += r.speed * dt;
}
const gapOfTotal = (a, b) => a - b;

function update(dt) {
  for (const p of sparks) { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 700 * dt; }
  sparks = sparks.filter(p => p.t > 0);
  for (const m of messages) m.t -= dt;
  messages = messages.filter(m => m.t > 0);
  shake = Math.max(0, shake - dt * 1.2);
  if (state === 'replay') {
    replay.k += dt * 30;
    if (replay.k >= replay.frames.length - 1) { endReplay(); return; }
    restore(replay.frames[Math.floor(replay.k)]);
    stepPuffs(spray, dt); stepPuffs(smoke, dt);
    return;
  }
  stepPuffs(spray, dt); stepPuffs(smoke, dt);
  if (state === 'countdown') {
    const before = Math.ceil(countdown - 0.5); countdown -= dt; const after = Math.ceil(countdown - 0.5);
    if (after !== before && after > 0) Sound.beep(false);
    if (countdown <= 0) { state = 'race'; say('GO!', '#7f7'); Sound.beep(true); }
  }
  netTick(dt);
  if (!aiHere()) {
    if (state === 'race' || state === 'finished') {
      for (const c of traffic) c.s = wrapS(c.s + c.speed * dt);
      for (const o of [...rivals, ...police]) { o.s += o.speed * dt; o.act = Math.max(0, o.act - dt); o.flash = Math.max(0, (o.flash || 0) - dt); }
    }
  } else if (state === 'race' || state === 'finished') for (const c of traffic) {
    c.s = wrapS(c.s + c.speed * dt);
    const g = gapOf(c.s, player.s);
    c.laneT -= dt;
    if (c.laneT <= 0) { c.laneT = rand(5, 14); const nx = pick(LANES); if (Math.abs(gapOf(c.s, player.s)) > 12) c.tx = nx; }
    // a fast bike closing in from behind in the same lane: honk, and sometimes move over
    if (g > 0 && g < 22 && Math.abs(c.x - player.x) < 1.6 && player.speed > c.speed + 8 && player.down <= 0) {
      Sound.horn(clamp(1 - g / 22, 0.3, 1));
      if (c.tx === c.x && Math.random() < dt * 0.8) c.tx = c.x > 0 ? c.x - 4.6 : c.x + 4.6;
    }
    c.tx = clamp(c.tx, -4.6, 4.6);
    c.x += clamp(c.tx - c.x, -dt * 2.2, dt * 2.2);
  }
  if (aiHere()) { for (const r of rivals) updateRival(r, dt); for (const c of police) updatePolice(c, dt); }
  for (const c of cans) if (c.gone > 0) c.gone -= dt;
  if (state === 'title' || state === 'countdown') return;

  const racing = state === 'race', pl = player, i = sIdx(pl.s), sp = pl.speed / MAX;
  raceTime += racing ? dt : 0;
  pl.invul = Math.max(0, pl.invul - dt); pl.cd = Math.max(0, pl.cd - dt);
  if (pl.act) { pl.act.t += dt / 0.22; if (pl.act.t >= 1) pl.act = null; }

  pl.bust = Math.max(0, pl.bust - dt);
  if (pl.down > 0) { pl.down -= dt; if (pl.down <= 0) remount(); }
  const ctl = racing && pl.bust <= 0 && pl.down <= 0;
  const offroad = Math.abs(pl.x) > ROAD + 0.9, wet = COND.rain;
  const grip = (offroad ? 0.55 : 1) * (wet ? 0.72 : 1) * LV.grip;
  const steer = ctl ? (key.right() ? 1 : 0) - (key.left() ? 1 : 0) : 0;
  pl.vx += (steer * 7.5 * Math.min(1, sp * 1.4 + 0.15) - pl.vx) * Math.min(1, 6 * dt * grip);
  if (pl.down > 0) pl.vx = pl.crashDir * Math.max(0, pl.speed) * 0.12;
  pl.x += pl.vx * dt;
  pl.x += PUSH[i] * pl.speed * pl.speed * CENT * dt;
  pl.lean += ((steer * 0.42 * Math.min(1, sp * 1.5) + PUSH[i] * -pl.speed * pl.speed * 0.012) - pl.lean) * Math.min(1, 7 * dt);

  pl.boosting = ctl && key.boost() && pl.nitro > 0 && key.gas();
  // slipstream: tuck in right behind another rider to go faster
  let draft = false;
  for (const o of rivals) { const g = gapOf(o.s, pl.s); if (o.down <= 0 && g > 2 && g < 14 && Math.abs(o.x - pl.x) < 1.4) draft = true; }
  pl.draftT = draft ? Math.min(1, (pl.draftT || 0) + dt) : Math.max(0, (pl.draftT || 0) - dt * 2);
  const top = (pl.boosting ? MAX * 1.4 : MAX) * (0.8 + 0.2 * pl.hp / 100) * (1 + 0.07 * pl.draftT);   // a damaged bike is slower
  if (pl.down > 0) pl.speed = Math.max(0, pl.speed - MAX * 0.75 * dt);
  else if (pl.bust > 0) pl.speed = Math.max(0, pl.speed - MAX * 2 * dt);
  else if (ctl && key.gas()) pl.speed += ACCEL * dt * (pl.boosting ? 1.8 : 1) * (1 + 0.3 * pl.draftT) * (pl.wheelie > 0.25 ? 1.06 : 1);
  else if (ctl && key.brake()) pl.speed += BRAKE * dt * (wet ? 0.65 : 1);
  else pl.speed += DECEL * dt;
  // wheelies when you launch hard from low speed, a stoppie when you brake hard at speed
  let wt = 0;
  if (ctl && key.brake() && pl.speed > 3) wt = -0.04; else if (ctl && key.gas() && sp < 0.7) wt = 0.022;   // nose dips under braking, squats on the gas
  pl.wheelie += (wt - pl.wheelie) * Math.min(1, (wt > pl.wheelie ? 4.5 : 4) * dt);
  if (pl.wheelie > 0.3) { pl.wheelieT += dt; if (pl.wheelieT > 1 && !pl.wheelieDone) { pl.wheelieDone = true; pl.nitro = Math.min(100, pl.nitro + 6); say('WHEELIE!  +NITRO', '#ffd84f'); } }
  else { pl.wheelieT = 0; if (pl.wheelie < 0.05) pl.wheelieDone = false; }
  // tyres, wind and rain you can hear
  const screech = pl.down > 0 ? 0.12 * sp : ctl && key.brake() && sp > 0.3 ? (wet ? 0.04 : 0.12) * sp : Math.abs(pl.lean) > 0.36 && sp > 0.7 ? 0.04 : 0;
  Sound.env(0.03 + 0.11 * sp * sp, screech, wet ? 0.09 : 0);
  if (pl.boosting) { pl.nitro = Math.max(0, pl.nitro - 28 * dt); heat = Math.min(100, heat + 4 * dt); }
  if (pl.speed > top) pl.speed = Math.max(top, pl.speed - MAX * dt);

  if (Math.abs(pl.x) > ROAD + 0.9 && pl.down <= 0) {
    if (pl.speed > OFF_LIMIT) pl.speed += OFF_DECEL * dt;
    const b = Math.floor(wrapS(pl.s) / 10);
    for (const bb of [b - 1, b, b + 1]) for (const c of colliders.get(((bb % Math.ceil(L / 10)) + Math.ceil(L / 10)) % Math.ceil(L / 10)) || []) {
      if (Math.abs(gapOf(c.s, pl.s)) < 1.4 && Math.abs(c.x - pl.x) < c.r + 0.45) {
        const fast = pl.speed > MAX * LV.wall, side = -Math.sign(pl.x);
        pl.x = Math.sign(pl.x) * (ROAD - 0.5); pl.vx = 0;
        hurt(15, side); if (fast) crash(c.msg, side); else { pl.speed = MAX * 0.1; say(c.msg, '#f84'); Sound.crash(); }
      }
    }
  }
  for (const c of cans) if (c.gone <= 0 && Math.abs(gapOf(c.s, pl.s)) < 1.8 && Math.abs(c.x - pl.x) < 1.3) {
    c.gone = 10; pl.nitro = Math.min(100, pl.nitro + 12); Sound.pickup();
  }
  for (const c of traffic) {
    const g = gapOf(c.s, pl.s);
    if (pl.down <= 0 && Math.abs(g) < 2.7 && Math.abs(c.x - pl.x) < 1.35 && pl.speed > c.speed) {
      const hard = pl.speed - c.speed > LV.car, dir = pl.x >= c.x ? 1 : -1;
      pl.x = c.x + dir * 1.5; hurt(20, dir); heat = Math.min(100, heat + 20);
      if (hard) crash('HIT A CAR!', dir); else { pl.speed = c.speed * 0.5; say('TRAFFIC!', '#fb4'); shake = 0.6; Sound.crash(); }
    }
  }
  if (pl.down <= 0) for (const r of [...rivals, ...police]) if (r.down <= 0 && Math.abs(gapOf(r.s, pl.s)) < 1.9 && Math.abs(r.x - pl.x) < 0.85) {
    const dir = pl.x >= r.x ? 1 : -1; pl.vx += dir * 2; r.x -= dir * 0.2;
  }
  pl.speed = clamp(pl.speed, 0, MAX * 1.4);
  const limit = ZONE[i] === 'mountain' ? 11 : 15;
  pl.x = clamp(pl.x, -limit, limit);
  pl.s += pl.speed * dt;
  gear = Sound.engine(sp, pl.boosting, (state === 'race' || state === 'finished') && pl.down <= 0);
  // effects: rain spray behind the wheels, smoke from a damaged bike
  const back = trackPos(pl.s - 1.1, pl.x);
  if (wet && pl.speed > 10 && pl.down <= 0 && Math.random() < sp * 1.6) for (let k = 0; k < 3; k++) emit(spray, back.clone().add(V(rand(-0.25, 0.25), 0.25, 0)), rand(-1, 1), rand(1, 3), rand(-1, 1), rand(0.3, 0.6));
  if (pl.hp < 40 && Math.random() < (1 - pl.hp / 40) * 0.9) emit(smoke, back.clone().add(V(0, 0.8, 0)), rand(-0.4, 0.4), rand(0.8, 1.6), rand(-0.4, 0.4), rand(0.8, 1.6));
  if (racing && Math.round(raceTime * 60) % 2 === 0) { REC.push(snapshot()); if (REC.length > 180) REC.shift(); }

  // heat and police pursuit
  heat = Math.max(0, heat - (pursuit ? 1.5 : 4) * dt);
  if (racing && !pursuit && heat >= LV.heat && pl.bust <= 0) {
    const near = police.filter(c => c.down <= 0 && Math.abs(gapOf(c.s, pl.s)) < 400);
    if (near.length) { pursuit = true; near.forEach(c => { c.chasing = true; }); say('POLICE PURSUIT!', '#4aa8ff'); Sound.siren(true); }
  }
  if (pursuit) {
    const chasers = police.filter(c => c.chasing && c.down <= 0);
    if (!chasers.length || chasers.every(c => gapOf(c.s, pl.s) < -450)) { endPursuit(); heat = Math.min(heat, 15); say('YOU ESCAPED THE POLICE', '#7f7'); }
    else if (heat <= 0 || !racing) endPursuit();
    else Sound.sirenLevel(0.07 * clamp(1 - Math.min(...chasers.map(c => Math.abs(gapOf(c.s, pl.s)))) / 350, 0.1, 1));
  }
  rank = 1 + rivals.filter(r => r.s > pl.s).length + (mp.on && mp.remote.s > pl.s ? 1 : 0);
  // lap timing and saved records (kept per difficulty level on this device)
  if (racing && Math.floor(pl.s / L) > Math.floor((pl.s - pl.speed * dt) / L) && pl.s > 10) {
    const lt = raceTime - lapStart; lapStart = raceTime; lastLap = lt;
    const key = 'voltline.bestlap.' + LV.label, best = +localStorage.getItem(key) || 0;
    if (!bestLapRun || lt < bestLapRun) bestLapRun = lt;
    if (!best || lt < best) { localStorage.setItem(key, lt.toFixed(3)); say('LAP ' + fmt(lt) + '  ·  NEW BEST LAP!', '#7f7'); }
    else say('LAP ' + fmt(lt) + '   (best ' + fmt(best) + ')', '#dfe8f5');
  }
  if (racing && pl.s >= LAPS * L) {
    const key = 'voltline.bestrace.' + LV.label, best = +localStorage.getItem(key) || 0;
    if (!best || raceTime < best) { localStorage.setItem(key, raceTime.toFixed(3)); recordMsg = 'NEW RECORD TIME!'; }
    else recordMsg = 'RECORD  ' + fmt(best);
  }
  if (racing && pl.s >= LAPS * L) { state = 'finished'; finishPlace = rank; say(finishPlace === 1 ? 'YOU WIN!' : 'FINISHED P' + finishPlace, '#ff7');
    if (finishPlace > 3) { sadT = 0; Sound.trombone(); sadMsg = pick(['WELL… THAT HAPPENED.', 'THE BIKE WAS FASTER IN YOUR HEAD.', 'EVEN THE PEDESTRIANS BEAT YOU.', 'NICE SIGHTSEEING TOUR, ' + playerName + '.', 'THE TROPHY SAYS: MAYBE NEXT TIME.']); }
    if (finishPlace <= 3) { winT = 0; nextFirework = 0.3; Sound.fanfare(); spawnConfetti(finishPlace === 1 ? 260 : 120); } }
  if (winT >= 0) {
    winT += dt;
    if (finishPlace === 1 && winT < 14 && (nextFirework -= dt) <= 0) { nextFirework = rand(0.35, 0.9); launchFirework(); Sound.firework(); }
    if (finishPlace === 1 && winT > 1.2 && winT < 1.3 + dt) spawnConfetti(160);
  }
  updateFireworks(dt);
  updatePeople(dt);
  if (sadT >= 0) sadT += dt;
}

// ---------------------------------------------------------------- weather and time of day
const stars = (() => {
  const n = 1500, pos = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { const v = V().setFromSphericalCoords(3000, Math.acos(Math.random() * 0.95), Math.random() * Math.PI * 2); pos.set([v.x, v.y, v.z], k * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
  p.visible = false; p.frustumCulled = false; scene.add(p); return p;
})();
const rain = (() => {
  const n = 3000, pos = new Float32Array(n * 6);
  for (let k = 0; k < n; k++) { const x = rand(-40, 40), y = rand(0, 30), z = rand(-40, 40); pos.set([x, y, z, x + 0.05, y - 0.7, z], k * 6); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xb8c4d0, transparent: true, opacity: 0.4 }));
  m.visible = false; m.frustumCulled = false; scene.add(m); return m;
})();
function pickConditions() {
  const t = document.getElementById('ctime').value, w = document.getElementById('cweather').value;
  COND.tod = t === 'random' ? pick(['day', 'day', 'sunset', 'night']) : t;
  // Beginner never gets surprise rain; it only rains there if you pick Rain yourself
  COND.rain = w === 'random' ? LV !== LEVELS.beginner && Math.random() < 0.3 : w === 'rain';
  applyConditions();
}
function applyConditions() {
  const tod = COND.tod, wet = COND.rain;
  const LOOK = {
    day:    { phi: 52, sun: 3.1, sunC: 0xfff0dc, hemi: 0.6, fog: 0xbfd0e0, exp: 0.6, ray: 1.4 },
    sunset: { phi: 85, sun: 2.2, sunC: 0xffa860, hemi: 0.4, fog: 0xd8a27c, exp: 0.62, ray: 2.6 },
    night:  { phi: 97, sun: 0.35, sunC: 0x9fb4ff, hemi: 0.12, fog: 0x0b1020, exp: 0.9, ray: 0.6 }
  }[tod];
  SUN_DIR.setFromSphericalCoords(1, THREE.MathUtils.degToRad(LOOK.phi), THREE.MathUtils.degToRad(150));
  for (const sk of [sky, envSky]) { const u = sk.material.uniforms; u.sunPosition.value.copy(SUN_DIR); u.rayleigh.value = LOOK.ray; u.turbidity.value = wet ? 14 : 5; }
  if (tod === 'night') { const u = envSky.material.uniforms; u.sunPosition.value.set(0, 0.05, -1); }   // keep a little ambient light
  const old = scene.environment; scene.environment = pmrem.fromScene(envScene).texture; if (old && old !== HDR_ENV) old.dispose();
  scene.environmentIntensity = tod === 'night' ? 0.12 : wet ? 0.6 : 1;
  sun.color.set(LOOK.sunC); sun.intensity = LOOK.sun * (wet ? 0.4 : 1);
  if (tod === 'night') sun.position.copy(V(0.3, 1, -0.5));
  hemi.intensity = LOOK.hemi * (wet ? 0.8 : 1);
  scene.fog.color.set(wet ? (tod === 'night' ? 0x0d1218 : 0x8d97a1) : LOOK.fog);
  scene.fog.far = wet ? 700 : 1900; scene.fog.near = wet ? 60 : 150;
  renderer.toneMappingExposure = LOOK.exp;
  sky.visible = !(wet && tod !== 'night');
  scene.background = wet && tod !== 'night' ? new THREE.Color(0x8d97a1) : null;
  stars.visible = tod === 'night' && !wet;
  MAT.building.emissiveIntensity = tod === 'night' ? 1.4 : tod === 'sunset' ? 0.25 : 0;
  MAT.lampHead.emissiveIntensity = tod === 'night' ? 4 : tod === 'sunset' ? 1 : 0;
  headlight.intensity = tod === 'night' ? 2500 : tod === 'sunset' || wet ? 600 : 0;
  world.roadMat.roughness = wet ? 0.28 : 0.92; world.roadMat.metalness = wet ? 0.2 : 0; world.roadMat.color.set(wet ? '#a9adb2' : '#ffffff');
  rain.visible = wet;
  if (tod === 'day' && HDR) {             // daytime: the photographed sky lights the world and fills the background
    const pm = scene.environment; scene.environment = HDR_ENV; if (pm && pm !== HDR_ENV) pm.dispose();
    scene.environmentIntensity = wet ? 0.5 : 0.9;
    if (!wet) { scene.background = HDR; scene.backgroundIntensity = 0.85; sky.visible = false; }
  } else scene.backgroundIntensity = 1;
}
// small particle pools for spray and smoke
const puffTex = canvasTex(64, 64, (g, w) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
function makePuffs(n, color, size, opacity) {
  const pos = new Float32Array(n * 3).fill(-9999), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size, map: puffTex, transparent: true, opacity, depthWrite: false }));
  pts.frustumCulled = false; scene.add(pts);
  return { pts, pos, vel: new Float32Array(n * 3), life: new Float32Array(n), k: 0, n };
}
const spray = makePuffs(300, 0xd6dde4, 0.3, 0.3), smoke = makePuffs(200, 0x4a4a4a, 1.3, 0.5);
function emit(p, at, vx, vy, vz, life) { const k = p.k; p.k = (p.k + 1) % p.n; p.pos.set([at.x, at.y, at.z], k * 3); p.vel.set([vx, vy, vz], k * 3); p.life[k] = life; }
function stepPuffs(p, dt) {
  for (let k = 0; k < p.n; k++) if (p.life[k] > 0) {
    p.life[k] -= dt; for (let a = 0; a < 3; a++) p.pos[k * 3 + a] += p.vel[k * 3 + a] * dt;
    if (p.life[k] <= 0) p.pos[k * 3 + 1] = -9999;
  }
  p.pts.geometry.attributes.position.needsUpdate = true;
}

// ---------------------------------------------------------------- instant replay
function snapshot() {
  const pl = player;
  return { p: [pl.s, pl.x, pl.lean, pl.speed, pl.down, pl.crashDir, pl.crashSpeed, pl.boosting, pl.wheelie, pl.hp],
    a: pl.act ? { ...pl.act } : null,
    r: rivals.map(o => [o.s, o.x, o.targetX, o.down, o.act, o.actKick, o.actDir, o.speed, o.hp]),
    c: police.map(o => [o.s, o.x, o.targetX, o.down, o.chasing, o.speed, o.act, o.actDir]),
    t: traffic.map(o => [o.s, o.x]) };
}
function restore(sn) {
  const pl = player;
  [pl.s, pl.x, pl.lean, pl.speed, pl.down, pl.crashDir, pl.crashSpeed, pl.boosting, pl.wheelie, pl.hp] = sn.p; pl.act = sn.a ? { ...sn.a } : null;
  sn.r.forEach((v, k) => { const o = rivals[k]; [o.s, o.x, o.targetX, o.down, o.act, o.actKick, o.actDir, o.speed, o.hp] = v; });
  sn.c.forEach((v, k) => { const o = police[k]; [o.s, o.x, o.targetX, o.down, o.chasing, o.speed, o.act, o.actDir] = v; });
  sn.t.forEach((v, k) => { [traffic[k].s, traffic[k].x] = v; });
}
function startReplay() {
  if ((state !== 'race' && state !== 'finished') || REC.length < 30) return;
  replay = { live: snapshot(), frames: REC.slice(), k: 0, prev: state, cam: null };
  state = 'replay'; Sound.siren(false);
}
function endReplay() {
  if (!replay) return;
  restore(replay.live); state = replay.prev; replay = null;
  if (pursuit) Sound.siren(true);
}

// ---------------------------------------------------------------- placing everything in 3D
const _b = new THREE.Matrix4(), _f = V(), _l = V(), _u = V();
function orient(obj, s, x, yOff = 0) {
  const i = sIdx(s);
  trackPos(s, x, obj.position);
  const ax = Math.abs(x);
  if (ax > ROAD + 0.9) obj.position.y = lerp(obj.position.y, groundY(i, x), clamp((ax - ROAD - 0.9) / 2, 0, 1));
  obj.position.y += yOff;
  _f.copy(T[i]); _l.copy(R[i]).negate(); _u.crossVectors(_f, _l).normalize();
  _b.makeBasis(_l, _u, _f); obj.quaternion.setFromRotationMatrix(_b);
}
let time = 0;
function syncScene() {
  const pl = player;
  orient(playerRig.root, pl.s, pl.x);
  const sp = pl.speed / MAX;
  const rd = playerRig.rider;
  if (pl.down > 0) {
    const t = 3 - pl.down;                          // seconds since the crash
    playerRig.lean.rotation.z = lerp(playerRig.lean.rotation.z, -pl.crashDir * 1.42, 0.12);
    playerRig.lean.rotation.x = 0; playerRig.lean.position.set(0, 0, 0);
    if (rd.g.parent !== playerRig.root) playerRig.root.add(rd.g);
    const slide = Math.min(14, pl.crashSpeed * 0.3) * (1 - Math.exp(-1.6 * t));
    rd.g.position.set(-pl.crashDir * Math.min(1.5, t * 1.2), Math.max(0, 1.3 * Math.sin(Math.PI * Math.min(t / 0.8, 1))) + 0.12, slide);
    rd.g.rotation.set((Math.PI * 4 + Math.PI / 2) * (1 - Math.exp(-2.2 * t)), 0, pl.crashDir * 0.6 * Math.min(1, t));
  } else {
    if (rd.g.parent !== playerRig.lean) { playerRig.lean.add(rd.g); rd.g.position.set(0, 0, 0); rd.g.rotation.set(0, 0, 0); }
    // on grass or sand: a slow, smooth sway instead of a jitter
    const off = Math.abs(pl.x) > ROAD + 0.9 ? sp : 0;
    const stopped = pl.speed < 1.2 && state !== 'title';
    pl.footLean = lerp(pl.footLean || 0, stopped ? -0.11 : 0, 0.1);   // stopped: lean onto the left foot
    playerRig.lean.rotation.z = pl.lean + pl.footLean + off * (Math.sin(time * 5.3) * 0.03 + Math.sin(time * 2.1) * 0.02);
    const th = -pl.wheelie, zp = pl.wheelie >= 0 ? -0.7 : 0.76;   // pitch around the rear (wheelie) or front (stoppie) tyre
    playerRig.lean.rotation.x = th; playerRig.lean.position.set(0, zp * Math.sin(th) * (pl.wheelie >= 0 ? 1 : 1), zp * (1 - Math.cos(th)));
  }
  let look = 0, near = 6;
  for (const r of rivals) { const g = Math.abs(gapOf(r.s, pl.s)); if (r.down <= 0 && g < near) { near = g; look = clamp((r.x - pl.x) / 2, -1, 1); } }
  poseRider(playerRig.rider, {
    footDown: pl.down <= 0 && pl.speed < 1.2 && state !== 'title',
    cheer: winT >= 0 && pl.down <= 0 ? (pl.speed < 1.2 ? 2 : 1) : 0,
    // lost race: facepalm, then a big shrug, over and over
    slump: sadT >= 0 && pl.speed < 6 && sadT % 4.5 < 2.2, facepalm: sadT >= 0 && pl.speed < 6 && sadT % 4.5 < 2.2,
    shrug: sadT >= 0 && pl.speed < 6 && sadT % 4.5 >= 2.2, surrender: pl.bust > 0 && pl.speed < 4,
    tuck: pl.down > 0 ? 0 : pl.boosting ? 1 : clamp((sp - 0.5) / 0.45, 0, 1), hang: pl.down > 0 ? 0 : clamp(pl.lean / 0.42, -1, 1), look, seed: 1,
    swing: pl.act && !pl.act.kick, kick: pl.act && pl.act.kick, dir: pl.act ? pl.act.dir : 1, t: pl.act ? pl.act.t : 0,
    flash: pl.invul > 0 && Math.floor(pl.invul * 20) % 2 === 0
  }, time);
  playerRig.flame.visible = !!pl.boosting && pl.down <= 0; playerRig.flame.scale.y = rand(0.7, 1.3);

  for (const r of rivals) {
    orient(r.rig.root, r.s, r.x);
    const drift = clamp((r.targetX - r.x) / 3, -1, 1);
    r.rig.lean.rotation.z = r.down > 0 ? lerp(r.rig.lean.rotation.z, 1.45, 0.15) : drift * 0.3;
    const g = gapOf(r.s, pl.s);
    poseRider(r.rig.rider, {
      tuck: clamp((r.speed / MAX - 0.6) / 0.35, 0, 1), hang: drift, seed: r.seed,
      look: Math.abs(g) < 8 ? clamp((pl.x - r.x) / 2, -1, 1) : 0,
      swing: r.act > 0 && !r.actKick, kick: r.act > 0 && r.actKick, dir: r.actDir, t: 1 - r.act / 0.25, flash: r.flash > 0
    }, time);
    r.rig.flame.visible = r.boostT > 0 && r.down <= 0; if (r.rig.flame.visible) r.rig.flame.scale.y = rand(0.7, 1.3);
    r.rig.root.visible = Math.abs(g) < 900;
  }
  for (const c of traffic) { orient(c.obj, c.s, c.x); c.obj.visible = Math.abs(gapOf(c.s, pl.s)) < 900; }
  const blink = Math.floor(time * 6) % 2;
  for (const c of police) {
    orient(c.rig.root, c.s, c.x);
    const drift = clamp((c.targetX - c.x) / 3, -1, 1), g = gapOf(c.s, pl.s);
    c.rig.lean.rotation.z = c.down > 0 ? lerp(c.rig.lean.rotation.z, 1.45, 0.15) : drift * 0.3;
    poseRider(c.rig.rider, { tuck: clamp((c.speed / MAX - 0.6) / 0.35, 0, 1), hang: drift, seed: 3,
      look: c.chasing && Math.abs(g) < 10 ? clamp((pl.x - c.x) / 2, -1, 1) : 0,
      swing: c.act > 0, dir: c.actDir, t: 1 - c.act / 0.25, flash: c.flash > 0 }, time);
    const on = c.chasing && c.down <= 0;
    c.red.emissiveIntensity = on && blink ? 5 : 0.2; c.blue.emissiveIntensity = on && !blink ? 5 : 0.2;
    c.rig.root.visible = Math.abs(g) < 900;
  }
  if (mp.on && mp.rig) {
    const rm = mp.remote, rg = mp.rig;
    orient(rg.root, rm.s, rm.x);
    if (rm.down > 0) { rg.lean.rotation.z = lerp(rg.lean.rotation.z, -rm.crashDir * 1.42, 0.12); rg.lean.rotation.x = 0; rg.lean.position.set(0, 0, 0); }
    else {
      rg.lean.rotation.z = rm.lean;
      const th = -rm.wheelie, zp = rm.wheelie >= 0 ? -0.7 : 0.76;
      rg.lean.rotation.x = th; rg.lean.position.set(0, zp * Math.sin(th), zp * (1 - Math.cos(th)));
    }
    poseRider(rg.rider, { tuck: rm.boosting ? 1 : clamp((rm.speed / MAX - 0.5) / 0.45, 0, 1), hang: rm.down > 0 ? 0 : clamp(rm.lean / 0.42, -1, 1), seed: 5,
      swing: rm.act && !rm.act.kick, kick: rm.act && rm.act.kick, dir: rm.act ? rm.act.dir : 1, t: rm.act ? rm.act.t : 0, flash: rm.flash > 0 }, time);
    rg.flame.visible = !!rm.boosting; rg.flame.scale.y = rand(0.7, 1.3);
    rg.root.visible = Math.abs(gapOf(rm.s, pl.s)) < 900;
  }
  updateCans(time);
  world.seaN.offset.set(time * 0.004, time * 0.002);

  // chase camera
  const i = sIdx(pl.s), base = trackPos(pl.s, pl.x);
  if (state === 'replay') {
    // trackside cameras, like a TV broadcast
    const anchor = Math.floor(pl.s / 70) * 70 + 55;
    if (!replay.cam || replay.cam.anchor !== anchor) replay.cam = { anchor, side: Math.random() < 0.5 ? -1 : 1 };
    const c = trackPos(anchor, replay.cam.side * (ROAD + 7.5));
    camera.position.copy(c).add(V(0, 3.2, 0));
    camera.lookAt(base.x, base.y + 1, base.z);
  } else if (pl.down > 0) {
    // crash cam: swing round to the side and follow the rider down the road
    const t = 3 - pl.down, side = pl.crashDir;
    const want = base.clone().addScaledVector(R[i], side * 6.5).addScaledVector(TF[i], 3 + Math.min(6, t * 3)).add(V(0, 2.4, 0));
    camera.position.lerp(want, 0.08);
    camera.lookAt(base.clone().addScaledVector(TF[i], Math.min(6, t * 3)).add(V(0, 0.6, 0)));
  } else if (pl.bust > 0 && state === 'race') {
    const want = base.clone().addScaledVector(R[i], 6.5).addScaledVector(TF[i], 4.5).add(V(0, 2.1, 0));
    camera.position.lerp(want, 0.08); camera.lookAt(base.x, base.y + 1.2, base.z);
  } else if (state === 'finished' && sadT > 1) {
    // lost: look at the rider from the front so the facepalm and shrug show
    const want = base.clone().addScaledVector(TF[i], 4.6).addScaledVector(R[i], 1.4).add(V(0, 2.5, 0));
    camera.position.lerp(want, 0.08);
    const at = base.clone().addScaledVector(TF[i], 1.2).add(V(0, 2.2, 0)); camera.lookAt(at);   // aim a little above the rider so he sits under the text
  } else if (state === 'finished' && winT > 1.5) {
    const a = (winT - 1.5) * 0.35 + Math.atan2(TF[i].x, TF[i].z) + Math.PI;
    const want = base.clone().add(V(Math.sin(a) * 5.8, 2 + Math.sin(winT * 0.4) * 0.5, Math.cos(a) * 5.8));
    camera.position.lerp(want, 0.05);
    camera.lookAt(base.x, base.y + 1.1, base.z);
  } else if (state === 'title') {
    const a = time * 0.25;
    camera.position.copy(base).add(V(Math.cos(a) * 5.5, 2.2, Math.sin(a) * 5.5));
    camera.lookAt(base.x, base.y + 1, base.z);
  } else {
    const back = 4.3 - sp * 0.5, h = 1.85;
    const want = base.clone().addScaledVector(TF[i], -back).add(V(0, h, 0)).addScaledVector(R[i], -pl.lean * 0.8);
    if (camera.position.distanceTo(want) > 30) camera.position.copy(want); else camera.position.lerp(want, 0.25);
    const look = base.clone().addScaledVector(TF[i], 7).add(V(0, 1.25, 0));
    if (shake > 0) camera.position.add(V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(shake * 0.4));
    camera.lookAt(look);
    camera.rotateZ(-pl.lean * 0.25);
  }
  camera.fov = lerp(camera.fov, 60 + sp * 18 + (pl.boosting ? 10 : 0), 0.08); camera.updateProjectionMatrix();
  sun.position.copy(base).addScaledVector(SUN_DIR, 200); sun.target.position.copy(base);
  sky.position.copy(camera.position); stars.position.copy(camera.position);
  if (COND.tod === 'night') sun.position.copy(base).add(V(60, 200, -80));
  if (rain.visible) {
    rain.position.set(camera.position.x, camera.position.y - 8, camera.position.z);
    rain.position.y -= (time * 28) % 6;   // falling streaks, wrapped
  }
}

// ---------------------------------------------------------------- HUD
let MAP = null;
function mapPts() {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let k = 0; k < N; k += 8) { x0 = Math.min(x0, P[k].x); x1 = Math.max(x1, P[k].x); z0 = Math.min(z0, P[k].z); z1 = Math.max(z1, P[k].z); }
  const sc = 136 / Math.max(x1 - x0, z1 - z0);
  MAP = { x0, z0, sc, w: (x1 - x0) * sc, h: (z1 - z0) * sc, pts: [] };
  for (let k = 0; k < N; k += 8) MAP.pts.push([(P[k].x - x0) * sc, (P[k].z - z0) * sc]);
}
function mapXY(sv, ox, oy) { const q = trackPos(sv, 0); return [ox + (q.x - MAP.x0) * MAP.sc, oy + (q.z - MAP.z0) * MAP.sc]; }
const MIRROR = { w: 250, h: 70, y: 10 };
function bar(x, y, w, h, pct, color, label) {
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color; ctx.fillRect(x, y, w * pct, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w, h);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(label, x, y - 3);
}
const fmt = t => { const m = Math.floor(t / 60), s = (t % 60).toFixed(2); return m + ':' + (s < 10 ? '0' : '') + s; };
function centerText(text, y, size, color) {
  ctx.font = `bold ${size}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(3, size / 8); ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.strokeText(text, W / 2, y);
  ctx.fillStyle = color; ctx.fillText(text, W / 2, y);
}
function drawHud() {
  const nowH = performance.now() / 1000; hudDt = lastHud ? nowH - lastHud : 0; lastHud = nowH;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, hud.width, hud.height);
  ctx.setTransform(hudScale, 0, 0, hudScale, 0, 0);
  if (state === 'replay') {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, 46); ctx.fillRect(0, H - 46, W, 46);
    if (Math.floor(performance.now() / 600) % 2) { ctx.fillStyle = '#ff3b3b'; ctx.beginPath(); ctx.arc(30, 23, 8, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('REPLAY', 46, 24);
    ctx.textAlign = 'right'; ctx.font = '14px sans-serif'; ctx.fillText('R  back to the race', W - 20, H - 23);
    return;
  }
  if (state === 'title') {

    return;
    centerText('VOLTLINE', 130, 84, '#ff6a3c');
    centerText('MOTO BRAWL', 192, 24, '#ffd9a0');
    ctx.font = '16px sans-serif'; ctx.fillStyle = '#e8ecf2'; ctx.textAlign = 'center';
    if (TOUCH) return;
    ['↑ / W  throttle        ↓ / S  brake      ← → / A D  steer', 'J / K  club left / right        Q / E  kick left / right',
     'SHIFT or SPACE (with throttle)  nitro      M  music      V  mirror      R  instant replay', 'City → beaches → mountain pass → forest.  Grab N canisters for nitro.',
     'Ride rough (hits, crashes, nitro) and the police will chase you.', `${LAPS} laps against 7 riders. Crash and you get back on, but you lose time.`].forEach((l, k) => ctx.fillText(l, W / 2, 238 + k * 27));
    if (Math.floor(performance.now() / 500) % 2) centerText('TYPE YOUR NAME BELOW, THEN PRESS ENTER', 410, 20, '#fff');
    return;
  }
  const pl = player, sp = pl.speed / MAX, SY = TOUCH ? 10 : H - 84, SX = TOUCH ? W / 2 + MIRROR.w / 2 + 12 : W - 150;
  const tagged = [...rivals, ...police]; if (mp.on) tagged.push(mp.remote);
  const drawnTags = [];
  tagged.sort((a, b) => Math.abs(gapOf(a.s, pl.s)) - Math.abs(gapOf(b.s, pl.s)));
  for (const r of tagged) {           // name tags over nearby riders: nearest first, no pile-ups
    const g = gapOf(r.s, pl.s); if (r.down > 0 || g < 2 || g > 35) continue;
    const v = trackPos(r.s, r.x).add(V(0, 2.1, 0)).project(camera); if (v.z > 1) continue;
    const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
    if (drawnTags.some(t => Math.abs(t[0] - x) < 70 && Math.abs(t[1] - y) < 22)) continue;
    drawnTags.push([x, y]); ctx.globalAlpha = clamp((35 - g) / 15, 0.25, 1);
    ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3;
    ctx.strokeText(r.name, x, y - 6); ctx.fillText(r.name, x, y - 6);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x - 22, y, 44, 4); ctx.fillStyle = r.color; ctx.fillRect(x - 22, y, 44 * r.hp / 100, 4);
    ctx.globalAlpha = 1;
  }
  if (pl.down <= 0 && (state === 'countdown' || (state === 'race' && raceTime < 3))) {           // your own name tag, only at the start
    const v = trackPos(pl.s, pl.x).add(V(0, 2.05, 0)).project(camera);
    if (v.z < 1) {
      const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
      ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      const tw = ctx.measureText(playerName).width + 18;
      ctx.fillStyle = 'rgba(10,14,22,0.65)'; ctx.beginPath(); ctx.roundRect(x - tw / 2, y - 22, tw, 22, 6); ctx.fill();
      ctx.fillStyle = '#ffd84f'; ctx.fillText(playerName, x, y - 6);
      ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 7); ctx.fill();
    }
  }
  for (const p of sparks) { ctx.fillStyle = p.color; ctx.globalAlpha = Math.min(1, p.t * 2); ctx.fillRect(p.x, p.y, 4, 4); }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(10,14,22,0.5)';
  ctx.beginPath(); ctx.roundRect(10, 12, 290, 124, 10); ctx.roundRect(W - 252, 10, 240, 114, 10); ctx.roundRect(SX, SY, 140, 76, 10); ctx.fill();
  ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic'; ctx.font = 'bold 44px sans-serif'; ctx.fillStyle = pl.boosting ? '#ffcc55' : '#fff';
  ctx.fillText(Math.round(pl.speed * 3.6), SX + 128, SY + 54);
  ctx.font = 'bold 13px sans-serif'; ctx.fillStyle = '#bcc6d6'; ctx.fillText('KM/H', SX + 128, SY + 70);
  ctx.textAlign = 'left'; ctx.font = 'bold 22px sans-serif'; ctx.fillStyle = '#ffd84f'; ctx.fillText(pl.speed < 0.5 ? 'N' : String(gear), SX + 10, SY + 54);
  ctx.font = 'bold 11px sans-serif'; ctx.fillStyle = '#bcc6d6'; ctx.fillText('GEAR', SX + 10, SY + 70);
  ctx.textAlign = 'left'; ctx.font = 'bold 40px sans-serif'; ctx.fillStyle = '#fff';
  ctx.fillText('P' + (state === 'finished' ? finishPlace : rank), 22, 54);
  ctx.font = 'bold 16px sans-serif'; ctx.fillStyle = '#c9d2df'; ctx.fillText('/ ' + (rivals.length + 1 + (mp.on ? 1 : 0)), 94, 54);
  ctx.fillStyle = '#ffd84f'; ctx.font = 'bold 18px sans-serif'; ctx.textAlign = 'right'; ctx.fillText(playerName, 288, 50); ctx.textAlign = 'left';
  ctx.font = 'bold 16px sans-serif'; ctx.fillStyle = '#c9d2df';
  const lap = Math.min(LAPS, Math.floor(pl.s / L) + 1);
  ctx.fillText('LAP ' + lap + '/' + LAPS + '   ' + fmt(raceTime) + '   KO ' + kos, 22, 80);
  { const bl = +localStorage.getItem('voltline.bestlap.' + LV.label) || 0;
    ctx.font = 'bold 12px sans-serif'; ctx.fillStyle = '#9fb0c4';
    ctx.fillText('THIS LAP ' + fmt(Math.max(0, raceTime - lapStart)) + (bl ? '   BEST ' + fmt(bl) : ''), 22, 96 + 0); }
  bar(W - 240, 30, 216, 12, pl.hp / 100, pl.hp > 35 ? '#6fdc4a' : '#ff3b3b', 'HEALTH');
  bar(W - 240, 64, 216, 12, pl.nitro / 100, '#4aa8ff', 'NITRO');
  bar(W - 240, 98, 216, 12, heat / 100, heat >= LV.heat ? '#ff4040' : '#ff9a40', pursuit ? 'HEAT  ·  POLICE CHASING' : 'HEAT');
  if (pursuit && Math.floor(performance.now() / 300) % 2) {
    const d = Math.min(...police.filter(c => c.chasing).map(c => Math.abs(gapOf(c.s, pl.s))));
    centerText('POLICE PURSUIT  ·  ' + Math.round(d) + ' m', mirrorOn ? 100 : 40, 22, '#6fb6ff');
  }
  if (pl.bust > 0) {
    // flashing red/blue, a stamped BUSTED and the officer's line
    const fl = Math.floor(time * 6) % 2;
    ctx.fillStyle = fl ? 'rgba(200,30,40,0.22)' : 'rgba(30,70,220,0.22)'; ctx.fillRect(0, 0, W, H);
    const k = clamp((3 - pl.bust) * 5, 0, 1), sz = 110 - 30 * k;
    ctx.save(); ctx.translate(W / 2, H / 2 - 40); ctx.rotate(-0.12); ctx.globalAlpha = k;
    ctx.strokeStyle = '#ff4646'; ctx.lineWidth = 6; ctx.strokeRect(-230, -sz * 0.62, 460, sz * 1.1);
    ctx.fillStyle = '#ff4646'; ctx.font = `900 ${sz}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('BUSTED', 0, sz * 0.35);
    ctx.restore(); ctx.globalAlpha = 1;
    centerText('“' + sadMsg + '”', H / 2 + 60, 22, '#e6eefc'); centerText('+5 SECONDS', H / 2 + 92, 18, '#9fd0ff');
  }
  const px = 22, pw = 266, py = 106, total = LAPS * L, done = clamp(pl.s / total, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(px, py, pw, 3);
  ctx.fillStyle = 'rgba(255,216,79,0.55)'; ctx.fillRect(px, py, pw * done, 3);      // the part you've ridden
  { // how much is left: distance, laps and percent
    const leftM = Math.max(0, total - pl.s), lapsLeft = Math.max(0, LAPS - Math.floor(pl.s / L) - 1);
    ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#ffd84f';
    ctx.fillText((leftM / 1000).toFixed(1) + ' KM TO GO', px, 128);
    ctx.fillStyle = '#9fb0c4'; ctx.textAlign = 'right';
    ctx.fillText(Math.round(done * 100) + '% DONE  ·  ' + (lapsLeft === 0 ? 'FINAL LAP' : lapsLeft + (lapsLeft === 1 ? ' MORE LAP' : ' MORE LAPS')), px + pw, 128);
    ctx.textAlign = 'left';
  }
  for (const r of rivals) { ctx.fillStyle = r.color; ctx.fillRect(px + pw * clamp(r.s / total, 0, 1) - 2, py - 3, 4, 9); }
  ctx.fillStyle = '#ffd84f'; ctx.fillRect(px + pw * clamp(pl.s / total, 0, 1) - 3, py - 5, 6, 13);
  // standings: everyone in race order, with the gap to you
  const order = [{ name: playerName, s: pl.s, me: true, color: '#ffd84f' }, ...rivals.map(o => ({ name: o.name, s: o.s, color: o.color }))];
  if (mp.on) order.push({ name: mp.remote.name, s: mp.remote.s, color: '#e63946', friend: true });
  order.sort((a, b) => b.s - a.s);
  ctx.fillStyle = 'rgba(10,14,22,0.5)'; ctx.beginPath(); ctx.roundRect(10, 144, 200, order.length * 19 + 10, 8); ctx.fill();
  order.forEach((o, k) => {
    const y = 162 + k * 19;
    if (o.me) { ctx.fillStyle = 'rgba(255,216,79,0.2)'; ctx.fillRect(12, y - 14, 196, 18); }
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.font = 'bold 13px sans-serif';
    ctx.fillStyle = '#9aa6b8'; ctx.fillText(String(k + 1), 18, y);
    ctx.fillStyle = o.color; ctx.fillRect(36, y - 10, 4, 11);
    ctx.fillStyle = o.me ? '#ffd84f' : o.friend ? '#ff8a94' : '#fff'; ctx.fillText(o.name.toUpperCase().slice(0, 12) + (o.friend ? ' ★' : ''), 46, y);
    if (!o.me) { const d = o.s - pl.s; ctx.textAlign = 'right'; ctx.fillStyle = d > 0 ? '#ff9a8a' : '#9fe39a'; ctx.fillText((d > 0 ? '+' : '−') + Math.abs(Math.round(d)) + ' m', 202, y); }
  });
  // who's right ahead and right behind
  const mi = order.findIndex(o => o.me);
  ctx.textAlign = 'center'; ctx.font = 'bold 15px sans-serif'; ctx.textBaseline = 'middle';
  if (mi > 0) { const o = order[mi - 1]; ctx.fillStyle = '#ffb1a6'; ctx.fillText('▲ AHEAD  ' + o.name.toUpperCase() + '  ' + Math.round(o.s - pl.s) + ' m', W / 2, H - 46); }
  if (mi < order.length - 1) { const o = order[mi + 1]; ctx.fillStyle = '#b5f0b0'; ctx.fillText('▼ BEHIND  ' + o.name.toUpperCase() + '  ' + Math.round(pl.s - o.s) + ' m', W / 2, H - 24); }
  // minimap
  if (!MAP) mapPts();
  let mx = W - 150 - MAP.w - 16, my = H - 12 - MAP.h - 12;
  if (TOUCH) { const k = 96 / 136; ctx.save(); ctx.translate(W / 2 - MIRROR.w / 2 - 12 - 104, 18); ctx.scale(k, k); mx = 0; my = 0; }
  ctx.fillStyle = 'rgba(10,14,22,0.5)'; ctx.beginPath(); ctx.roundRect(mx - 8, my - 8, MAP.w + 16, MAP.h + 16, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.5; ctx.beginPath();
  MAP.pts.forEach(([x, y], k) => k ? ctx.lineTo(mx + x, my + y) : ctx.moveTo(mx + x, my + y)); ctx.closePath(); ctx.stroke();
  for (const o of rivals) { const [x, y] = mapXY(o.s, mx, my); ctx.fillStyle = o.color; ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); }
  if (mp.on) { const [x, y] = mapXY(mp.remote.s, mx, my); ctx.fillStyle = '#e63946'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); ctx.stroke(); }
  for (const o of police) { const [x, y] = mapXY(o.s, mx, my); ctx.fillStyle = o.chasing && Math.floor(performance.now() / 200) % 2 ? '#ff3030' : '#3a7bff'; ctx.fillRect(x - 3, y - 3, 6, 6); }
  { const [x, y] = mapXY(pl.s, mx, my); ctx.fillStyle = '#ffd84f'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); ctx.stroke(); }
  if (TOUCH) ctx.restore();
  // rear-view mirror frame (the picture itself is rendered by three.js)
  if (mirrorOn && state === 'race' && pl.down <= 0) {
    const x = (W - MIRROR.w) / 2; ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 6; ctx.beginPath(); ctx.roundRect(x, MIRROR.y, MIRROR.w, MIRROR.h, 10); ctx.stroke();
  }
  if (pl.draftT > 0.5 && pl.down <= 0 && state === 'race') centerText('SLIPSTREAM', H - 70, 16, '#9fdcff');
  if (pl.down > 0) centerText(pl.down > 1 ? 'CRASHED!' : 'GETTING BACK ON…', H / 2 + 60, 30, '#ffb08a');
  if (state === 'countdown' && songMsg) centerText(songMsg, H / 2 + 72, 16, '#ffd9a0');
  if (state === 'countdown') centerText(LV.label + '  ·  ' + (COND.tod.toUpperCase()) + (COND.rain ? '  ·  RAIN, WET ROAD' : '  ·  DRY'), H / 2 + 40, 20, '#dfe8f5');
  if (state !== 'finished' && !(player.bust > 0)) messages.forEach((m, k) => { ctx.globalAlpha = Math.min(1, m.t * 2); centerText(m.text, 160 + k * 44, 32, m.color); });
  ctx.globalAlpha = 1;
  if (state === 'countdown') { const n = Math.ceil(countdown - 0.5); centerText(n > 0 ? String(n) : 'GO!', H / 2 - 40, 110, n > 0 ? '#ffd84f' : '#7f7'); }
  if (state === 'finished' || state === 'wrecked') {
    if (sadT >= 0) { ctx.fillStyle = 'rgba(40,50,70,' + clamp(sadT / 3, 0, 1) * 0.25 + ')'; ctx.fillRect(0, 0, W, H); }   // colour drains away
    ctx.fillStyle = 'rgba(5,8,15,' + (sadT >= 0 ? 0.15 : winT >= 0 ? clamp((winT - 4) / 4, 0, 1) * 0.45 + 0.1 : 0.55) + ')'; ctx.fillRect(0, 0, W, H);
    if (state === 'finished') {
      centerText(finishPlace === 1 ? 'CHAMPION OF THE ROAD' : 'FINISHED  P' + finishPlace, 190, 48, finishPlace === 1 ? '#ffd84f' : finishPlace <= 3 ? '#9fd8ff' : '#8c97a6');
      centerText('TIME ' + fmt(raceTime) + '    KNOCKOUTS ' + kos + (bestLapRun ? '    BEST LAP ' + fmt(bestLapRun) : ''), 250, 22, '#fff');
      centerText(recordMsg, finishPlace <= 3 ? 112 : 288, 18, recordMsg.startsWith('NEW') ? '#7f7' : '#cfe');
      if (finishPlace > 3) centerText(sadMsg, 140, 26, '#9aa6b6');
      if (finishPlace === 1) centerText('CONGRATULATIONS, ' + playerName + '!  YOU BEAT THEM ALL.', 330 - 42, 22, '#fff4c2');
      else if (finishPlace <= 3) centerText('WELL RIDDEN, ' + playerName + '!  A PODIUM FINISH.', 330 - 42, 20, '#e6eefc');
      if (finishPlace <= 3) centerText(['🏆  GOLD', '🥈  SILVER', '🥉  BRONZE'][finishPlace - 1], 140, 30 + (finishPlace === 1 ? Math.sin(time * 6) * 3 : 0), ['#ffd84f', '#dfe6ee', '#e0a46a'][finishPlace - 1]);
    } else { centerText('WRECKED', 190, 64, '#ff3b3b'); centerText('You came off the bike.', 260, 20, '#fff'); }
    drawConfetti(Math.min(0.05, hudDt));
    centerText((mp.on && !mp.host ? 'PRESS ENTER TO ASK FOR A REMATCH' : 'PRESS ENTER TO RIDE AGAIN') + '      R  WATCH REPLAY', 340, 22, '#fff');
  }
}

// ---------------------------------------------------------------- start
buildTrack();
buildWorld();
populate();
buildCans();
buildPeople();
setupActors();
resetRace();
applyConditions();
document.getElementById('loading').remove();
window.__game = { orbit: () => { state = 'title'; }, mp, hostRace, joinRace, COND, applyConditions, crash, startReplay, endReplay, get gear() { return gear; }, police, setHeat: v => { heat = v; }, get pursuit() { return pursuit; }, player, rivals, traffic, camera, scene, get rig() { return playerRig; }, get state() { return state; }, L };

let last = performance.now(), acc = 0;
const STEP = 1 / 60;
const mirrorCam = new THREE.PerspectiveCamera(55, MIRROR.w / MIRROR.h, 0.5, 600);
function frame(now) {
  const real = Math.min(0.25, (now - last) / 1000); last = now;
  // move the game forward by exactly the time since the last frame, so motion is smooth on any screen
  let d = real * (slowmo > 0 ? 0.35 : 1); slowmo = Math.max(0, slowmo - real);
  if (paused) d = 0;
  while (d > 1e-6) { const st = Math.min(d, 1 / 30); update(st); time += st; d -= st; }
  syncScene();
  renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
  if (composer) {
    const sp = state === 'race' && player.down <= 0 ? clamp((player.speed / MAX - 0.45) / 0.6, 0, 1) + (player.boosting ? 0.6 : 0) : 0;
    speedPass.uniforms.amount.value = lerp(speedPass.uniforms.amount.value, sp, 0.1);
    composer.render();
  } else renderer.render(scene, camera);
  if (mirrorOn && state === 'race' && player.down <= 0) {
    // rear-view mirror: a second, small camera looking back over the bike
    const pl = player, i = sIdx(pl.s), b = trackPos(pl.s, pl.x);
    mirrorCam.position.copy(b).add(V(0, 1.75, 0)).addScaledVector(TF[i], 0.3);
    mirrorCam.lookAt(b.clone().addScaledVector(TF[i], -25).add(V(0, 1.0, 0)));
    const k = hudScale / DPR, w = MIRROR.w * k, h = MIRROR.h * k, x = (innerWidth - w) / 2, y = innerHeight - (MIRROR.y + MIRROR.h) * k;
    renderer.setScissorTest(true); renderer.setScissor(x, y, w, h); renderer.setViewport(x, y, w, h);
    renderer.shadowMap.autoUpdate = false; renderer.render(scene, mirrorCam); renderer.shadowMap.autoUpdate = true;
    renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
  }
  drawHud();
  const showBox = state === 'title';
  if ((nameBox.style.display === 'flex') !== showBox) { nameBox.style.display = showBox ? 'flex' : 'none'; if (showBox) showPage(menuPage); }
  touchUi();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
