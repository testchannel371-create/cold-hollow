// Sculpting with signed distance fields: a character is described as soft
// shapes (tapered limbs, ellipsoids, rounded boxes) that melt into each other,
// with some shapes carving hollows. That field is turned into one smooth,
// seamless mesh (surface nets), shaded with baked ambient occlusion, and
// weighted to a skeleton so it can be animated like a game character.

import * as THREE from 'three';

// ---------- shapes ----------
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

function inverseRot(rot) {
  if (!rot) return null;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])).invert();
  return new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q)).elements;
}

// Tapered capsule from a (radius r1) to b (radius r2).
export function cone(a, b, r1, r2 = r1, o = {}) {
  const A = v3(a), B = v3(b), ba = B.clone().sub(A);
  const l2 = Math.max(ba.lengthSq(), 1e-8), rr = r1 - r2;
  const pad = Math.max(r1, r2);
  return {
    type: 0, k: 0.02, ...o, ax: A.x, ay: A.y, az: A.z, bax: ba.x, bay: ba.y, baz: ba.z,
    l2, rr, a2: l2 - rr * rr, il2: 1 / l2, r1, r2,
    min: [Math.min(A.x, B.x) - pad, Math.min(A.y, B.y) - pad, Math.min(A.z, B.z) - pad],
    max: [Math.max(A.x, B.x) + pad, Math.max(A.y, B.y) + pad, Math.max(A.z, B.z) + pad],
  };
}
export function ell(c, r, o = {}) {
  const C = v3(c), R = Array.isArray(r) ? r : [r, r, r];
  const m = Math.max(...R);
  return {
    type: 1, k: 0.02, ...o, cx: C.x, cy: C.y, cz: C.z, rx: R[0], ry: R[1], rz: R[2], m: inverseRot(o.rot),
    min: [C.x - m, C.y - m, C.z - m], max: [C.x + m, C.y + m, C.z + m],
  };
}
export function rbox(c, h, rr, o = {}) {
  const C = v3(c), m = Math.hypot(h[0], h[1], h[2]) + rr;
  return {
    type: 2, k: 0.02, ...o, cx: C.x, cy: C.y, cz: C.z, hx: h[0], hy: h[1], hz: h[2], rr, m: inverseRot(o.rot),
    min: [C.x - m, C.y - m, C.z - m], max: [C.x + m, C.y + m, C.z + m],
  };
}

function dist(P, x, y, z) {
  if (P.type === 0) {
    const pax = x - P.ax, pay = y - P.ay, paz = z - P.az;
    const yy = pax * P.bax + pay * P.bay + paz * P.baz;
    const zz = yy - P.l2;
    const qx = pax * P.l2 - P.bax * yy, qy = pay * P.l2 - P.bay * yy, qz = paz * P.l2 - P.baz * yy;
    const x2 = qx * qx + qy * qy + qz * qz;
    const y2 = yy * yy * P.l2, z2 = zz * zz * P.l2;
    const k = Math.sign(P.rr) * P.rr * P.rr * x2;
    if (Math.sign(zz) * P.a2 * z2 > k) return Math.sqrt(x2 + z2) * P.il2 - P.r2;
    if (Math.sign(yy) * P.a2 * y2 < k) return Math.sqrt(x2 + y2) * P.il2 - P.r1;
    return (Math.sqrt(x2 * P.a2 * P.il2) + yy * P.rr) * P.il2 - P.r1;
  }
  let lx = x - P.cx, ly = y - P.cy, lz = z - P.cz;
  if (P.m) {
    const m = P.m;
    const tx = m[0] * lx + m[3] * ly + m[6] * lz, ty = m[1] * lx + m[4] * ly + m[7] * lz, tz = m[2] * lx + m[5] * ly + m[8] * lz;
    lx = tx; ly = ty; lz = tz;
  }
  if (P.type === 1) {
    const ax = lx / P.rx, ay = ly / P.ry, az = lz / P.rz;
    const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
    const bx = lx / (P.rx * P.rx), by = ly / (P.ry * P.ry), bz = lz / (P.rz * P.rz);
    const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
    return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(P.rx, P.ry, P.rz);
  }
  const qx = Math.abs(lx) - P.hx, qy = Math.abs(ly) - P.hy, qz = Math.abs(lz) - P.hz;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - P.rr;
}

function smin(a, b, k) {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
const smax = (a, b, k) => -smin(-a, -b, k);

function far(P, x, y, z, m) {
  return x < P.min[0] - m || x > P.max[0] + m || y < P.min[1] - m || y > P.max[1] + m || z < P.min[2] - m || z > P.max[2] + m;
}

// The field at any point: adding shapes blend in, carving shapes cut out.
function fieldAt(adds, subs, x, y, z) {
  let f = 1e3;
  for (let i = 0; i < adds.length; i++) {
    const P = adds[i];
    if (far(P, x, y, z, P.k * 2 + 0.02)) continue;
    f = smin(f, dist(P, x, y, z), P.k);
  }
  for (let i = 0; i < subs.length; i++) {
    const P = subs[i];
    if (far(P, x, y, z, P.k * 2 + 0.02)) continue;
    f = smax(f, -dist(P, x, y, z), P.k);
  }
  return f;
}

// Coarse buckets of the shapes that can matter inside each block of space.
function buildIndex(adds, subs, lo, hi, C, margin) {
  const nx = Math.max(1, Math.ceil((hi[0] - lo[0]) / C)), ny = Math.max(1, Math.ceil((hi[1] - lo[1]) / C)), nz = Math.max(1, Math.ceil((hi[2] - lo[2]) / C));
  const cells = Array.from({ length: nx * ny * nz }, () => ({ a: [], s: [] }));
  const ci = (v, a, n) => Math.min(n - 1, Math.max(0, Math.floor((v - lo[a]) / C)));
  const put = (P, key) => {
    const m = Math.max(P.k * 2 + 0.02, margin);
    for (let k = ci(P.min[2] - m, 2, nz); k <= ci(P.max[2] + m, 2, nz); k++)
      for (let j = ci(P.min[1] - m, 1, ny); j <= ci(P.max[1] + m, 1, ny); j++)
        for (let i = ci(P.min[0] - m, 0, nx); i <= ci(P.max[0] + m, 0, nx); i++) cells[(k * ny + j) * nx + i][key].push(P);
  };
  adds.forEach((P) => put(P, 'a'));
  subs.forEach((P) => put(P, 's'));
  return (x, y, z) => cells[(ci(z, 2, nz) * ny + ci(y, 1, ny)) * nx + ci(x, 0, nx)];
}

// ---------- meshing ----------
function sampleGrid(adds, subs, cell, clip) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const P of adds) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P.min[a]); hi[a] = Math.max(hi[a], P.max[a]); }
  if (clip) for (let a = 0; a < 3; a++) { lo[a] = Math.max(lo[a], clip.min[a]); hi[a] = Math.min(hi[a], clip.max[a]); }
  for (let a = 0; a < 3; a++) { lo[a] -= cell * 2; hi[a] += cell * 2; }
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1, ny = Math.ceil((hi[1] - lo[1]) / cell) + 1, nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const F = new Float32Array(nx * ny * nz).fill(1e3);
  const apply = (P, carve) => {
    const m = P.k * 2 + cell * 2;
    const i0 = Math.max(0, Math.floor((P.min[0] - m - lo[0]) / cell)), i1 = Math.min(nx - 1, Math.ceil((P.max[0] + m - lo[0]) / cell));
    const j0 = Math.max(0, Math.floor((P.min[1] - m - lo[1]) / cell)), j1 = Math.min(ny - 1, Math.ceil((P.max[1] + m - lo[1]) / cell));
    const k0 = Math.max(0, Math.floor((P.min[2] - m - lo[2]) / cell)), k1 = Math.min(nz - 1, Math.ceil((P.max[2] + m - lo[2]) / cell));
    for (let k = k0; k <= k1; k++) {
      const z = lo[2] + k * cell;
      for (let j = j0; j <= j1; j++) {
        const y = lo[1] + j * cell;
        let idx = (k * ny + j) * nx + i0;
        for (let i = i0; i <= i1; i++, idx++) {
          const d = dist(P, lo[0] + i * cell, y, z);
          F[idx] = carve ? smax(F[idx], -d, P.k) : smin(F[idx], d, P.k);
        }
      }
    }
  };
  for (const P of adds) apply(P, false);
  for (const P of subs) apply(P, true);
  return { F, nx, ny, nz, lo, cell };
}

const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

function surfaceNets({ F, nx, ny, nz, lo, cell }) {
  const cx = nx - 1, cy = ny - 1, cz = nz - 1;
  const cellVert = new Int32Array(cx * cy * cz).fill(-1);
  const pos = [];
  const v = new Float32Array(8);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) {
      const val = F[((k + CORNERS[c][2]) * ny + (j + CORNERS[c][1])) * nx + (i + CORNERS[c][0])];
      v[c] = val;
      if (val < 0) inside++;
    }
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      const va = v[a], vb = v[b];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      sx += CORNERS[a][0] + (CORNERS[b][0] - CORNERS[a][0]) * t;
      sy += CORNERS[a][1] + (CORNERS[b][1] - CORNERS[a][1]) * t;
      sz += CORNERS[a][2] + (CORNERS[b][2] - CORNERS[a][2]) * t;
      n++;
    }
    cellVert[(k * cy + j) * cx + i] = pos.length / 3;
    pos.push(lo[0] + (i + sx / n) * cell, lo[1] + (j + sy / n) * cell, lo[2] + (k + sz / n) * cell);
  }
  const idx = [];
  const cv = (i, j, k) => cellVert[(k * cy + j) * cx + i];
  const tri = (a, b, c, d, dx, dy, dz) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const wx = pos[c * 3] - pos[a * 3], wy = pos[c * 3 + 1] - pos[a * 3 + 1], wz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const n = (uy * wz - uz * wy) * dx + (uz * wx - ux * wz) * dy + (ux * wy - uy * wx) * dz;
    if (n >= 0) idx.push(a, b, c, a, c, d);
    else idx.push(a, c, b, a, d, c);
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v0 = F[(k * ny + j) * nx + i];
    const s = v0 < 0 ? 1 : -1;
    if (i < cx && j >= 1 && j < cy && k >= 1 && k < cz) {
      const v1 = F[(k * ny + j) * nx + i + 1];
      if ((v0 < 0) !== (v1 < 0)) tri(cv(i, j - 1, k - 1), cv(i, j, k - 1), cv(i, j, k), cv(i, j - 1, k), s, 0, 0);
    }
    if (j < cy && i >= 1 && i < cx && k >= 1 && k < cz) {
      const v1 = F[(k * ny + j + 1) * nx + i];
      if ((v0 < 0) !== (v1 < 0)) tri(cv(i - 1, j, k - 1), cv(i, j, k - 1), cv(i, j, k), cv(i - 1, j, k), 0, s, 0);
    }
    if (k < cz && i >= 1 && i < cx && j >= 1 && j < cy) {
      const v1 = F[((k + 1) * ny + j) * nx + i];
      if ((v0 < 0) !== (v1 < 0)) tri(cv(i - 1, j - 1, k), cv(i, j - 1, k), cv(i, j, k), cv(i - 1, j, k), 0, 0, s);
    }
  }
  return { pos, idx };
}

// ---------- the finished mesh ----------
// shapes: list from cone/ell/rbox, each with optional
//   k (blend radius), sub (carves), region (material slot), bone (name)
// opts: cell (voxel size), bones (names in skeleton order), clip ({min, max}),
//   ao (strength), cavity (colour multiplied into deep creases)
export function sculpt(shapes, opts) {
  const cell = opts.cell;
  const adds = shapes.filter((s) => !s.sub && s.paint === undefined), subs = shapes.filter((s) => s.sub);
  // paint shapes add no volume: they tint the skin inside them, fading out over `soft`
  const paints = shapes.filter((s) => s.paint !== undefined).map((s) => ({ ...s, pc: new THREE.Color(s.paint), soft: s.soft ?? 0.02 }));
  const grid = sampleGrid(adds, subs, cell, opts.clip);
  const { pos, idx } = surfaceNets(grid);
  const n = pos.length / 3;
  const P = new Float32Array(pos), N = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const g = grid, hi = [g.lo[0] + (g.nx - 1) * cell, g.lo[1] + (g.ny - 1) * cell, g.lo[2] + (g.nz - 1) * cell];
  const near = buildIndex(adds, subs, g.lo, hi, 0.05, 0.09);
  const f = (x, y, z) => { const c = near(x, y, z); return fieldAt(c.a, c.s, x, y, z); };
  // trilinear read of the sampled grid: cheap, good enough for soft occlusion
  const fg = (x, y, z) => {
    const gx = (x - g.lo[0]) / cell, gy = (y - g.lo[1]) / cell, gz = (z - g.lo[2]) / cell;
    if (gx < 0 || gy < 0 || gz < 0 || gx >= g.nx - 1 || gy >= g.ny - 1 || gz >= g.nz - 1) return 1;
    const i = gx | 0, j = gy | 0, k = gz | 0, u = gx - i, v = gy - j, w = gz - k;
    const F = g.F, sx = 1, sy = g.nx, sz = g.nx * g.ny, o = k * sz + j * sy + i;
    const l = (p, q) => p + (q - p) * u;
    const a0 = l(F[o], F[o + sx]), a1 = l(F[o + sy], F[o + sy + sx]), a2 = l(F[o + sz], F[o + sz + sx]), a3 = l(F[o + sz + sy], F[o + sz + sy + sx]);
    const b0 = a0 + (a1 - a0) * v, b1 = a2 + (a3 - a2) * v;
    return Math.min(1, b0 + (b1 - b0) * w);
  };
  const e = cell * 0.5;
  const cavity = new THREE.Color(opts.cavity ?? 0x000000);
  const boneNames = opts.bones || [];
  const boneIndex = Object.fromEntries(boneNames.map((b, i) => [b, i]));
  const skinI = new Uint16Array(n * 4), skinW = new Float32Array(n * 4);
  const region = new Uint8Array(n);
  const wb = new Float32Array(boneNames.length);
  for (let i = 0; i < n; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    // snap onto the true surface, then take the field gradient there as the normal
    for (let it = 0; it < 2; it++) {
      const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), q = f(x + e, y + e, z + e);
      const gx = a - b - c + q, gy = -a - b + c + q, gz = -a + b - c + q;
      const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
      const nx = gx / gl, ny = gy / gl, nz = gz / gl;
      if (it === 1) { N[i * 3] = nx; N[i * 3 + 1] = ny; N[i * 3 + 2] = nz; break; }
      const dd = (a + b + c + q) * 0.25;
      const slope = gl / (4 * e) || 1;
      const step = Math.max(-cell, Math.min(cell, dd / slope));
      x -= nx * step; y -= ny * step; z -= nz * step;
    }
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
    // ambient occlusion: how buried is this point?
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
    let occ = 0, sca = 1;
    for (let s = 1; s <= 5; s++) {
      const h = 0.006 * s * s;
      occ += Math.max(0, h - (s < 3 ? f : fg)(x + nx * h, y + ny * h, z + nz * h)) * sca / h;
      sca *= 0.75;
    }
    const ao = Math.max(0.18, 1 - occ * (opts.ao ?? 0.55));
    const cv = 1 - ao;
    let pr = 1, pg = 1, pb = 1;
    for (const S of paints) {
      if (far(S, x, y, z, S.soft)) continue;
      const q = Math.min(1, Math.max(0, dist(S, x, y, z) / S.soft));
      const w = (S.amt ?? 1) * (1 - q * q * (3 - 2 * q));
      pr += (S.pc.r - pr) * w; pg += (S.pc.g - pg) * w; pb += (S.pc.b - pb) * w;
    }
    col[i * 3] = (ao + cavity.r * cv) * pr; col[i * 3 + 1] = (ao + cavity.g * cv) * pg; col[i * 3 + 2] = (ao + cavity.b * cv) * pb;
    // nearest shape decides the material; nearby bones share the weight
    let best = Infinity, bestRegion = 0, dmin = Infinity;
    const ds = [];
    for (const S of near(x, y, z).a) {
      if (far(S, x, y, z, 0.08)) continue;
      const d = dist(S, x, y, z);
      ds.push([S, d]);
      if (d < dmin) dmin = d;
      if (S.region !== undefined && d < best) { best = d; bestRegion = S.region; }
    }
    region[i] = bestRegion;
    if (boneNames.length) {
      wb.fill(0);
      for (const [S, d] of ds) if (S.bone !== undefined) wb[boneIndex[S.bone]] += Math.exp(-(d - dmin) / (S.soft ?? 0.025));
      const order = [];
      for (const [S] of ds) {
        if (S.bone === undefined) continue;
        const bi = boneIndex[S.bone];
        if (!order.includes(bi)) order.push(bi);
      }
      order.sort((a, b) => wb[b] - wb[a]);
      order.length = Math.min(order.length, 4);
      if (!order.length) order.push(0);
      let sum = 0;
      for (const b of order) sum += wb[b];
      order.forEach((b, j) => { skinI[i * 4 + j] = b; skinW[i * 4 + j] = sum > 0 ? wb[b] / sum : j === 0 ? 1 : 0; });
    }
  }
  // group triangles by material slot
  const triCount = idx.length / 3;
  const triRegion = new Uint8Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const a = region[idx[t * 3]], b = region[idx[t * 3 + 1]], c = region[idx[t * 3 + 2]];
    triRegion[t] = a === b || a === c ? a : b === c ? b : a;
  }
  const order = [...Array(triCount).keys()].sort((a, b) => triRegion[a] - triRegion[b]);
  const sorted = new Uint32Array(idx.length);
  order.forEach((t, j) => { sorted[j * 3] = idx[t * 3]; sorted[j * 3 + 1] = idx[t * 3 + 1]; sorted[j * 3 + 2] = idx[t * 3 + 2]; });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (boneNames.length) {
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinI, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));
  }
  geo.setIndex(new THREE.BufferAttribute(sorted, 1));
  let start = 0;
  for (let t = 0; t <= triCount; t++) {
    if (t === triCount || (t > 0 && triRegion[order[t]] !== triRegion[order[t - 1]])) {
      geo.addGroup(start * 3, (t - start) * 3, triRegion[order[t - 1]]);
      start = t;
    }
  }
  geo.computeBoundingSphere();
  return geo;
}

// A skeleton laid out in its rest pose. joints: [name, parent, [x, y, z]]
// (world positions). Returns { root, bones: {name: Bone}, list: [Bone] }.
export function skeleton(joints) {
  const bones = {}, list = [];
  const world = {};
  for (const [name, parent, p] of joints) {
    const b = new THREE.Bone();
    b.name = name;
    world[name] = p;
    const pp = parent ? world[parent] : [0, 0, 0];
    b.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
    if (parent) bones[parent].add(b);
    bones[name] = b;
    list.push(b);
  }
  return { root: list[0], bones, list, world };
}
