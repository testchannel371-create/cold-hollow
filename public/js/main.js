import * as THREE from 'three';
import { createWorld } from '/shared/world.js';
import * as C from '/shared/constants.js';
import { GameRenderer, timeU } from './render.js';
import {
  buildForest, buildGround, buildCreek, buildCabin, buildProps, buildCar, buildLandmarks, buildItem,
  makeBeam,
} from './models.js';
import { buildMonster, buildCamper, buildFPArm, prepareCharacters, LUNGE_POSE, LOOM_POSE } from './characters.js';
import * as TX from './textures.js';
import { Footprints } from './footprints.js';
import { Sound } from './audio.js';
import * as UI from './ui.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const lerpAngle = (a, b, t) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

const INTRO = [
  'Day three. The snow has not stopped. The woodpile is almost gone.',
  'This morning the car was stripped: keys, gas, battery, spark plugs. Dragged off into the trees.',
  'Something stood outside the window all last night. Watching.',
  'Follow the trails. Find the parts. Fix the car. Get out before the fire dies.',
  'And whatever you do, keep your eyes on it.',
];

// ---------------- scene, renderer, lights ----------------
const canvas = $('game');
const scene = new THREE.Scene();
const FOG = new THREE.Color(0x070a11);
scene.fog = new THREE.FogExp2(FOG, 0.045);
scene.background = FOG;
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 700);
camera.rotation.order = 'YXZ';
scene.add(camera);
const gr = new GameRenderer(canvas, scene, camera);

scene.add(new THREE.HemisphereLight(0x46587e, 0x0d0f15, 0.32));
// soft reflections of the night sky on ice, metal and wet skin
{
  const pm = new THREE.PMREMGenerator(gr.renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vD; void main() {
      vec3 d = normalize(vD); float up = max(d.y, 0.0);
      vec3 col = mix(vec3(0.05, 0.065, 0.1), vec3(0.012, 0.016, 0.03), pow(up, 0.5));
      col += vec3(0.55, 0.6, 0.78) * pow(max(dot(d, normalize(vec3(-0.35, 0.75, -0.55))), 0.0), 30.0) * 0.8;
      col = mix(vec3(0.02, 0.022, 0.03), col, step(-0.05, d.y));
      gl_FragColor = vec4(col, 1.0); }`,
  })));
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 1.2;
  pm.dispose();
}
const moonDir = new THREE.Vector3(-0.35, 0.75, -0.55).normalize();
const moon = new THREE.DirectionalLight(0xa4b6e6, 0.62);
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 320 });
moon.shadow.bias = -0.0008;
moon.shadow.normalBias = 0.04;
scene.add(moon, moon.target);

// sky: dark gradient, drifting clouds and a moon glowing through them
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(500, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uMoon: { value: moonDir }, uHorizon: { value: FOG.clone() }, uZenith: { value: new THREE.Color(0x010204) } },
    vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uMoon, uHorizon, uZenith; varying vec3 vDir;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n(p); p *= 2.1; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uZenith, pow(up, 0.45));
        vec2 p = d.xz / (d.y + 0.3) * 1.4 + vec2(uTime * 0.012, uTime * 0.005);
        float c = smoothstep(0.35, 0.85, fbm(p));
        float md = max(dot(d, uMoon), 0.0);
        vec3 glow = vec3(0.55, 0.62, 0.8) * (pow(md, 18.0) * 0.18 + pow(md, 400.0) * 1.5);
        col += glow * (1.0 - c * 0.75);
        col = mix(col, col * 0.7 + vec3(0.025, 0.03, 0.04) * (0.4 + pow(md, 6.0) * 2.0), c * step(0.0, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  }),
);
sky.frustumCulled = false;
scene.add(sky);

// your flashlight: the hand holding it, the light, and a faint visible beam
let fp = buildFPArm('#4f9fe0');
camera.add(fp.group);
const flash = new THREE.SpotLight(0xfff1dc, 0, 55, 0.42, 0.45, 1.25);
flash.position.set(0.2, -0.17, -0.6);
flash.target.position.set(0.05, -0.45, -12);
flash.castShadow = true;
flash.shadow.camera.near = 0.2;
flash.shadow.camera.far = 50;
flash.shadow.bias = -0.0004;
flash.shadow.normalBias = 0.02;
camera.add(flash, flash.target);
const ownBeam = makeBeam(10, 0.38, 0.016);
ownBeam.rotation.x = Math.PI / 2;
ownBeam.position.copy(flash.position);
camera.add(ownBeam);

const remoteLights = [];
for (let i = 0; i < C.MAX_PLAYERS - 1; i++) {
  const l = new THREE.SpotLight(0xfff1dc, 0, 40, 0.42, 0.45, 1.25);
  scene.add(l, l.target);
  remoteLights.push({ light: l, owner: null });
}

// ---------------- snow: soft flakes that light up in your flashlight ----------------
const snow = (() => {
  const N = 3500, BOX = 50, H = 26;
  const pos = new Float32Array(N * 3), spd = new Float32Array(N), size = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * BOX;
    pos[i * 3 + 1] = Math.random() * H;
    pos[i * 3 + 2] = (Math.random() - 0.5) * BOX;
    spd[i] = 0.6 + Math.random() * 0.9;
    size[i] = 0.025 + Math.random() * 0.045;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const u = {
    uTex: { value: TX.flake() }, uScale: { value: 400 }, uFlashPos: { value: new THREE.Vector3() }, uFlashDir: { value: new THREE.Vector3(0, 0, -1) },
    uFlashOn: { value: 0 }, uHide: { value: new THREE.Vector4() }, uHideTop: { value: -1e9 },
  };
  const m = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uScale, uFlashOn, uHideTop; uniform vec3 uFlashPos, uFlashDir; uniform vec4 uHide;
      attribute float aSize; varying float vLight; varying float vAlpha;
      void main() {
        vec3 p = position;
        if (p.x > uHide.x && p.x < uHide.z && p.z > uHide.y && p.z < uHide.w && p.y < uHideTop) p.y -= 5000.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = -mv.z;
        gl_PointSize = clamp(aSize * uScale / max(dist, 0.1), 1.0, 9.0);
        vec3 toP = p - uFlashPos; float dl = length(toP);
        float cone = smoothstep(0.88, 0.97, dot(toP / max(dl, 0.001), uFlashDir)) * uFlashOn * clamp(1.0 - dl / 24.0, 0.0, 1.0);
        vLight = 0.16 + cone * 3.2;
        vAlpha = smoothstep(0.3, 1.5, dist) * (1.0 - smoothstep(22.0, 34.0, dist));
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex; varying float vLight; varying float vAlpha;
      void main() {
        float a = texture2D(uTex, gl_PointCoord).a * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * vLight, a);
      }`,
  });
  const points = new THREE.Points(g, m);
  points.frustumCulled = false;
  scene.add(points);
  return {
    u,
    update(dt, c, t) {
      const wx = 0.9 + Math.sin(t * 0.17) * 0.9, wz = 0.35 + Math.sin(t * 0.11) * 0.3;
      for (let i = 0; i < N; i++) {
        const k = i * 3, s = spd[i];
        pos[k] += (wx * s * 0.7 + Math.sin(t * 1.3 + i) * 0.3) * dt;
        pos[k + 1] -= s * dt;
        pos[k + 2] += (wz * s * 0.7 + Math.cos(t * 1.1 + i * 0.7) * 0.3) * dt;
        const rx = pos[k] - c.x, ry = pos[k + 1] - c.y, rz = pos[k + 2] - c.z;
        if (rx > BOX / 2) pos[k] -= BOX; else if (rx < -BOX / 2) pos[k] += BOX;
        if (rz > BOX / 2) pos[k + 2] -= BOX; else if (rz < -BOX / 2) pos[k + 2] += BOX;
        if (ry < -H / 3) pos[k + 1] += H; else if (ry > (H * 2) / 3) pos[k + 1] -= H;
      }
      g.attributes.position.needsUpdate = true;
    },
    setShelter(x0, z0, x1, z1, top) { u.uHide.value.set(x0, z0, x1, z1); u.uHideTop.value = top; },
  };
})();

// ---------------- ground mist: soft drifting banks that glow in your flashlight ----------------
const mist = (() => {
  const N = 90, BOX = 76;
  const plane = new THREE.PlaneGeometry(1, 1);
  const u = {
    uTex: { value: TX.mistTex() }, uOpacity: { value: 0.12 },
    uFlashPos: { value: new THREE.Vector3() }, uFlashDir: { value: new THREE.Vector3(0, 0, -1) }, uFlashOn: { value: 0 },
  };
  const m = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      uniform vec3 uFlashPos, uFlashDir; uniform float uFlashOn;
      varying vec2 vUv; varying float vA; varying float vLit;
      void main() {
        vUv = uv;
        vec3 center = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float size = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
        vec3 right = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
        vec3 wp = center + right * position.x * size + vec3(0.0, 1.0, 0.0) * position.y * size * 0.42;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        vA = smoothstep(1.5, 7.0, d) * (1.0 - smoothstep(28.0, 42.0, d));
        vec3 toP = wp - uFlashPos; float dl = length(toP);
        vLit = 0.22 + smoothstep(0.84, 0.97, dot(toP / max(dl, 0.001), uFlashDir)) * uFlashOn * clamp(1.0 - dl / 22.0, 0.0, 1.0) * 2.2;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex; uniform float uOpacity;
      varying vec2 vUv; varying float vA; varying float vLit;
      void main() {
        float a = texture2D(uTex, vUv).a * vA * uOpacity;
        if (a < 0.003) discard;
        gl_FragColor = vec4(vec3(0.58, 0.63, 0.72) * vLit, a);
      }`,
  });
  const im = new THREE.InstancedMesh(plane, m, N);
  im.frustumCulled = false;
  im.renderOrder = 4;
  const pts = [];
  for (let i = 0; i < N; i++) pts.push({ x: (Math.random() - 0.5) * BOX, z: (Math.random() - 0.5) * BOX, s: 7 + Math.random() * 9, lift: Math.random() * 0.8 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
  scene.add(im);
  return {
    u,
    update(dt, cam, t) {
      if (!world) return;
      const c = world.cabin;
      for (let i = 0; i < N; i++) {
        const p = pts[i];
        p.x += (0.35 + Math.sin(t * 0.07 + i) * 0.15) * dt;
        p.z += 0.12 * dt;
        if (p.x - cam.x > BOX / 2) p.x -= BOX; else if (p.x - cam.x < -BOX / 2) p.x += BOX;
        if (p.z - cam.z > BOX / 2) p.z -= BOX; else if (p.z - cam.z < -BOX / 2) p.z += BOX;
        // never inside the cabin
        const inside = Math.abs(p.x - c.x) < c.hx + 3 && Math.abs(p.z - c.z) < c.hz + 4;
        const s = inside ? 0.0001 : p.s;
        pv.set(p.x, world.height(p.x, p.z) + s * 0.12 + p.lift, p.z);
        m4.compose(pv, q, sv.set(s, s, s));
        im.setMatrixAt(i, m4);
      }
      im.instanceMatrix.needsUpdate = true;
    },
  };
})();

// ---------------- breath vapour ----------------
const puffs = [];
for (let i = 0; i < 28; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.puff(), transparent: true, depthWrite: false, opacity: 0 }));
  s.material.color.setRGB(0.55, 0.6, 0.7);
  s.visible = false;
  scene.add(s);
  puffs.push({ s, life: 1, vel: new THREE.Vector3() });
}
function puff(pos, dir) {
  const p = puffs.find((q) => q.life >= 1);
  if (!p) return;
  p.life = 0;
  p.s.position.copy(pos);
  p.vel.set(dir.x * 0.35 + 0.15, 0.22, dir.z * 0.35 + 0.08);
  p.s.visible = true;
}
function updatePuffs(dt) {
  for (const p of puffs) {
    if (p.life >= 1) continue;
    p.life = Math.min(1, p.life + dt / 1.8);
    p.s.position.addScaledVector(p.vel, dt);
    p.s.scale.setScalar(0.1 + p.life * 0.55);
    p.s.material.opacity = 0.14 * (1 - p.life);
    if (p.life >= 1) p.s.visible = false;
  }
}

// ---------------- settings ----------------
const settings = {
  sens: +(localStorage.getItem('ch_sens') || 1),
  bright: +(localStorage.getItem('ch_bright') || 1.1),
  vol: +(localStorage.getItem('ch_vol') ?? 0.8),
  quality: localStorage.getItem('ch_quality') || 'high',
  retro: localStorage.getItem('ch_retro') === '1',
};
const sound = new Sound();
sound.setVolume(settings.vol);

function applyGraphics() {
  gr.apply(settings.quality, settings.retro);
  gr.renderer.toneMappingExposure = settings.bright;
  const q = settings.quality;
  moon.castShadow = q === 'high' && !settings.retro;
  const fsize = q === 'low' ? 512 : 1024;
  if (flash.shadow.mapSize.x !== fsize) {
    flash.shadow.mapSize.set(fsize, fsize);
    flash.shadow.map?.dispose();
    flash.shadow.map = null;
  }
  if (cabinObj) {
    for (const l of [cabinObj.light, cabinObj.porchLight]) {
      l.castShadow = q !== 'low';
      l.shadow.needsUpdate = true;
    }
  }
  snow.u.uScale.value = innerHeight * gr.pixelRatio() * 0.5;
}

for (const id of ['sens', 'bright', 'vol', 'quality', 'retro']) {
  const input = $(id);
  if (input.type === 'checkbox') input.checked = settings[id];
  else input.value = settings[id];
  input.addEventListener(input.type === 'range' ? 'input' : 'change', () => {
    settings[id] = input.type === 'checkbox' ? input.checked : input.type === 'range' ? +input.value : input.value;
    localStorage.setItem(`ch_${id}`, input.type === 'checkbox' ? (input.checked ? '1' : '0') : input.value);
    if (id === 'vol') sound.setVolume(settings.vol);
    if (id === 'bright') gr.renderer.toneMappingExposure = settings.bright;
    if (id === 'quality' || id === 'retro') applyGraphics();
  });
}

// ---------------- state ----------------
let world = null, worldGroup = null, forestObj = null, cabinObj = null, carObj = null, lmObj = null, monster = null;
const itemsGroup = new THREE.Group();
const decals = new THREE.Group();
const prints = new Footprints(scene);
const remotesGroup = new THREE.Group();
scene.add(itemsGroup, decals, remotesGroup);

const items = new Map();
const remotes = new Map();
const roster = new Map();
const me = { id: null, name: '', color: '#4f9fe0', ready: false, inGame: false, alive: false };
const player = { x: 0, z: 0, y: 0, yaw: 0, pitch: 0, stamina: 1, staminaLock: false, battery: 1, flOn: true, bob: 0, stepAcc: 0, moving: false, sprint: false, speed: 0 };
let phase = 'title'; // title | lobby | playing | ended
let lobbyCode = '', hostId = null;
let installed = new Set();
let engineT = -1, fireLife = 1, elapsed = 0;
let monsterState = null, monsterMoveAcc = 0;
let seenByMe = false, watchers = [];
let mapOpen = false, mapTimer = 0;
let fearS = 0, stareT = 0, shock = 0, blinkT = 0, lastSting = -99, shakeT = 0;
let jumpscare = null;
let specId = null, specYaw = 0;
let locked = false, chatOpen = false, settingsOpen = false, begun = false;
let lastSend = 0, lastUse = 0, hudTimer = 0, compassTimer = 0;
let breathT = 2, whisperT = 10, scareT = 30;
const sway = { x: 0, y: 0 };
const keys = {};

// ---------------- world building ----------------
function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
}

function buildWorldScene(seed, variant = 0) {
  if (worldGroup) { scene.remove(worldGroup); disposeTree(worldGroup); }
  world = createWorld(seed, variant);
  scene.fog.density = world.variant.fog;
  worldGroup = new THREE.Group();
  forestObj = buildForest(world);
  const groundObj = buildGround(world);
  prints.setGround(groundObj.userData.heightAt);
  prints.clear();
  worldGroup.add(groundObj, buildCreek(world), forestObj, buildProps(world));
  mist.u.uOpacity.value = { marsh: 0.2, thicket: 0.15, burn: 0.14 }[world.variant.id] ?? 0.11;
  cabinObj = buildCabin(world);
  carObj = buildCar(world);
  lmObj = buildLandmarks(world);
  monster = buildMonster();
  monster.group.visible = false;
  worldGroup.add(cabinObj.group, carObj.group, lmObj.group, monster.group);
  scene.add(worldGroup);
  const c = world.cabin;
  snow.setShelter(c.x - c.hx - 0.6, c.z - c.hz - 2.9, c.x + c.hx + 0.6, c.z + c.hz + 0.6, cabinObj.roofTop + 0.5);
  sound.setFirePos(cabinObj.firePos.x, cabinObj.firePos.y, cabinObj.firePos.z);
  UI.prepareMap(world);
  applyGraphics();
}

function clearRound() {
  prints.clear();
  for (const r of remotes.values()) removeRemote(r.id);
  for (const it of items.values()) if (it.mesh) { itemsGroup.remove(it.mesh); disposeTree(it.mesh); }
  items.clear();
  while (decals.children.length) { const d = decals.children.pop(); disposeTree(d); }
  for (const s of remoteLights) { s.owner = null; s.light.intensity = 0; }
  monsterState = null;
  jumpscare = null;
  sound.setCreatureBreath(0, 0, 0, 0);
}

function placeItemMesh(it) {
  if (!it.mesh) {
    it.mesh = buildItem(it.type);
    it.mesh.rotation.y = (it.id * 1.7) % 6.28;
    itemsGroup.add(it.mesh);
  }
  it.mesh.position.set(it.x, world.height(it.x, it.z) + 0.02, it.z);
  it.mesh.visible = it.state === 'ground';
}

function addBlood(x, z) {
  const m = new THREE.MeshStandardMaterial({ color: 0x2a0303, roughness: 0.25 });
  const g = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Mesh(new THREE.CircleGeometry(0.2 + Math.random() * 0.6, 12), m);
    s.rotation.x = -Math.PI / 2;
    s.position.set((Math.random() - 0.5) * 1.6, 0.03 + i * 0.002, (Math.random() - 0.5) * 1.6);
    g.add(s);
  }
  // their flashlight, still on, lying in the snow
  const torch = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.22, 10), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.6, roughness: 0.4 }));
  torch.rotation.set(Math.PI / 2, 0, rnd(0, 6));
  torch.position.set(0.6, 0.05, 0.3);
  g.add(torch);
  g.position.set(x, world.height(x, z), z);
  decals.add(g);
}

// ---------------- remote campers ----------------
function createRemote(p) {
  const model = buildCamper(p.color || '#cccccc', p.name || '???');
  remotesGroup.add(model.group);
  const r = {
    id: p.id, name: p.name, color: p.color, model, pos: new THREE.Vector3(),
    tx: 0, ty: 0, tz: 0, yaw: 0, tyaw: 0, pitch: 0, fl: false, alive: p.alive !== false,
    speed: 0, sm: 0, stepAcc: 0, init: false, slot: null, breath: Math.random() * 3,
  };
  remotes.set(p.id, r);
  return r;
}

function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  remotesGroup.remove(r.model.group);
  disposeTree(r.model.group);
  if (r.slot) { r.slot.owner = null; r.slot.light.intensity = 0; }
  remotes.delete(id);
}

const nameOf = (id) => (id === me.id ? 'You' : roster.get(id)?.name || 'Someone');

// ---------------- networking ----------------
let ws;
function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    onMessage(m);
  };
  ws.onclose = () => UI.show('conn');
}

function onMessage(m) {
  switch (m.t) {
    case 'hello': me.id = m.id; break;
    case 'error': $('titleMsg').textContent = m.msg; break;
    case 'joined':
      me.color = m.color; me.name = m.name; lobbyCode = m.code;
      $('titleMsg').textContent = '';
      showLobby();
      break;
    case 'left_room': if (phase !== 'title') showTitle(); break;
    case 'lobby':
      hostId = m.host;
      lobbyCode = m.code;
      UI.setLobby(m.players, me.id, m.phase, m.host, m.code);
      me.ready = !!m.players.find((p) => p.id === me.id)?.ready;
      if ((m.phase === 'lobby' || m.phase === 'countdown') && (phase === 'playing' || phase === 'ended')) showLobby();
      break;
    case 'countdown': startCountdown(m.n); break;
    case 'start': startRound(m); break;
    case 's': onSnapshot(m); break;
    case 'ev': onEvent(m); break;
    case 'end': endRound(m); break;
    case 'chat': UI.chatLine(m.name, m.color, m.msg, m.dead); break;
  }
}

let countdownTimer = null;
function startCountdown(n) {
  clearInterval(countdownTimer);
  let k = n;
  $('countdown').textContent = k;
  UI.show('countdown');
  countdownTimer = setInterval(() => {
    k--;
    if (k <= 0) { clearInterval(countdownTimer); UI.show('countdown', false); return; }
    $('countdown').textContent = k;
  }, 1000);
}

// ---------------- screens ----------------
function hideGameUI() {
  toggleMap(false);
  if (document.pointerLockElement) document.exitPointerLock();
  UI.show('hud', false);
  UI.show('endScreen', false);
  UI.show('intro', false);
  UI.show('pauseMenu', false);
  UI.show('countdown', false);
  const u = gr.u;
  u.uRed.value = 0; u.uBlack.value = 0; u.uFlash.value = 0; u.uFear.value = 0; u.uPulse.value = 0;
  fearS = 0; stareT = 0;
}
function showTitle() {
  phase = 'title';
  clearRound();
  hideGameUI();
  me.inGame = false; me.alive = false;
  UI.show('lobbyScreen', false);
  UI.show('titleScreen');
}
function showLobby() {
  phase = 'lobby';
  clearRound();
  hideGameUI();
  me.inGame = false; me.alive = false;
  UI.show('titleScreen', false);
  UI.show('lobbyScreen');
  $('lobbyCode').textContent = lobbyCode;
}
function openSettings(on) {
  settingsOpen = on;
  UI.show('settingsPanel', on);
  updateOverlays();
}

function startRound(m) {
  clearInterval(countdownTimer);
  UI.show('countdown', false);
  if (!world || world.seed !== m.seed || world.variantIndex !== m.variant) buildWorldScene(m.seed, m.variant);
  clearRound();
  roster.clear();
  for (const p of m.players) roster.set(p.id, { ...p });
  for (const p of m.players) if (p.id !== me.id && p.inGame) createRemote(p);
  for (const it of m.items) {
    const item = { ...it, mesh: null };
    items.set(it.id, item);
    placeItemMesh(item);
  }
  installed = new Set(m.installed);
  engineT = m.engine;
  elapsed = m.elapsed;
  carObj.setHeadlights(engineT >= 0);
  me.inGame = m.you.inGame;
  me.alive = m.you.alive;
  Object.assign(player, { x: m.you.x, z: m.you.z, yaw: m.you.yaw, pitch: 0, stamina: 1, staminaLock: false, battery: 1, flOn: true, stepAcc: 0 });
  player.y = world.height(player.x, player.z);
  specYaw = player.yaw;
  camera.position.set(player.x, player.y + C.EYE_HEIGHT, player.z);
  // the hand holding your flashlight wears your jacket colour
  camera.remove(fp.group);
  disposeTree(fp.group);
  fp = buildFPArm(me.color);
  camera.add(fp.group);
  phase = m.ended ? 'ended' : 'playing';
  begun = false;
  fearS = 0; stareT = 0; shock = 0; blinkT = 0;
  UI.show('titleScreen', false);
  UI.show('lobbyScreen', false);
  UI.show('endScreen', false);
  UI.show('hud');
  UI.show('spectate', !me.alive);
  if (me.inGame && elapsed < 5) {
    UI.showLocation(world.variant.name, m.round);
    setTimeout(() => phase === 'playing' && UI.showIntro(INTRO), 2600);
  }
  sendFov();
  updateOverlays();
  refreshHud();
}

function endRound(m) {
  phase = 'ended';
  updateOverlays();
  setTimeout(() => {
    if (phase !== 'ended') return;
    if (document.pointerLockElement) document.exitPointerLock();
    UI.showEnd(m);
  }, jumpscare ? JS_END * 1000 + 200 : 600);
}

function onSnapshot(m) {
  if (phase !== 'playing') return;
  elapsed = m.e; fireLife = m.f; engineT = m.en;
  const present = new Set();
  for (const a of m.p) {
    const [id, x, y, z, yaw, pitch, fl, alive, , speed] = a;
    present.add(id);
    const ro = roster.get(id);
    if (ro) ro.alive = !!alive;
    if (id === me.id) continue;
    let r = remotes.get(id);
    if (!r) r = createRemote({ id, name: ro?.name, color: ro?.color, alive: !!alive });
    r.tx = x; r.ty = y; r.tz = z; r.tyaw = yaw; r.pitch = pitch;
    r.fl = !!fl; r.alive = !!alive; r.speed = speed || 0;
    if (!r.init) { r.pos.set(x, y, z); r.yaw = yaw; r.init = true; }
  }
  for (const id of [...remotes.keys()]) if (!present.has(id)) removeRemote(id);
  if (m.m) {
    const [x, z, yaw, pose, moving] = m.m;
    if (monsterState && moving) {
      const d = Math.hypot(x - monsterState.x, z - monsterState.z);
      if (d < 3) monsterMoveAcc += d;
    }
    monsterState = { x, z, yaw, pose, moving: !!moving };
  } else {
    monsterState = null;
  }
  seenByMe = m.sb.includes(me.id);
  watchers = m.sb;
}

function onEvent(m) {
  const it = m.item != null ? items.get(m.item) : null;
  switch (m.k) {
    case 'pickup':
      if (!it) return;
      it.state = 'carried'; it.carrier = m.by;
      placeItemMesh(it);
      if (m.by === me.id) sound.chime();
      UI.note(`${nameOf(m.by)} found the ${C.PART_NAMES[it.type]}`, 4.5, 'good');
      break;
    case 'cells':
      if (!it) return;
      it.state = 'used';
      placeItemMesh(it);
      if (m.by === me.id) {
        player.battery = Math.min(1, player.battery + 0.6);
        sound.chime();
        UI.note('Fresh batteries. Flashlight recharged.', 3.5, 'good');
      }
      break;
    case 'drop':
      if (!it) return;
      it.state = 'ground'; it.carrier = null; it.x = m.x; it.z = m.z;
      placeItemMesh(it);
      UI.note(`The ${C.PART_NAMES[it.type]} was dropped in the snow.`, 4.5);
      break;
    case 'install':
      if (!it) return;
      it.state = 'installed'; it.carrier = null;
      installed.add(it.type);
      placeItemMesh(it);
      sound.clank(world.car.x, world.height(world.car.x, world.car.z) + 1, world.car.z);
      UI.note(`${C.PART_NAMES[it.type]} installed (${m.n}/${C.PART_TYPES.length})`, 4.5, 'good');
      if (m.n === C.PART_TYPES.length) UI.note('The car is ready. Get everyone to it and start the engine.', 7, 'good');
      break;
    case 'engine':
      engineT = m.d;
      carObj.setHeadlights(true);
      sound.engine(world.car.x, world.height(world.car.x, world.car.z) + 1, world.car.z, m.d);
      UI.note(`${nameOf(m.by)} started the engine. Everyone to the car, NOW.`, 6, 'bad');
      break;
    case 'death': {
      const ro = roster.get(m.id);
      if (ro) ro.alive = false;
      addBlood(m.x, m.z);
      if (m.id === me.id) startJumpscare(m);
      else {
        const r = remotes.get(m.id);
        if (r) r.alive = false;
        sound.distantScream(m.x, world.height(m.x, m.z) + 1.5, m.z);
        UI.note(`${nameOf(m.id)} was taken.`, 5, 'bad');
      }
      break;
    }
    case 'blink':
      if (me.alive) { blinkT = m.d; sound.blink(); }
      break;
    case 'fireout':
      UI.note('The fireplace has gone out. The cabin is not safe anymore.', 7, 'bad');
      break;
    case 'spawn':
      sound.wail(m.x, world.height(m.x, m.z) + 3, m.z);
      UI.note('Something is moving out in the trees.', 5, 'bad');
      break;
    case 'knock':
      sound.knock(m.x, world.height(m.x, m.z) + 1.4, m.z);
      if (world.inCabin(player.x, player.z)) shakeT = 0.25;
      break;
    case 'left':
      roster.delete(m.id);
      removeRemote(m.id);
      if (m.name) UI.note(`${m.name} left.`, 3.5);
      break;
  }
}

function sendFov() {
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  send({ t: 'fov', h: tv * camera.aspect, v: tv });
}

// ---------------- input ----------------
let dragLook = false, lastUnlock = 0;
function enableDragLook() {
  if (!dragLook) UI.note('Mouse capture is unavailable here: hold the left mouse button and drag to look.', 7);
  dragLook = true;
  locked = true;
  updateOverlays();
}
function lock() {
  if (document.pointerLockElement === canvas) return;
  const wait = 1100 - (performance.now() - lastUnlock);
  if (wait > 0 && !dragLook) { setTimeout(lock, wait); return; } // browsers refuse an instant re-lock
  if (dragLook) { locked = true; updateOverlays(); return; }
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => enableDragLook());
  } catch { enableDragLook(); }
}
document.addEventListener('pointerlockerror', () => enableDragLook());
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  if (locked) dragLook = false;
  else { lastUnlock = performance.now(); for (const k in keys) keys[k] = false; }
  updateOverlays();
});

function updateOverlays() {
  if (locked) begun = true;
  const paused = phase === 'playing' && !locked && !chatOpen && !settingsOpen;
  UI.show('pauseMenu', paused && begun);
  UI.show('clickStart', paused && !begun);
}

canvas.addEventListener('click', () => {
  if (phase !== 'playing') return;
  if (!locked) { lock(); return; }
  if (!me.alive && !jumpscare) cycleSpectate();
});
document.addEventListener('mousemove', (e) => {
  if (!locked || phase !== 'playing' || !me.alive || jumpscare) return;
  if (dragLook && !(e.buttons & 1)) return;
  const k = 0.0022 * settings.sens;
  player.yaw -= e.movementX * k;
  player.pitch = clamp(player.pitch - e.movementY * k, -1.45, 1.45);
  sway.x = clamp(sway.x - e.movementX * 0.00035, -0.05, 0.05);
  sway.y = clamp(sway.y + e.movementY * 0.00035, -0.04, 0.04);
});

function openChat() {
  chatOpen = true;
  for (const k in keys) keys[k] = false;
  UI.show('chatInput');
  $('chatInput').value = '';
  setTimeout(() => $('chatInput').focus(), 0);
}
function closeChat() {
  chatOpen = false;
  UI.show('chatInput', false);
  $('chatInput').blur();
  updateOverlays();
}
$('chatInput').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    const msg = $('chatInput').value.trim();
    if (msg) send({ t: 'chat', msg });
    closeChat();
  } else if (e.key === 'Escape') closeChat();
});

document.addEventListener('keydown', (e) => {
  const ae = document.activeElement;
  if (ae && (ae.id === 'chatInput' || ae.id === 'nameInput' || ae.id === 'codeInput')) return;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT')) ae.blur();
  if (e.code === 'Tab') e.preventDefault();
  if (e.code === 'Escape' && settingsOpen) { openSettings(false); return; }
  if (phase !== 'playing') return;
  if (e.code === 'Escape' && dragLook && locked) { locked = false; updateOverlays(); return; }
  if (!locked) return;
  if (e.code === 'KeyT' || e.code === 'Enter') { e.preventDefault(); openChat(); return; }
  if (e.code === 'KeyM' && !e.repeat) { toggleMap(); return; }
  keys[e.code] = true;
  if (!me.alive) return;
  if (e.code === 'KeyF' && !e.repeat) {
    if (player.battery > 0) player.flOn = !player.flOn;
    if (sound.ctx) sound.click(sound.master, 0.15, 3000);
  }
  if (e.code === 'KeyE' && !e.repeat) {
    const t = performance.now();
    if (t - lastUse > 250) { lastUse = t; send({ t: 'use' }); }
  }
});
document.addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('resize', () => { gr.resize(); snow.u.uScale.value = innerHeight * gr.pixelRatio() * 0.5; sendFov(); });

// ---------------- menu wiring ----------------
$('nameInput').value = localStorage.getItem('ch_name') || '';
const myName = () => {
  const n = $('nameInput').value.trim();
  localStorage.setItem('ch_name', n);
  return n;
};
$('createBtn').addEventListener('click', () => { sound.init(); $('titleMsg').textContent = ''; send({ t: 'create', name: myName() }); });
function doJoin() {
  sound.init();
  const code = $('codeInput').value.replace(/\D/g, '');
  if (code.length !== 4) { $('titleMsg').textContent = 'Lobby codes are 4 digits.'; return; }
  send({ t: 'join', name: myName(), code });
}
$('joinBtn').addEventListener('click', doJoin);
$('codeInput').addEventListener('input', () => { $('codeInput').value = $('codeInput').value.replace(/\D/g, '').slice(0, 4); });
$('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
$('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('createBtn').click(); });
$('readyBtn').addEventListener('click', () => { sound.init(); send({ t: 'ready', v: !me.ready }); });
$('leaveLobbyBtn').addEventListener('click', () => { send({ t: 'leave' }); showTitle(); });
$('titleSettingsBtn').addEventListener('click', () => openSettings(true));
$('lobbySettingsBtn').addEventListener('click', () => openSettings(true));
$('pauseSettingsBtn').addEventListener('click', () => openSettings(true));
$('settingsBack').addEventListener('click', () => openSettings(false));
$('resumeBtn').addEventListener('click', () => { sound.init(); lock(); });
$('leaveGameBtn').addEventListener('click', () => { send({ t: 'leave' }); showTitle(); });

// ---------------- gameplay updates ----------------
function updateLocal(dt, t) {
  let ix = 0, iz = 0;
  if (!chatOpen && locked) {
    if (keys.KeyW || keys.ArrowUp) iz -= 1;
    if (keys.KeyS || keys.ArrowDown) iz += 1;
    if (keys.KeyA || keys.ArrowLeft) ix -= 1;
    if (keys.KeyD || keys.ArrowRight) ix += 1;
  }
  const len = Math.hypot(ix, iz);
  player.moving = len > 0;
  const wantSprint = (keys.ShiftLeft || keys.ShiftRight) && player.moving && iz < 0;
  const sprinting = (player.sprint = wantSprint && !player.staminaLock && player.stamina > 0);
  if (sprinting) {
    player.stamina -= dt / 6;
    if (player.stamina <= 0) { player.stamina = 0; player.staminaLock = true; }
  } else {
    player.stamina = Math.min(1, player.stamina + dt / (player.moving ? 6 : 3.5));
    if (player.staminaLock && player.stamina > 0.35) player.staminaLock = false;
  }
  let speed = sprinting ? C.SPRINT_SPEED : C.WALK_SPEED;
  if (iz > 0) speed *= 0.8;
  let moved = 0;
  if (len > 0) {
    const cy = Math.cos(player.yaw), sy = Math.sin(player.yaw);
    const dx = ((ix * cy + iz * sy) / len) * speed * dt;
    const dz = ((-ix * sy + iz * cy) / len) * speed * dt;
    let { x, z } = world.collide(player.x + dx, player.z + dz, C.PLAYER_RADIUS);
    if (monsterState) {
      const mx = x - monsterState.x, mz = z - monsterState.z, d = Math.hypot(mx, mz), rr = 0.8;
      if (d < rr && d > 1e-4) { x = monsterState.x + (mx / d) * rr; z = monsterState.z + (mz / d) * rr; }
    }
    moved = Math.hypot(x - player.x, z - player.z);
    player.x = x; player.z = z;
  }
  player.speed = moved / Math.max(dt, 1e-4);
  player.y = world.height(player.x, player.z);
  player.stepAcc += moved;
  const indoor = world.inCabin(player.x, player.z);
  if (player.stepAcc > (sprinting ? 1.9 : 1.45)) { player.stepAcc = 0; sound.footstep(sprinting, indoor); }
  if (!indoor) prints.track('me', player.x, player.z, 'boot');
  player.bob += moved * 2.6;
  const mv = player.moving ? 1 : 0;
  const bob = Math.sin(player.bob) * 0.045 * mv;
  shakeT = Math.max(0, shakeT - dt);
  const shake = shakeT * 0.1;
  camera.position.set(player.x + (Math.random() - 0.5) * shake, player.y + C.EYE_HEIGHT + bob, player.z + (Math.random() - 0.5) * shake);
  camera.rotation.set(player.pitch, player.yaw, Math.sin(player.bob * 0.5) * 0.008 * mv);

  // the hand: bobs with your steps, lags behind the mouse, drops when you run
  sway.x *= Math.exp(-dt * 8); sway.y *= Math.exp(-dt * 8);
  const run = sprinting ? 1 : 0;
  fp.group.visible = true;
  fp.group.position.set(
    fp.rest.x + sway.x + Math.sin(player.bob * 0.5) * 0.014 * mv,
    fp.rest.y + sway.y - Math.abs(Math.cos(player.bob * 0.5)) * 0.012 * mv - run * 0.06 + Math.sin(t * 1.6) * 0.003,
    fp.rest.z,
  );
  fp.group.rotation.set(-run * 0.35 + sway.y * 2, sway.x * 3, sway.x * 2);

  if (player.flOn) {
    player.battery = Math.max(0, player.battery - dt / 260);
    if (player.battery <= 0) player.flOn = false;
  }
  let flick = 1;
  if (player.battery < 0.15) flick = Math.random() < 0.12 ? 0.08 : 1;
  else if (fearS > 0.65 && Math.random() < 0.05) flick = 0.1;
  const power = player.flOn ? flick * (0.55 + 0.45 * Math.min(1, player.battery * 4)) : 0;
  flash.intensity = 16 * power;
  ownBeam.visible = power > 0.2;
  fp.lensM.color.setRGB(3 * power + 0.03, 2.8 * power + 0.03, 2.4 * power + 0.03);

  // breath: faster when you run or you are scared
  breathT -= dt;
  if (breathT <= 0) {
    const hard = sprinting || player.stamina < 0.4 || fearS > 0.6;
    breathT = hard ? rnd(0.9, 1.3) : rnd(2.8, 3.8);
    const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    if (!indoor || fireLife <= 0) puff(camera.position.clone().addScaledVector(fwd, 0.35).add(new THREE.Vector3(0, -0.1, 0)), fwd);
    if (hard) sound.playerBreath(sprinting ? 0.5 : 0.35);
  }
}

function cycleSpectate() {
  const alive = [...remotes.values()].filter((r) => r.alive);
  if (!alive.length) return;
  const i = alive.findIndex((r) => r.id === specId);
  specId = alive[(i + 1) % alive.length].id;
}

function updateSpectator(dt, t) {
  flash.intensity = 0;
  ownBeam.visible = false;
  fp.group.visible = false;
  let target = remotes.get(specId);
  if (!target || !target.alive) {
    target = [...remotes.values()].find((r) => r.alive) || null;
    specId = target ? target.id : null;
  }
  if (target) {
    specYaw = lerpAngle(specYaw, target.yaw, 1 - Math.exp(-dt * 5));
    const fx = -Math.sin(specYaw), fz = -Math.cos(specYaw);
    const want = new THREE.Vector3(target.pos.x - fx * 2.6, target.pos.y + C.EYE_HEIGHT + 0.5, target.pos.z - fz * 2.6);
    camera.position.lerp(want, 1 - Math.exp(-dt * 6));
    camera.rotation.set(-0.15 + target.pitch * 0.4, specYaw, 0);
    $('spectate').textContent = `You were taken. Watching ${target.name} (click for next)`;
  } else {
    const a = t * 0.05;
    const c = world.cabin, h0 = world.height(c.x, c.z);
    camera.position.set(c.x + Math.cos(a) * 16, h0 + 6, c.z + Math.sin(a) * 16);
    camera.lookAt(c.x, h0 + 1.5, c.z);
    $('spectate').textContent = me.inGame ? 'You were taken.' : 'Watching... you will play next round.';
  }
}

function startJumpscare(m) {
  me.alive = false;
  const yaw1 = Math.atan2(-(m.mx - player.x), -(m.mz - player.z));
  jumpscare = { t: 0, yaw0: player.yaw, pitch0: player.pitch, yaw1, fov0: camera.fov, fall: null, impact: false, tug: 0, drag: 0 };
  toggleMap(false);
  flash.intensity = 0;
  sound.jumpscare();
  sound.setCreatureBreath(0, 0, 0, 0);
}

// The death, as a short scene: your view is wrenched round to it, it lunges
// into your face screaming, you are knocked flat on your back, it crouches
// over you, and then it drags you off into the dark.
const _hp = new THREE.Vector3(), _jf = new THREE.Vector3(), _jl = new THREE.Vector3(), _jq = new THREE.Quaternion();
const easeOut = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
const JS_END = 4.1;
function placeFace(target) {
  // move the creature so its face lands on `target`
  monster.group.position.set(0, 0, 0);
  monster.group.updateMatrixWorld(true);
  monster.face.getWorldPosition(_hp);
  monster.group.position.set(target.x - _hp.x, target.y - _hp.y, target.z - _hp.z);
}
function updateJumpscare(dt, t) {
  const J = jumpscare;
  J.t += dt;
  const jt = J.t;
  fp.group.visible = false;
  ownBeam.visible = false;
  monster.group.visible = true;
  const u = gr.u;
  const fwd = _jf.set(-Math.sin(J.yaw1), 0, -Math.cos(J.yaw1));
  const gy = world.height(player.x, player.z);
  const R = () => Math.random() - 0.5;
  u.uFear.value = 1;
  if (jt < 1.3) {
    // wrenched round to face it as it lunges
    const turn = easeOut(jt / 0.13);
    let dy = J.yaw1 - J.yaw0;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const sh = jt < 0.1 ? 0.015 : 0.055 * Math.max(0.35, 1.3 - jt);
    camera.position.set(player.x + R() * sh, gy + C.EYE_HEIGHT + R() * sh, player.z + R() * sh);
    camera.rotation.set(J.pitch0 + (0.1 - J.pitch0) * turn + R() * sh * 0.7, J.yaw0 + dy * turn + R() * sh * 0.7, R() * sh * 2.5);
    camera.fov = J.fov0 - 16 * easeOut((jt - 0.08) / 0.3);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    monster.setPose(LUNGE_POSE);
    monster.group.rotation.y = J.yaw1;
    monster.update(dt, t, { jaw: jt < 0.12 ? 0.15 : 0.7, shake: true, glint: 1 });
    const dist = 1.8 - easeOut((jt - 0.05) / 0.3) * 1.48;
    placeFace(_jl.set(camera.position.x + fwd.x * dist, camera.position.y - 0.03 + dist * 0.15, camera.position.z + fwd.z * dist));
    flash.intensity = Math.random() < 0.8 ? rnd(8, 17) * clamp(dist / 1.6, 0.22, 1) : 0;
    u.uFlash.value = Math.max(0, 0.75 - jt * 4);
    u.uRed.value = clamp((jt - 0.45) * 1.1, 0, 0.75);
    u.uBlack.value = 0;
    return;
  }
  // knocked flat on your back; it crouches over you, then drags you away
  if (!J.fall) {
    J.fall = { q: camera.quaternion.clone(), p: camera.position.clone() };
    monster.setPose(LOOM_POSE);
  }
  if (jt > 3.0 && J.tug < 3 && jt > 3.0 + J.tug * 0.36) { J.tug++; sound.drag(); }
  const tugT = J.tug ? jt - (3.0 + (J.tug - 1) * 0.36) : 0;
  const dragged = (J.tug ? (J.tug - 1) * 0.55 : 0) + (J.tug ? easeOut(tugT / 0.2) * 0.55 : 0);
  const lx = player.x - fwd.x * 0.4 + fwd.x * dragged, lz = player.z - fwd.z * 0.4 + fwd.z * dragged;
  const lie = _jl.set(lx, world.height(lx, lz) + 0.24, lz);
  // its face hangs over yours, its feet planted past yours
  monster.group.rotation.y = J.yaw1;
  monster.update(dt, t, { jaw: 0.35 + Math.sin(jt * 2.7) * 0.25, shake: Math.random() < 0.25, glint: 1 });
  monster.group.position.set(0, 0, 0);
  monster.group.updateMatrixWorld(true);
  monster.face.getWorldPosition(_hp);
  // close enough to feel its breath; its feet sink out of sight in the drift
  const rx = lie.x + fwd.x * 0.22 - _hp.x, rz = lie.z + fwd.z * 0.22 - _hp.z;
  monster.group.position.set(rx, Math.min(world.height(rx, rz), lie.y + 0.62 - _hp.y), rz);
  monster.group.updateMatrixWorld(true);
  monster.face.getWorldPosition(_hp);
  // where you end up looking: straight up into its face
  const pull = J.tug ? Math.max(0, 1 - tugT / 0.25) : 0;
  camera.position.copy(lie);
  camera.position.x += R() * 0.01 + fwd.x * pull * 0.05;
  camera.position.z += R() * 0.01 + fwd.z * pull * 0.05;
  camera.up.set(-fwd.x, 0.35, -fwd.z).normalize();
  camera.lookAt(_hp);
  camera.up.set(0, 1, 0);
  _jq.copy(camera.quaternion);
  const k = clamp((jt - 1.3) / 0.3, 0, 1);
  if (k < 1) {
    // the fall: slow, then all at once
    camera.position.lerpVectors(J.fall.p, lie, k * k);
    camera.quaternion.slerpQuaternions(J.fall.q, _jq, easeOut(k * 1.2));
  } else if (!J.impact) {
    J.impact = true;
    sound.thud();
    setTimeout(() => jumpscare && sound.growl(), 450);
  }
  const jolt = J.impact ? Math.max(0, 1 - (jt - 1.6) * 3) * 0.05 + pull * 0.04 : 0.02;
  camera.rotateZ(R() * jolt * 2);
  camera.rotateX(R() * jolt);
  camera.fov = J.fov0 - 10;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  sound.setCreatureBreath(_hp.x, _hp.y, _hp.z, jt < 3.4 ? 1 : 0);
  flash.intensity = Math.random() < (jt < 3 ? 0.85 : 0.5) ? rnd(1.2, 2.8) * clamp((3.9 - jt) / 0.6, 0, 1) : 0;
  u.uFlash.value = J.impact ? Math.max(0, 0.5 - (jt - 1.6) * 3) : 0;
  u.uRed.value = 0.32 + Math.sin(jt * 6) * 0.1;
  u.uBlack.value = clamp((jt - 3.25) / 0.7, 0, 1) || (J.impact ? Math.max(0, 0.7 - (jt - 1.6) * 5) : 0);
  if (jt > JS_END) {
    jumpscare = null;
    camera.fov = J.fov0;
    camera.updateProjectionMatrix();
    sound.setCreatureBreath(0, 0, 0, 0);
    u.uBlack.value = 0;
    u.uFlash.value = 0;
    u.uRed.value = 0;
    UI.show('spectate');
    UI.note('You were taken.', 4, 'bad');
  }
}

const _tip = new THREE.Vector3(), _dir = new THREE.Vector3(), _q = new THREE.Quaternion();
function updateRemotes(dt, t) {
  const k = 1 - Math.exp(-dt * 12);
  for (const r of remotes.values()) {
    const px = r.pos.x, pz = r.pos.z;
    r.pos.x += (r.tx - r.pos.x) * k;
    r.pos.y += (r.ty - r.pos.y) * k;
    r.pos.z += (r.tz - r.pos.z) * k;
    r.yaw = lerpAngle(r.yaw, r.tyaw, k);
    const g = r.model.group;
    g.visible = r.alive;
    if (!r.alive) {
      if (r.slot) { r.slot.light.intensity = 0; r.slot.owner = null; r.slot = null; }
      continue;
    }
    g.position.copy(r.pos);
    g.rotation.y = r.yaw;
    const moved = Math.hypot(r.pos.x - px, r.pos.z - pz);
    r.sm += (Math.max(r.speed, moved / Math.max(dt, 1e-3) * 0.9) - r.sm) * Math.min(1, dt * 8);
    r.model.update(dt, { speed: r.sm, pitch: r.pitch, t, fl: r.fl });
    const dCam = camera.position.distanceTo(r.pos);
    r.model.label.visible = dCam < 16;
    r.stepAcc += moved;
    if (r.stepAcc > 1.6) { r.stepAcc = 0; if (dCam < 30) sound.remoteStep(r.pos.x, r.pos.y, r.pos.z, world.inCabin(r.pos.x, r.pos.z)); }
    if (r.alive && !world.inCabin(r.pos.x, r.pos.z)) prints.track(r.id, r.pos.x, r.pos.z, 'boot');
    r.breath -= dt;
    if (r.breath <= 0) {
      r.breath = r.sm > 4 ? 1.1 : 3.4;
      if (!world.inCabin(r.pos.x, r.pos.z) && dCam < 25) {
        const fwd = new THREE.Vector3(-Math.sin(r.yaw), 0, -Math.cos(r.yaw));
        puff(new THREE.Vector3(r.pos.x, r.pos.y + 1.68, r.pos.z).addScaledVector(fwd, 0.25), fwd);
      }
    }
    if (r.fl) {
      if (!r.slot) {
        r.slot = remoteLights.find((s) => !s.owner) || null;
        if (r.slot) r.slot.owner = r.id;
      }
      if (r.slot) {
        g.updateMatrixWorld(true);
        r.model.tip.getWorldPosition(_tip);
        r.model.tip.getWorldQuaternion(_q);
        _dir.set(0, -1, 0).applyQuaternion(_q);
        const l = r.slot.light;
        l.position.copy(_tip);
        l.target.position.copy(_tip).addScaledVector(_dir, 10);
        l.intensity = fearS > 0.65 && Math.random() < 0.05 ? 2 : 16;
      }
    } else if (r.slot) {
      r.slot.light.intensity = 0;
      r.slot.owner = null;
      r.slot = null;
    }
  }
}

const _v = new THREE.Vector3();
function monsterOnScreen() {
  if (!monsterState) return false;
  _v.set(monsterState.x, world.height(monsterState.x, monsterState.z) + 2.2, monsterState.z).project(camera);
  if (_v.z > 1 || Math.abs(_v.x) > 0.85 || Math.abs(_v.y) > 0.9) return false;
  return !world.segmentBlocked(camera.position.x, camera.position.z, monsterState.x, monsterState.z);
}

function updateMonsterView(dt, t) {
  if (jumpscare) return;
  if (!monsterState) { monster.group.visible = false; sound.setCreatureBreath(0, 0, 0, 0); return; }
  const ms = monsterState;
  const h = world.height(ms.x, ms.z);
  monster.group.visible = true;
  monster.group.position.set(ms.x, h, ms.z);
  monster.group.rotation.y = ms.yaw;
  monster.setPose(ms.pose);
  const d = Math.hypot(camera.position.x - ms.x, camera.position.z - ms.z);
  // its eyes catch the light when it faces you
  const toCam = Math.atan2(camera.position.x - ms.x, camera.position.z - ms.z);
  const facing = Math.cos(toCam - ms.yaw);
  // while anyone alive is watching it, it is completely still
  const frozen = watchers.length > 0;
  monster.update(dt, t, {
    jaw: me.alive && d < 7 ? (1 - d / 7) * 0.7 : 0,
    moving: ms.moving,
    glint: clamp((facing - 0.3) * 2, 0, 1),
    frozen,
  });
  sound.setCreatureBreath(ms.x, h + 3, ms.z, d < 11 ? (1 - d / 11) * (frozen ? 0.35 : 1) : 0);
  prints.track('monster', ms.x, ms.z, 'claw');
  if (monsterMoveAcc > 1.5) {
    monsterMoveAcc = 0;
    if (d < 36) sound.monsterStep(ms.x, h + 0.2, ms.z);
  }
}

function updateFear(dt, t) {
  let d = 999;
  if (monsterState) d = Math.hypot(camera.position.x - monsterState.x, camera.position.z - monsterState.z);
  const fear = monsterState ? clamp(1 - (d - 3) / 28, 0, 1) : 0;
  fearS += (fear - fearS) * Math.min(1, dt * 2);
  if (me.alive && seenByMe && d < 16) stareT += dt; else stareT = Math.max(0, stareT - dt * 0.6);
  const stare = clamp(stareT / 5.5, 0, 1);
  shock = Math.max(0, shock - dt * 1.2);
  if (me.alive && d < 20 && t - lastSting > 12 && monsterOnScreen()) {
    lastSting = t;
    shock = 1;
    sound.stinger();
  }
  blinkT -= dt;
  if (!jumpscare) {
    const u = gr.u;
    u.uFear.value = clamp(fearS * 0.75 + stare * 0.3 + shock * 0.3, 0, 1);
    u.uPulse.value = fearS > 0.3 ? Math.pow(Math.max(0, Math.sin(t * (2.2 + fearS * 4))), 8) * fearS : 0;
    u.uRed.value = me.alive ? 0 : 0.28;
    u.uBlack.value = blinkT > 0 ? 1 : 0;
    u.uFlash.value = 0;
  }
  sound.update(dt, { fear: fearS, stare, fire: fireLife, active: true, indoor: world.inCabin(camera.position.x, camera.position.z) });

  // things that go bump in the night
  if (!me.alive || !monsterState) return;
  if (fearS > 0.45) {
    whisperT -= dt;
    if (whisperT <= 0) {
      whisperT = rnd(7, 15);
      const a = rnd(0, Math.PI * 2);
      sound.whisper(camera.position.x + Math.cos(a) * 2.5, camera.position.y, camera.position.z + Math.sin(a) * 2.5);
    }
  }
  scareT -= dt;
  if (scareT <= 0) {
    scareT = rnd(28, 65);
    const back = player.yaw + rnd(-0.8, 0.8);
    if (Math.random() < 0.6) {
      const r = rnd(10, 18);
      const x = player.x + Math.sin(back) * r, z = player.z + Math.cos(back) * r;
      sound.snap(x, world.height(x, z) + 0.3, z);
    } else {
      const a = rnd(0, Math.PI * 2), r = rnd(60, 90);
      const x = player.x + Math.cos(a) * r, z = player.z + Math.sin(a) * r;
      sound.distantScream(x, world.height(x, z) + 2, z);
    }
  }
}

function sendState(t) {
  if (!me.alive || t - lastSend < 0.05) return;
  lastSend = t;
  send({
    t: 'st', x: +player.x.toFixed(2), y: +player.y.toFixed(2), z: +player.z.toFixed(2),
    yaw: +player.yaw.toFixed(3), pitch: +player.pitch.toFixed(3), fl: player.flOn, mv: player.moving,
    sp: +Math.min(8, player.speed).toFixed(2),
  });
}

function myCarry() {
  return [...items.values()].filter((i) => i.state === 'carried' && i.carrier === me.id);
}

function computePrompt() {
  if (!me.alive || !world) return '';
  const dCar = Math.hypot(player.x - world.car.x, player.z - world.car.z);
  if (dCar < C.CAR_RANGE) {
    const carry = myCarry();
    if (carry.length) return `[E] Install ${carry.map((i) => C.PART_NAMES[i.type]).join(' + ')}`;
    if (engineT >= 0) return 'The engine is turning over. Stay by the car!';
    if (installed.size === C.PART_TYPES.length) return '[E] Start the engine';
    const missing = C.PART_TYPES.filter((p) => !installed.has(p)).map((p) => C.PART_NAMES[p]);
    return `Still missing: ${missing.join(', ')}`;
  }
  let best = null, bd = C.PICKUP_RANGE;
  for (const it of items.values()) {
    if (it.state !== 'ground') continue;
    const d = Math.hypot(it.x - player.x, it.z - player.z);
    if (d < bd) { bd = d; best = it; }
  }
  return best ? `[E] Pick up ${C.PART_NAMES[best.type]}` : '';
}

function refreshHud() {
  UI.setObjective(installed, myCarry().map((i) => i.type), fireLife, engineT, me.alive);
  const team = [];
  for (const p of roster.values()) {
    const carry = [...items.values()].filter((i) => i.state === 'carried' && i.carrier === p.id).map((i) => C.PART_NAMES[i.type]);
    team.push({ name: p.name, color: p.color, alive: p.alive, me: p.id === me.id, carry, spectator: !p.inGame, watching: watchers.includes(p.id) });
  }
  UI.setTeam(team);
  UI.setBars(player.battery, player.stamina);
  UI.setPrompt(computePrompt());
  UI.show('bars', me.alive);
  UI.show('crosshair', me.alive);
  UI.show('compass', me.alive && !jumpscare);
  UI.show('spectate', !me.alive && !jumpscare);
}

function drawCompass() {
  const markers = [];
  const add = (x, z, name, kind, color) => {
    const dx = x - player.x, dz = z - player.z;
    markers.push({ name, kind, color, bearing: Math.atan2(dx, -dz), dist: Math.hypot(dx, dz) });
  };
  for (const l of world.landmarks) add(l.x, l.z, l.name, 'landmark');
  if (!world.inCabin(player.x, player.z)) add(world.cabin.x, world.cabin.z, 'Cabin', 'cabin');
  add(world.car.x, world.car.z, 'Car', 'car');
  for (const r of remotes.values()) if (r.alive) add(r.pos.x, r.pos.z, r.name, 'mate', r.color);
  UI.drawCompass(-player.yaw, markers);
}

function updateGame(dt, t) {
  if (jumpscare) updateJumpscare(dt, t);
  else if (me.inGame && me.alive) updateLocal(dt, t);
  else updateSpectator(dt, t);
  updateRemotes(dt, t);
  updateMonsterView(dt, t);
  updateFear(dt, t);
  sendState(t);
  hudTimer -= dt;
  if (hudTimer <= 0) { hudTimer = 0.12; refreshHud(); }
  compassTimer -= dt;
  if (me.alive && !jumpscare && compassTimer <= 0) { compassTimer = 1 / 30; drawCompass(); }
  if (mapOpen) {
    mapTimer -= dt;
    if (mapTimer <= 0) {
      mapTimer = 0.1;
      UI.drawMap(world, me.alive ? { x: player.x, z: player.z, yaw: player.yaw, color: me.color } : null,
        [...remotes.values()].filter((r) => r.alive).map((r) => ({ x: r.pos.x, z: r.pos.z, color: r.color, name: r.name })),
        [...items.values()].filter((i) => i.state === 'ground' && i.type !== 'cells'));
    }
  }
}

function toggleMap(on = !mapOpen) {
  mapOpen = on && phase === 'playing';
  UI.show('mapPanel', mapOpen);
  mapTimer = 0;
}

// The title-screen camera circles the cabin. The thing keeps turning up
// just outside the view, so the orbit brings it into sight.
let menuMonsterAngle = null;
function updateMenu(dt, t) {
  const a = t * 0.045;
  const c = world.cabin, h0 = world.height(c.x, c.z);
  camera.position.set(c.x + Math.cos(a) * 18, h0 + 3, c.z + Math.sin(a) * 18);
  camera.lookAt(c.x, h0 + 1.8, c.z);
  flash.intensity = 0;
  ownBeam.visible = false;
  fp.group.visible = false;
  let rel = menuMonsterAngle === null ? -9 : (menuMonsterAngle - a) % (Math.PI * 2);
  if (rel > Math.PI) rel -= Math.PI * 2;
  if (rel < -1.75) {
    menuMonsterAngle = a + 1.9 + Math.random() * 0.3;
    const d = 12.5 + Math.random() * 2;
    let x = c.x + Math.cos(menuMonsterAngle) * d, z = c.z + Math.sin(menuMonsterAngle) * d;
    ({ x, z } = world.collide(x, z, 0.5, true));
    monster.group.position.set(x, world.height(x, z), z);
    monster.group.rotation.y = Math.atan2(camera.position.x - x, camera.position.z - z);
    monster.setPose(Math.floor(Math.random() * 4));
  }
  monster.group.visible = true;
  monster.update(dt, t, { glint: 1 });
  sound.update(dt, { fear: 0, stare: 0, fire: 1, active: false, indoor: false });
}

const _fwd = new THREE.Vector3(), _fpos = new THREE.Vector3(), _ftar = new THREE.Vector3();
function updateWorldFx(dt, t) {
  const life = phase === 'title' || phase === 'lobby' ? 1 : fireLife;
  const flick = 0.85 + Math.sin(t * 17) * 0.06 + Math.sin(t * 7.3) * 0.06 + Math.random() * 0.05;
  cabinObj.light.intensity = life > 0 ? 30 * (0.3 + 0.7 * life) * flick : 0;
  cabinObj.flames.visible = life > 0;
  cabinObj.flames.scale.set(0.6 + 0.4 * life, (0.35 + 0.65 * life) * (0.9 + Math.sin(t * 13) * 0.1), 0.6 + 0.4 * life);
  cabinObj.embers.update(dt, life);
  cabinObj.smoke.update(dt, life, t);
  cabinObj.porchLight.intensity = life > 0 ? 8 * (0.92 + 0.08 * flick) : 0;
  if (life > 0) cabinObj.porchLamp.material.color.setRGB(4, 2.4, 1); else cabinObj.porchLamp.material.color.setRGB(0.05, 0.04, 0.03);
  cabinObj.pane.emissiveIntensity = 0.8 * life * flick;
  lmObj.update(t);
  if (carObj && engineT < 0) carObj.setHeadlights(false);
  for (const it of items.values()) {
    if (it.mesh && it.mesh.visible) {
      const s = it.mesh.userData.sparkle;
      s.material.opacity = 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.2 + it.id * 1.7));
      s.material.rotation = t * 0.6;
    }
  }
  camera.updateMatrixWorld();
  snow.update(dt, camera.position, t);
  flash.getWorldPosition(_fpos);
  flash.target.getWorldPosition(_ftar);
  snow.u.uFlashPos.value.copy(_fpos);
  snow.u.uFlashDir.value.copy(_ftar).sub(_fpos).normalize();
  snow.u.uFlashOn.value = clamp(flash.intensity / 16, 0, 1);
  sky.position.copy(camera.position);
  sky.material.uniforms.uTime.value = t;
  const sx = Math.round(camera.position.x / 4) * 4, sz = Math.round(camera.position.z / 4) * 4;
  moon.target.position.set(sx, 0, sz);
  moon.position.set(sx + moonDir.x * 150, moonDir.y * 150, sz + moonDir.z * 150);
  updatePuffs(dt);
  timeU.value = t;
  forestObj.userData.cull(camera.position, clamp(2.7 / scene.fog.density, 45, 78)); // nothing past the fog
  mist.update(dt, camera.position, t);
  mist.u.uFlashPos.value.copy(_fpos);
  mist.u.uFlashDir.value.copy(snow.u.uFlashDir.value);
  mist.u.uFlashOn.value = snow.u.uFlashOn.value;
  _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
  sound.setListener(camera.position, _fwd);
}

// ---------------- main loop ----------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  if (world) {
    if (phase === 'title' || phase === 'lobby') updateMenu(dt, t);
    else updateGame(dt, t);
    updateWorldFx(dt, t);
  }
  gr.render(dt);
}

gr.resize();
$('titleMsg').textContent = 'Carving the dark...';
// let that message paint before the few seconds of model building
setTimeout(() => {
  prepareCharacters();
  buildWorldScene((Math.random() * 1e9) | 0, Math.floor(Math.random() * 6));
  if ($('titleMsg').textContent === 'Carving the dark...') $('titleMsg').textContent = '';
  updateOverlays();
  connect();
  requestAnimationFrame(frame);
}, 80);

// handy for debugging from the console
window.__game = {
  scene, camera, gr, player, me, items, remotes, prints,
  preview: (seed, variant) => buildWorldScene(seed, variant),
  get world() { return world; }, get monster() { return monster; }, get monsterState() { return monsterState; }, get phase() { return phase; },
};
