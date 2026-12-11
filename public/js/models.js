// Procedural models. Everything is built from primitives and painted with
// procedural textures, so the game needs no asset files.

import * as THREE from 'three';
import { mat, basic, glowing, retro } from './render.js';
import * as TX from './textures.js';
import { intervalsMinus, GRAVE_SPOTS } from '/shared/world.js';
import { GROUND_HALF } from '/shared/constants.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const G = (x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); return g; };
const toMat = (m) => (m && m.isMaterial ? m : mat(m));

// ---------- geometry helpers ----------
function colorize(geo, fn) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    fn(c, pos.getX(i), pos.getY(i), pos.getZ(i), i);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}
function solid(geo, hex) {
  const c = new THREE.Color(hex);
  return colorize(geo, (out) => out.copy(c));
}

export function merge(geos) {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let count = 0;
  for (const g of parts) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  let o = 0;
  for (const g of parts) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.color) col.set(g.attributes.color.array, o * 3);
    else col.fill(1, o * 3, (o + n) * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

function beam(a, b, r, segs = 5) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r, r, len, segs);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

function prism(w, h, l) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.lineTo(-w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: false });
  g.translate(0, 0, -l / 2);
  return g;
}

function box(w, h, d, m, x = 0, y = 0, z = 0) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toMat(m));
  b.position.set(x, y, z);
  b.castShadow = true; b.receiveShadow = true;
  return b;
}
function mesh(geo, m) {
  const b = new THREE.Mesh(geo, toMat(m));
  b.castShadow = true; b.receiveShadow = true;
  return b;
}
const capsule = (r, len, radial = 10) => new THREE.CapsuleGeometry(r, len, 4, radial);
function limbDown(r, len, m) {
  const g = capsule(r, len);
  g.translate(0, -len / 2, 0);
  return mesh(g, m);
}
function limbUp(r, len, m) {
  const g = capsule(r, len);
  g.translate(0, len / 2, 0);
  return mesh(g, m);
}
function ball(r, m, sx = 1, sy = 1, sz = 1, x = 0, y = 0, z = 0) {
  const b = mesh(new THREE.SphereGeometry(r, 16, 12), m);
  b.scale.set(sx, sy, sz);
  b.position.set(x, y, z);
  return b;
}

// ---------- shared materials ----------
let shared = null;
export function M() {
  if (shared) return shared;
  shared = {
    foliage: mat(0xffffff, { vertexColors: true, roughness: 0.95 }),
    cards: mat(0xffffff, { map: TX.pineAtlas(), alphaTest: 0.38, alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true, roughness: 0.95 }, { sway: 1, foliage: true }),
    core: mat(0xffffff, { vertexColors: true, roughness: 1 }, { sway: 1 }),
    grass: mat(0xffffff, { map: TX.grassTuft(), alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1 }, { sway: 12, foliage: true }),
    barkPine: mat(0xffffff, { vertexColors: true, map: TX.repeat(TX.bark(), 2, 6), normalMap: TX.repeat(TX.barkNormal(), 2, 6), roughness: 1 }, { sway: 1 }),
    barkDead: mat(0xffffff, { vertexColors: true, map: TX.repeat(TX.bark(), 2, 4), normalMap: TX.repeat(TX.barkNormal(), 2, 4), roughness: 1 }, { sway: 0.5 }),
    bark: mat(0xffffff, { vertexColors: true, map: TX.repeat(TX.bark(), 2, 3), normalMap: TX.repeat(TX.barkNormal(), 2, 3), roughness: 1 }),
    birch: mat(0xffffff, { vertexColors: true, map: TX.repeat(TX.birch(), 1, 3), roughness: 0.85 }, { sway: 0.5 }),
    rock: mat(0xffffff, { vertexColors: true, map: TX.stone(), normalMap: TX.stoneNormal(), roughness: 0.95 }),
    log: mat(0xffffff, { vertexColors: true, map: TX.repeat(TX.wood(), 1, 2), roughness: 0.95 }),
    bush: mat(0xffffff, { vertexColors: true, roughness: 0.95 }),
    wood: mat(0xffffff, { map: TX.wood(), roughness: 0.9 }),
    woodV: mat(0xffffff, { vertexColors: true, map: TX.wood(), roughness: 0.9 }),
    darkWood: mat(0x8a7a6e, { map: TX.wood(), roughness: 0.95 }),
    planks: mat(0xffffff, { map: TX.repeat(TX.planks(), 2, 2), roughness: 0.85 }),
    stone: mat(0xffffff, { map: TX.stone(), normalMap: TX.stoneNormal(), roughness: 0.95 }),
    snowCap: mat(0xffffff, { map: TX.repeat(TX.snow(), 2), normalMap: TX.repeat(TX.snowNormal(), 2), roughness: 0.8 }, { sparkle: true }),
    metal: mat(0x6b7078, { roughness: 0.5, metalness: 0.6 }),
    rust: mat(0xffffff, { map: TX.rust(), roughness: 0.8, metalness: 0.3 }),
    glass: mat(0x0a0f14, { roughness: 0.08, metalness: 0.3 }),
    black: basic(0x050505),
    bone: mat(0xd9d2c2, { vertexColors: true, roughness: 0.6 }),
  };
  return shared;
}

// ---------- sprites ----------
export function labelSprite(text, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = '600 30px "Segoe UI", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.65)';
  g.fillText(text, 129, 34);
  g.fillStyle = color;
  g.fillText(text, 128, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.scale.set(1.5, 0.375, 1);
  return s;
}

// Visible flashlight beam: an additive cone fading with distance and at its edges.
export function makeBeam(length = 14, angle = 0.42, strength = 0.05) {
  const radius = Math.tan(angle) * length;
  const g = new THREE.ConeGeometry(radius, length, 28, 1, true);
  g.translate(0, -length / 2, 0); // apex at the lens, opening toward -y
  const m = new THREE.ShaderMaterial({
    uniforms: { uStrength: { value: strength }, uLen: { value: length }, uColor: { value: new THREE.Color(1, 0.93, 0.82) } },
    vertexShader: /* glsl */ `
      varying float vD; varying vec3 vN; varying vec3 vV; varying float vCam;
      void main() {
        vD = -position.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vCam = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uStrength, uLen; uniform vec3 uColor;
      varying float vD; varying vec3 vN; varying vec3 vV; varying float vCam;
      void main() {
        float along = clamp(vD / uLen, 0.0, 1.0);
        float fall = pow(1.0 - along, 2.2) * smoothstep(0.0, 0.08, along);
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
        float near = smoothstep(0.6, 4.0, vCam); // don't fog up the view of whoever it points at
        gl_FragColor = vec4(uColor * uStrength * fall * edge * near, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const b = new THREE.Mesh(g, m);
  b.renderOrder = 5;
  return b;
}

// ---------- forest ----------
// A pine is a dark cone "core" that fills it out, wrapped in branch cards
// painted with snowy needles. Two card layouts keep neighbours from matching.
function lcgRand(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function sideUV(q, side) {
  const uv = q.attributes.uv;
  for (let j = 0; j < uv.count; j++) uv.setY(j, side ? 0.5 + uv.getY(j) * 0.5 : uv.getY(j) * 0.5);
}

// Point card normals outwards and up so a whole tree shades like one volume.
function volumeNormals(geo, cy, upBias = 0.75) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let j = 0; j < pos.count; j++) {
    const x = pos.getX(j), z = pos.getZ(j), r = Math.hypot(x, z) || 1;
    v.set(x / r, upBias + (pos.getY(j) - cy) * 0.05, z / r).normalize();
    n.set(nor.getX(j), nor.getY(j), nor.getZ(j));
    if (n.y < 0) n.negate();
    n.lerp(v, 0.7).normalize();
    nor.setXYZ(j, n.x, n.y, n.z);
  }
}

function branchCards({ seed, H, base, tiers, maxLen, minLen, maxN, droop0, cardW }) {
  const rng = lcgRand(seed);
  const cards = [];
  for (let i = 0; i < tiers; i++) {
    const t = i / Math.max(1, tiers - 1);
    const y = base + t * (H - base);
    const len = minLen + (maxLen - minLen) * Math.pow(1 - t, 0.85);
    const n = Math.max(3, Math.round(maxN - t * (maxN - 3)));
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2 + rng() * 0.7 + i * 0.9;
      const droop = -(droop0 + rng() * 0.25) + t * 0.14;
      const L = len * (0.85 + rng() * 0.3);
      for (const side of [false, true]) {
        const q = new THREE.PlaneGeometry(L, L * (side ? cardW : cardW * 1.2));
        q.translate(L / 2 + 0.04, 0, 0);
        sideUV(q, side);
        if (!side) q.rotateX(-Math.PI / 2);
        q.rotateZ(droop);
        q.rotateY(-ang);
        q.translate(0, y, 0);
        cards.push(q);
      }
    }
  }
  return cards;
}

function pineCards(seed) {
  const H = 7.4;
  const cards = branchCards({ seed, H: H - 0.5, base: 1.3, tiers: 14, maxLen: 2.55, minLen: 0.4, maxN: 7, droop0: 0.2, cardW: 0.5 });
  for (const a of [0, Math.PI / 2]) { // the leader at the very top
    const q = new THREE.PlaneGeometry(1.0, 0.5);
    q.translate(0.5, 0, 0);
    sideUV(q, true);
    q.rotateZ(Math.PI / 2);
    q.rotateY(a);
    q.translate(0, H - 0.7, 0);
    cards.push(q);
  }
  const geo = merge(cards);
  volumeNormals(geo, 3.5);
  // needles near the trunk sit in shadow
  return colorize(geo, (c, x, y, z) => c.setScalar(0.5 + Math.min(1, Math.hypot(x, z) / 1.7) * 0.5));
}

function shrubCards(seed) {
  const cards = branchCards({ seed, H: 0.95, base: 0.12, tiers: 4, maxLen: 0.85, minLen: 0.3, maxN: 6, droop0: 0.05, cardW: 0.55 });
  const geo = merge(cards);
  volumeNormals(geo, 0.4, 0.9);
  return colorize(geo, (c, x, y, z) => c.setScalar(0.55 + Math.min(1, Math.hypot(x, z) / 0.7) * 0.45));
}

function pineCore() {
  const geos = [];
  const snowC = new THREE.Color(0xb8c4d2), green = new THREE.Color(0x14281c), dark = new THREE.Color(0x08130d);
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const r = 1.3 * (1 - t * 0.8), h = 1.6 - t * 0.5, y = 2.0 + i * 0.95;
    const g = new THREE.ConeGeometry(r, h, 10, 2);
    g.translate(0, y, 0);
    g.computeVertexNormals();
    colorize(g, (c, x, vy) => {
      const tt = (vy - (y - h / 2)) / h;
      c.copy(dark).lerp(green, tt);
      if (tt > 0.9) c.lerp(snowC, 0.5);
    });
    geos.push(g);
  }
  return merge(geos);
}

function pineTrunk() {
  const g = new THREE.CylinderGeometry(0.1, 0.27, 7, 9);
  g.translate(0, 3.5, 0);
  return solid(g, 0xffffff);
}

function twiggy(geos, br, r0, upScale) {
  for (const [y, dx, dz, l] of br) {
    const end = V(dx * l, y + upScale * l, dz * l);
    geos.push(beam(V(0, y, 0), end, r0, 5));
    geos.push(beam(end, V(end.x * 1.3 + 0.2, end.y + 0.45, end.z * 1.3), r0 * 0.45, 4));
    const mid = V(end.x * 0.6, y + (end.y - y) * 0.6, end.z * 0.6);
    geos.push(beam(mid, V(mid.x + dz * 0.5, mid.y + 0.35, mid.z - dx * 0.5), r0 * 0.4, 4));
    geos.push(beam(end, V(end.x * 1.1 - dz * 0.3, end.y + 0.2, end.z * 1.1 + dx * 0.3), r0 * 0.35, 3));
  }
}

function deadTree(charred = false) {
  const geos = [];
  const main = new THREE.CylinderGeometry(0.06, 0.22, 6.5, 9);
  main.translate(0, 3.25, 0);
  geos.push(main);
  twiggy(geos, [[2.2, 0.9, 0.3, 1.4], [3.1, -0.7, 0.6, 1.2], [4.0, 0.5, -0.8, 1.1], [4.8, -0.4, -0.3, 0.9], [2.8, 0.1, -1.0, 1.3], [5.5, 0.3, 0.4, 0.7], [3.6, -0.6, -0.5, 1.0]], 0.045, 0.9);
  if (charred) return colorize(merge(geos), (c, x, y) => c.setHex(0x1c1816).lerp(new THREE.Color(0x3a332e), Math.min(1, y / 9)));
  return colorize(merge(geos), (c, x, y) => c.setHex(0x9a8e86).lerp(new THREE.Color(0xc8c0b8), Math.min(1, y / 7)));
}

function birchTree() {
  const geos = [];
  const main = new THREE.CylinderGeometry(0.05, 0.15, 7.5, 9);
  main.translate(0, 3.75, 0);
  geos.push(main);
  twiggy(geos, [[3.4, 0.6, 0.4, 1.3], [4.2, -0.6, 0.3, 1.1], [5.0, 0.3, -0.7, 1.0], [5.7, -0.3, -0.4, 0.9], [6.3, 0.4, 0.2, 0.7], [4.7, 0.1, 0.9, 1.0], [2.8, -0.5, -0.6, 0.9]], 0.026, 1.1);
  return solid(merge(geos), 0xffffff);
}

function rockGeo() {
  const g = new THREE.DodecahedronGeometry(0.75, 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = 1 + 0.14 * Math.sin(x * 7 + z * 3) * Math.cos(y * 5) + 0.05 * Math.sin(x * 19 + y * 13);
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  g.scale(1, 0.62, 1.15);
  g.translate(0, 0.15, 0);
  g.computeVertexNormals();
  return colorize(g, (c, x, y) => c.setHex(y > 0.36 ? 0xeef2f7 : 0x8a8d94));
}

function fallenLogGeo() {
  const g = new THREE.CylinderGeometry(1, 1, 1, 12);
  g.rotateZ(Math.PI / 2);
  return colorize(g, (c, x, y) => c.setHex(y > 0.55 ? 0xf0f4f8 : 0x9a8a7c));
}

function stumpGeo() {
  const g = new THREE.CylinderGeometry(0.3, 0.38, 0.55, 12);
  g.translate(0, 0.27, 0);
  return colorize(g, (c, x, y) => c.setHex(y > 0.5 ? 0xf0f4f8 : 0x8a7a6c));
}

function grassGeo() {
  const parts = [];
  for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
    const q = new THREE.PlaneGeometry(0.75, 0.6);
    q.translate(0, 0.28, 0);
    q.rotateY(a);
    parts.push(q);
  }
  const g = merge(parts);
  const nor = g.attributes.normal;
  for (let j = 0; j < nor.count; j++) nor.setXYZ(j, 0, 1, 0); // lit like the snow around it
  return g;
}

// Dry grass pokes out of the snow along trails, banks and pond edges.
function grassSpots(world) {
  const rng = lcgRand(world.seed ^ 0x51f15e);
  const out = [];
  for (let tries = 0; tries < 30000 && out.length < 2600; tries++) {
    const x = (rng() - 0.5) * 240, z = (rng() - 0.5) * 240;
    if (world.cabinDist(x, z) < 1.5 || Math.abs(z - world.road.z) < world.road.half) continue;
    const td = world.trailDist(x, z), cd = world.creekDist(x, z);
    let p = 0.04;
    if (td > 1.4 && td < 4.5) p = 0.55;
    if (cd > 2.4 && cd < 6) p = 0.8;
    for (const pd of world.ponds) { const d = Math.hypot(x - pd.x, z - pd.z) - pd.r; if (d > 0.3 && d < 3) p = 0.8; }
    if (td < 1.2 || cd < 2.3 || rng() > p) continue;
    out.push({ x, z, s: 0.6 + rng() * 0.8, rot: rng() * 6.28 });
  }
  return out;
}

export function buildForest(world) {
  const group = new THREE.Group();
  const m = M();
  const geos = {
    pineT: [pineTrunk(), m.barkPine], core: [pineCore(), m.core], cardsA: [pineCards(11), m.cards], cardsB: [pineCards(29), m.cards],
    dead: [deadTree(world.variant?.charred), m.barkDead], birch: [birchTree(), m.birch], rock: [rockGeo(), m.rock],
    shrub: [shrubCards(5), m.cards], log: [fallenLogGeo(), m.log], stump: [stumpGeo(), m.log], grass: [grassGeo(), m.grass],
  };
  const tree = (t) => [-0.1, t.lean, t.rot, t.lean * 0.7, t.s, t.s * t.sy, t.s];
  const place = {
    pineT: tree, core: tree, cardsA: tree, cardsB: tree, dead: tree, birch: tree,
    rock: (r) => [-0.25, 0, r.rot, 0, r.s, r.s, r.s],
    shrub: (b) => [-0.12, 0, b.rot, 0, b.s * 1.1, b.s * 0.95, b.s * 1.1],
    log: (l) => [l.r * 0.75, 0, l.rot, 0, l.len, l.r, l.r],
    stump: (s) => [-0.05, 0, s.rot, 0, s.s, s.s, s.s],
    grass: (g) => [-0.05, 0, g.rot, 0, g.s, g.s, g.s],
  };
  const CH = 44;
  const chunks = new Map();
  const add = (kind, item) => {
    const cx = Math.floor(item.x / CH), cz = Math.floor(item.z / CH);
    const k = `${cx},${cz}`;
    if (!chunks.has(k)) chunks.set(k, { cx: (cx + 0.5) * CH, cz: (cz + 0.5) * CH, items: Object.fromEntries(Object.keys(geos).map((n) => [n, []])), meshes: [] });
    chunks.get(k).items[kind].push(item);
  };
  world.trees.forEach((t, i) => {
    if (t.kind === 0) { add('pineT', t); add('core', t); add(i % 2 ? 'cardsA' : 'cardsB', t); }
    else add(t.kind === 1 ? 'dead' : 'birch', t);
  });
  for (const r of world.rocks) add('rock', r);
  for (const b of world.bushes) add('shrub', b);
  for (const l of world.fallen) add('log', l);
  for (const s of world.stumps) add('stump', s);
  for (const g of grassSpots(world)) add('grass', g);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const tint = new THREE.Color();
  for (const c of chunks.values()) {
    for (const kind of Object.keys(geos)) {
      const list = c.items[kind];
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(geos[kind][0], geos[kind][1], list.length);
      list.forEach((it, i) => {
        const [y, rx, ry, rz, sx, sy, sz] = place[kind](it);
        e.set(rx, ry, rz);
        q.setFromEuler(e);
        s.set(sx, sy, sz);
        p.set(it.x, world.height(it.x, it.z) + y, it.z);
        m4.compose(p, q, s);
        im.setMatrixAt(i, m4);
        if (kind === 'cardsA' || kind === 'cardsB' || kind === 'shrub') {
          const k = 0.82 + ((it.x * 7.13 + it.z * 3.7) % 1 + 1) % 1 * 0.28;
          im.setColorAt(i, tint.setRGB(k * 0.96, k, k * (0.93 + ((it.z * 1.7) % 0.1))));
        }
      });
      im.castShadow = kind !== 'grass';
      im.receiveShadow = true;
      im.computeBoundingSphere();
      group.add(im);
      c.meshes.push(im);
    }
  }
  // Hide whole chunks that are far away (the fog hides them anyway).
  const list = [...chunks.values()];
  group.userData.cull = (cam, radius = 78) => {
    for (const c of list) {
      const vis = Math.hypot(c.cx - cam.x, c.cz - cam.z) < radius + CH * 0.72;
      for (const im of c.meshes) im.visible = vis;
    }
  };
  return group;
}

// ---------- ground & creek ----------
export function buildGround(world) {
  const size = GROUND_HALF * 2;
  const g = new THREE.PlaneGeometry(size, size, 260, 260);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  // which trees stand near each point: snow under the branches is shaded and dips into a well
  const cell = 4, tg = new Map();
  for (const t of world.trees) {
    const k = (Math.floor(t.x / cell) + 100) * 1000 + (Math.floor(t.z / cell) + 100);
    if (!tg.has(k)) tg.set(k, []);
    tg.get(k).push(t);
  }
  const shade = (x, z) => {
    let sum = 0;
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = tg.get((cx + i + 100) * 1000 + (cz + j + 100));
      if (!l) continue;
      for (const t of l) {
        const R = (t.kind === 0 ? 2.7 : 1.1) * t.s;
        const d = Math.hypot(t.x - x, t.z - z);
        if (d < R) sum += (1 - d / R) * (t.kind === 0 ? 0.6 : 0.3);
      }
    }
    return Math.min(0.75, sum);
  };
  const sh = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    sh[i] = shade(x, z);
    const drift = 0.05 * Math.sin(x * 1.3 + z * 0.7) * Math.sin(z * 1.1 - x * 0.4) + 0.03 * Math.sin(x * 3.1 - z * 2.3);
    pos.setY(i, world.height(x, z) + drift - sh[i] * 0.22);
  }
  g.computeVertexNormals();
  const road = world.road;
  const trampled = new THREE.Color(0.62, 0.64, 0.7), ice = new THREE.Color(0.55, 0.66, 0.78);
  const under = new THREE.Color(0.48, 0.5, 0.56), litter = new THREE.Color(0.32, 0.27, 0.22);
  colorize(g, (c, x, y, z, i) => {
    const n = (Math.sin(x * 1.7 + z * 0.3) * Math.sin(z * 1.3 - x * 0.2) + 1) * 0.5;
    c.setRGB(0.95 + n * 0.05, 0.96 + n * 0.04, 1);
    const rd = Math.abs(z - road.z);
    if (rd < road.half) {
      const rut = Math.abs(rd - 1.2) < 0.5 ? 0.1 : 0;
      c.setRGB(0.6 + rut, 0.62 + rut, 0.66 + rut);
    }
    const td = world.trailDist(x, z);
    if (td < 2.3) c.lerp(trampled, (1 - td / 2.3) * (0.65 + 0.3 * n));
    const cd = world.creekDist(x, z);
    if (cd < 2.3) c.copy(ice);
    else if (cd < 4.8) c.multiplyScalar(0.8 + (cd - 2.3) * 0.08);
    const dc = world.cabinDist(x, z);
    if (dc < 5) c.lerp(trampled, (1 - dc / 5) * 0.5);
    // under the trees: shaded snow with fallen needles
    c.lerp(under, sh[i] * 0.8);
    if (sh[i] > 0.25 && Math.sin(x * 37.1 + z * 11.3) > 0.6) c.lerp(litter, 0.35 * sh[i]);
  });
  const m = mat(0xffffff, {
    vertexColors: true, map: TX.repeat(TX.snow(), 75), normalMap: TX.repeat(TX.snowNormal(), 75),
    normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.8,
  }, { sparkle: true });
  const ground = new THREE.Mesh(g, m);
  ground.receiveShadow = true;
  // the exact height of this mesh's triangles, for things laid on top of it
  const N = 260, step = size / N, H = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) H[i] = pos.getY(i);
  ground.userData.heightAt = (x, z) => {
    const gx = (x + GROUND_HALF) / step, gz = (z + GROUND_HALF) / step;
    const ix = Math.min(N - 1, Math.max(0, Math.floor(gx))), iz = Math.min(N - 1, Math.max(0, Math.floor(gz)));
    const u = gx - ix, v = gz - iz, r = N + 1;
    const h00 = H[iz * r + ix], h10 = H[iz * r + ix + 1], h01 = H[(iz + 1) * r + ix], h11 = H[(iz + 1) * r + ix + 1];
    return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  };
  return ground;
}


// Frozen creeks (ice ribbons along their beds) and small frozen ponds.
export function buildCreek(world) {
  const group = new THREE.Group();
  for (const line of world.creeks) group.add(creekRibbon(world, line));
  const pondMat = mat(0x9fb6c8, { roughness: 0.12, metalness: 0.05, normalMap: TX.repeat(TX.snowNormal(), 2), normalScale: new THREE.Vector2(0.2, 0.2) });
  for (const p of world.ponds) {
    const ice = new THREE.Mesh(new THREE.CircleGeometry(p.r, 40), pondMat);
    ice.rotation.x = -Math.PI / 2;
    ice.position.set(p.x, world.height(p.x, p.z) + 0.06, p.z);
    ice.receiveShadow = true;
    group.add(ice);
  }
  return group;
}

function creekRibbon(world, src) {
  const pts = [];
  for (let i = 0; i < src.length - 1; i++) {
    for (let k = 0; k < 2; k++) {
      const t = k / 2;
      pts.push({ x: src[i].x + (src[i + 1].x - src[i].x) * t, z: src[i].z + (src[i + 1].z - src[i].z) * t });
    }
  }
  pts.push(src[src.length - 1]);
  const pos = [], col = [], uv = [], idx = [];
  const light = new THREE.Color(0x9fb8cc), dark = new THREE.Color(0x587590), c = new THREE.Color();
  const offs = [-2.1, -0.7, 0.7, 2.1];
  pts.forEach((p, i) => {
    const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
    const dx = q.x - o.x, dz = q.z - o.z, d = Math.hypot(dx, dz) || 1;
    const nx = -dz / d, nz = dx / d;
    offs.forEach((off, j) => {
      const w = off * (1 + 0.15 * Math.sin(i * 0.9 + j));
      const x = p.x + nx * w, z = p.z + nz * w;
      pos.push(x, world.height(x, z) + 0.1, z);
      c.copy(dark).lerp(light, 0.5 + 0.5 * Math.sin(i * 1.7 + j * 2.3) * Math.sin(i * 0.43));
      col.push(c.r, c.g, c.b);
      uv.push(j / 3, i * 0.5);
    });
    if (i < pts.length - 1) {
      for (let j = 0; j < offs.length - 1; j++) {
        const a = i * offs.length + j, b = a + offs.length;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const ice = new THREE.Mesh(g, mat(0xffffff, {
    vertexColors: true, roughness: 0.15, metalness: 0.05,
    normalMap: TX.snowNormal(), normalScale: new THREE.Vector2(0.25, 0.25),
  }));
  ice.receiveShadow = true;
  return ice;
}

// ---------- the cabin ----------
export function buildCabin(world) {
  const c = world.cabin;
  const m = M();
  const h0 = world.height(c.x, c.z);
  const g = G(c.x, h0, c.z);
  const add = (o, x, y, z) => { o.position.set(x, y, z); g.add(o); return o; };

  // log walls with door and window openings
  const logs = [];
  const rows = Math.round(c.wallH / 0.3);
  for (const w of world.cabinWalls) {
    for (let r = 0; r < rows; r++) {
      const y = 0.15 + r * 0.3;
      const gaps = w.gaps.filter((gp) => y + 0.14 > gp.bottom && y - 0.14 < gp.top);
      for (const [a, b] of intervalsMinus(w.from - 0.32, w.to + 0.32, gaps)) {
        const len = b - a;
        if (len < 0.05) continue;
        const geo = new THREE.CylinderGeometry(0.165, 0.165, len, 10);
        if (w.axis === 'x') { geo.rotateZ(Math.PI / 2); geo.translate((a + b) / 2 - c.x, y, w.fixed - c.z); }
        else { geo.rotateX(Math.PI / 2); geo.translate(w.fixed - c.x, y, (a + b) / 2 - c.z); }
        solid(geo, [0xd8c8b8, 0xb8a898, 0xc8b8a8][(r * 7 + (w.axis === 'x' ? 0 : 3) + Math.round(a)) % 3]);
        logs.push(geo);
      }
    }
  }
  const walls = new THREE.Mesh(merge(logs), m.woodV);
  walls.castShadow = true; walls.receiveShadow = true;
  g.add(walls);

  // windows: frames, cross bars and a faint warm pane
  const pane = mat(0x221510, { transparent: true, opacity: 0.22, emissive: 0xff8a3a, emissiveIntensity: 0.8, roughness: 0.05, depthWrite: false });
  for (const w of world.cabinWalls) {
    for (const gp of w.gaps) {
      if (gp.door) continue;
      const mid = (gp.a + gp.b) / 2, wd = gp.b - gp.a, hgt = gp.top - gp.bottom, cy = (gp.top + gp.bottom) / 2;
      const put = (o, y) => {
        if (w.axis === 'x') o.position.set(mid - c.x, y, w.fixed - c.z);
        else { o.position.set(w.fixed - c.x, y, mid - c.z); o.rotation.y = Math.PI / 2; }
        g.add(o);
        return o;
      };
      put(box(wd + 0.2, 0.1, 0.42, m.wood), gp.bottom);
      put(box(wd + 0.2, 0.1, 0.42, m.wood), gp.top);
      put(box(0.06, hgt, 0.06, m.darkWood), cy);
      put(box(wd, 0.06, 0.06, m.darkWood), cy);
      const p = put(new THREE.Mesh(new THREE.PlaneGeometry(wd, hgt), pane), cy);
      p.material.side = THREE.DoubleSide;
    }
  }
  // the door, hanging open into the room
  const door = add(box(0.08, 2.15, 1.4, m.darkWood), c.door.c - c.door.w / 2 + 0.05, 1.08, -c.hz + 0.78);
  add(box(0.06, 0.06, 0.2, m.metal), door.position.x + 0.07, 1.05, door.position.z + 0.5);

  // floor, ceiling, beams, roof, chimney
  add(box(2 * c.hx - 0.1, 0.1, 2 * c.hz - 0.1, m.planks), 0, -0.02, 0);
  add(box(2 * c.hx + 0.6, 0.12, 2 * c.hz + 0.6, m.darkWood), 0, c.wallH + 0.06, 0);
  for (const x of [-2.5, 0, 2.5]) add(box(0.2, 0.22, 2 * c.hz, m.darkWood), x, c.wallH - 0.1, 0);
  const roof = mesh(prism(2 * c.hz + 1.8, 2.2, 2 * c.hx + 1.4), m.snowCap);
  roof.rotation.y = Math.PI / 2;
  add(roof, 0, c.wallH + 0.12, 0);
  // icicles along the eaves and the porch roof
  const iceM = mat(0xd6e8f4, { roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.82, envMapIntensity: 2 });
  const icicles = [];
  const ir = lcgRand(17);
  const hang = (x, y, z) => {
    const len = 0.12 + ir() * ir() * 0.65;
    const cone = new THREE.ConeGeometry(0.025 + len * 0.05, len, 6);
    cone.rotateX(Math.PI);
    cone.translate(x, y - len / 2, z);
    icicles.push(cone);
  };
  for (let x = -c.hx - 0.6; x <= c.hx + 0.6; x += 0.18 + ir() * 0.25) {
    for (const zs of [-1, 1]) if (ir() < 0.75) hang(x, c.wallH + 0.14, zs * (c.hz + 0.9));
  }
  for (let x = -4.4; x <= 4.4; x += 0.2 + ir() * 0.3) if (ir() < 0.7) hang(x, 2.52, -c.hz - 2.74);
  const ice = new THREE.Mesh(merge(icicles), iceM);
  g.add(ice);
  add(box(1.0, 3.8, 1.1, m.stone), c.hx - 0.45, 4.3, 0);

  // fireplace
  add(box(0.6, 2.4, 2.2, m.stone), c.hx - 0.45, 1.2, 0);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.95, 1.2), m.black), c.hx - 0.77, 0.6, 0);
  add(box(1.0, 0.12, 2.4, m.stone), c.hx - 1.15, 0.06, 0);
  add(box(0.4, 0.12, 2.5, m.wood), c.hx - 0.8, 1.45, 0);
  const antlers = [];
  for (const s of [-1, 1]) {
    antlers.push(beam(V(0, 1.95, 0), V(0, 2.4, s * 0.35), 0.025, 4));
    antlers.push(beam(V(0, 2.4, s * 0.35), V(0, 2.75, s * 0.4), 0.02, 4));
    antlers.push(beam(V(0, 2.25, s * 0.2), V(0, 2.5, s * 0.1), 0.018, 4));
  }
  add(new THREE.Mesh(merge(antlers), m.bone), c.hx - 0.78, 0, 0);
  const flames = G(c.hx - 1.05, 0.12, 0);
  const fcol = [[4, 1.2, 0.25], [4.5, 2, 0.4], [5, 3, 0.9]];
  for (let i = 0; i < 5; i++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.2 - i * 0.02, 0.6 + (i % 3) * 0.18, 8), glowing(...fcol[i % 3]));
    f.position.set(Math.cos(i * 2.4) * 0.1, 0.3, Math.sin(i * 2.4) * 0.24);
    flames.add(f);
  }
  const glowSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.glow(), color: new THREE.Color(1.1, 0.45, 0.12), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glowSprite.scale.set(1.2, 1.2, 1);
  glowSprite.position.y = 0.4;
  flames.add(glowSprite);
  for (const r of [0.4, -0.4]) {
    const l = mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.8, 6), m.darkWood);
    l.rotation.set(Math.PI / 2, r, 0);
    l.position.y = 0.06;
    flames.add(l);
  }
  g.add(flames);
  const light = new THREE.PointLight(0xff8a3a, 30, 13, 1.6);
  light.castShadow = true;
  light.shadow.mapSize.set(512, 512);
  light.shadow.camera.near = 0.15;
  light.shadow.camera.far = 14;
  light.shadow.bias = -0.002;
  light.shadow.autoUpdate = false;
  light.shadow.needsUpdate = true;
  add(light, c.hx - 1.7, 1.1, 0);
  const embers = makeEmbers(c.hx - 1.05, 0.2, 0, 1.3, 0.12);
  g.add(embers.points);
  const smoke = makeSmoke(c.hx - 0.45, 6.2, 0);
  g.add(smoke.points);

  // bunk beds
  const blankets = [0x7a2a24, 0x2f5a3a, 0x324a72, 0x6a5a2a];
  [-2.2, 2.2].forEach((bz, k) => {
    const bx = -c.hx + 0.75;
    for (const [px, pz] of [[-0.42, -0.95], [0.42, -0.95], [-0.42, 0.95], [0.42, 0.95]]) add(box(0.08, 1.9, 0.08, m.wood), bx + px, 0.95, bz + pz);
    [0.42, 1.42].forEach((y, j) => {
      add(box(0.9, 0.08, 1.95, m.wood), bx, y - 0.1, bz);
      add(box(0.86, 0.16, 1.9, mat(0x4d5a6b, { map: TX.fabric() })), bx, y, bz);
      add(box(0.88, 0.07, 1.3, mat(blankets[k * 2 + j], { map: TX.fabric() })), bx, y + 0.1, bz + 0.25);
      add(box(0.5, 0.1, 0.3, mat(0xd8d4c8, { map: TX.fabric() })), bx, y + 0.12, bz - 0.7);
    });
  });

  // table, chairs, lantern
  const tx = -0.6, tz = 2.3;
  add(box(1.9, 0.08, 1.0, m.wood), tx, 0.78, tz);
  for (const [px, pz] of [[-0.85, -0.42], [0.85, -0.42], [-0.85, 0.42], [0.85, 0.42]]) add(box(0.08, 0.76, 0.08, m.wood), tx + px, 0.38, tz + pz);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.14), glowing(3, 2, 0.8)), tx + 0.4, 0.93, tz);
  add(box(0.18, 0.04, 0.18, m.metal), tx + 0.4, 1.06, tz);
  add(box(0.32, 0.01, 0.42, mat(0xd8d2c0)), tx - 0.3, 0.83, tz + 0.1).rotation.y = 0.3;
  for (const mx of [-0.65, 0.05]) add(mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.1, 10), 0x6a7a8a), tx + mx, 0.87, tz - 0.25);
  for (const cx of [-1.1, -0.1]) {
    add(box(0.44, 0.05, 0.44, m.wood), cx, 0.46, 1.45);
    add(box(0.44, 0.5, 0.05, m.wood), cx, 0.72, 1.24);
    for (const [px, pz] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]]) add(box(0.05, 0.45, 0.05, m.wood), cx + px, 0.22, 1.45 + pz);
  }

  // rug, shelf, firewood
  add(box(2.4, 0.02, 1.8, mat(0x6a2a22, { map: TX.fabric() })), 2.0, 0.045, 0);
  add(box(1.6, 0.02, 1.2, mat(0x8a4a2a, { map: TX.fabric() })), 2.0, 0.05, 0);
  add(box(1.2, 0.05, 0.3, m.wood), -1.6, 1.45, -c.hz + 0.33);
  for (let i = 0; i < 4; i++) add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 10), [0x8a3a2a, 0x3a5a7a, 0x9a8a4a, 0x5a5a5a][i]), -2.05 + i * 0.3, 1.56, -c.hz + 0.33);
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 4 - r; i++) {
      const l = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.9, 8), m.wood);
      l.rotation.z = Math.PI / 2;
      add(l, c.hx - 0.75, 0.09 + r * 0.16, 2.5 + (i + r * 0.5) * 0.19);
    }
  }

  // porch with a lantern by the door
  add(box(8.6, 0.1, 2.5, m.planks), 0, -0.02, -c.hz - 1.35);
  for (const px of [-3.8, 3.8]) add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.7, 8), m.wood), px, 1.35, -c.hz - 2.4);
  add(box(9.0, 0.1, 2.9, m.darkWood), 0, 2.78, -c.hz - 1.3).rotation.x = -0.18;
  add(box(9.0, 0.08, 2.9, m.snowCap), 0, 2.86, -c.hz - 1.3).rotation.x = -0.18;
  const porchLamp = add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.16), glowing(4, 2.4, 1)), c.door.c + 1.2, 2.2, -c.hz - 0.35);
  add(box(0.04, 0.3, 0.04, m.metal), c.door.c + 1.2, 2.45, -c.hz - 0.35);
  const porchLight = new THREE.PointLight(0xffb060, 8, 11, 1.6);
  porchLight.castShadow = true;
  porchLight.shadow.mapSize.set(256, 256);
  porchLight.shadow.camera.near = 0.15;
  porchLight.shadow.camera.far = 11;
  porchLight.shadow.bias = -0.002;
  porchLight.shadow.autoUpdate = false;
  porchLight.shadow.needsUpdate = true;
  add(porchLight, c.door.c + 1.2, 2.0, -c.hz - 0.8);

  return {
    group: g, light, flames, embers, smoke, porchLight, porchLamp, pane,
    firePos: { x: c.x + c.hx - 1.05, y: h0 + 0.5, z: c.z },
    roofTop: h0 + c.wallH + 2.5,
  };
}

function makeEmbers(x, y, z, rise, spread) {
  const n = 30;
  const pos = new Float32Array(n * 3);
  const life = new Float32Array(n);
  for (let i = 0; i < n; i++) life[i] = Math.random();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ size: 0.04, map: TX.glow(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  m.color.setRGB(4, 1.6, 0.4);
  const points = new THREE.Points(g, m);
  points.frustumCulled = false;
  return {
    points,
    update(dt, strength) {
      for (let i = 0; i < n; i++) {
        life[i] += dt * (0.4 + (i % 5) * 0.1);
        if (life[i] > 1) life[i] = 0;
        const t = life[i];
        const a = i * 2.39996 + t * 2;
        pos[i * 3] = x + Math.cos(a) * (spread + t * spread * 2);
        pos[i * 3 + 1] = y + t * rise * strength;
        pos[i * 3 + 2] = z + Math.sin(a) * (spread + t * spread * 3);
      }
      g.attributes.position.needsUpdate = true;
      points.visible = strength > 0.02;
    },
  };
}

function makeSmoke(x, y, z) {
  const n = 30;
  const pos = new Float32Array(n * 3);
  const life = new Float32Array(n);
  for (let i = 0; i < n; i++) life[i] = i / n;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const points = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x5a5e66, size: 1.8, map: TX.puff(), transparent: true, opacity: 0.22, depthWrite: false }));
  points.frustumCulled = false;
  return {
    points,
    update(dt, strength, time) {
      for (let i = 0; i < n; i++) {
        life[i] += dt * 0.1;
        if (life[i] > 1) life[i] -= 1;
        const t = life[i];
        pos[i * 3] = x + t * 4 + Math.sin(time * 0.7 + i) * 0.3 * t;
        pos[i * 3 + 1] = y + t * 8;
        pos[i * 3 + 2] = z + t * 1.5 + Math.cos(time * 0.5 + i * 1.3) * 0.3 * t;
      }
      g.attributes.position.needsUpdate = true;
      points.visible = strength > 0.02;
    },
  };
}

// ---------- props scattered through the woods ----------
export function buildProps(world) {
  const group = new THREE.Group();
  const m = M();
  const woodGeos = [], boneGeos = [], reflectGeos = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const bake = (geo, x, y, z, ry = 0, rx = 0, rz = 0) => {
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    m4.compose(p.set(x, y, z), q, one);
    return geo.applyMatrix4(m4);
  };

  for (const mk of world.markers) {
    const h = world.height(mk.x, mk.z);
    woodGeos.push(bake(solid(new THREE.CylinderGeometry(0.05, 0.06, 1.3, 6).translate(0, 0.65, 0), 0x8a7a6a), mk.x, h, mk.z));
    reflectGeos.push(bake(new THREE.BoxGeometry(0.13, 0.18, 0.13).translate(0, 1.15, 0), mk.x, h, mk.z, mk.rot));
  }

  for (const f of world.fences) {
    f.posts.forEach((pt, i) => {
      const h = world.height(pt.x, pt.z);
      if (!pt.gone) woodGeos.push(bake(solid(new THREE.BoxGeometry(0.12, 1.15, 0.12).translate(0, 0.5, 0), 0x7a6a5c), pt.x, h, pt.z, f.rot, 0, pt.tilt));
      const nx = f.posts[i + 1];
      if (!nx || pt.gone || nx.gone) return;
      const h2 = world.height(nx.x, nx.z);
      for (const ry of [0.45, 0.85]) {
        if (ry > 0.6 && i % 3 === 1) continue;
        woodGeos.push(solid(beam(V(pt.x, h + ry, pt.z), V(nx.x, h2 + ry - (i % 2) * 0.15, nx.z), 0.04, 5), 0x8a7a6a));
      }
    });
  }

  for (const ef of world.effigies) {
    const h = world.height(ef.x, ef.z) + ef.y;
    const parts = [
      beam(V(0, 0.55, 0), V(0, 1.4, 0), 0.008, 3),
      beam(V(0, -0.1, 0), V(0, 0.55, 0), 0.03, 5),
      beam(V(-0.32, 0.35, 0), V(0.32, 0.35, 0), 0.025, 4),
      beam(V(0, -0.1, 0), V(-0.18, -0.55, 0), 0.022, 4),
      beam(V(0, -0.1, 0), V(0.18, -0.55, 0), 0.022, 4),
      beam(V(0, 0.55, 0), V(-0.15, 0.78, 0), 0.02, 4),
      beam(V(0, 0.55, 0), V(0.15, 0.78, 0), 0.02, 4),
    ];
    for (const gg of parts) woodGeos.push(bake(solid(gg, 0x5a4a3c), ef.x, h, ef.z, ef.rot));
  }

  for (const sk of world.skulls) {
    const h = world.height(sk.x, sk.z);
    woodGeos.push(bake(solid(new THREE.CylinderGeometry(0.06, 0.07, 1.6, 6).translate(0, 0.8, 0), 0x6a5a4c), sk.x, h, sk.z));
    const bones = [
      new THREE.BoxGeometry(0.2, 0.18, 0.22).translate(0, 1.62, 0),
      new THREE.BoxGeometry(0.12, 0.1, 0.24).translate(0, 1.56, 0.2),
      beam(V(-0.08, 1.7, 0), V(-0.3, 2.05, -0.05), 0.02, 4),
      beam(V(0.08, 1.7, 0), V(0.3, 2.05, -0.05), 0.02, 4),
      beam(V(-0.22, 1.93, -0.04), V(-0.38, 2.0, 0.08), 0.015, 4),
      beam(V(0.22, 1.93, -0.04), V(0.38, 2.0, 0.08), 0.015, 4),
    ];
    for (const gg of bones) boneGeos.push(bake(solid(gg, 0xffffff), sk.x, h, sk.z, sk.rot));
    for (const s of [-0.06, 0.06]) woodGeos.push(bake(solid(new THREE.BoxGeometry(0.05, 0.05, 0.02).translate(s, 1.66, 0.11), 0x050505), sk.x, h, sk.z, sk.rot));
  }

  if (woodGeos.length) {
    const w = new THREE.Mesh(merge(woodGeos), m.woodV);
    w.castShadow = true;
    group.add(w);
  }
  if (boneGeos.length) group.add(new THREE.Mesh(merge(boneGeos), m.bone));
  if (reflectGeos.length) group.add(new THREE.Mesh(merge(reflectGeos), glowing(1.4, 0.5, 0.12)));
  return group;
}

// ---------- car ----------
export function buildCar(world) {
  const m = M();
  const g = new THREE.Group();
  const paint = mat(0x5a1414, { roughness: 0.35, metalness: 0.5 });
  g.add(box(4.4, 0.75, 1.85, paint, 0, 0.7, 0));
  g.add(box(2.3, 0.65, 1.65, paint, -0.25, 1.4, 0));
  g.add(box(2.34, 0.42, 1.68, m.glass, -0.25, 1.4, 0));
  g.add(box(2.15, 0.14, 1.55, m.snowCap, -0.25, 1.79, 0));
  g.add(box(1.0, 0.1, 1.75, m.snowCap, -1.75, 1.12, 0));
  g.add(box(4.5, 0.18, 1.9, mat(0x1a1a1a, { roughness: 0.6 }), 0, 0.38, 0));
  for (const [x, z] of [[1.4, 0.92], [1.4, -0.92], [-1.45, 0.92], [-1.45, -0.92]]) {
    const wg = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 16);
    wg.rotateX(Math.PI / 2);
    const w = mesh(wg, mat(0x111214, { roughness: 0.8 }));
    w.position.set(x, 0.38, z);
    g.add(w);
  }
  const hinge = G(0.9, 1.08, 0);
  hinge.rotation.z = 0.95;
  hinge.add(box(1.3, 0.06, 1.75, paint, 0.65, 0, 0));
  g.add(hinge);
  const lights = [];
  for (const z of [0.62, -0.62]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.3), basic(0x333322));
    l.position.set(2.22, 0.78, z);
    g.add(l);
    lights.push(l);
  }
  const spot = new THREE.SpotLight(0xfff2cc, 0, 50, 0.5, 0.5, 1.4);
  spot.position.set(2.3, 0.8, 0);
  spot.target.position.set(12, 0, 0);
  g.add(spot, spot.target);
  g.position.set(world.car.x, world.height(world.car.x, world.car.z), world.car.z);
  return {
    group: g,
    setHeadlights(on) {
      spot.intensity = on ? 60 : 0;
      for (const l of lights) on ? l.material.color.setRGB(5, 4.6, 3.6) : l.material.color.setHex(0x333322);
    },
  };
}

// ---------- landmarks ----------
export function buildLandmarks(world) {
  const m = M();
  const group = new THREE.Group();
  const anim = [];
  for (const l of world.landmarks) {
    const g = G(l.x, world.height(l.x, l.z), l.z);
    g.rotation.y = l.rot;
    switch (l.type) {
      case 'campsite': {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const st = mesh(new THREE.DodecahedronGeometry(0.2, 0), m.stone);
          st.position.set(Math.cos(a) * 0.7, 0.08, Math.sin(a) * 0.7);
          g.add(st);
        }
        const ash = new THREE.Mesh(new THREE.CircleGeometry(0.6, 12), mat(0x1c1a19));
        ash.rotation.x = -Math.PI / 2;
        ash.position.y = 0.03;
        g.add(ash);
        for (const r of [0.3, 1.9]) {
          const lg = mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.9, 6), mat(0x141010));
          lg.rotation.set(Math.PI / 2, r, 0);
          lg.position.y = 0.1;
          g.add(lg);
        }
        const tent = (color) => mat(color, { map: TX.fabric(), roughness: 0.8, side: THREE.DoubleSide });
        const t1 = mesh(prism(2.4, 0.7, 2.6), tent(0x8a4428));
        t1.position.set(-3.2, 0, -1.5);
        t1.rotation.set(0, 0.6, 0.12);
        g.add(t1);
        const t2 = mesh(prism(2.3, 1.7, 2.6), tent(0x2f5238));
        t2.position.set(2.8, 0, 2.8);
        t2.rotation.set(0, -0.9, 0.32);
        g.add(t2);
        const flap = box(1.1, 0.04, 1.4, tent(0x2f5238), 1.5, 0.05, 1.6);
        flap.rotation.y = 0.5;
        g.add(flap);
        const bag = box(0.7, 0.15, 1.9, mat(0x2a4a7a, { map: TX.fabric() }), -0.9, 0.08, 2.6);
        bag.rotation.y = 1.2;
        g.add(bag);
        const cooler = box(0.7, 0.45, 0.45, mat(0x8a2a2a, { roughness: 0.5 }), 1.6, 0.22, -2.2);
        cooler.rotation.set(0, 0.4, Math.PI / 2);
        g.add(cooler);
        const chair = box(0.5, 0.05, 0.5, mat(0x3a5a3a), -1.9, 0.25, 0.8);
        chair.rotation.set(1.2, 0.3, 0);
        g.add(chair);
        const stain = new THREE.Mesh(new THREE.CircleGeometry(0.9, 12), mat(0x2a0404, { roughness: 0.3 }));
        stain.rotation.x = -Math.PI / 2;
        stain.position.set(-2.2, 0.03, 0.2);
        g.add(stain);
        break;
      }
      case 'graves': {
        GRAVE_SPOTS.forEach(([gx, gz], i) => {
          const tilt = ((i * 37) % 7 - 3) * 0.04;
          if (i % 3 === 1) {
            const cross = new THREE.Mesh(merge([
              beam(V(0, 0, 0), V(0, 1.3, 0), 0.045, 6),
              beam(V(-0.35, 0.95, 0), V(0.35, 0.95, 0), 0.04, 6),
            ]), m.woodV);
            cross.position.set(gx, 0, gz);
            cross.rotation.set(tilt, 0, tilt * 1.5);
            cross.castShadow = true;
            g.add(cross);
          } else {
            const hs = 0.85 + (i % 2) * 0.25;
            const stone = box(0.62, hs, 0.18, m.stone, gx, hs / 2, gz);
            stone.rotation.set(tilt, (i % 4 - 1.5) * 0.08, -tilt);
            g.add(stone);
            g.add(box(0.64, 0.06, 0.2, m.snowCap, gx, hs, gz));
          }
          const mound = mesh(new THREE.IcosahedronGeometry(0.55, 1), m.snowCap);
          mound.scale.set(0.9, 0.25, 1.6);
          if (Math.abs(gz) < 0.2) {
            mound.position.set(gx + (gx < 0 ? 0.95 : -0.95), 0.02, gz);
            mound.rotation.y = Math.PI / 2;
          } else {
            mound.position.set(gx, 0.02, gz + (gz < 0 ? 0.95 : -0.95));
          }
          g.add(mound);
        });
        const iron = mat(0x2a2a2e, { roughness: 0.6, metalness: 0.5 });
        g.add(mesh(beam(V(-1.2, 0, 4.2), V(-1.25, 2.3, 4.2), 0.07, 6), iron));
        g.add(mesh(beam(V(1.2, 0, 4.2), V(1.3, 2.2, 4.2), 0.07, 6), iron));
        g.add(mesh(beam(V(-1.25, 2.25, 4.2), V(1.3, 2.15, 4.2), 0.05, 6), iron));
        break;
      }
      case 'shed': {
        g.add(box(3.6, 2.4, 3, m.rust, 0, 1.2, 0));
        const shedRoof = box(3.9, 0.16, 3.4, m.snowCap, 0, 2.5, 0);
        shedRoof.rotation.x = 0.08;
        g.add(shedRoof);
        const door = box(1, 1.9, 0.08, m.metal, 0.35, 0.95, 1.7);
        door.rotation.y = -0.7;
        g.add(door);
        g.add(box(0.5, 0.8, 0.5, mat(0x6b5a2a), -1.2, 0.4, 1.9));
        break;
      }
      case 'stand': {
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(beam(V(a, 0, b), V(a * 0.9, 3.7, b * 0.9), 0.08, 6), m.wood));
        g.add(box(2.4, 0.15, 2.4, m.wood, 0, 3.7, 0));
        g.add(box(2.4, 0.08, 0.08, m.wood, 0, 4.4, -1.15));
        g.add(box(0.08, 0.08, 2.4, m.wood, -1.15, 4.4, 0));
        g.add(box(0.08, 0.08, 2.4, m.wood, 1.15, 4.4, 0));
        g.add(box(2.4, 0.06, 2.4, m.snowCap, 0, 3.8, 0));
        for (const x of [-0.3, 0.3]) g.add(mesh(beam(V(x, 0, 1.9), V(x, 3.7, 1.15), 0.04, 5), m.wood));
        for (let i = 1; i < 9; i++) {
          const t = i / 9;
          g.add(box(0.6, 0.05, 0.05, m.wood, 0, t * 3.7, 1.9 - t * 0.75));
        }
        break;
      }
      case 'lake': {
        const ice = new THREE.Mesh(new THREE.CircleGeometry(15, 48), mat(0x9fb6c8, {
          roughness: 0.12, metalness: 0.05, normalMap: TX.repeat(TX.snowNormal(), 3), normalScale: new THREE.Vector2(0.2, 0.2),
        }));
        ice.rotation.x = -Math.PI / 2;
        ice.position.y = 0.04;
        ice.receiveShadow = true;
        g.add(ice);
        const hole = new THREE.Mesh(new THREE.CircleGeometry(1.3, 16), basic(0x010203));
        hole.rotation.x = -Math.PI / 2;
        hole.position.set(4, 0.06, -3);
        g.add(hole);
        g.add(box(0.5, 0.05, 0.5, mat(0x2e4a2e), 5.6, 0.4, -3.2));
        for (let i = 0; i < 6; i++) {
          const a = i * 1.1 + 0.3;
          const r = mesh(new THREE.DodecahedronGeometry(0.5 + (i % 3) * 0.2, 1), m.stone);
          r.position.set(Math.cos(a) * 15.6, 0.1, Math.sin(a) * 15.6);
          g.add(r);
        }
        break;
      }
      case 'truck': {
        const t = new THREE.Group();
        t.add(box(2.2, 0.9, 5.2, m.rust, 0, 0.8, 0));
        t.add(box(2.0, 0.95, 1.9, m.rust, 0, 1.7, 0.7));
        t.add(box(2.04, 0.5, 1.94, m.glass, 0, 1.75, 0.7));
        t.add(box(2.0, 0.12, 1.8, m.snowCap, 0, 2.22, 0.7));
        t.add(box(2.1, 0.1, 1.6, m.snowCap, 0, 1.3, 2.1));
        for (const [x, z] of [[1.05, 1.7], [-1.05, 1.7], [1.05, -1.7], [-1.05, -1.7]]) {
          const wg = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14);
          wg.rotateZ(Math.PI / 2);
          const w = mesh(wg, mat(0x111111, { roughness: 0.85 }));
          w.position.set(x, 0.42, z);
          t.add(w);
        }
        const door = box(0.08, 0.9, 1.1, m.rust, 1.5, 1.4, 1.0);
        door.rotation.y = 0.9;
        t.add(door);
        t.rotation.set(0.06, 0, 0.16);
        g.add(t);
        break;
      }
      case 'tower': {
        const geos = [];
        const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        const at = (k, y) => { const w = 1.6 - (y / 22) * 1.25; return V(legs[k][0] * w, y, legs[k][1] * w); };
        for (let k = 0; k < 4; k++) geos.push(beam(at(k, 0), at(k, 22), 0.07, 6));
        for (let y = 3; y < 22; y += 3) {
          for (let k = 0; k < 4; k++) {
            geos.push(beam(at(k, y), at((k + 1) % 4, y), 0.03, 4));
            geos.push(beam(at(k, y - 3), at((k + 1) % 4, y), 0.025, 4));
          }
        }
        const tower = new THREE.Mesh(merge(geos), mat(0xffffff, { vertexColors: true, color: 0x6a6e74, roughness: 0.5, metalness: 0.6 }));
        tower.castShadow = true;
        g.add(tower);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), glowing(8, 0.6, 0.3, { fog: false }));
        beacon.position.y = 22.3;
        g.add(beacon);
        anim.push((t) => { beacon.visible = (t % 2.2) < 0.9; });
        g.add(box(1.2, 1.4, 0.8, m.metal, -2.7, 0.7, 0.6));
        break;
      }
      case 'stones': {
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          const hh = 2.3 + (i % 3) * 0.3;
          const s = box(0.95, hh, 0.55, m.stone, Math.cos(a) * 5, hh / 2 - 0.1, Math.sin(a) * 5);
          s.rotation.set(i % 2 ? 0.08 : -0.06, -a + Math.PI / 2, (i % 3 - 1) * 0.07);
          g.add(s);
          const cap = box(0.98, 0.1, 0.58, m.snowCap, Math.cos(a) * 5, hh - 0.08, Math.sin(a) * 5);
          cap.rotation.copy(s.rotation);
          g.add(cap);
        }
        g.add(box(1.7, 0.5, 1.1, m.stone, 0, 0.25, 0));
        const sticks = [
          beam(V(0, 0.5, 0), V(0, 2.2, 0), 0.035, 5),
          beam(V(-0.6, 1.6, 0), V(0.6, 1.6, 0), 0.03, 5),
          beam(V(0, 2.2, 0), V(-0.5, 2.8, 0), 0.025, 4),
          beam(V(0, 2.2, 0), V(0.5, 2.8, 0), 0.025, 4),
          beam(V(-0.4, 2.55, 0), V(-0.65, 2.6, 0), 0.02, 4),
          beam(V(0.4, 2.55, 0), V(0.65, 2.6, 0), 0.02, 4),
        ];
        g.add(new THREE.Mesh(merge(sticks.map((s) => solid(s, 0x5a4a3c))), m.woodV));
        break;
      }
    }
    group.add(g);
  }
  return { group, update: (t) => anim.forEach((f) => f(t)) };
}

// ---------- items ----------
export function buildItem(type) {
  const g = new THREE.Group();
  const shiny = (c) => mat(c, { roughness: 0.35, metalness: 0.6 });
  switch (type) {
    case 'keys': {
      const ring = mesh(new THREE.TorusGeometry(0.07, 0.015, 8, 16), shiny(0xb8bcc4));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.02;
      g.add(ring);
      g.add(box(0.2, 0.02, 0.05, shiny(0xc9ccd2), 0.15, 0.02, 0));
      g.add(box(0.12, 0.02, 0.08, mat(0xc03030), -0.12, 0.02, 0.04));
      g.scale.setScalar(1.6);
      break;
    }
    case 'gas':
      g.add(box(0.38, 0.48, 0.18, mat(0xb01a12, { roughness: 0.45 }), 0, 0.24, 0));
      g.add(box(0.22, 0.05, 0.06, mat(0x2a0a08), 0, 0.52, 0));
      g.add(mesh(beam(V(0.13, 0.46, 0), V(0.24, 0.6, 0), 0.03, 8), mat(0x222222)));
      break;
    case 'battery':
      g.add(box(0.42, 0.28, 0.26, mat(0x18181a, { roughness: 0.5 }), 0, 0.14, 0));
      g.add(box(0.06, 0.06, 0.06, mat(0xc02020), 0.13, 0.31, 0.06));
      g.add(box(0.06, 0.06, 0.06, mat(0x222222), -0.13, 0.31, 0.06));
      g.add(box(0.43, 0.06, 0.27, mat(0x2a5aa0), 0, 0.16, 0));
      break;
    case 'plugs':
      g.add(box(0.32, 0.12, 0.2, mat(0xd8782a), 0, 0.06, 0));
      for (const x of [-0.08, 0, 0.08]) g.add(mesh(beam(V(x, 0.12, 0), V(x, 0.26, 0), 0.02, 8), shiny(0xe6e6e6)));
      break;
    case 'cells':
      g.add(box(0.2, 0.11, 0.07, mat(0xe0c020), 0, 0.055, 0));
      g.add(box(0.2, 0.05, 0.075, mat(0x111111), 0, 0.1, 0));
      g.scale.setScalar(1.4);
      break;
  }
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.sparkle(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sp.material.color.setRGB(type === 'cells' ? 2.2 : 2.4, type === 'cells' ? 2 : 2.4, type === 'cells' ? 1.2 : 2.4);
  sp.scale.setScalar(0.45);
  sp.position.y = 0.4;
  g.add(sp);
  g.userData.sparkle = sp;
  return g;
}
