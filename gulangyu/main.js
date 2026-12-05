// 鼓浪屿 · 3D 复刻
// 数据：gulangyu/data.json（由 tools/build_gulangyu_data.py 从 OpenStreetMap 生成，© OpenStreetMap contributors, ODbL）
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Sky } from "three/addons/objects/Sky.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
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
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(500, 500); return t;
})();
const waterMat = new THREE.MeshPhysicalMaterial({ color: "#3f7f88", roughness: 0.08, metalness: 0, transparent: true, opacity: 0.9, normalMap: waterNormal, normalScale: new THREE.Vector2(0.12, 0.12), envMapIntensity: 1.1, clearcoat: 0.6 });
{ const fl = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshLambertMaterial({ color: "#3b7782" })); fl.rotation.x = -Math.PI / 2; fl.position.y = -9; scene.add(fl); }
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
  const fc = document.createElement("canvas"); fc.width = fc.height = 256; const fg = fc.getContext("2d");
  fg.fillStyle = "#dfe3e4"; fg.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 16; r++) for (let c = 0; c < 8; c++) { const l = 40 + rnd() * 25; fg.fillStyle = `hsl(205,18%,${l}%)`; fg.fillRect(c * 32 + 5, r * 16 + 3, 24, 10); }
  const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace; ft.wrapS = ft.wrapT = THREE.RepeatWrapping; ft.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: ft, roughness: 0.5, metalness: 0.1 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vTw; varying vec3 vTn;").replace("#include <project_vertex>", `#include <project_vertex>
      vec4 tw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        tw = instanceMatrix * tw; vTn = normalize(mat3(instanceMatrix) * objectNormal);
      #else
        vTn = objectNormal;
      #endif
      vTw = (modelMatrix * tw).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vTw; varying vec3 vTn;").replace("#include <map_fragment>", `
      vec2 tuv = abs(vTn.x) > 0.5 ? vTw.zy : vTw.xy; tuv /= vec2(26.0, 52.0);
      vec4 tc = texture2D(map, tuv); diffuseColor.rgb *= abs(vTn.y) > 0.5 ? vec3(0.8) : tc.rgb;`);
  };
  const im = new THREE.InstancedMesh(g, m, towers.length), o = new THREE.Object3D();
  towers.forEach(([x, z, w, d, h], i) => { o.position.set(x, 2, z); o.rotation.y = R(-0.2, 0.2); o.scale.set(w, h, d); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, new THREE.Color().setHSL(R(0.55, 0.6), R(0.02, 0.1), R(0.72, 0.86))); });
  im.castShadow = false; im.receiveShadow = false; scene.add(im);
  // 厦门岛上的山：鸿山、万石山一带
  const hillM = new THREE.MeshStandardMaterial({ color: "#6f835f", roughness: 1 });
  [[2600, 600, 520, 110], [3300, -200, 700, 170], [3900, 1400, 600, 140], [-3200, -2800, 900, 160], [-3600, 3600, 1200, 220]].forEach(([x, z, r, h]) => {
    const m2 = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), hillM); m2.scale.set(r, h, r * 0.8); m2.position.set(x, 0, z); scene.add(m2);
  });
}

// ================= 建筑：Blender 建的原型库（gulangyu/prototypes.glb），按 OSM 轮廓挑选、缩放、摆放 =================
const LD = t => { const e = document.getElementById("loading"); if (e) e.textContent = t; console.log("[load]", t); };
LD("加载模型…");
const META = await (await fetch("gulangyu/prototypes.json?v=3")).json();
const draco = new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/");
LD("加载模型… 原型表已读");
const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync("gulangyu/prototypes.glb?v=3", e => { if (e.total) LD(`加载模型… ${Math.round(e.loaded / e.total * 100)}%`); }).catch(e => { LD("模型加载失败：" + e.message); throw e; });
LD("模型已加载，摆放房子…");
const TL = new THREE.TextureLoader(), ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const tex = (n, srgb = true) => { const t = TL.load(`gulangyu/tex/${n}.jpg?v=2`); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANISO; return t; };
const T = {}; ["plaster", "brick", "roof", "granite", "paving", "wood", "floor"].forEach(n => { T[n] = tex(n); if (!MOBILE) T[n + "_n"] = tex(n + "_n", false); });
const N = n => (MOBILE ? null : T[n + "_n"]);
const std = o => new THREE.MeshStandardMaterial(o);
const PM = {
  plaster: std({ map: T.plaster, normalMap: N("plaster"), roughness: 0.92 }),
  trim: std({ map: T.plaster, color: "#fffdf8", roughness: 0.8 }),
  brick: std({ map: T.brick, normalMap: N("brick"), roughness: 0.88 }),
  roof: std({ map: T.roof, normalMap: N("roof"), roughness: 0.78 }),
  granite: std({ map: T.granite, normalMap: N("granite"), roughness: 0.82 }),
  paving: std({ map: T.paving, roughness: 0.85 }),
  concrete: std({ map: T.paving, color: "#e9e6df", roughness: 0.9 }),
  wood: std({ map: T.wood, color: "#c09068", roughness: 0.7 }),
  shutter: std({ map: T.wood, color: "#6f9e88", roughness: 0.6 }),
  floor: std({ map: T.floor, roughness: 0.7 }),
  glass: new THREE.MeshPhysicalMaterial({ color: "#2b3539", roughness: 0.12, metalness: 0.1, envMapIntensity: 1.4, emissive: "#ffc77a", emissiveIntensity: 0 }),
  metal: std({ color: "#2a2a28", roughness: 0.5, metalness: 0.6 }),
  leaf: std({ color: "#ffffff", roughness: 0.85 }),
  trunk: std({ color: "#6e6255", roughness: 0.95 })
};
PM.trim.name = "trim";
const PARTS = {};  // 节点名 -> [{geo, mat}]
gltf.scene.updateMatrixWorld(true);
gltf.scene.children.forEach(node => {
  const list = [];
  node.traverse(o => { if (o.isMesh) list.push({ geo: o.geometry, mat: (o.material && o.material.name) || "plaster" }); });
  PARTS[node.name] = list;
});

// 最近的街巷点：决定房子正面朝哪边
const RG = new Map(), RC = 20;
D.roads.forEach(r => { for (let i = 2; i < r.p.length; i += 2) {
  const [x0, z0, x1, z1] = [r.p[i - 2], r.p[i - 1], r.p[i], r.p[i + 1]], L = Math.hypot(x1 - x0, z1 - z0);
  for (let t = 0; t <= L; t += 3) { const x = x0 + (x1 - x0) * t / (L || 1), z = z0 + (z1 - z0) * t / (L || 1), k = `${Math.floor(x / RC)},${Math.floor(z / RC)}`; if (!RG.has(k)) RG.set(k, []); RG.get(k).push([x, z, r.n || ""]); }
} });
function nearestRoad(x, z) {
  let best = null, bd = 1e9; const cx = Math.floor(x / RC), cz = Math.floor(z / RC);
  for (let r = 1; r <= 4 && !best; r++) for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) (RG.get(`${i},${j}`) || []).forEach(q => { const d = Math.hypot(q[0] - x, q[1] - z); if (d < bd) { bd = d; best = q; } });
  return best ? { x: best[0], z: best[1], n: best[2], d: bd } : null;
}
const SHOP_STREETS = /龙头路|泉州路|中华路|锦祥|市场路|福建路|晃岩路|安海路|港后路/;
const BY_KIND = {}; META.prototypes.forEach(p => { (BY_KIND[p.kind] = BY_KIND[p.kind] || []).push(p); });
const WALL_TINTS = ["#ffffff", "#ffffff", "#fbf3e4", "#f6e9d2", "#f3e0cf", "#efe2c2", "#e9dcc9", "#f4ead8", "#e7e3da", "#f2dfc9"];
function candidates(b, area, road) {
  const name = b.n || "";
  if (b.t === 6 || /堂|教/.test(name)) return area > 180 ? BY_KIND.church : BY_KIND.villa;
  if ((b.l || 0) >= 4) return BY_KIND.modern;
  if (area < 38) return BY_KIND.shed.concat(BY_KIND.house.filter(p => p.W * p.D < 60));
  if ((b.t === 2 || (road && road.d < 10 && SHOP_STREETS.test(road.n))) && area < 600 && b.o[3] > 6) return BY_KIND.shop;
  if (b.t === 3 || area > 900) return [...BY_KIND.villa.filter(p => p.W * p.D > 300), ...BY_KIND.modern.filter(p => p.floors >= 5)];
  if (area < 120) return [...BY_KIND.house, ...BY_KIND.minnan.filter(p => p.W * p.D < 120)];
  if (area < 280) return [...BY_KIND.house, ...BY_KIND.minnan, ...BY_KIND.villa.filter(p => p.W * p.D < 220), ...BY_KIND.modern.filter(p => p.floors <= 4)];
  return [...BY_KIND.villa, ...BY_KIND.minnan.filter(p => p.W * p.D > 150), ...BY_KIND.modern.filter(p => p.floors >= 4)];
}
const PLACE = new Map(); // 原型名 -> [{m: Matrix4, c: Vector3, tint}]
const plinths = [];
let nB = 0;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
D.buildings.forEach(b => {
  const [cx, cz, w, d, ang] = b.o, area = w * d, road = nearestRoad(cx, cz);
  const cands = candidates(b, area, road) || BY_KIND.house;
  const h = k => hash((b.id % 99991) * 1.37 + k);
  let best = null, bs = 1e9;
  cands.forEach((p, i) => {
    const pl = Math.max(p.W, p.D), ps = Math.min(p.W, p.D);
    const sc = Math.abs(Math.log((pl / ps) / (w / Math.max(d, 1)))) + 0.6 * Math.abs(Math.log((pl * ps) / area)) + 0.9 * hash(b.id * 0.013 + i * 7.1);
    if (sc < bs) { bs = sc; best = p; }
  });
  const p = best, longX = p.W >= p.D;
  let theta = longX ? -ang : Math.PI / 2 - ang;
  const sx = longX ? w / p.W : d / p.W, sz = longX ? d / p.D : w / p.D;
  // 正面（局部 +z）朝向最近的路
  if (road) { const fx = Math.sin(theta), fz = Math.cos(theta); if (fx * (road.x - cx) + fz * (road.z - cz) < 0) theta += Math.PI; }
  const pp = pts(b.p); let lo = 1e9, sum = 0;
  pp.forEach(([x, z]) => { const y = hAt(x, z); lo = Math.min(lo, y); sum += y; });
  const ground = Math.max(sum / pp.length, 0.4);
  const ys = THREE.MathUtils.clamp(Math.sqrt(sx * sz), 0.85, 1.12);
  _q.setFromAxisAngle(UP, theta); _s.set(sx, ys, sz); _p.set(cx, ground, cz);
  if (!PLACE.has(p.name)) PLACE.set(p.name, []);
  PLACE.get(p.name).push({ m: new THREE.Matrix4().compose(_p, _q, _s), c: new THREE.Vector3(cx, ground, cz), tint: new THREE.Color(WALL_TINTS[Math.floor(h(3) * WALL_TINTS.length)]) });
  if (ground - lo > 1.4) plinths.push(new THREE.Matrix4().compose(new THREE.Vector3(cx, lo - 0.5, cz), _q, new THREE.Vector3(w + 0.6, ground - lo + 0.3, d + 0.6)));
  nB++;
});

// 实例化：每个原型的每个材质部件各一个 InstancedMesh，近处 L0、远处 L1
const LODS = [], LOD_D = MOBILE ? 230 : 420;
function buildInstances(name, list, tintMat, lodD = null) {
  const lod = [0, 1].map(l => (PARTS[`${name}_L${l}`] || []).map(({ geo, mat }) => {
    const im = new THREE.InstancedMesh(geo, PM[mat] || PM.plaster, list.length);
    im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; im.count = 0;
    if (mat === tintMat) { list.forEach((it, i) => im.setColorAt(i, it.tint)); }
    scene.add(im); return im;
  }));
  LODS.push({ list, lod, d2: (lodD || LOD_D) ** 2 });
}
PLACE.forEach((list, name) => buildInstances(name, list, "plaster"));
{
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const im = new THREE.InstancedMesh(g, PM.granite, plinths.length); plinths.forEach((m, i) => im.setMatrixAt(i, m));
  im.castShadow = im.receiveShadow = true; scene.add(im);
}

LD("种树…");
// ================= 树：林地密、园子中等、路边和院子零散，避开房子和路 =================
const OCC = document.createElement("canvas"), OCC_S = 0.5; // 每像素 2 米
OCC.width = Math.ceil(GW * OCC_S); OCC.height = Math.ceil(GH * OCC_S);
const occCtx = OCC.getContext("2d", { willReadFrequently: true });
{
  const g = occCtx; g.setTransform(OCC_S, 0, 0, OCC_S, -GX0 * OCC_S, -GZ0 * OCC_S);
  const poly = (f, style, lw) => { g.beginPath(); for (let i = 0; i < f.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, f[i], f[i + 1]); g.closePath(); if (lw) { g.lineWidth = lw; g.strokeStyle = style; g.stroke(); } g.fillStyle = style; g.fill(); };
  g.fillStyle = "rgb(0,0,0)"; g.fillRect(GX0, GZ0, GW, GH);
  poly(D.island, "rgb(40,0,0)");
  D.areas.forEach(a => { const v = { wood: 255, park: 150, garden: 150, grass: 90 }[a.k]; if (v) poly(a.p, `rgb(${v},0,0)`); if (a.k === "water" || a.k === "beach" || a.k === "pitch") poly(a.p, "rgb(0,0,0)"); });
  g.lineCap = g.lineJoin = "round";
  D.roads.forEach(r => { g.beginPath(); for (let i = 0; i < r.p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, r.p[i], r.p[i + 1]); g.lineWidth = 5; g.strokeStyle = "rgb(0,0,255)"; g.stroke(); });
  D.buildings.forEach(b => poly(b.p, "rgb(0,0,255)", 4));
}
const OCCD = occCtx.getImageData(0, 0, OCC.width, OCC.height).data;
const occAt = (x, z) => { const i = Math.floor((x - GX0) * OCC_S), j = Math.floor((z - GZ0) * OCC_S); if (i < 0 || j < 0 || i >= OCC.width || j >= OCC.height) return [0, 255]; const k = (j * OCC.width + i) * 4; return [OCCD[k], OCCD[k + 2]]; };
const TREE_PLACE = new Map(META.trees.map(t => [t.name, []]));
const MAX_TREES = MOBILE ? 3500 : 9000;
let nT = 0;
for (let n = 0; n < 160000 && nT < MAX_TREES; n++) {
  const x = R(GX0, GX0 + GW), z = R(GZ0, GZ0 + GH), [dens, blk] = occAt(x, z);
  if (blk > 0 || dens === 0) continue;
  if (rnd() > (dens / 255) * 0.95) continue;
  const y = hAt(x, z); if (y < 1.2) continue;
  const coast = !inPoly(ISLAND, x + 25, z) || !inPoly(ISLAND, x - 25, z) || !inPoly(ISLAND, x, z + 25) || !inPoly(ISLAND, x, z - 25);
  const k = rnd();
  const name = coast && k < 0.55 ? (k < 0.3 ? "tree_palm" : "tree_palm2") : dens > 120 && k < 0.012 ? "tree_banyan" : k < 0.06 ? "tree_palm" : ["tree_broad", "tree_broad2", "tree_broad3"][Math.floor(rnd() * 3)];
  const s = name === "tree_banyan" ? R(0.9, 1.3) : R(0.75, 1.35);
  _q.setFromAxisAngle(UP, rnd() * 6.28); _s.set(s, s * R(0.9, 1.1), s); _p.set(x, y - 0.2, z);
  TREE_PLACE.get(name).push({ m: new THREE.Matrix4().compose(_p, _q, _s), c: new THREE.Vector3(x, y, z), tint: new THREE.Color().setHSL(R(0.21, 0.3), R(0.28, 0.45), R(0.2, 0.3)) });
  nT++;
}
TREE_PLACE.forEach((list, name) => list.length && buildInstances(name, list, "leaf", MOBILE ? 150 : 260));

// LOD：每隔几帧按离相机的距离把实例分到 L0 / L1

function updateLOD() {
  let sig = 0;
  LODS.forEach(({ list, lod, d2 }) => {
    let n0 = 0, n1 = 0;
    list.forEach(it => {
      const near = it.c.distanceToSquared(camera.position) < d2;
      const ims = lod[near ? 0 : 1], k = near ? n0++ : n1++;
      ims.forEach(im => { im.setMatrixAt(k, it.m); if (im.instanceColor) im.setColorAt(k, it.tint); });
      if (near) sig += 1;
    });
    lod[0].forEach(im => { im.count = n0; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; });
    lod[1].forEach(im => { im.count = n1; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; });
  });
  return sig;
}
updateLOD();
LD("完成");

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

document.getElementById("stats").textContent = `${nB.toLocaleString()} 栋建筑（${META.prototypes.length} 种 Blender 原型）· ${nT.toLocaleString()} 棵树 · ${D.roads.length} 段街巷`;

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
const PORT = [-1750, 2500, 1750];
if (innerWidth < innerHeight) { camera.fov = 56; camera.updateProjectionMatrix(); camera.position.set(...PORT); }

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
document.getElementById("bAir").onclick = () => flyTo(innerWidth < innerHeight ? PORT : HOME.p, HOME.t);
controls.addEventListener("start", () => { fly = null; });

// 标注遮挡：沿视线采样地形高度
const blocked = (a, b) => { for (let t = 0.04; t < 0.96; t += 0.04) { const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t; if (hAt(x, z) > y + 2) return true; } return false; };

// ================= 循环 =================
const tmp = new THREE.Vector3(), clock = new THREE.Clock();
let frameN = 0, lodSigN = 0;
function frame(t) {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (fly) { const k = Math.min(1, (t - fly.s) / 2200), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; camera.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.t0, fly.t1, e); if (k >= 1) fly = null; }
  controls.update();
  if (frameN % 15 === 0) { const sg = updateLOD(); if (Math.abs(sg - lodSigN) > 20) { renderer.shadowMap.needsUpdate = true; lodSigN = sg; } }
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
