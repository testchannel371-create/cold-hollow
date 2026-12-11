// Deterministic world generation, shared by the server (for the creature's
// line-of-sight and movement) and the client (for rendering and collisions).
// The same seed always produces the same forest.

import { PLAY_HALF } from './constants.js';

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// Rotate a landmark-local offset into world space (matches three.js rotation.y).
export function localToWorld(l, lx, lz) {
  const c = Math.cos(l.rot), s = Math.sin(l.rot);
  return { x: l.x + lx * c + lz * s, z: l.z - lx * s + lz * c };
}

const LANDMARK_DEFS = [
  { type: 'campsite', name: 'Abandoned Camp', clear: 10, spots: [[0, 1.7], [3.4, -2.3]] },
  { type: 'shed', name: 'Ranger Shed', clear: 8, spots: [[0, 2.7], [2.9, 0.6]] },
  { type: 'stand', name: 'Hunting Stand', clear: 7, spots: [[0, 0], [2.2, 1.4]] },
  { type: 'lake', name: 'Frozen Lake', clear: 20, spots: [[0, 0], [9, 4]] },
  { type: 'truck', name: 'Wrecked Truck', clear: 9, spots: [[2.4, 0], [-0.4, 3.9]] },
  { type: 'tower', name: 'Radio Tower', clear: 8, spots: [[0, 0], [2.8, 1.2]] },
  { type: 'stones', name: 'Stone Circle', clear: 10, spots: [[0, 0]] },
  { type: 'graves', name: 'Old Graves', clear: 10, spots: [[0, 0.2], [4.6, -1.3]] },
];

// The cabin everyone starts in. Long side along x, door in the north (-z) wall.
export const CABIN = {
  x: 0, z: 0, hx: 5, hz: 4, wallH: 3, wallT: 0.16,
  door: { wall: 'n', c: 0, w: 1.5, top: 2.25 },
  windows: [
    { wall: 'n', c: -3 }, { wall: 'n', c: 3 },
    { wall: 's', c: -2.6 }, { wall: 's', c: 1.8 },
    { wall: 'w', c: 0 }, { wall: 'e', c: -2.6 },
  ],
  winW: 1.2, sill: 1.0, winTop: 2.1,
  spawns: [[2.3, -1.6], [2.3, 1.0], [0.9, -0.5], [-1.5, -1.5], [0.4, -2.6], [-2.4, 0.5]],
};

// The four log walls with their door and window openings (world coordinates).
export function cabinWalls(c = CABIN) {
  const walls = [
    { wall: 'n', axis: 'x', fixed: c.z - c.hz, from: c.x - c.hx, to: c.x + c.hx },
    { wall: 's', axis: 'x', fixed: c.z + c.hz, from: c.x - c.hx, to: c.x + c.hx },
    { wall: 'w', axis: 'z', fixed: c.x - c.hx, from: c.z - c.hz, to: c.z + c.hz },
    { wall: 'e', axis: 'z', fixed: c.x + c.hx, from: c.z - c.hz, to: c.z + c.hz },
  ];
  for (const w of walls) {
    const base = w.axis === 'x' ? c.x : c.z;
    w.gaps = [];
    if (c.door.wall === w.wall) {
      w.gaps.push({ a: base + c.door.c - c.door.w / 2, b: base + c.door.c + c.door.w / 2, bottom: 0, top: c.door.top, door: true });
    }
    for (const win of c.windows) {
      if (win.wall === w.wall) w.gaps.push({ a: base + win.c - c.winW / 2, b: base + win.c + c.winW / 2, bottom: c.sill, top: c.winTop, door: false });
    }
  }
  return walls;
}

// [from, to] with the gaps cut out.
export function intervalsMinus(from, to, gaps) {
  const sorted = gaps.slice().sort((p, q) => p.a - q.a);
  const out = [];
  let cur = from;
  for (const g of sorted) {
    if (g.a > cur) out.push([cur, Math.min(g.a, to)]);
    cur = Math.max(cur, g.b);
  }
  if (cur < to) out.push([cur, to]);
  return out;
}

function segDist2(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9), 0, 1);
  const px = ax + dx * t - x, pz = az + dz * t - z;
  return px * px + pz * pz;
}

// Polylines with padded bounding boxes for quick distance queries.
function polySegments(points, pad) {
  const segs = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    segs.push({
      ax: a.x, az: a.z, bx: b.x, bz: b.z,
      minx: Math.min(a.x, b.x) - pad, maxx: Math.max(a.x, b.x) + pad,
      minz: Math.min(a.z, b.z) - pad, maxz: Math.max(a.z, b.z) + pad,
    });
  }
  return segs;
}
function polyDist(segs, x, z, far) {
  let best = far * far;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (x < s.minx || x > s.maxx || z < s.minz || z > s.maxz) continue;
    const d = segDist2(x, z, s.ax, s.az, s.bx, s.bz);
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

const CELL = 6;
const GRID_HALF = 160;
const GRID_N = Math.ceil((GRID_HALF * 2) / CELL);

// Each round picks one of these. All are snowy forest around the same cabin,
// but they look and play differently.
export const VARIANTS = [
  { id: 'hollow', name: 'Pine Hollow', trees: 2100, mix: [0.76, 0.1, 0.14], spacing: 2.5, bias: 0.1, terrain: 1, creeks: 1, ponds: 0, rocks: 170, boulders: 0.12, bushes: 450, fog: 0.045 },
  { id: 'birch', name: 'Birchwood', trees: 1800, mix: [0.18, 0.14, 0.68], spacing: 2.6, bias: 0.05, terrain: 0.8, creeks: 1, ponds: 2, rocks: 120, boulders: 0.08, bushes: 650, fog: 0.037 },
  { id: 'thicket', name: 'Blackpine Thicket', trees: 2900, mix: [0.9, 0.08, 0.02], spacing: 2.25, bias: 0.35, terrain: 1.1, creeks: 1, ponds: 0, rocks: 140, boulders: 0.1, bushes: 300, fog: 0.06 },
  { id: 'marsh', name: 'Frozen Marsh', trees: 1300, mix: [0.45, 0.4, 0.15], spacing: 2.6, bias: -0.1, terrain: 0.35, creeks: 2, ponds: 7, rocks: 80, boulders: 0.05, bushes: 750, fog: 0.05 },
  { id: 'ridge', name: 'Wolf Ridge', trees: 1900, mix: [0.8, 0.12, 0.08], spacing: 2.5, bias: 0.05, terrain: 2.6, creeks: 0, ponds: 0, rocks: 380, boulders: 0.3, bushes: 350, fog: 0.042 },
  { id: 'burn', name: 'The Burn', trees: 1600, mix: [0.22, 0.72, 0.06], spacing: 2.6, bias: 0, terrain: 1.2, creeks: 1, ponds: 1, rocks: 220, boulders: 0.15, bushes: 200, fog: 0.052, charred: true },
];

export function createWorld(seed, variant = 0) {
  const rng = mulberry32(seed >>> 0);
  const R = (a, b) => a + (b - a) * rng();
  const variantIndex = ((variant % VARIANTS.length) + VARIANTS.length) % VARIANTS.length;
  const V = VARIANTS[variantIndex];

  // ---------- terrain ----------
  const ph = [R(0, 6.28), R(0, 6.28), R(0, 6.28), R(0, 6.28), R(0, 6.28)];
  const baseH = (x, z) => V.terrain * (
    1.6 * Math.sin(x * 0.031 + ph[0]) * Math.cos(z * 0.037 + ph[1]) +
    0.7 * Math.sin(x * 0.083 + z * 0.061 + ph[2]) +
    0.3 * Math.sin(z * 0.19 - x * 0.15 + ph[3]) +
    0.15 * Math.sin(x * 0.41 + ph[4]) * Math.sin(z * 0.37));

  const cabin = { ...CABIN };
  const road = { z: -104, half: 4.5 };
  const car = { x: Math.round(R(-35, 35)), z: road.z + 1.2 };

  // ---------- frozen creeks (west-east, then north-south) ----------
  const creeks = [];
  for (let c = 0; c < V.creeks; c++) {
    const line = [];
    const a0 = R(-50, 75), a1 = R(-50, 75);
    const f1 = R(4, 7), f2 = R(11, 17), p1 = R(0, 6.28), p2 = R(0, 6.28);
    const n = 70;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const along = c === 0 ? -142 + 284 * t : road.z + 20 + (142 - road.z - 20) * t;
      const across = a0 + (a1 - a0) * t + 14 * Math.sin(t * f1 + p1) + 5 * Math.sin(t * f2 + p2);
      let x = c === 0 ? along : across, z = c === 0 ? across : along;
      const d = Math.hypot(x - cabin.x, z - cabin.z);
      if (d < 28) { x = cabin.x + ((x - cabin.x) / d) * 28; z = cabin.z + ((z - cabin.z) / d) * 28; }
      z = Math.max(z, road.z + 20);
      line.push({ x, z });
    }
    creeks.push(line);
  }
  const creek = creeks[0] || [];
  const creekSegs = creeks.flatMap((l) => polySegments(l, 8));
  const creekDist = (x, z) => polyDist(creekSegs, x, z, 40);

  // ---------- landmarks ----------
  const landmarks = [];
  for (const def of LANDMARK_DEFS) {
    let placed = null;
    for (let tries = 0; tries < 1200 && !placed; tries++) {
      const sep = tries < 600 ? 16 : 2;
      const a = R(0, Math.PI * 2), d = R(36, 98);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.abs(x) > 100 - def.clear * 0.5 || z > 100 - def.clear * 0.5) continue;
      if (z < road.z + 14 + def.clear) continue;
      if (creekDist(x, z) < def.clear + 5) continue;
      let ok = Math.hypot(car.x - x, car.z - z) > 30;
      for (const o of landmarks) {
        if (Math.hypot(o.x - x, o.z - z) < o.clear + def.clear + sep) { ok = false; break; }
      }
      if (ok) placed = { type: def.type, name: def.name, clear: def.clear, spots: def.spots, x, z, rot: rng() < 0.5 ? 0 : Math.PI / 2 };
    }
    if (placed) landmarks.push(placed);
  }

  // ---------- small frozen ponds ----------
  const ponds = [];
  for (let tries = 0; tries < 600 && ponds.length < V.ponds; tries++) {
    const r = R(4, 8.5), x = R(-105, 105), z = R(road.z + 18, 105);
    if (Math.hypot(x - cabin.x, z - cabin.z) < 26 + r) continue;
    if (creekDist(x, z) < r + 5 || Math.hypot(x - car.x, z - car.z) < 20 + r) continue;
    if (landmarks.some((l) => Math.hypot(l.x - x, l.z - z) < l.clear + r + 6)) continue;
    if (ponds.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + 8)) continue;
    ponds.push({ x, z, r });
  }

  // ---------- trails from the cabin to every landmark and the car ----------
  const trails = [];
  const makeTrail = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(2, Math.ceil(len / 4));
    const nx = -(bz - az) / len, nz = (bx - ax) / len;
    const A = Math.min(9, len * 0.12);
    const p1 = R(0, 6.28), p2 = R(0, 6.28), f1 = R(2, 4), f2 = R(5, 9);
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const off = A * Math.sin(t * Math.PI) * (0.7 * Math.sin(t * f1 + p1) + 0.3 * Math.sin(t * f2 + p2));
      pts.push({ x: ax + (bx - ax) * t + nx * off, z: az + (bz - az) * t + nz * off });
    }
    return pts;
  };
  const trailStart = (tx, tz) => {
    const dx = tx - cabin.x, dz = tz - cabin.z, d = Math.hypot(dx, dz);
    // leave from the porch when heading north-ish, otherwise from beside the cabin
    if (dz / d < -0.3) return { x: cabin.x + cabin.door.c, z: cabin.z - cabin.hz - 2.8 };
    return { x: cabin.x + (dx / d) * 9, z: cabin.z + (dz / d) * 9 };
  };
  for (const l of landmarks) {
    const s = trailStart(l.x, l.z);
    const dx = s.x - l.x, dz = s.z - l.z, d = Math.hypot(dx, dz);
    const stop = l.type === 'lake' ? 16 : l.clear * 0.5;
    trails.push({ to: l.name, points: makeTrail(s.x, s.z, l.x + (dx / d) * stop, l.z + (dz / d) * stop) });
  }
  {
    const s = trailStart(car.x, car.z);
    trails.push({ to: 'Car', points: makeTrail(s.x, s.z, car.x, road.z + road.half + 1) });
  }
  // a loop around the cabin joining the trail heads
  {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      pts.push({ x: cabin.x + Math.cos(a) * 9, z: cabin.z + Math.sin(a) * 8 });
    }
    trails.push({ to: null, points: pts });
  }
  const trailSegs = trails.flatMap((t) => polySegments(t.points, 6));
  const trailDist = (x, z) => polyDist(trailSegs, x, z, 30);

  // ---------- flattened areas & height ----------
  const flats = [{ x: cabin.x, z: cabin.z, r: 12, fall: 9 }];
  for (const l of landmarks) flats.push({ x: l.x, z: l.z, r: l.type === 'lake' ? 17 : l.clear * 0.75, fall: 8 });
  for (const p of ponds) flats.push({ x: p.x, z: p.z, r: p.r + 1, fall: 6 });
  for (const f of flats) f.h = baseH(f.x, f.z);

  function height(x, z) {
    let h = baseH(x, z);
    const rd = Math.abs(z - road.z);
    if (rd < road.half + 9) {
      const w = 1 - smooth(road.half + 1, road.half + 9, rd);
      h += (baseH(x, road.z) * 0.25 - h) * w;
    }
    for (let i = 0; i < flats.length; i++) {
      const f = flats[i];
      const dx = x - f.x, dz = z - f.z;
      const d2 = dx * dx + dz * dz;
      const lim = f.r + f.fall;
      if (d2 < lim * lim) {
        const w = 1 - smooth(f.r, lim, Math.sqrt(d2));
        h += (f.h - h) * w;
      }
    }
    const cd = creekDist(x, z);
    if (cd < 6) h -= 1.05 * (1 - smooth(1.3, 6, cd));
    return h;
  }

  // ---------- colliders ----------
  const circles = []; // { x, z, r, occ }  occ = blocks line of sight
  const boxes = [];   // { x, z, hw, hd, occ, col } axis-aligned
  const grid = new Array(GRID_N * GRID_N);
  for (let i = 0; i < grid.length; i++) grid[i] = [];
  const cellIndex = (x, z) => {
    const ix = clamp(Math.floor((x + GRID_HALF) / CELL), 0, GRID_N - 1);
    const iz = clamp(Math.floor((z + GRID_HALF) / CELL), 0, GRID_N - 1);
    return iz * GRID_N + ix;
  };
  const addCircle = (x, z, r, occ = false, occR = r, cr = r) => {
    const c = { x, z, r, occ, occR, cr }; // cr: canopy radius, only the creature avoids it
    circles.push(c);
    grid[cellIndex(x, z)].push(c);
    return c;
  };
  const addBox = (x, z, hw, hd, occ = false, col = true) => boxes.push({ x, z, hw, hd, occ, col });

  // Exclusion test for scattering trees and props.
  const blocked = (x, z, pad) => {
    if (Math.abs(x - cabin.x) < cabin.hx + 9 + pad && Math.abs(z - cabin.z) < cabin.hz + 9 + pad) return true;
    if (Math.abs(z - road.z) < road.half + 2.5 + pad) return true;
    if (Math.hypot(x - car.x, z - car.z) < 10 + pad) return true;
    for (const l of landmarks) if (Math.hypot(x - l.x, z - l.z) < l.clear + pad) return true;
    for (const p of ponds) if (Math.hypot(x - p.x, z - p.z) < p.r + 1.5 + pad) return true;
    return false;
  };

  // cabin walls: solid except the doorway; sight passes through doors and windows
  const walls = cabinWalls(cabin);
  for (const w of walls) {
    const t = cabin.wallT;
    const ext = w.axis === 'x' ? t : 0;
    const add = (a, b, occ, col) => {
      if (w.axis === 'x') addBox((a + b) / 2, w.fixed, (b - a) / 2, t, occ, col);
      else addBox(w.fixed, (a + b) / 2, t, (b - a) / 2, occ, col);
    };
    for (const [a, b] of intervalsMinus(w.from - ext, w.to + ext, w.gaps.filter((g) => g.door))) add(a, b, false, true);
    for (const [a, b] of intervalsMinus(w.from - ext, w.to + ext, w.gaps)) add(a, b, true, false);
  }
  // furniture (cabin-local coordinates)
  const cb = (lx, lz, hw, hd) => addBox(cabin.x + lx, cabin.z + lz, hw, hd, false, true);
  cb(4.2, 0, 0.6, 1.2);                     // fireplace + hearth
  cb(-4.25, -2.2, 0.5, 1.05);               // bunk beds
  cb(-4.25, 2.2, 0.5, 1.05);
  cb(-0.6, 2.3, 0.95, 0.5);                 // table
  cb(cabin.door.c - cabin.door.w / 2 + 0.05, -cabin.hz + 0.78, 0.05, 0.7); // the open door
  addCircle(cabin.x - 1.1, cabin.z + 1.45, 0.25);  // chairs
  addCircle(cabin.x - 0.1, cabin.z + 1.45, 0.25);
  addCircle(cabin.x + 4.3, cabin.z + 2.75, 0.45);  // firewood
  addCircle(cabin.x - 3.8, cabin.z - cabin.hz - 2.4, 0.12); // porch posts
  addCircle(cabin.x + 3.8, cabin.z - cabin.hz - 2.4, 0.12);

  // car (long axis along x, like the road)
  addBox(car.x, car.z, 2.25, 1.0, false);

  // landmark structures
  for (const l of landmarks) {
    const swap = l.rot !== 0;
    const box = (lx, lz, hw, hd, occ) => {
      const p = localToWorld(l, lx, lz);
      addBox(p.x, p.z, swap ? hd : hw, swap ? hw : hd, occ);
    };
    const circ = (lx, lz, r, occ = false) => {
      const p = localToWorld(l, lx, lz);
      addCircle(p.x, p.z, r, occ);
    };
    switch (l.type) {
      case 'campsite':
        circ(-3.2, -1.5, 1.3); circ(2.8, 2.8, 1.3); circ(0, 0, 0.8);
        break;
      case 'shed': box(0, 0, 1.8, 1.5, false); break;
      case 'stand': for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) circ(a, b, 0.16); break;
      case 'truck': box(0, 0, 1.15, 2.6, false); break;
      case 'tower': for (const [a, b] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) circ(a, b, 0.22); break;
      case 'stones':
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          circ(Math.cos(a) * 5, Math.sin(a) * 5, 0.55);
        }
        circ(0, 0, 0.9);
        break;
      case 'graves':
        for (const [gx, gz] of GRAVE_SPOTS) circ(gx, gz, 0.32);
        break;
    }
  }

  // ---------- trees: dense thickets, open clearings, three kinds ----------
  const q = [R(0, 6.28), R(0, 6.28), R(0, 6.28)];
  const density = (x, z) =>
    0.5 + 0.38 * Math.sin(x * 0.029 + q[0]) * Math.sin(z * 0.025 + q[1]) + 0.22 * Math.sin(x * 0.067 + z * 0.052 + q[2]);
  const trees = [];
  const treeGrid = new Map();
  const tKey = (x, z) => (Math.floor(x / 3) + 100) * 1000 + (Math.floor(z / 3) + 100);
  const tooClose = (x, z, d) => {
    const cx = Math.floor(x / 3), cz = Math.floor(z / 3);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = treeGrid.get((cx + i + 100) * 1000 + (cz + j + 100));
      if (list) for (const t of list) if ((t.x - x) ** 2 + (t.z - z) ** 2 < d * d) return true;
    }
    return false;
  };
  for (let tries = 0; tries < V.trees * 15 && trees.length < V.trees; tries++) {
    const x = R(-132, 132), z = R(-132, 132);
    if (blocked(x, z, 0)) continue;
    if (rng() > clamp(V.bias + density(x, z), 0, 1)) continue;
    if (trailDist(x, z) < 2.4 || creekDist(x, z) < 3.6) continue;
    if (tooClose(x, z, V.spacing)) continue;
    const r = rng();
    const kind = r < V.mix[1] ? 1 : r < V.mix[1] + V.mix[2] ? 2 : 0; // 0 pine, 1 dead, 2 birch
    const s = R(0.75, 1.55);
    const t = { x, z, s, sy: R(0.85, 1.3), rot: R(0, 6.28), kind, lean: R(-0.06, 0.06) };
    trees.push(t);
    const k = tKey(x, z);
    if (!treeGrid.has(k)) treeGrid.set(k, []);
    treeGrid.get(k).push(t);
    if (kind === 2) addCircle(x, z, 0.13 * s + 0.06, true, 0.1 * s);
    else if (kind === 0) addCircle(x, z, 0.24 * s + 0.06, true, 0.15 * s, 1.35 * s);
    else addCircle(x, z, 0.24 * s + 0.06, true, 0.15 * s);
  }

  const free = (x, z, pad = 0) =>
    Math.abs(x) < 128 && Math.abs(z) < 128 && !blocked(x, z, pad) && trailDist(x, z) > 2.2 && creekDist(x, z) > 3.2;

  // rocks
  const rocks = [];
  for (let tries = 0; tries < V.rocks * 18 && rocks.length < V.rocks; tries++) {
    const x = R(-125, 125), z = R(-125, 125);
    if (blocked(x, z, -3) || trailDist(x, z) < 1.8 || creekDist(x, z) < 2.4 || tooClose(x, z, 2)) continue;
    const s = rng() < V.boulders ? R(1.5, 2.8) : R(0.4, 1.3);
    rocks.push({ x, z, s, rot: R(0, 6.28) });
    addCircle(x, z, 0.62 * s, s > 1.8, 0.5 * s);
  }

  // fallen logs
  const fallen = [];
  for (let tries = 0; tries < 2500 && fallen.length < 55; tries++) {
    const x = R(-120, 120), z = R(-120, 120);
    const rot = R(0, Math.PI), len = R(3, 6.5), r = R(0.22, 0.36);
    const ex = Math.cos(rot) * len * 0.5, ez = -Math.sin(rot) * len * 0.5;
    if (!free(x, z, 1) || !free(x + ex, z + ez) || !free(x - ex, z - ez)) continue;
    if (tooClose(x, z, 1.6) || tooClose(x + ex, z + ez, 1.2) || tooClose(x - ex, z - ez, 1.2)) continue;
    fallen.push({ x, z, rot, len, r });
    const n = Math.ceil(len / 0.7);
    for (let i = 0; i <= n; i++) {
      const t = i / n - 0.5;
      addCircle(x + Math.cos(rot) * len * t, z - Math.sin(rot) * len * t, r);
    }
  }

  // stumps
  const stumps = [];
  for (let tries = 0; tries < 2000 && stumps.length < 70; tries++) {
    const x = R(-120, 120), z = R(-120, 120);
    if (!free(x, z) || tooClose(x, z, 1.4)) continue;
    const s = R(0.7, 1.3);
    stumps.push({ x, z, s, rot: R(0, 6.28) });
    addCircle(x, z, 0.32 * s);
  }

  // bushes huddle around trees and along the creek (walk-through, no collision)
  const bushes = [];
  for (let tries = 0; tries < V.bushes * 9 && bushes.length < V.bushes; tries++) {
    let x, z;
    if (rng() < 0.8 || !creek.length) {
      const t = trees[Math.floor(rng() * trees.length)];
      const a = R(0, 6.28), d = R(1.2, 3);
      x = t.x + Math.cos(a) * d; z = t.z + Math.sin(a) * d;
    } else {
      const p = creek[Math.floor(rng() * creek.length)];
      x = p.x + R(-5, 5); z = p.z + R(-5, 5);
      if (creekDist(x, z) < 2.3) continue;
    }
    if (Math.abs(x) > 128 || Math.abs(z) > 128 || blocked(x, z, -1) || trailDist(x, z) < 1.6) continue;
    bushes.push({ x, z, s: R(0.5, 1.25), rot: R(0, 6.28) });
  }

  // creepy things: stick effigies hanging from bare trees near the trails
  const effigies = [];
  const bare = trees.filter((t) => t.kind !== 0 && trailDist(t.x, t.z) < 14 && Math.hypot(t.x - cabin.x, t.z - cabin.z) > 25);
  for (let i = 0; i < 16 && bare.length; i++) {
    const t = bare.splice(Math.floor(rng() * bare.length), 1)[0];
    const a = R(0, 6.28);
    effigies.push({ x: t.x + Math.cos(a) * 0.7 * t.s, z: t.z + Math.sin(a) * 0.7 * t.s, y: R(2.3, 3.2) * t.sy, rot: R(0, 6.28) });
  }

  // broken fence lines
  const fences = [];
  for (let tries = 0; tries < 400 && fences.length < 8; tries++) {
    const x = R(-110, 110), z = R(-110, 110);
    if (!free(x, z, 2)) continue;
    const rot = R(0, Math.PI), n = 4 + Math.floor(rng() * 6);
    const posts = [];
    for (let i = 0; i < n; i++) {
      const px = x + Math.cos(rot) * i * 2.1, pz = z - Math.sin(rot) * i * 2.1;
      if (!free(px, pz) || tooClose(px, pz, 0.8)) break;
      posts.push({ x: px, z: pz, tilt: R(-0.25, 0.25), gone: rng() < 0.18 });
    }
    if (posts.length < 3) continue;
    fences.push({ rot, posts });
    for (const p of posts) if (!p.gone) addCircle(p.x, p.z, 0.1);
  }

  // deer skulls nailed to posts beside the trails
  const skulls = [];
  for (let tries = 0; tries < 300 && skulls.length < 6; tries++) {
    const tr = trails[Math.floor(rng() * (trails.length - 1))];
    const i = 3 + Math.floor(rng() * Math.max(1, tr.points.length - 6));
    const a = tr.points[i], b = tr.points[Math.min(i + 1, tr.points.length - 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const side = rng() < 0.5 ? -1 : 1;
    const x = a.x + (-(b.z - a.z) / len) * 2.6 * side, z = a.z + ((b.x - a.x) / len) * 2.6 * side;
    if (blocked(x, z, 0) || tooClose(x, z, 1)) continue;
    skulls.push({ x, z, rot: Math.atan2(a.x - x, a.z - z) });
    addCircle(x, z, 0.1);
  }

  // reflective trail markers so the paths can be followed in the dark
  const markers = [];
  for (const tr of trails) {
    if (!tr.to) continue;
    let acc = 8, side = 1;
    for (let i = 0; i < tr.points.length - 1; i++) {
      const a = tr.points[i], b = tr.points[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      acc += len;
      if (acc < 16) continue;
      acc = 0; side = -side;
      const x = a.x + (-(b.z - a.z) / len) * 1.8 * side, z = a.z + ((b.x - a.x) / len) * 1.8 * side;
      if (blocked(x, z, -2)) continue;
      markers.push({ x, z, rot: Math.atan2(b.x - a.x, b.z - a.z) });
      addCircle(x, z, 0.08);
    }
  }

  // ---------- queries ----------
  // big = also keep clear of pine branches (used for the creature)
  function collide(x, z, r, big = false) {
    for (let iter = 0; iter < 2; iter++) {
      const ix = Math.floor((x + GRID_HALF) / CELL), iz = Math.floor((z + GRID_HALF) / CELL);
      for (let j = iz - 1; j <= iz + 1; j++) {
        if (j < 0 || j >= GRID_N) continue;
        for (let i = ix - 1; i <= ix + 1; i++) {
          if (i < 0 || i >= GRID_N) continue;
          const cell = grid[j * GRID_N + i];
          for (let k = 0; k < cell.length; k++) {
            const c = cell[k];
            const dx = x - c.x, dz = z - c.z;
            const rr = r + (big ? c.cr : c.r);
            const d2 = dx * dx + dz * dz;
            if (d2 < rr * rr && d2 > 1e-9) {
              const d = Math.sqrt(d2);
              const push = (rr - d) / d;
              x += dx * push; z += dz * push;
            }
          }
        }
      }
      for (let k = 0; k < boxes.length; k++) {
        const b = boxes[k];
        if (!b.col) continue;
        const px = clamp(x, b.x - b.hw, b.x + b.hw), pz = clamp(z, b.z - b.hd, b.z + b.hd);
        const dx = x - px, dz = z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          if (d2 > 1e-9) {
            const d = Math.sqrt(d2);
            x += (dx / d) * (r - d); z += (dz / d) * (r - d);
          } else {
            const ox = b.hw - Math.abs(x - b.x) + r, oz = b.hd - Math.abs(z - b.z) + r;
            if (ox < oz) x += Math.sign(x - b.x || 1) * ox; else z += Math.sign(z - b.z || 1) * oz;
          }
        }
      }
    }
    return { x: clamp(x, -PLAY_HALF, PLAY_HALF), z: clamp(z, -PLAY_HALF, PLAY_HALF) };
  }

  // True when something solid sits between the two points (2D, top-down).
  function segmentBlocked(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1e-9;
    const minI = Math.max(0, Math.floor((Math.min(ax, bx) + GRID_HALF) / CELL) - 1);
    const maxI = Math.min(GRID_N - 1, Math.floor((Math.max(ax, bx) + GRID_HALF) / CELL) + 1);
    const minJ = Math.max(0, Math.floor((Math.min(az, bz) + GRID_HALF) / CELL) - 1);
    const maxJ = Math.min(GRID_N - 1, Math.floor((Math.max(az, bz) + GRID_HALF) / CELL) + 1);
    for (let j = minJ; j <= maxJ; j++) {
      for (let i = minI; i <= maxI; i++) {
        const cell = grid[j * GRID_N + i];
        for (let k = 0; k < cell.length; k++) {
          const c = cell[k];
          if (!c.occ) continue;
          const t = clamp(((c.x - ax) * dx + (c.z - az) * dz) / len2, 0, 1);
          const px = ax + dx * t - c.x, pz = az + dz * t - c.z;
          if (px * px + pz * pz < c.occR * c.occR) return true;
        }
      }
    }
    for (let k = 0; k < boxes.length; k++) {
      const b = boxes[k];
      if (!b.occ) continue;
      let t0 = 0, t1 = 1, hit = true;
      const pairs = [[ax, dx, b.x - b.hw, b.x + b.hw], [az, dz, b.z - b.hd, b.z + b.hd]];
      for (const [o, d, lo, hi] of pairs) {
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { hit = false; break; } continue; }
        let ta = (lo - o) / d, tb = (hi - o) / d;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t0 > t1) { hit = false; break; }
      }
      if (hit) return true;
    }
    return false;
  }

  function isOpen(x, z, r, big = false) {
    const p = collide(x, z, r, big);
    return Math.abs(p.x - x) < 0.01 && Math.abs(p.z - z) < 0.01;
  }

  // Distance from the outside of the cabin's walls (0 when inside).
  function cabinDist(x, z) {
    const dx = Math.max(Math.abs(x - cabin.x) - cabin.hx, 0);
    const dz = Math.max(Math.abs(z - cabin.z) - cabin.hz, 0);
    return Math.hypot(dx, dz);
  }
  function inCabin(x, z) {
    return Math.abs(x - cabin.x) < cabin.hx - 0.1 && Math.abs(z - cabin.z) < cabin.hz - 0.1;
  }
  // Move a point so it sits at least m away from the cabin walls.
  function pushOutOfZone(x, z, m) {
    const lx = x - cabin.x, lz = z - cabin.z;
    const ex = Math.abs(lx) - cabin.hx, ez = Math.abs(lz) - cabin.hz;
    if (ex > 0 || ez > 0) {
      const d = Math.hypot(Math.max(ex, 0), Math.max(ez, 0));
      if (d >= m) return { x, z };
      const px = clamp(lx, -cabin.hx, cabin.hx), pz = clamp(lz, -cabin.hz, cabin.hz);
      const k = m / (d || 1);
      return { x: cabin.x + px + (lx - px) * k, z: cabin.z + pz + (lz - pz) * k };
    }
    if (-ex < -ez) return { x: cabin.x + Math.sign(lx || 1) * (cabin.hx + m), z };
    return { x, z: cabin.z + Math.sign(lz || 1) * (cabin.hz + m) };
  }

  return {
    seed, variant: V, variantIndex, cabin, cabinWalls: walls, road, car, landmarks, trails, creek, creeks, ponds,
    trees, rocks, fallen, stumps, bushes, effigies, fences, skulls, markers,
    circles, boxes, height, collide, segmentBlocked, isOpen, trailDist, creekDist,
    cabinDist, inCabin, pushOutOfZone,
    doorOut: { x: cabin.x + cabin.door.c, z: cabin.z - cabin.hz - 1.4 },
    doorIn: { x: cabin.x + cabin.door.c, z: cabin.z - cabin.hz + 1.2 },
  };
}

// Grave positions (landmark-local) shared by colliders and models.
export const GRAVE_SPOTS = [
  [-3, -2.5], [-1, -2.5], [1, -2.5], [3, -2.5],
  [-3, 2.5], [-1, 2.5], [1.2, 2.6], [3, 2.4],
  [-3.1, 0], [3.1, 0.1],
];
