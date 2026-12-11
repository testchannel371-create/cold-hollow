// The characters, sculpted from soft blended shapes (see sdf.js) into single
// seamless meshes with baked shading, then bound to skeletons:
// the campers, the creature, and your own gloved hand holding the flashlight.
// Meshes are generated once and shared.

import * as THREE from 'three';
import { mat, pmat, basic, glowing } from './render.js';
import * as TX from './textures.js';
import { cone, ell, rbox, sculpt, skeleton } from './sdf.js';
import { makeBeam, labelSprite } from './models.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// A thin limb hanging down from its joint, tapering from r0 to r1.
function taperLimb(r0, r1, len, segs = 8) {
  const pts = [];
  for (let i = 0; i <= 3; i++) { const a = (i / 3) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.sin(a) * r0, Math.cos(a) * r0 * 0.7)); }
  for (let i = 1; i < 6; i++) { const t = i / 6; pts.push(new THREE.Vector2(r0 + (r1 - r0) * t + Math.sin(t * Math.PI) * r0 * 0.15, -len * t)); }
  for (let i = 0; i <= 3; i++) { const a = (i / 3) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.cos(a) * r1, -len - Math.sin(a) * r1 * 0.7)); }
  pts.reverse();
  return new THREE.LatheGeometry(pts, segs);
}

function bindSkinned(root, sk, geos, mats) {
  const meshes = geos.map((g) => {
    g.userData.keep = true; // shared by every copy of this character
    const m = new THREE.SkinnedMesh(g, mats);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    root.add(m);
    return m;
  });
  root.updateMatrixWorld(true);
  const skel = new THREE.Skeleton(sk.list);
  for (const m of meshes) m.bind(skel);
  return meshes;
}

// =====================================================================
// Campers. Face toward -z (like the camera at yaw 0).
// =====================================================================
const CAMPER_JOINTS = [
  ['root', null, [0, 0, 0]],
  ['hips', 'root', [0, 0.98, 0]],
  ['spine', 'hips', [0, 1.06, 0]],
  ['chest', 'spine', [0, 1.32, 0]],
  ['neck', 'chest', [0, 1.55, 0]],
  ['head', 'neck', [0, 1.64, 0]],
  ['shL', 'chest', [-0.23, 1.47, 0]], ['elL', 'shL', [-0.29, 1.19, 0]], ['wrL', 'elL', [-0.335, 0.935, 0]],
  ['shR', 'chest', [0.23, 1.47, 0]], ['elR', 'shR', [0.29, 1.19, 0]], ['wrR', 'elR', [0.335, 0.935, 0]],
  ['thL', 'hips', [-0.1, 0.93, 0]], ['knL', 'thL', [-0.1, 0.5, 0]], ['anL', 'knL', [-0.1, 0.085, 0]],
  ['thR', 'hips', [0.1, 0.93, 0]], ['knR', 'thR', [0.1, 0.5, 0]], ['anR', 'knR', [0.1, 0.085, 0]],
];
const CAMPER_BONES = CAMPER_JOINTS.map((j) => j[0]);
const SKIN = 0, JACKET = 1, TRIM = 2, PANTS = 3, BOOTS = 4, GLOVES = 5, KNIT = 6, SCARF = 7, PACK = 8, HAIR = 9, SOLE = 10, ROLL = 11;

function camperBodyShapes() {
  const S = [];
  for (const s of [-1, 1]) {
    const x = 0.1 * s, L = s < 0 ? 'L' : 'R';
    S.push(cone([x * 0.95, 0.95, 0], [x, 0.52, 0], 0.088, 0.064, { region: PANTS, bone: 'th' + L, k: 0.04 }));
    S.push(ell([x, 0.5, -0.014], [0.054, 0.05, 0.05], { region: PANTS, bone: 'kn' + L, k: 0.03 }));
    S.push(cone([x, 0.5, 0], [x, 0.17, 0.008], 0.06, 0.05, { region: PANTS, bone: 'kn' + L, k: 0.03 }));
    S.push(ell([x, 0.36, 0.03], [0.05, 0.09, 0.045], { region: PANTS, bone: 'kn' + L, k: 0.03 }));
    S.push(cone([x, 0.21, 0.004], [x, 0.07, 0], 0.062, 0.066, { region: BOOTS, bone: 'an' + L, k: 0.02 }));
    S.push(cone([x, 0.215, 0.004], [x, 0.195, 0.004], 0.069, 0.069, { region: BOOTS, bone: 'an' + L, k: 0.008 }));
    S.push(rbox([x, 0.05, -0.04], [0.04, 0.028, 0.095], 0.03, { region: BOOTS, bone: 'an' + L, k: 0.03 }));
    S.push(rbox([x, 0.012, -0.04], [0.05, 0.007, 0.122], 0.008, { region: SOLE, bone: 'an' + L, k: 0.008 }));
  }
  S.push(ell([0, 0.96, 0.005], [0.165, 0.11, 0.115], { region: PANTS, bone: 'hips', k: 0.05 }));
  // puffer jacket: two soft masses with quilted rolls around them
  const lower = { c: 1.13, rx: 0.18, ry: 0.17, rz: 0.13 }, upper = { c: 1.35, rx: 0.195, ry: 0.2, rz: 0.135 };
  S.push(ell([0, lower.c, 0], [lower.rx, lower.ry, lower.rz], { region: JACKET, bone: 'spine', k: 0.07 }));
  S.push(ell([0, upper.c, 0], [upper.rx, upper.ry, upper.rz], { region: JACKET, bone: 'chest', k: 0.07 }));
  const at = (E, y) => Math.sqrt(Math.max(0, 1 - ((y - E.c) / E.ry) ** 2));
  for (const y of [1.05, 1.14, 1.23, 1.32, 1.41]) {
    const kL = at(lower, y), kU = at(upper, y);
    const rx = Math.max(lower.rx * kL, upper.rx * kU) + 0.012, rz = Math.max(lower.rz * kL, upper.rz * kU) + 0.012;
    S.push(ell([0, y, 0], [rx, 0.028, rz], { region: JACKET, bone: y < 1.2 ? 'spine' : 'chest', k: 0.022 }));
  }
  S.push(ell([0, 0.995, 0], [0.183, 0.034, 0.14], { region: TRIM, bone: 'hips', k: 0.02 }));
  S.push(cone([0, 1.0, -0.143], [0, 1.5, -0.141], 0.007, 0.007, { region: TRIM, bone: 'chest', k: 0.012 }));
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'L' : 'R';
    S.push(ell([0.2 * s, 1.465, 0], [0.09, 0.075, 0.085], { region: JACKET, bone: 'chest', k: 0.05 }));
    S.push(cone([0.23 * s, 1.46, 0], [0.29 * s, 1.19, 0], 0.07, 0.06, { region: JACKET, bone: 'sh' + L, k: 0.025 }));
    S.push(ell([0.26 * s, 1.33, 0], [0.072, 0.03, 0.072], { region: JACKET, bone: 'sh' + L, k: 0.02 }));
    S.push(ell([0.29 * s, 1.19, 0.004], [0.062, 0.052, 0.06], { region: JACKET, bone: 'el' + L, k: 0.03, soft: 0.035 }));
    S.push(cone([0.29 * s, 1.19, 0], [0.333 * s, 0.975, 0], 0.058, 0.05, { region: JACKET, bone: 'el' + L, k: 0.025 }));
    S.push(ell([0.312 * s, 1.08, 0], [0.06, 0.026, 0.06], { region: JACKET, bone: 'el' + L, k: 0.02 }));
    S.push(cone([0.333 * s, 0.99, 0], [0.337 * s, 0.955, 0], 0.054, 0.054, { region: TRIM, bone: 'el' + L, k: 0.01 }));
    S.push(ell([0.34 * s, 0.875, -0.006], [0.03, 0.056, 0.046], { region: GLOVES, bone: 'wr' + L, k: 0.02 }));
    S.push(cone([0.342 * s, 0.84, -0.026], [0.35 * s, 0.79, -0.03], 0.021, 0.016, { region: GLOVES, bone: 'wr' + L, k: 0.015 }));
    S.push(cone([0.335 * s, 0.9, -0.046], [0.33 * s, 0.86, -0.062], 0.014, 0.012, { region: GLOVES, bone: 'wr' + L, k: 0.012 }));
  }
  S.push(cone([0, 1.49, 0.012], [0, 1.66, 0.0], 0.05, 0.047, { region: SKIN, bone: 'neck', k: 0.02 }));
  S.push(ell([0, 1.525, 0.03], [0.13, 0.055, 0.12], { region: TRIM, bone: 'chest', k: 0.04 }));
  S.push(ell([0, 1.515, 0.125], [0.135, 0.085, 0.07], { region: TRIM, bone: 'chest', k: 0.04 }));
  S.push(ell([0, 1.565, -0.005], [0.083, 0.04, 0.083], { region: SCARF, bone: 'neck', k: 0.02 }));
  S.push(rbox([0.05, 1.42, -0.15], [0.034, 0.09, 0.011], 0.011, { region: SCARF, bone: 'chest', k: 0.015, rot: [0.12, 0, 0.12] }));
  S.push(rbox([0, 1.3, 0.2], [0.13, 0.17, 0.055], 0.055, { region: PACK, bone: 'chest', k: 0.03 }));
  S.push(rbox([0, 1.16, 0.262], [0.095, 0.055, 0.02], 0.022, { region: PACK, bone: 'chest', k: 0.018 }));
  S.push(cone([-0.165, 1.5, 0.2], [0.165, 1.5, 0.2], 0.056, 0.056, { region: ROLL, bone: 'chest', k: 0.015 }));
  for (const x of [-0.1, 0.1]) S.push(cone([x, 1.5, 0.14], [x, 1.5, 0.26], 0.06, 0.06, { region: PACK, bone: 'chest', k: 0.006 }));
  for (const s of [-1, 1]) S.push(cone([0.11 * s, 1.5, -0.105], [0.12 * s, 1.2, -0.145], 0.017, 0.017, { region: PACK, bone: 'chest', k: 0.01 }));
  return S;
}

function camperHeadShapes() {
  const H = [];
  const b = { region: SKIN, bone: 'head' };
  H.push(cone([0, 1.55, 0.012], [0, 1.67, 0.0], 0.05, 0.047, { region: SKIN, bone: 'neck', k: 0.02 }));
  H.push(ell([0, 1.77, 0.005], [0.087, 0.11, 0.1], { ...b, k: 0.03 }));
  H.push(ell([0, 1.705, -0.03], [0.068, 0.054, 0.068], { ...b, k: 0.035 }));
  H.push(ell([0, 1.69, -0.064], [0.027, 0.021, 0.028], { ...b, k: 0.02 }));
  for (const s of [-1, 1]) {
    H.push(ell([0.05 * s, 1.744, -0.068], [0.027, 0.021, 0.024], { ...b, k: 0.025 }));
    H.push(ell([0.034 * s, 1.778, -0.088], [0.019, 0.0125, 0.013], { sub: true, k: 0.012 }));
    H.push(ell([0.089 * s, 1.765, 0.005], [0.013, 0.027, 0.019], { ...b, k: 0.012 }));
    H.push(ell([0.012 * s, 1.743, -0.103], [0.009, 0.007, 0.008], { ...b, k: 0.008 }));
  }
  H.push(cone([0, 1.775, -0.093], [0, 1.747, -0.112], 0.0105, 0.0155, { ...b, k: 0.012 }));
  H.push(ell([0, 1.796, -0.083], [0.064, 0.0125, 0.02], { ...b, k: 0.018 }));
  H.push(rbox([0, 1.684, -0.018], [0.058, 0.034, 0.064], 0.028, { region: SCARF, bone: 'head', k: 0.008 }));
  for (const y of [1.66, 1.69]) H.push(ell([0, y, -0.02], [0.088, 0.01, 0.093], { region: SCARF, bone: 'head', k: 0.012 }));
  H.push(ell([0, 1.75, -0.108], [0.016, 0.016, 0.016], { paint: 0xffc8c0, soft: 0.02, amt: 0.6 }));
  for (const s of [-1, 1]) H.push(ell([0.05 * s, 1.748, -0.072], [0.022, 0.016, 0.02], { paint: 0xffd0c8, soft: 0.025, amt: 0.5 }));
  H.push(ell([0, 1.775, 0.045], [0.092, 0.06, 0.07], { region: HAIR, bone: 'head', k: 0.01 }));
  H.push(ell([0, 1.84, 0.005], [0.098, 0.085, 0.105], { region: KNIT, bone: 'head', k: 0.01 }));
  H.push(ell([0, 1.815, 0.005], [0.104, 0.026, 0.111], { region: KNIT, bone: 'head', k: 0.008 }));
  H.push(ell([0, 1.94, 0.012], [0.038, 0.038, 0.038], { region: KNIT, bone: 'head', k: 0.012 }));
  return H;
}

let camperGeo = null;
function camperGeometry() {
  if (!camperGeo) {
    camperGeo = [
      sculpt(camperBodyShapes(), { cell: 0.012, bones: CAMPER_BONES, ao: 0.5 }),
      sculpt(camperHeadShapes(), { cell: 0.005, bones: CAMPER_BONES, ao: 0.4 }),
    ];
  }
  return camperGeo;
}

function camperMaterials(color) {
  const base = new THREE.Color(color);
  const fab = { map: TX.fabric(), scale: 14, strength: 0.6 };
  const knitT = { map: TX.knit(), scale: 24, strength: 0.75 };
  const cloth = (c, tri = fab) => {
    const col = new THREE.Color(c);
    return pmat(col, { vertexColors: true, roughness: 0.78, sheen: 0.6, sheenRoughness: 0.5, sheenColor: col.clone().lerp(new THREE.Color(0xffffff), 0.45) }, { tri });
  };
  const M = [];
  M[SKIN] = pmat(0xd09f84, { vertexColors: true, roughness: 0.55, sheen: 0.25, sheenColor: 0xffc0a0 });
  M[JACKET] = cloth(base);
  M[TRIM] = cloth(base.clone().multiplyScalar(0.55));
  M[PANTS] = cloth(0x2a2f3a);
  M[BOOTS] = pmat(0x3b2a1e, { vertexColors: true, roughness: 0.45, clearcoat: 0.25 });
  M[GLOVES] = cloth(0x25272b);
  M[KNIT] = cloth(base.clone().lerp(new THREE.Color(0x1a1a1a), 0.5), knitT);
  M[SCARF] = cloth(0x8c2f2a, knitT);
  M[PACK] = cloth(0x3d4635);
  M[HAIR] = pmat(0x2a1d14, { vertexColors: true, roughness: 0.6, sheen: 0.4, sheenColor: 0x7a5a40 });
  M[SOLE] = pmat(0x121212, { vertexColors: true, roughness: 0.9 });
  M[ROLL] = cloth(0x5a4632);
  return M;
}

export function buildCamper(color, name) {
  const sk = skeleton(CAMPER_JOINTS);
  const root = new THREE.Group();
  root.add(sk.root);
  bindSkinned(root, sk, camperGeometry(), camperMaterials(color));
  const B = sk.bones, W = sk.world;
  const at = (bone, p) => new THREE.Vector3(p[0] - W[bone][0], p[1] - W[bone][1], p[2] - W[bone][2]);

  // eyes and brows
  const white = pmat(0xe4ded6, { roughness: 0.12, clearcoat: 1 }), browM = mat(0x2a1d14);
  const iris = basic(new THREE.Color(color).lerp(new THREE.Color(0x3a2a1a), 0.75)), pupil = basic(0x020202);
  const lidM = pmat(0xc8957a, { roughness: 0.6, sheen: 0.25, sheenColor: 0xffc0a0 });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0104, 14, 10), white);
    eye.position.copy(at('head', [0.034 * s, 1.778, -0.081]));
    const ir = new THREE.Mesh(new THREE.CircleGeometry(0.0052, 16), iris);
    ir.rotation.y = Math.PI;
    ir.position.copy(at('head', [0.034 * s, 1.778, -0.0915]));
    const pu = new THREE.Mesh(new THREE.CircleGeometry(0.0023, 12), pupil);
    pu.rotation.y = Math.PI;
    pu.position.copy(at('head', [0.034 * s, 1.778, -0.0917]));
    const up = new THREE.Mesh(new THREE.SphereGeometry(0.0112, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.42), lidM);
    up.rotation.x = -0.55;
    up.position.copy(eye.position);
    const lo = new THREE.Mesh(new THREE.SphereGeometry(0.011, 14, 4, 0, Math.PI * 2, Math.PI * 0.8, Math.PI * 0.2), lidM);
    lo.rotation.x = 0.35;
    lo.position.copy(eye.position);
    B.head.add(pu, up, lo);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.0045, 0.008), browM);
    brow.position.copy(at('head', [0.034 * s, 1.8, -0.094]));
    brow.rotation.z = -s * 0.12;
    B.head.add(eye, ir, brow);
  }
  // flashlight held in the right hand
  const torch = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.22, 16), pmat(0x1c1c1e, { metalness: 0.8, roughness: 0.35 }));
  torch.position.copy(at('wrR', [0.343, 0.82, -0.03]));
  const lensM = glowing(3, 2.8, 2.4);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.026, 16), lensM);
  lens.rotation.x = Math.PI / 2;
  lens.position.copy(at('wrR', [0.343, 0.709, -0.03]));
  const beam = makeBeam(14, 0.42, 0.05);
  beam.position.copy(lens.position);
  const tip = new THREE.Object3D();
  tip.position.copy(at('wrR', [0.343, 0.69, -0.03]));
  B.wrR.add(torch, lens, beam, tip);

  const label = labelSprite(name, color);
  label.position.y = 2.3;
  root.add(label);

  let phase = 0, breathe = Math.random() * 6;
  const lookSeed = Math.random() * 10;
  return {
    group: root,
    label,
    tip,
    beam,
    // o: { speed, pitch, t, fl }
    update(dt, o) {
      const sp = o.speed;
      const walk = Math.min(1, sp / 2.5), run = clamp((sp - 4) / 1.5, 0, 1);
      phase += (dt * sp * (Math.PI * 2)) / (1.55 + run * 0.7);
      const s = Math.sin(phase), c = Math.cos(phase);
      const amp = walk * (0.5 + run * 0.35);
      B.thL.rotation.x = s * amp;
      B.thR.rotation.x = -s * amp;
      B.knL.rotation.x = -(0.06 + Math.max(0, c) * 1.1 * amp);
      B.knR.rotation.x = -(0.06 + Math.max(0, -c) * 1.1 * amp);
      B.anL.rotation.x = -(B.thL.rotation.x + B.knL.rotation.x) * 0.6;
      B.anR.rotation.x = -(B.thR.rotation.x + B.knR.rotation.x) * 0.6;
      B.hips.position.y = 0.98 - run * 0.05 + Math.abs(c) * 0.045 * amp;
      B.hips.rotation.z = s * 0.04 * amp;
      B.spine.rotation.x = -(0.03 + run * 0.3);
      B.spine.rotation.y = s * 0.12 * amp;
      breathe += dt * (1.6 + run * 2.5);
      B.chest.rotation.x = Math.sin(breathe) * 0.02;
      B.shL.rotation.set(-s * amp * 0.9 + 0.05, 0, -0.05 - run * 0.1);
      B.elL.rotation.x = 0.25 + run * 1.0;
      B.shR.rotation.set(Math.PI / 2 + o.pitch - 0.18 + Math.sin(phase * 2) * 0.03 * amp, 0, 0);
      B.elR.rotation.x = 0.18;
      B.head.rotation.x = o.pitch * 0.55 - B.spine.rotation.x * 0.5;
      B.head.rotation.y = sp < 0.3 ? Math.sin(o.t * 0.4 + lookSeed) * 0.18 : 0;
      beam.visible = o.fl;
      lensM.color.setRGB(o.fl ? 3 : 0.04, o.fl ? 2.8 : 0.04, o.fl ? 2.4 : 0.04);
    },
  };
}

// =====================================================================
// The creature. Face toward +z. Skin stretched over bone: ribs, hip bones,
// knees and knuckles press through it. Poses are snapped, never blended:
// it is simply different each time you look back.
// =====================================================================
const MONSTER_JOINTS = [
  ['root', null, [0, 0, 0]],
  ['hips', 'root', [0, 1.74, 0]],
  ['spine', 'hips', [0, 1.8, 0]],
  ['chest', 'spine', [0, 2.2, -0.01]],
  ['neck', 'chest', [0, 2.62, 0.0]],
  ['head', 'neck', [0, 2.96, 0.05]],
  ['jaw', 'head', [0, 3.08, 0.0]],
  ['shL', 'chest', [-0.29, 2.56, -0.02]], ['elL', 'shL', [-0.33, 1.76, 0]], ['wrL', 'elL', [-0.35, 0.86, 0.02]],
  ['shR', 'chest', [0.29, 2.56, -0.02]], ['elR', 'shR', [0.33, 1.76, 0]], ['wrR', 'elR', [0.35, 0.86, 0.02]],
  ['thL', 'hips', [-0.12, 1.7, 0]], ['knL', 'thL', [-0.125, 0.92, 0.02]], ['anL', 'knL', [-0.125, 0.1, -0.02]],
  ['thR', 'hips', [0.12, 1.7, 0]], ['knR', 'thR', [0.125, 0.92, 0.02]], ['anR', 'knR', [0.125, 0.1, -0.02]],
];
// Long three-jointed fingers: the knuckle, the first joint and the tip.
const finger = (f) => {
  const len = f === 1 || f === 2 ? 1 : 0.86;
  const y0 = 0.712, y1 = y0 - 0.13 * len, y2 = y1 - 0.11 * len, y3 = y2 - 0.08 * len;
  return { z: 0.022 + (f - 1.5) * 0.026, y0, y1, y2, y3 };
};
for (const [s, L] of [[-1, 'L'], [1, 'R']]) {
  for (let f = 0; f < 4; f++) {
    const F = finger(f);
    MONSTER_JOINTS.push(['f' + L + f + 'a', 'wr' + L, [0.354 * s, F.y0, F.z]], ['f' + L + f + 'b', 'f' + L + f + 'a', [0.354 * s, F.y1, F.z]]);
  }
  MONSTER_JOINTS.push(['t' + L, 'wr' + L, [0.346 * s, 0.8, 0.06]]);
}
const MONSTER_BONES = MONSTER_JOINTS.map((j) => j[0]);
const FROST = 0x9c8a94; // dark, dead-looking extremities

function monsterBodyShapes() {
  const S = [];
  const sk = { region: 0 };
  // pelvis: narrow, hip bones jutting out under the skin
  S.push(ell([0, 1.77, 0], [0.145, 0.1, 0.098], { ...sk, bone: 'hips', k: 0.05 }));
  for (const s of [-1, 1]) {
    S.push(ell([0.128 * s, 1.835, 0.03], [0.035, 0.026, 0.05], { ...sk, bone: 'hips', k: 0.03, rot: [0, 0, -0.5 * s] }));
    S.push(ell([0.07 * s, 1.73, -0.055], [0.07, 0.085, 0.065], { ...sk, bone: 'hips', k: 0.05 }));
  }
  // long sinewy legs with big knobbly knees
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'L' : 'R';
    S.push(cone([0.12 * s, 1.74, 0], [0.125 * s, 0.95, 0.02], 0.088, 0.05, { ...sk, bone: 'th' + L, k: 0.04 }));
    S.push(ell([0.125 * s, 1.43, 0.03], [0.068, 0.24, 0.066], { ...sk, bone: 'th' + L, k: 0.05 }));
    S.push(ell([0.1 * s, 1.5, -0.02], [0.05, 0.2, 0.058], { ...sk, bone: 'th' + L, k: 0.05 }));
    S.push(ell([0.125 * s, 0.935, 0.05], [0.045, 0.05, 0.04], { ...sk, bone: 'kn' + L, k: 0.025, soft: 0.04 }));
    S.push(ell([0.125 * s, 0.94, 0.0], [0.055, 0.06, 0.05], { ...sk, bone: 'kn' + L, k: 0.03, soft: 0.04 }));
    S.push(cone([0.125 * s, 0.92, 0.02], [0.125 * s, 0.12, -0.02], 0.048, 0.03, { ...sk, bone: 'kn' + L, k: 0.025 }));
    S.push(ell([0.125 * s, 0.67, -0.035], [0.045, 0.17, 0.047], { ...sk, bone: 'kn' + L, k: 0.04 }));
    S.push(cone([0.125 * s, 0.88, 0.055], [0.125 * s, 0.2, 0.02], 0.013, 0.011, { ...sk, bone: 'kn' + L, k: 0.02 }));
    S.push(ell([0.125 * s, 0.93, 0.03], [0.07, 0.08, 0.07], { paint: 0xe8c4c4, soft: 0.05, amt: 0.6 }));
  }
  // starved belly sunken under the ribs, the spine showing through the back
  S.push(cone([0, 1.8, -0.005], [0, 2.17, -0.015], 0.098, 0.112, { ...sk, bone: 'spine', k: 0.06 }));
  S.push(ell([0, 1.97, 0.13], [0.085, 0.11, 0.045], { sub: true, k: 0.05 }));
  const chest = { c: 2.37, rx: 0.165, ry: 0.245, rz: 0.122 };
  const ring = (y) => Math.sqrt(Math.max(0, 1 - ((y - chest.c) / chest.ry) ** 2));
  for (let i = 0; i < 13; i++) {
    const y = 1.79 + i * 0.066;
    const back = y < 2.16 ? 0.098 + ((y - 1.8) / 0.37) * 0.014 + 0.005 : chest.rz * ring(y) + 0.004;
    S.push(ell([0, y, -back], [0.019, 0.016, 0.02], { ...sk, bone: y < 2.2 ? 'spine' : 'chest', k: 0.016 }));
  }
  // ribcage, every rib pressing through the skin
  S.push(ell([0, chest.c, 0], [chest.rx, chest.ry, chest.rz], { ...sk, bone: 'chest', k: 0.06 }));
  for (let r = 0; r < 7; r++) {
    const yb = 2.57 - r * 0.052;
    for (const s of [-1, 1]) {
      const pts = [2.55, 1.9, 1.25, 0.55].map((th) => {
        const y = yb - 0.075 * (1 - th / Math.PI);
        const k = ring(y) + 0.025;
        return [Math.sin(th) * chest.rx * k * s, y, Math.cos(th) * chest.rz * k];
      });
      for (let i = 0; i < 3; i++) S.push(cone(pts[i], pts[i + 1], 0.0105, 0.0095, { ...sk, bone: 'chest', k: 0.022 }));
    }
  }
  S.push(cone([0, 2.56, 0.112], [0, 2.26, 0.118], 0.015, 0.012, { ...sk, bone: 'chest', k: 0.015 }));
  for (const s of [-1, 1]) {
    S.push(ell([0.08 * s, 2.5, 0.085], [0.08, 0.055, 0.03], { ...sk, bone: 'chest', k: 0.04 }));
    S.push(ell([0.115 * s, 2.45, -0.1], [0.07, 0.1, 0.026], { ...sk, bone: 'chest', k: 0.03, rot: [0.12, 0, 0.2 * s] }));
    S.push(cone([0, 2.66, -0.03], [0.25 * s, 2.59, -0.02], 0.05, 0.035, { ...sk, bone: 'chest', k: 0.05 }));
    S.push(cone([0.03 * s, 2.585, 0.085], [0.27 * s, 2.6, 0], 0.016, 0.015, { ...sk, bone: 'chest', k: 0.012 }));
  }
  // arms that reach past the knees
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'L' : 'R';
    S.push(ell([0.29 * s, 2.53, -0.01], [0.058, 0.085, 0.06], { ...sk, bone: 'sh' + L, k: 0.04 }));
    S.push(cone([0.29 * s, 2.55, -0.02], [0.33 * s, 1.78, 0], 0.05, 0.034, { ...sk, bone: 'sh' + L, k: 0.03 }));
    S.push(ell([0.31 * s, 2.2, 0.012], [0.042, 0.19, 0.042], { ...sk, bone: 'sh' + L, k: 0.04 }));
    S.push(ell([0.315 * s, 2.25, -0.025], [0.038, 0.18, 0.038], { ...sk, bone: 'sh' + L, k: 0.04 }));
    S.push(ell([0.33 * s, 1.765, -0.028], [0.033, 0.04, 0.034], { ...sk, bone: 'el' + L, k: 0.02, soft: 0.035 }));
    S.push(cone([0.33 * s, 1.77, 0], [0.35 * s, 0.9, 0.02], 0.041, 0.026, { ...sk, bone: 'el' + L, k: 0.025 }));
    S.push(ell([0.335 * s, 1.55, 0.005], [0.04, 0.17, 0.036], { ...sk, bone: 'el' + L, k: 0.04 }));
    S.push(cone([0.335 * s, 1.74, -0.03], [0.352 * s, 0.95, -0.004], 0.012, 0.01, { ...sk, bone: 'el' + L, k: 0.02 }));
    S.push(ell([0.33 * s, 1.765, -0.03], [0.06, 0.07, 0.06], { paint: 0xe8c4c4, soft: 0.05, amt: 0.6 }));
  }
  // neck, tendons straining
  S.push(cone([0, 2.56, 0], [0, 2.98, 0.055], 0.052, 0.042, { ...sk, bone: 'neck', k: 0.03 }));
  for (const s of [-1, 1]) S.push(cone([0.036 * s, 2.6, 0.068], [0.028 * s, 2.97, 0.065], 0.012, 0.01, { ...sk, bone: 'neck', k: 0.014 }));
  S.push(ell([0, 2.74, 0.058], [0.017, 0.022, 0.02], { ...sk, bone: 'neck', k: 0.012 }));
  return S;
}

function monsterHandShapes(s, L) {
  const S = [], sk = { region: 0 }, wr = 'wr' + L, X = (x) => x * s;
  S.push(cone([X(0.346), 0.94, 0.02], [X(0.35), 0.85, 0.021], 0.03, 0.029, { ...sk, bone: 'el' + L, k: 0.02 }));
  S.push(ell([X(0.35), 0.85, 0.021], [0.027, 0.032, 0.034], { ...sk, bone: wr, k: 0.02 }));
  S.push(rbox([X(0.352), 0.773, 0.022], [0.007, 0.05, 0.034], 0.014, { ...sk, bone: wr, k: 0.025 }));
  for (let f = 0; f < 4; f++) {
    const F = finger(f), a = 'f' + L + f + 'a', b = 'f' + L + f + 'b', fs = { ...sk, soft: 0.006 };
    S.push(cone([X(0.363), 0.84, 0.022 + (f - 1.5) * 0.012], [X(0.365), F.y0 + 0.01, F.z], 0.0055, 0.0065, { ...sk, bone: wr, k: 0.01 }));
    S.push(ell([X(0.355), F.y0, F.z], [0.0135, 0.014, 0.0125], { ...fs, bone: a, k: 0.012 }));
    S.push(cone([X(0.354), F.y0, F.z], [X(0.354), F.y1, F.z], 0.0112, 0.0092, { ...fs, bone: a, k: 0.008 }));
    S.push(ell([X(0.355), F.y1, F.z], [0.0112, 0.012, 0.0102], { ...fs, bone: b, k: 0.008 }));
    S.push(cone([X(0.354), F.y1, F.z], [X(0.354), F.y2, F.z], 0.0092, 0.0078, { ...fs, bone: b, k: 0.008 }));
    S.push(ell([X(0.355), F.y2, F.z], [0.0092, 0.0098, 0.0088], { ...fs, bone: b, k: 0.006 }));
    S.push(cone([X(0.354), F.y2, F.z], [X(0.352), F.y3, F.z], 0.0078, 0.006, { ...fs, bone: b, k: 0.006 }));
  }
  S.push(cone([X(0.346), 0.8, 0.06], [X(0.336), 0.72, 0.09], 0.013, 0.0105, { ...sk, bone: 't' + L, k: 0.015, soft: 0.008 }));
  S.push(ell([X(0.336), 0.72, 0.09], [0.0105, 0.011, 0.0105], { ...sk, bone: 't' + L, k: 0.008, soft: 0.008 }));
  S.push(cone([X(0.336), 0.72, 0.09], [X(0.331), 0.655, 0.098], 0.0102, 0.0072, { ...sk, bone: 't' + L, k: 0.008, soft: 0.008 }));
  S.push(ell([X(0.354), 0.46, 0.022], [0.03, 0.2, 0.07], { paint: FROST, soft: 0.16 }));
  return S;
}

function monsterFootShapes(s, L) {
  const S = [], b = { region: 0, bone: 'an' + L }, X = (x) => x * s;
  S.push(cone([X(0.125), 0.2, -0.016], [X(0.125), 0.1, -0.03], 0.032, 0.033, { ...b, k: 0.02 }));
  S.push(ell([X(0.125), 0.1, -0.03], [0.034, 0.048, 0.038], { ...b, k: 0.02 }));
  S.push(ell([X(0.125), 0.048, -0.064], [0.032, 0.045, 0.044], { ...b, k: 0.025 }));
  S.push(cone([X(0.125), 0.06, -0.04], [X(0.125), 0.036, 0.11], 0.034, 0.026, { ...b, k: 0.03 }));
  const tips = [];
  for (let i = 0; i < 4; i++) {
    const dx = (i - 1.5) * 0.021, sp = (i - 1.5) * 0.012;
    const p0 = [X(0.125 + dx * 0.7), 0.046, 0.05], p1 = [X(0.125 + dx + sp * 0.5), 0.04, 0.13];
    const p2 = [X(0.125 + dx + sp), 0.03, 0.185], p3 = [X(0.125 + dx + sp * 1.4), 0.011, 0.222];
    S.push(cone(p0, p1, 0.011, 0.0098, { ...b, k: 0.012 }), ell(p1, [0.011, 0.012, 0.011], { ...b, k: 0.008 }));
    S.push(cone(p1, p2, 0.0094, 0.0084, { ...b, k: 0.008 }), ell(p2, [0.009, 0.0098, 0.009], { ...b, k: 0.006 }));
    S.push(cone(p2, p3, 0.0084, 0.0064, { ...b, k: 0.006 }));
    tips.push(p3);
  }
  S.push(ell([X(0.125), 0.03, 0.2], [0.06, 0.05, 0.08], { paint: FROST, soft: 0.08 }));
  return { shapes: S, tips };
}

function monsterHeadShapes() {
  const H = [];
  const h = { region: 0, bone: 'head', soft: 0.005 }, j = { region: 0, bone: 'jaw', soft: 0.005 };
  H.push(cone([0, 2.9, 0.035], [0, 3.1, 0.0], 0.044, 0.04, { region: 0, bone: 'neck', k: 0.03 }));
  // a long skull, too narrow for a man's
  H.push(ell([0, 3.225, -0.03], [0.096, 0.1, 0.11], { ...h, k: 0.04 }));
  H.push(ell([0, 3.19, 0.055], [0.082, 0.065, 0.062], { ...h, k: 0.05 }));
  H.push(ell([0, 3.235, -0.08], [0.09, 0.085, 0.085], { ...h, k: 0.04 }));
  H.push(ell([0, 3.27, 0.0], [0.075, 0.045, 0.075], { ...h, k: 0.04 }));
  for (const s of [-1, 1]) {
    H.push(ell([0.06 * s, 3.12, 0.08], [0.02, 0.016, 0.032], { ...h, k: 0.025 }));
    H.push(cone([0.06 * s, 3.09, 0.035], [0.042 * s, 3.052, 0.122], 0.02, 0.016, { ...h, k: 0.02 }));
    // the jaw: hinged far back, under where ears should be
    H.push(cone([0.072 * s, 3.085, 0.0], [0.056 * s, 2.995, 0.045], 0.018, 0.016, { ...j, k: 0.02 }));
    H.push(cone([0.056 * s, 2.995, 0.045], [0.02 * s, 2.98, 0.128], 0.016, 0.014, { ...j, k: 0.02 }));
  }
  H.push(ell([0, 3.07, 0.104], [0.056, 0.048, 0.05], { ...h, k: 0.03 }));
  H.push(ell([0, 2.978, 0.132], [0.03, 0.022, 0.022], { ...j, k: 0.015 }));
  H.push(ell([0, 3.006, 0.08], [0.05, 0.017, 0.05], { ...j, k: 0.02 }));
  // hollows: deep sockets, sunken cheeks and temples, no nose, a lipless mouth
  for (const s of [-1, 1]) {
    H.push(ell([0.041 * s, 3.148, 0.125], [0.029, 0.031, 0.035], { sub: true, k: 0.012 }));
    H.push(ell([0.076 * s, 3.058, 0.074], [0.018, 0.034, 0.03], { sub: true, k: 0.03 }));
    H.push(ell([0.1 * s, 3.2, 0.035], [0.018, 0.04, 0.035], { sub: true, k: 0.03 }));
    H.push(ell([0.007 * s, 3.1, 0.138], [0.005, 0.017, 0.016], { sub: true, k: 0.006 }));
    H.push(ell([0.041 * s, 3.148, 0.118], [0.04, 0.042, 0.045], { paint: 0x3a2e36, soft: 0.022, amt: 0.9 }));
  }
  H.push(ell([0, 3.033, 0.12], [0.064, 0.009, 0.06], { sub: true, k: 0.006 }));
  H.push(ell([0, 3.033, 0.12], [0.068, 0.014, 0.06], { paint: 0x3a1216, soft: 0.016 }));
  H.push(ell([0, 3.103, 0.14], [0.02, 0.022, 0.02], { paint: 0x2a1a1e, soft: 0.012 }));
  return H;
}

let monsterGeo = null;
function monsterGeometry() {
  if (!monsterGeo) {
    const opt = (cell) => ({ cell, bones: MONSTER_BONES, ao: 0.75, cavity: 0x3a1420 });
    const feet = [monsterFootShapes(-1, 'L'), monsterFootShapes(1, 'R')];
    monsterGeo = {
      meshes: [
        sculpt(monsterBodyShapes(), opt(0.0125)),
        sculpt(monsterHeadShapes(), opt(0.0048)),
        sculpt(monsterHandShapes(-1, 'L'), opt(0.0045)),
        sculpt(monsterHandShapes(1, 'R'), opt(0.0045)),
        sculpt(feet[0].shapes, opt(0.0045)),
        sculpt(feet[1].shapes, opt(0.0045)),
      ],
      toeTips: feet.map((f) => f.tips),
    };
  }
  return monsterGeo;
}

const P = (o) => Object.assign({
  hipY: 0, spineX: 0.12, spineZ: 0, chestX: 0.06, neckX: 0.3, neckZ: 0, headX: -0.18, headY: 0, headZ: 0, jaw: 0.08,
  armL: [0.05, 0.1], armR: [0.05, 0.1], elL: -0.12, elR: -0.12, curlL: 0.55, curlR: 0.55, legL: [0, 0.04], legR: [0, 0.04],
}, o);
const POSES = [
  P({ headZ: 0.38 }),
  P({ hipY: -0.03, spineX: 0.42, chestX: 0.15, neckX: -0.15, headX: -0.3, headZ: -0.85, jaw: 0.25, armR: [-1.2, 0.05], elR: -0.35, curlR: 0.15, armL: [0.15, 0.12], legL: [-0.25, 0.35], legR: [0.1, 0.15] }),
  P({ spineX: 0.2, neckX: 0.15, headZ: 1.6, headX: 0.1, jaw: 0.15, armL: [-0.15, 0.55], armR: [-0.1, 0.5], elL: -0.6, elR: -0.55, curlL: 0.85, curlR: 0.85 }),
  P({ hipY: -0.3, spineX: 0.75, chestX: 0.25, neckX: -0.7, headX: -0.45, jaw: 0.5, armL: [-1.45, 0.25], armR: [-1.5, 0.25], elL: -0.25, elR: -0.2, curlL: 0.15, curlR: 0.1, legL: [-0.7, 1.2], legR: [-0.55, 1.05] }),
  P({ hipY: -0.04, spineZ: -0.55, spineX: 0.08, neckZ: -0.2, headZ: -0.5, jaw: 0.12, armR: [-0.4, 0.95], elR: -1.0, curlR: 0.8, armL: [0.1, 0.05], legL: [0.05, 0.1], legR: [-0.15, 0.25] }),
  P({ hipY: -0.04, spineZ: 0.55, spineX: 0.08, neckZ: 0.2, headZ: 0.5, jaw: 0.12, armL: [-0.4, 0.95], elL: -1.0, curlL: 0.8, armR: [0.1, 0.05], legR: [0.05, 0.1], legL: [-0.15, 0.25] }),
  // the lunge
  P({ hipY: -0.12, spineX: 0.5, chestX: 0.2, neckX: -0.45, headX: -0.25, jaw: 1.0, armL: [-1.15, 0.95], armR: [-1.15, 0.95], elL: -0.35, elR: -0.35, curlL: 0, curlR: 0, legL: [-0.35, 0.55], legR: [-0.2, 0.4] }),
  // crouched over someone on the ground
  P({ hipY: -0.72, spineX: 1.0, chestX: 0.3, neckX: 0.2, headX: 0.2, headZ: 0.45, jaw: 0.85, armL: [-0.7, 0.45], armR: [-1.0, 0.3], elL: -0.9, elR: -0.7, curlL: 0.35, curlR: 0.25, legL: [-1.2, 1.9], legR: [-1.15, 1.85] }),
];
export const LUNGE_POSE = 6;
export const LOOM_POSE = 7;

export function buildMonster() {
  const sk = skeleton(MONSTER_JOINTS);
  const root = new THREE.Group();
  root.add(sk.root);
  const skin = pmat(0xffffff, {
    vertexColors: true, roughness: 0.46, clearcoat: 0.55, clearcoatRoughness: 0.32, sheen: 0.3, sheenRoughness: 0.4, sheenColor: 0x8e8a96, emissive: 0x040504,
  }, { tri: { map: TX.skin(), scale: 3.2, strength: 1 } });
  skin.color.setRGB(0.84, 0.85, 0.82);
  const G = monsterGeometry();
  bindSkinned(root, sk, G.meshes, [skin]);
  const B = sk.bones, W = sk.world;
  const at = (bone, p) => new THREE.Vector3(p[0] - W[bone][0], p[1] - W[bone][1], p[2] - W[bone][2]);
  const clawM = pmat(0x17120f, { roughness: 0.22, clearcoat: 0.9 });
  const teethM = pmat(0xb2a47e, { roughness: 0.3, clearcoat: 0.6 });
  const glintM = glowing(2.2, 2.2, 2.1);
  const part = (g, m) => { const x = new THREE.Mesh(g, m); x.castShadow = true; return x; };
  // hooked black claws
  const clawGeo = new THREE.ConeGeometry(0.0068, 0.075, 7);
  clawGeo.translate(0, 0.0375, 0);
  clawGeo.rotateX(Math.PI);
  const fingers = [[], []];
  [-1, 1].forEach((s, side) => {
    const L = s < 0 ? 'L' : 'R';
    for (let f = 0; f < 4; f++) {
      const F = finger(f);
      const claw = part(clawGeo, clawM);
      claw.position.copy(at('f' + L + f + 'b', [0.352 * s, F.y3 + 0.006, F.z]));
      claw.rotation.set(0, 0, -s * 0.35);
      B['f' + L + f + 'b'].add(claw);
      fingers[side].push([B['f' + L + f + 'a'], B['f' + L + f + 'b']]);
    }
    const tc = part(clawGeo, clawM);
    tc.position.copy(at('t' + L, [0.331 * s, 0.66, 0.098]));
    tc.rotation.set(-0.3, 0, 0);
    tc.scale.setScalar(0.85);
    B['t' + L].add(tc);
    G.toeTips[side].forEach((p) => {
      const c = part(clawGeo, clawM);
      c.position.copy(at('an' + L, p));
      c.rotation.set(-(Math.PI / 2 - 0.35), 0, 0);
      c.scale.setScalar(0.7);
      B['an' + L].add(c);
    });
  });
  // wet black eyes deep in their sockets, with a glint that catches your light
  const eyeM = pmat(0x060606, { roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0112, 16, 12), eyeM);
    eye.position.copy(at('head', [0.041 * s, 3.146, 0.107]));
    const gl = new THREE.Mesh(new THREE.SphereGeometry(0.0015, 8, 6), glintM);
    gl.position.copy(at('head', [0.041 * s + 0.003, 3.15, 0.1182]));
    B.head.add(eye, gl);
  }
  // crowded needle teeth: the top row in the skull, the bottom row in the jaw
  const arch = (x) => 0.148 - (x / 0.06) ** 2 * 0.04;
  for (let k = 0; k < 15; k++) {
    const x = -0.052 + k * 0.0074;
    const lu = 0.022 + ((k * 7) % 5) * 0.0035;
    const up = part(new THREE.ConeGeometry(0.0031, lu, 5), teethM);
    up.rotation.set(Math.PI - 0.12, 0, 0);
    up.position.copy(at('head', [x, 3.053 - lu / 2, arch(x) - 0.005]));
    B.head.add(up);
    const x2 = x + 0.0037, ll = 0.019 + ((k * 3) % 4) * 0.0032;
    const lo = part(new THREE.ConeGeometry(0.0028, ll, 5), teethM);
    lo.rotation.x = 0.12;
    lo.position.copy(at('jaw', [x2, 3.013 + ll / 2, arch(x2) - 0.007]));
    B.jaw.add(lo);
  }
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), basic(0x070203));
  mouth.scale.set(1.1, 0.75, 0.9);
  mouth.position.copy(at('head', [0, 3.03, 0.075]));
  B.head.add(mouth);
  // where the jumpscare aims the camera
  const face = new THREE.Object3D();
  face.position.copy(at('head', [0, 3.11, 0.16]));
  B.head.add(face);

  let pose = POSES[0], poseIndex = 0;
  const tw = new THREE.Vector3();
  const st = { twitch: 1, jaw: 0, walk: 0, fing: new Float32Array(8) };
  function apply(stride) {
    const p = pose;
    B.hips.position.y = 1.74 + p.hipY;
    B.spine.rotation.set(p.spineX, 0, p.spineZ);
    B.chest.rotation.x = p.chestX;
    B.neck.rotation.set(p.neckX, 0, p.neckZ);
    B.head.rotation.set(p.headX + tw.x, p.headY + tw.y, p.headZ + tw.z);
    B.jaw.rotation.x = Math.min(1.15, p.jaw + st.jaw) * 0.55;
    [[B.shL, B.elL, p.armL, p.elL, p.curlL, -1, 0], [B.shR, B.elR, p.armR, p.elR, p.curlR, 1, 1]].forEach(([sh, el, a, e, curl, s, side]) => {
      sh.rotation.set(a[0] - stride * s * 0.2, 0, s * a[1]);
      el.rotation.x = e;
      fingers[side].forEach(([fa, fb], k) => {
        const c = Math.max(-0.1, curl + st.fing[side * 4 + k]);
        fa.rotation.z = -s * c * 0.55;
        fb.rotation.z = -s * c * 0.9;
      });
    });
    [[B.thL, B.knL, B.anL, p.legL, 1], [B.thR, B.knR, B.anR, p.legR, -1]].forEach(([th, kn, an, l, d]) => {
      const off = stride * d;
      th.rotation.x = l[0] - off * 0.35;
      kn.rotation.x = l[1] + Math.max(0, off) * 0.5;
      an.rotation.x = -(th.rotation.x + kn.rotation.x);
    });
  }

  return {
    group: root,
    head: B.head,
    face,
    setPose(i) {
      if (i === poseIndex) return;
      poseIndex = i;
      pose = POSES[i] || POSES[0];
    },
    // o: { jaw: extra opening, moving, shake, glint, frozen }
    update(dt, t, o = {}) {
      const gv = clamp(o.glint ?? 1, 0, 1) * 2.2;
      glintM.color.setRGB(gv, gv, gv * 0.94);
      if (o.frozen) return; // someone is looking: not a twitch, not a breath
      B.chest.scale.set(1 + Math.sin(t * 1.25) * 0.02, 1, 1 + Math.sin(t * 1.25) * 0.035);
      st.twitch -= dt;
      if (o.shake) {
        tw.set((Math.random() - 0.5) * 0.55, (Math.random() - 0.5) * 0.45, (Math.random() - 0.5) * 0.7);
      } else if (st.twitch <= 0) {
        st.twitch = 0.4 + Math.random() * 2.6;
        if (Math.random() < 0.65) tw.set((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.6);
        else tw.set(0, 0, 0);
        for (let k = 0; k < 8; k++) st.fing[k] = (Math.random() - 0.5) * 0.5;
      }
      st.jaw += ((o.jaw || 0) - st.jaw) * Math.min(1, dt * (o.shake ? 9 : 2.5));
      let stride = 0;
      if (o.moving) { st.walk += dt * 7; stride = Math.floor(st.walk) % 2 ? 1 : -1; }
      apply(stride);
    },
  };
}

// =====================================================================
// Your own gloved hand gripping a metal flashlight, in camera space.
// =====================================================================
let fpGeo = null;
function fpShapes() {
  const A = [];
  const G = 0, J = 1, T = 2;
  A.push(ell([0.034, 0.022, -0.13], [0.03, 0.044, 0.054], { region: G, k: 0.02 }));
  A.push(ell([0.026, 0.052, -0.128], [0.028, 0.02, 0.052], { region: G, k: 0.02 }));
  for (let f = 0; f < 4; f++) {
    const z = -0.104 - f * 0.0185;
    A.push(cone([0.034, 0.012, z], [0.004, -0.013, z - 0.002], 0.0105, 0.0098, { region: G, k: 0.007 }));
    A.push(cone([0.004, -0.013, z - 0.002], [-0.029, 0.012, z - 0.004], 0.0098, 0.009, { region: G, k: 0.007 }));
    A.push(ell([0.03, 0.054, z - 0.002], [0.011, 0.01, 0.009], { region: G, k: 0.008 }));
  }
  A.push(cone([0.038, 0.052, -0.095], [0.008, 0.066, -0.163], 0.0125, 0.0098, { region: G, k: 0.009 }));
  A.push(cone([0.05, 0.01, -0.09], [0.072, -0.016, -0.03], 0.032, 0.036, { region: G, k: 0.02 }));
  A.push(cone([0.074, -0.019, -0.03], [0.079, -0.025, -0.005], 0.045, 0.047, { region: T, k: 0.01 }));
  A.push(cone([0.079, -0.026, -0.01], [0.125, -0.08, 0.32], 0.058, 0.074, { region: J, k: 0.03 }));
  for (const t of [0.2, 0.47, 0.74]) {
    const r = 0.058 + 0.016 * t + 0.006;
    A.push(ell([0.079 + 0.046 * t, -0.026 - 0.054 * t, -0.01 + 0.33 * t], [r, r, 0.022], { region: J, k: 0.02 }));
  }
  return A;
}

// Machined flashlight body: tail cap, knurled grip, flared head and bezel.
function flashlightGeo() {
  const pts = [[0, 0], [0.022, 0], [0.027, 0.004], [0.028, 0.012]];
  for (let y = 0.016; y < 0.135; y += 0.004) pts.push([0.0283, y], [0.0298, y + 0.002]);
  pts.push([0.0292, 0.14], [0.0295, 0.168], [0.033, 0.19], [0.04, 0.214], [0.0435, 0.229], [0.0452, 0.236], [0.0452, 0.261], [0.0412, 0.267], [0.0365, 0.269], [0.034, 0.265], [0.012, 0.252]);
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 36);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0.03, -0.05);
  return g;
}

export function buildFPArm(color) {
  if (!fpGeo) fpGeo = sculpt(fpShapes(), { cell: 0.0048, ao: 0.6 });
  const g = new THREE.Group();
  g.position.set(0.2, -0.2, -0.3);
  const base = new THREE.Color(color);
  const fab = { map: TX.fabric(), scale: 30, strength: 0.6 };
  const mats = [
    pmat(0x232528, { vertexColors: true, roughness: 0.72, sheen: 0.5, sheenColor: 0x8a8f98 }, { tri: fab }),
    pmat(base, { vertexColors: true, roughness: 0.78, sheen: 0.6, sheenColor: base.clone().lerp(new THREE.Color(0xffffff), 0.45) }, { tri: fab }),
    pmat(base.clone().multiplyScalar(0.55), { vertexColors: true, roughness: 0.8, sheen: 0.5 }, { tri: fab }),
  ];
  fpGeo.userData.keep = true;
  g.add(new THREE.Mesh(fpGeo, mats));
  g.add(new THREE.Mesh(flashlightGeo(), pmat(0x2a2c30, { metalness: 0.85, roughness: 0.3, clearcoat: 0.3 })));
  const lensM = glowing(3, 2.8, 2.4);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.034, 24), lensM);
  lens.position.set(0, 0.03, -0.31);
  g.add(lens);
  const tip = new THREE.Object3D();
  tip.position.set(0, 0.03, -0.33);
  g.add(tip);
  g.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
  return { group: g, lensM, tip, rest: g.position.clone() };
}

// Generate every character mesh now (a few seconds of work, done once).
export function prepareCharacters() {
  camperGeometry();
  monsterGeometry();
  if (!fpGeo) fpGeo = sculpt(fpShapes(), { cell: 0.0048, ao: 0.6 });
}
