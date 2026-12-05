// 鼓浪屿 · 3D 复刻
// 数据：gulangyu/data.json（由 tools/build_gulangyu_data.py 从 OpenStreetMap 生成，© OpenStreetMap contributors, ODbL）
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Sky } from "three/addons/objects/Sky.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const MOBILE = matchMedia("(max-width: 720px)").matches || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
const D = await (await fetch("gulangyu/data.json?v=1")).json();

// ================= 渲染器 =================
const canvas = document.getElementById("c");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !MOBILE, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, MOBILE ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 2, 30000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.06;
controls.autoRotate = true; controls.autoRotateSpeed = 0.22;
controls.maxPolarAngle = Math.PI / 2.05; controls.minDistance = 8; controls.maxDistance = 6000;
const HOME = { p: [-1350, 900, 1350], t: [60, 10, -60] };
camera.position.set(...HOME.p); controls.target.set(...HOME.t);

let seed = 1841; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const R = (a, b) => a + rnd() * (b - a);
const hash = n => { let x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
const pts = flat => { const o = []; for (let i = 0; i < flat.length; i += 2) o.push([flat[i], flat[i + 1]]); return o; };

// ================= 高度场 =================
const HM = D.height, HB = Uint8Array.from(atob(HM.b64), c => c.charCodeAt(0));
const SEA_FLOOR = -2.4;
const hRaw = (i, j) => { i = Math.max(0, Math.min(HM.n - 1, i)); j = Math.max(0, Math.min(HM.n - 1, j)); const v = HB[j * HM.n + i]; return v ? v * HM.scale : SEA_FLOOR; };
function hAt(x, z) {
  const gx = (x - HM.x0) / HM.g, gz = (z - HM.z0) / HM.g, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
  return (hRaw(i, j) * (1 - fx) + hRaw(i + 1, j) * fx) * (1 - fz) + (hRaw(i, j + 1) * (1 - fx) + hRaw(i + 1, j + 1) * fx) * fz;
}
const ISLAND = pts(D.island);
function inPoly(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

// ================= 地面贴图：按 OSM 的面和街巷画出来 =================
const GX0 = -1000, GZ0 = -1000, GW = 2050, GH = 2000;
const TEX = MOBILE ? 2048 : 4096, PPM = TEX / GW;
function noisePattern(g, base, n, a) {
  const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d");
  x.fillStyle = base; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < n; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? "30,40,20" : "255,250,220"},${rnd() * a})`; x.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 3, 1 + rnd() * 3); }
  return g.createPattern(c, "repeat");
}
const groundCanvas = document.createElement("canvas"); groundCanvas.width = TEX; groundCanvas.height = Math.round(GH * PPM);
{
  const g = groundCanvas.getContext("2d");
  g.fillStyle = "#7d9488"; g.fillRect(0, 0, groundCanvas.width, groundCanvas.height);
  g.setTransform(PPM, 0, 0, PPM, -GX0 * PPM, -GZ0 * PPM);
  const path = flat => { g.beginPath(); for (let i = 0; i < flat.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, flat[i], flat[i + 1]); g.closePath(); };
  const line = flat => { g.beginPath(); for (let i = 0; i < flat.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, flat[i], flat[i + 1]); };
  // 岛：海边一圈礁石和沙，里面是草
  [D.island, ...D.islets].forEach(p => { path(p); g.fillStyle = "#b9ab93"; g.fill(); g.lineWidth = 22; g.strokeStyle = "#7f8d80"; g.stroke(); g.lineWidth = 8; g.strokeStyle = "#9d927f"; g.stroke(); });
  path(D.island); g.save(); g.clip();
  g.fillStyle = noisePattern(g, "#8aa063", 9000, 0.22); g.fillRect(GX0, GZ0, GW, GH);
  g.restore();
  path(D.island); g.lineWidth = 9; g.strokeStyle = "#c9b996"; g.stroke();
  const AC = { wood: noisePattern(g, "#56703f", 9000, 0.3), park: noisePattern(g, "#7f9b58", 6000, 0.2), garden: noisePattern(g, "#7a9a52", 6000, 0.2),
    grass: noisePattern(g, "#93ac6a", 5000, 0.18), beach: noisePattern(g, "#e6d6b2", 6000, 0.12), water: "#4d8a92", pitch: "#7fa55b" };
  ["wood", "park", "garden", "grass", "pitch", "beach", "water"].forEach(k => D.areas.filter(a => a.k === k).forEach(a => { path(a.p); g.fillStyle = AC[k]; g.fill(); }));
  // 街巷：花岗岩条石路
  const RW = { living_street: 4.5, pedestrian: 6, footway: 2.6, steps: 2.2, path: 1.8, service: 3.5, unclassified: 5 };
  g.lineJoin = g.lineCap = "round";
  D.roads.forEach(r => { line(r.p); g.lineWidth = (RW[r.k] || 3) + 1.2; g.strokeStyle = "#a59a86"; g.stroke(); });
  const pave = noisePattern(g, "#d9d0bf", 7000, 0.14);
  D.roads.forEach(r => { line(r.p); g.lineWidth = RW[r.k] || 3; g.strokeStyle = r.k === "steps" ? "#cbc1ae" : pave; g.stroke(); });
  // 房子脚下的院子和接地阴影
  g.beginPath();
  D.buildings.forEach(b => { const f = b.p; for (let i = 0; i < f.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, f[i], f[i + 1]); g.closePath(); });
  g.lineWidth = 3; g.strokeStyle = "rgba(60,50,40,.28)"; g.stroke();
}
const groundTex = new THREE.CanvasTexture(groundCanvas);
groundTex.colorSpace = THREE.SRGBColorSpace; groundTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

// ================= 地形网格 =================
const STEP = MOBILE ? 8 : 4;
const NX = Math.round(GW / STEP) + 1, NZ = Math.round(GH / STEP) + 1;
const terrainGeo = new THREE.BufferGeometry();
{
  const pos = new Float32Array(NX * NZ * 3), uv = new Float32Array(NX * NZ * 2), rock = new Float32Array(NX * NZ), idx = [];
  const [rx, rz] = [D.peaks[0].x, D.peaks[0].z];
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, x = GX0 + i * STEP, z = GZ0 + j * STEP, y = hAt(x, z);
    pos.set([x, y, z], k * 3); uv.set([i / (NX - 1), 1 - j / (NZ - 1)], k * 2);
    const sl = Math.hypot(hAt(x + 3, z) - hAt(x - 3, z), hAt(x, z + 3) - hAt(x, z - 3)) / 6;
    const nearRock = Math.max(0, 1 - Math.hypot(x - rx, z - rz) / 75) * (y > 45 ? 1 : 0);
    rock[k] = Math.min(1, Math.max(0, (sl - 0.55) * 1.6) + nearRock * 1.4 + (y > -0.5 && y < 1.6 ? 0.35 : 0));
    if (i < NX - 1 && j < NZ - 1) idx.push(k, k + NX, k + 1, k + 1, k + NX, k + NX + 1);
  }
  terrainGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  terrainGeo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  terrainGeo.setAttribute("rock", new THREE.BufferAttribute(rock, 1));
  terrainGeo.setIndex(idx); terrainGeo.computeVertexNormals();
}
const terrainMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95 });
terrainMat.onBeforeCompile = sh => {
  sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float rock; varying float vRock; varying vec3 vWp;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRock = rock; vWp = position;");
  sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vRock; varying vec3 vWp;")
    .replace("#include <map_fragment>", `#include <map_fragment>
      float rn = fract(sin(dot(floor(vWp.xz * 0.7), vec2(12.9898, 78.233))) * 43758.5453);
      vec3 granite = vec3(0.60, 0.55, 0.49) * (0.8 + 0.24 * rn);
      diffuseColor.rgb = mix(diffuseColor.rgb, granite, clamp(vRock, 0.0, 1.0));
      float wet = smoothstep(0.6, -1.2, vWp.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.50, 0.46), wet);`);
};
const terrain = new THREE.Mesh(terrainGeo, terrainMat); terrain.receiveShadow = true; terrain.castShadow = true; scene.add(terrain);

// ================= 海 =================
const waterNormal = (() => {
  const c = document.createElement("canvas"), W = 256; c.width = c.height = W; const g = c.getContext("2d"), img = g.createImageData(W, W);
  const waves = [[3, 1, .9, 0], [1, 4, .7, 1.3], [5, -2, .5, 2.1], [-3, 6, .35, .4], [7, 3, .25, 3.3], [-9, 4, .15, 1]];
  const hh = (x, y) => waves.reduce((s, [a, b, amp, ph]) => s + amp * Math.sin(2 * Math.PI * (a * x + b * y) / W + ph), 0);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const dx = hh(x + 1, y) - hh(x - 1, y), dy = hh(x, y + 1) - hh(x, y - 1), n = new THREE.Vector3(-dx * 3, -dy * 3, 1).normalize(), i = (y * W + x) * 4;
    img.data[i] = (n.x * .5 + .5) * 255; img.data[i + 1] = (n.y * .5 + .5) * 255; img.data[i + 2] = (n.z * .5 + .5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1400, 1400); return t;
})();
const waterMat = new THREE.MeshPhysicalMaterial({ color: "#3f7f88", roughness: 0.08, metalness: 0, transparent: true, opacity: 0.9, normalMap: waterNormal, normalScale: new THREE.Vector2(0.22, 0.22), envMapIntensity: 1.1, clearcoat: 0.6 });
const sea = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), waterMat); sea.rotation.x = -Math.PI / 2; sea.position.y = 0; sea.receiveShadow = true; scene.add(sea);

// ================= 对岸：厦门岛、海沧、漳州的海岸和天际线 =================
const farMat = new THREE.MeshStandardMaterial({ color: "#8f9b86", roughness: 1 });
const farGeos = [];
D.shores.forEach(s => {
  const p = pts(s); if (p.length < 3) return;
  const sh = new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: 3, bevelEnabled: false }); g.rotateX(-Math.PI / 2); farGeos.push(g);
});
const far = new THREE.Mesh(mergeGeometries(farGeos), farMat); far.position.y = -0.5; far.receiveShadow = true; scene.add(far);
// 天际线：沿厦门岛西岸（鹭江道）排一圈高楼，越靠中段越高
const XM = pts(D.shores[0]);
const towers = [];
for (let n = 0; n < 4000 && towers.length < (MOBILE ? 260 : 520); n++) {
  const x = R(600, 4400), z = R(-4600, 2600);
  if (!inPoly(XM, x, z)) continue;
  let near = 1e9; for (let i = 0; i < XM.length; i += 2) near = Math.min(near, Math.hypot(XM[i][0] - x, XM[i][1] - z));
  if (near < 60 || near > 1500) continue;
  const core = Math.exp(-(((z + 400) / 1600) ** 2)), coastBoost = Math.exp(-near / 500);
  const h = (25 + 150 * core * coastBoost * R(0.4, 1.2) + R(0, 30)) * (rnd() < 0.08 ? 1.6 : 1);
  towers.push([x, z, R(16, 34), R(16, 30), h]);
}
// 海沧和漳州一侧：低一些、稀一些
[[1, 160], [2, 90]].forEach(([si, cnt]) => {
  const P = pts(D.shores[si] || []); if (P.length < 3) return;
  for (let n = 0, k = 0; n < 3000 && k < cnt; n++) {
    const x = R(-4200, 1200), z = R(-4800, 4400); if (!inPoly(P, x, z)) continue;
    let near = 1e9; for (let i = 0; i < P.length; i += 2) near = Math.min(near, Math.hypot(P[i][0] - x, P[i][1] - z));
    if (near < 80 || near > 1600) continue;
    towers.push([x, z, R(16, 30), R(16, 30), R(30, 110)]); k++;
  }
});
// 世茂海峡大厦（双塔）
towers.push([1990, 1010, 34, 30, 300], [2060, 1080, 34, 30, 260]);
{
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const m = new THREE.MeshStandardMaterial({ color: "#d9dde0", roughness: 0.55, metalness: 0.15 });
  const im = new THREE.InstancedMesh(g, m, towers.length), o = new THREE.Object3D();
  towers.forEach(([x, z, w, d, h], i) => { o.position.set(x, 2, z); o.rotation.y = R(-0.2, 0.2); o.scale.set(w, h, d); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, new THREE.Color().setHSL(R(0.55, 0.6), R(0.02, 0.1), R(0.72, 0.86))); });
  im.castShadow = false; im.receiveShadow = false; scene.add(im);
  // 厦门岛上的山：鸿山、万石山一带
  const hillM = new THREE.MeshStandardMaterial({ color: "#6f835f", roughness: 1 });
  [[2600, 600, 520, 110], [3300, -200, 700, 170], [3900, 1400, 600, 140], [-3200, -2800, 900, 160], [-3600, 3600, 1200, 220]].forEach(([x, z, r, h]) => {
    const m2 = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), hillM); m2.scale.set(r, h, r * 0.8); m2.position.set(x, 0, z); scene.add(m2);
  });
}

// ================= 建筑体量（第一轮：按 OSM 轮廓拉伸） =================
const WALLS = [["#f1ece2", 30], ["#ebdfc6", 22], ["#dcc095", 9], ["#e7d2c5", 9], ["#a8573c", 20], ["#cdc6ba", 6], ["#d8d4c4", 4]];
const wallPick = h => { let t = h * 100; for (const [c, w] of WALLS) { if ((t -= w) < 0) return c; } return WALLS[0][0]; };
const ROOFS = ["#a5452b", "#b4532f", "#93402a", "#a94d36"];
const bGeos = [];
let nB = 0;
D.buildings.forEach(b => {
  const p = pts(b.p);
  const h1 = hash(b.id % 100000 + 0.37), h2 = hash(b.id % 99991 + 0.71), h3 = hash(b.id % 7919 + 0.13);
  const area = b.o[2] * b.o[3];
  let lv = b.l || (area < 45 ? 1 + (h1 < 0.5) : area > 900 ? 3 + (h1 < 0.4) : 2 + (h1 < 0.45));
  if (b.t === 3 && !b.l) lv = 3;
  const H = lv * 3.5 + 0.6;
  let lo = 1e9, hi = -1e9;
  p.forEach(([x, z]) => { const y = hAt(x, z); lo = Math.min(lo, y); hi = Math.max(hi, y); });
  const cy = hAt(b.o[0], b.o[1]); lo = Math.min(lo, cy); hi = Math.max(hi, cy);
  const base = Math.max(lo - 0.8, 0.3), top = hi + H;
  const sh = new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)));
  let g;
  try { g = new THREE.ExtrudeGeometry(sh, { depth: top - base, bevelEnabled: false }); } catch (e) { return; }
  g.rotateX(-Math.PI / 2); g.translate(0, base, 0);
  g = g.index ? g.toNonIndexed() : g;
  const wall = new THREE.Color(wallPick(h2)), roof = new THREE.Color(h3 < 0.78 ? ROOFS[Math.floor(h3 * 40) % 4] : "#cfc9bd");
  const nrm = g.attributes.normal, col = new Float32Array(nrm.count * 3);
  for (let i = 0; i < nrm.count; i++) { const c = nrm.getY(i) > 0.5 ? roof : wall; col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.deleteAttribute("uv");
  bGeos.push(g); nB++;
});
const massMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
const mass = new THREE.Mesh(mergeGeometries(bGeos), massMat); mass.castShadow = mass.receiveShadow = true; scene.add(mass);

// ================= 码头 =================
{
  const pm = new THREE.MeshStandardMaterial({ color: "#cfc7b8", roughness: 0.85 }), geos = [];
  D.piers.forEach(pr => {
    const p = pts(pr.p);
    if (pr.a && p.length > 3) { const sh = new THREE.Shape(p.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, -z))); const g = new THREE.ExtrudeGeometry(sh, { depth: 3.2, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, -1.6, 0); geos.push(g.index ? g.toNonIndexed() : g); }
    else for (let i = 1; i < p.length; i++) {
      const [x0, z0] = p[i - 1], [x1, z1] = p[i], L = Math.hypot(x1 - x0, z1 - z0);
      const g = new THREE.BoxGeometry(L, 3.2, 5); g.rotateY(-Math.atan2(z1 - z0, x1 - x0)); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2); geos.push(g.toNonIndexed());
    }
  });
  geos.forEach(g => g.deleteAttribute("uv"));
  if (geos.length) { const m = new THREE.Mesh(mergeGeometries(geos), pm); m.castShadow = m.receiveShadow = true; scene.add(m); }
}

document.getElementById("stats").textContent = `${nB.toLocaleString()} 栋建筑 · ${D.roads.length} 段街巷 · 全部按 OSM 轮廓摆放`;

// ================= 光、天空、雾 =================
const sky = new Sky(); sky.scale.setScalar(60000); scene.add(sky);
const envScene = new THREE.Scene(), envSky = new Sky(); envSky.scale.setScalar(60000); envScene.add(envSky);
const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null;
const hemi = new THREE.HemisphereLight("#dfeaf3", "#8a7d62", 0.3); scene.add(hemi);
const sun = new THREE.DirectionalLight("#fff0da", 3.6);
sun.castShadow = true; sun.shadow.mapSize.set(MOBILE ? 2048 : 4096, MOBILE ? 2048 : 4096);
Object.assign(sun.shadow.camera, { left: -1150, right: 1150, top: 1150, bottom: -1150, near: 10, far: 6000 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.8; sun.shadow.radius = 3;
sun.target.position.set(0, 0, 0); scene.add(sun, sun.target);
const MODES = {
  day: { sun: [0.5, 0.6, 0.55], sky: [2.5, 1.6, 0.004, 0.8], light: "#fff0da", I: 3.4, hemi: 0.3, env: 0.55, fog: "#cfdbe0", exp: 0.52 },
  dusk: { sun: [-0.75, 0.1, 0.55], sky: [6, 2.6, 0.006, 0.88], light: "#ffa463", I: 2.4, hemi: 0.16, env: 0.42, fog: "#dcb79e", exp: 0.8 }
};
function setMode(k) {
  const m = MODES[k], v = new THREE.Vector3(...m.sun).normalize();
  [sky, envSky].forEach(s => { const u = s.material.uniforms; u.turbidity.value = m.sky[0]; u.rayleigh.value = m.sky[1]; u.mieCoefficient.value = m.sky[2]; u.mieDirectionalG.value = m.sky[3]; u.sunPosition.value.copy(v); });
  if (envRT) envRT.dispose(); envRT = pmrem.fromScene(envScene);
  scene.environment = envRT.texture; scene.environmentIntensity = m.env;
  sun.position.copy(v).multiplyScalar(3000);
  sun.color.set(m.light); sun.intensity = m.I; hemi.intensity = m.hemi;
  scene.fog = new THREE.Fog(m.fog, 2200, 11000);
  renderer.toneMappingExposure = m.exp;
  renderer.shadowMap.needsUpdate = true;
  document.getElementById("bDay").classList.toggle("on", k === "day");
  document.getElementById("bDusk").classList.toggle("on", k === "dusk");
}
setMode("day");

// ================= 后期：AO、移轴、调色 =================
const TiltShift = {
  uniforms: { tDiffuse: { value: null }, dir: { value: new THREE.Vector2() }, amount: { value: 1 }, focus: { value: 0.52 }, band: { value: 0.16 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 dir; uniform float amount, focus, band; varying vec2 vUv;
    void main(){
      float d = abs(vUv.y - focus); float r = smoothstep(band, band + 0.32, d) * amount;
      vec4 s = vec4(0.0); float tw = 0.0;
      for (int i = -7; i <= 7; i++) { float w = exp(-float(i * i) / 24.0); s += texture2D(tDiffuse, vUv + dir * float(i) * r) * w; tw += w; }
      gl_FragColor = s / tw;
    }`
};
const Grade = {
  uniforms: { tDiffuse: { value: null }, vig: { value: 0.32 } },
  vertexShader: TiltShift.vertexShader,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vig; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, 1.14);
      c.rgb = (c.rgb - 0.5) * 1.05 + 0.5;
      c.rgb *= mix(vec3(0.97, 1.0, 1.05), vec3(1.05, 1.0, 0.94), smoothstep(0.2, 0.9, l));
      vec2 q = vUv - 0.5; c.rgb *= 1.0 - vig * dot(q, q) * 1.6;
      gl_FragColor = c;
    }`
};
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: MOBILE ? 0 : 4 }));
composer.addPass(new RenderPass(scene, camera));
let ao = null;
if (!MOBILE) {
  ao = new GTAOPass(scene, camera, 1, 1);
  ao.updateGtaoMaterial({ radius: 3, distanceExponent: 1.6, thickness: 4, scale: 1.0, samples: 12 });
  ao.blendIntensity = 0.9; composer.addPass(ao);
}
composer.addPass(new OutputPass());
const tsH = new ShaderPass(TiltShift), tsV = new ShaderPass(TiltShift);
composer.addPass(tsH); composer.addPass(tsV);
composer.addPass(new ShaderPass(Grade));
let tilt = true;
document.getElementById("bTilt").onclick = e => { tilt = !tilt; e.currentTarget.classList.toggle("on", tilt); };

function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false);
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const px = 1 / (w * renderer.getPixelRatio()), py = 1 / (h * renderer.getPixelRatio());
  tsH.uniforms.dir.value.set(px * renderer.getPixelRatio(), 0); tsV.uniforms.dir.value.set(0, py * renderer.getPixelRatio());
}
addEventListener("resize", resize); resize();
if (innerWidth < innerHeight) { camera.fov = 44; camera.updateProjectionMatrix(); camera.position.set(-1900, 1700, 1900); }

// ================= 标注 =================
const findB = n => D.buildings.find(b => b.n === n);
const findA = n => D.areas.find(a => a.n === n);
const centroid = flat => { let x = 0, z = 0; const n = flat.length / 2; for (let i = 0; i < flat.length; i += 2) { x += flat[i]; z += flat[i + 1]; } return [x / n, z / n]; };
const at = (x, z, dy) => [x, hAt(x, z) + dy, z];
const LM = {
  rock: [D.peaks[0].x, D.peaks[0].z], bagua: findB("鼓浪屿风琴博物馆").o, pier: (findB("钢琴码头") || findB("鼓浪嶼鋼琴碼頭") || { o: [609, -218] }).o,
  shuzhuang: centroid(findA("菽庄花园").p), haitian: centroid(findA("海天堂构").p), church: findB("天主教堂").o,
  longtou: (() => { const r = D.roads.find(r => r.n === "龙头路"); return [r.p[Math.floor(r.p.length / 4) * 2], r.p[Math.floor(r.p.length / 4) * 2 + 1]]; })()
};
const NOTES = [
  { k: "rock", dy: 18, from: "海拔约 93 米 · 岛上最高点", t: "日光岩", d: "岛中南部一堆巨大的花岗岩，是鼓浪屿的最高点。站在顶上能看全岛的红屋顶和对岸厦门。" },
  { k: "bagua", dy: 30, from: "1907 年 · 现风琴博物馆", t: "八卦楼", d: "笔架山上一座红色穹顶的大楼，八角形的穹顶在海上很远就能看见，是鼓浪屿的标志。" },
  { k: "pier", dy: 14, from: "上岛的主码头", t: "钢琴码头", d: "从厦门坐轮渡上岛，大多在这里靠岸。码头的造型像一架钢琴。" },
  { k: "shuzhuang", dy: 12, from: "1913 年 · 林尔嘉", t: "菽庄花园", d: "岛南端临海的园林，园子贴着海岸线修，有四十四桥伸进海里，还有钢琴博物馆。" },
  { k: "haitian", dy: 22, from: "1920 年代 · 黄秀烺", t: "海天堂构", d: "五栋别墅围成一组，中间那栋是西式楼身配中式重檐屋顶，是鼓浪屿“中西合璧”最典型的例子。" },
  { k: "church", dy: 20, from: "1917 年 · 哥特式", t: "天主堂", d: "鼓浪屿唯一一座哥特式教堂，白色立面、尖拱窗，在鹿礁路边上。" },
  { k: "longtou", dy: 12, from: "岛上最热闹的商业街", t: "龙头路", d: "从码头往里走的主街，两边是骑楼和小店，是岛上的商业中心。" }
];
const card = document.getElementById("card"), legend = document.getElementById("legend");
const hots = NOTES.map((n, i) => {
  const [x, z] = LM[n.k]; n.v = new THREE.Vector3(...at(x, z, n.dy));
  n.view = [[x - 160, n.v.y + 120, z + 190], [x, n.v.y - n.dy * 0.5, z]];
  const b = document.createElement("button"); b.className = "hot"; b.textContent = i + 1; b.onclick = () => openNote(i, false); document.body.appendChild(b);
  const li = document.createElement("li"); li.innerHTML = `<b>${i + 1}</b>${n.t}`; li.onclick = () => openNote(i, true); legend.appendChild(li);
  return b;
});
function openNote(i, go) {
  hots.forEach((h, k) => h.classList.toggle("on", k === i));
  card.querySelector(".from").textContent = NOTES[i].from; card.querySelector("h3").textContent = NOTES[i].t; card.querySelector("p").textContent = NOTES[i].d;
  card.classList.add("on"); setRotate(false);
  if (go) flyTo(...NOTES[i].view);
}
card.querySelector(".x").onclick = () => { card.classList.remove("on"); hots.forEach(h => h.classList.remove("on")); };
const bRot = document.getElementById("bRot");
function setRotate(on) { controls.autoRotate = on; bRot.classList.toggle("on", on); }
bRot.onclick = () => setRotate(!controls.autoRotate);
document.getElementById("bDay").onclick = () => setMode("day");
document.getElementById("bDusk").onclick = () => setMode("dusk");
let fly = null;
function flyTo(pos, target) { fly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: new THREE.Vector3(...pos), t1: new THREE.Vector3(...target), s: performance.now() }; setRotate(false); }
document.getElementById("bAir").onclick = () => flyTo(innerWidth < innerHeight ? [-1900, 1700, 1900] : HOME.p, HOME.t);
controls.addEventListener("start", () => { fly = null; });

// 标注遮挡：沿视线采样地形高度
const blocked = (a, b) => { for (let t = 0.04; t < 0.96; t += 0.04) { const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t; if (hAt(x, z) > y + 2) return true; } return false; };

// ================= 循环 =================
const tmp = new THREE.Vector3(), clock = new THREE.Clock();
let frameN = 0;
function frame(t) {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (fly) { const k = Math.min(1, (t - fly.s) / 2200), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; camera.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.t0, fly.t1, e); if (k >= 1) fly = null; }
  controls.update();
  // 移轴强度跟着俯角和距离走：越高越像沙盘，平视时关掉
  const dist = camera.position.distanceTo(controls.target), pitch = Math.asin(Math.min(1, (camera.position.y - controls.target.y) / dist));
  const amt = tilt ? THREE.MathUtils.clamp((pitch - 0.12) / 0.5, 0, 1) * THREE.MathUtils.clamp(dist / 900, 0.35, 1) * (MOBILE ? 2.2 : 3.2) : 0;
  tsH.uniforms.amount.value = tsV.uniforms.amount.value = amt;
  tsH.enabled = tsV.enabled = amt > 0.05;
  waterNormal.offset.x += dt * 0.0025; waterNormal.offset.y += dt * 0.0018;
  composer.render();
  const check = frameN++ % 10 === 0;
  NOTES.forEach((n, i) => {
    tmp.copy(n.v).project(camera);
    const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05;
    if (vis && check) n.hidden = blocked(camera.position, n.v);
    hots[i].classList.toggle("hide", !vis || n.hidden);
    hots[i].style.transform = `translate(${(tmp.x * 0.5 + 0.5) * innerWidth}px, ${(-tmp.y * 0.5 + 0.5) * innerHeight}px)`;
  });
  requestAnimationFrame(frame);
}
// 截图调试用：?cam=x,y,z,tx,ty,tz&tilt=0&mode=dusk
{
  const q = new URLSearchParams(location.search);
  if (q.get("cam")) { const c = q.get("cam").split(",").map(Number); camera.position.set(c[0], c[1], c[2]); controls.target.set(c[3], c[4], c[5]); setRotate(false); }
  if (q.get("tilt") === "0") document.getElementById("bTilt").click();
  if (q.get("mode")) setMode(q.get("mode"));
  if (q.get("norot")) setRotate(false);
}
const ld = document.getElementById("loading"); ld.style.opacity = 0; setTimeout(() => ld.remove(), 700);
requestAnimationFrame(frame);
