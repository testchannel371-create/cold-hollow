// Procedurally painted textures (no image files): snow, bark, wood, stone,
// skin, fabric, and a few sprites. Each is generated once and cached.

import * as THREE from 'three';

const N = 256;
const VAL = (() => {
  const a = new Float32Array(N * N);
  let s = 1234567;
  for (let i = 0; i < a.length; i++) { s = (s * 16807) % 2147483647; a[i] = s / 2147483647; }
  return a;
})();

// Tileable value noise with period p (p * 2^octaves must stay <= 256).
function vnoise(x, y, p) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const x0 = ((xi % p) + p) % p, y0 = ((yi % p) + p) % p;
  const x1 = (x0 + 1) % p, y1 = (y0 + 1) % p;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = VAL[y0 * N + x0], b = VAL[y0 * N + x1], c = VAL[y1 * N + x0], d = VAL[y1 * N + x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, p, oct = 4) {
  let s = 0, a = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { s += a * vnoise(x * f, y * f, p * f); norm += a; a *= 0.5; f *= 2; }
  return s / norm;
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function paint(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const img = g.createImageData(w, h);
  const d = img.data;
  const out = [0, 0, 0, 255];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[3] = 255;
      fn(x / w, y / h, out);
      const i = (y * w + x) * 4;
      d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2]; d[i + 3] = out[3];
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

function heightNormal(w, h, heightFn, strength) {
  const hs = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) hs[y * w + x] = heightFn(x / w, y / h);
  return paint(w, h, (u, v, o) => {
    const x = Math.round(u * w), y = Math.round(v * h);
    const at = (xx, yy) => hs[((yy + h) % h) * w + ((xx + w) % w)];
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const ny = (at(x, y - 1) - at(x, y + 1)) * strength;
    const l = Math.hypot(nx, ny, 1);
    o[0] = (nx / l * 0.5 + 0.5) * 255; o[1] = (ny / l * 0.5 + 0.5) * 255; o[2] = (1 / l * 0.5 + 0.5) * 255;
  });
}

function tex(canvas, color = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const cache = new Map();
function cached(name, make) {
  if (!cache.has(name)) cache.set(name, make());
  return cache.get(name);
}
// A copy that shares the image but can have its own repeat.
export function repeat(t, rx, ry = rx) {
  const c = t.clone();
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}

// ---------- surfaces ----------
const snowH = (u, v) => fbm(u * 16, v * 16, 16, 4) * 0.7 + fbm(u * 64, v * 64, 64, 2) * 0.3;
export const snow = () => cached('snow', () => tex(paint(512, 512, (u, v, o) => {
  const h = snowH(u, v);
  const k = 0.88 + h * 0.14;
  o[0] = 228 * k; o[1] = 234 * k; o[2] = 246 * Math.min(1.02, k + 0.03);
})));
export const snowNormal = () => cached('snowN', () => tex(heightNormal(512, 512, snowH, 6), false));

const barkH = (u, v) => {
  const r = fbm(u * 8, v * 8, 8, 4);
  return Math.abs(Math.sin((u * 10 + r * 2.5) * Math.PI)) * 0.7 + r * 0.3;
};
export const bark = () => cached('bark', () => tex(paint(128, 256, (u, v, o) => {
  const h = barkH(u, v);
  o[0] = 38 + h * 52; o[1] = 28 + h * 38; o[2] = 22 + h * 28;
})));
export const barkNormal = () => cached('barkN', () => tex(heightNormal(128, 256, barkH, 10), false));

export const birch = () => cached('birch', () => tex(paint(128, 256, (u, v, o) => {
  const n = fbm(u * 4, v * 8, 4, 3);
  const mark = fbm(u * 8, v * 32, 8, 3) > 0.64 && fbm(u * 16, v * 16, 16, 2) > 0.45;
  const k = mark ? 0.12 : 0.78 + n * 0.2;
  o[0] = 222 * k; o[1] = 216 * k; o[2] = 204 * k;
})));

export const wood = () => cached('wood', () => tex(paint(256, 256, (u, v, o) => {
  const g = Math.sin((u * 24 + fbm(u * 4, v * 4, 4, 3) * 5) * Math.PI) * 0.5 + 0.5;
  const n = fbm(u * 8, v * 32, 8, 3);
  const k = 0.6 + g * 0.25 + n * 0.2;
  o[0] = 112 * k; o[1] = 78 * k; o[2] = 52 * k;
})));

export const planks = () => cached('planks', () => tex(paint(256, 256, (u, v, o) => {
  const b = Math.floor(u * 5);
  const seam = (u * 5) % 1 < 0.035;
  const g = Math.sin((v * 18 + fbm(u * 8 + b * 3, v * 8, 8, 3) * 4) * Math.PI) * 0.5 + 0.5;
  const tint = 0.8 + ((b * 37) % 7) / 28;
  const k = seam ? 0.25 : (0.55 + g * 0.2 + fbm(u * 16, v * 16, 16, 2) * 0.2) * tint;
  o[0] = 104 * k; o[1] = 74 * k; o[2] = 50 * k;
})));

const stoneH = (u, v) => {
  const n = fbm(u * 8, v * 8, 8, 4);
  const crack = 1 - Math.abs(fbm(u * 4, v * 4, 4, 3) * 2 - 1);
  return n * 0.7 - (crack > 0.93 ? 0.4 : 0);
};
export const stone = () => cached('stone', () => tex(paint(256, 256, (u, v, o) => {
  const h = stoneH(u, v);
  const k = 0.45 + h * 0.45;
  o[0] = 120 * k; o[1] = 122 * k; o[2] = 128 * k;
})));
export const stoneNormal = () => cached('stoneN', () => tex(heightNormal(256, 256, stoneH, 8), false));

// Pale, mottled, veined skin for the creature.
const skinH = (u, v) => fbm(u * 32, v * 32, 32, 3) * 0.6 + fbm(u * 8, v * 8, 8, 3) * 0.4;
export const skin = () => cached('skin', () => tex(paint(512, 512, (u, v, o) => {
  const blot = fbm(u * 8, v * 8, 8, 4);
  const vein = 1 - Math.abs(fbm(u * 8 + 3, v * 8 + 7, 8, 4) * 2 - 1);
  const fine = fbm(u * 32, v * 32, 32, 2);
  let r = 226, g = 219, b = 206;
  const bl = clamp01((blot - 0.45) * 2.2);
  r -= bl * 46; g -= bl * 50; b -= bl * 30;              // grey-violet bruising
  if (vein > 0.9) { const k = (vein - 0.9) * 6; r -= 70 * k; g -= 55 * k; b -= 20 * k; }
  const k = 0.9 + fine * 0.12;
  o[0] = r * k; o[1] = g * k; o[2] = b * k;
})));
export const skinNormal = () => cached('skinN', () => tex(heightNormal(512, 512, skinH, 5), false));

export const fabric = () => cached('fabric', () => tex(paint(128, 128, (u, v, o) => {
  const w = (Math.sin(u * Math.PI * 64) * Math.sin(v * Math.PI * 64)) * 0.5 + 0.5;
  const n = fbm(u * 8, v * 8, 8, 3);
  const k = (0.82 + w * 0.08 + n * 0.12) * 255;
  o[0] = k; o[1] = k; o[2] = k;
})));

export const rust = () => cached('rust', () => tex(paint(256, 256, (u, v, o) => {
  const n = fbm(u * 8, v * 8, 8, 4);
  const r2 = clamp01((fbm(u * 4 + 9, v * 4, 4, 4) - 0.4) * 3);
  o[0] = 70 + r2 * 90 + n * 30; o[1] = 62 + r2 * 34 + n * 20; o[2] = 58 + n * 14;
})));

// ---------- sprites ----------
function radial(stops, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}
export const flake = () => cached('flake', () => tex(radial([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.8)'], [1, 'rgba(255,255,255,0)']], 32)));
export const glow = () => cached('glow', () => tex(radial([[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']])));
export const puff = () => cached('puff', () => tex(radial([[0, 'rgba(255,255,255,0.7)'], [0.5, 'rgba(255,255,255,0.3)'], [1, 'rgba(255,255,255,0)']])));
export const sparkle = () => cached('sparkle', () => {
  const c = radial([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,240,200,0.6)'], [1, 'rgba(255,255,255,0)']], 32);
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.fillRect(15, 2, 2, 28); g.fillRect(2, 15, 28, 2);
  return tex(c);
});

// ---------- foliage ----------
function lcg(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// A snowy pine branch painted twice: seen from the side (top half of the
// texture) and seen from above (bottom half). Trees are built from cards
// that use one half or the other.
export const pineAtlas = () => cached('pineAtlas', () => {
  const W = 512, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const r = lcg(7);
  const greens = ['#14301e', '#1b3c26', '#224a2e', '#2b5634', '#183523', '#30603a', '#0f2617'];
  g.lineCap = 'round';
  function drawBranch(cy, top) {
    const half = 112;
    const stem = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      stem.push({ x: 4 + t * (W - 18), y: cy + (top ? Math.sin(t * 5) * 4 : t * t * 18) });
    }
    const twigs = [stem];
    for (let i = 2; i < 39; i += 2) {
      const p = stem[i], t = i / 40;
      for (const s of [-1, 1]) {
        if (r() < 0.2) continue;
        const L = half * (0.9 - t * 0.6) * (0.55 + r() * 0.45);
        const a = (0.5 + r() * 0.45) * s;
        const tw = [];
        for (let k = 0; k <= 8; k++) {
          const u = k / 8;
          tw.push({ x: p.x + Math.cos(a) * L * u * 0.8 + u * u * 12, y: p.y + Math.sin(a) * L * u + (top ? 0 : u * u * 8) });
        }
        twigs.push(tw);
      }
    }
    // twigs and stem
    for (const tw of twigs) {
      g.strokeStyle = '#3a2a1d';
      for (let k = 1; k < tw.length; k++) {
        g.lineWidth = tw === stem ? 7 * (1 - k / tw.length) + 1.5 : 2.4 * (1 - k / tw.length) + 0.8;
        g.beginPath(); g.moveTo(tw[k - 1].x, tw[k - 1].y); g.lineTo(tw[k].x, tw[k].y); g.stroke();
      }
    }
    // needles
    for (const tw of twigs) {
      const sc = tw === stem ? 1 : 0.85;
      for (let k = 1; k < tw.length; k++) {
        const a = tw[k - 1], b = tw[k];
        const dx = b.x - a.x, dy = b.y - a.y, dl = Math.hypot(dx, dy) || 1;
        const steps = Math.ceil(dl / 2.6);
        for (let s2 = 0; s2 < steps; s2++) {
          const u = s2 / steps, x = a.x + dx * u, y = a.y + dy * u;
          for (const side of [-1, 1]) {
            const ang = Math.atan2(dy, dx) + side * (0.65 + r() * 0.55);
            const len = (13 + r() * 11) * sc;
            g.strokeStyle = greens[Math.floor(r() * greens.length)];
            g.lineWidth = 1.8 + r() * 1.2;
            g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); g.stroke();
          }
        }
      }
    }
    // snow resting on top
    for (const tw of twigs) {
      for (let k = 1; k < tw.length; k++) {
        if (r() < (top ? 0.3 : 0.4)) continue;
        const p = tw[k];
        const rx = 7 + r() * 11, ry = (top ? 6 : 3.5) + r() * 5;
        const ox = (r() - 0.5) * 6, oy = top ? (r() - 0.5) * 16 : -(4 + r() * 4);
        const grd = g.createRadialGradient(p.x + ox, p.y + oy - ry * 0.35, 1, p.x + ox, p.y + oy, Math.max(rx, ry));
        grd.addColorStop(0, 'rgba(250,252,255,1)');
        grd.addColorStop(0.65, 'rgba(226,234,244,1)');
        grd.addColorStop(1, 'rgba(200,214,232,0)');
        g.fillStyle = grd;
        g.beginPath(); g.ellipse(p.x + ox, p.y + oy, rx, ry, 0, 0, Math.PI * 2); g.fill();
      }
    }
  }
  drawBranch(128, false);
  drawBranch(384, true);
  return tex(c);
});

export const grassTuft = () => cached('grassTuft', () => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = lcg(3);
  g.lineCap = 'round';
  const cols = ['#8a7a4e', '#a08c5c', '#6e5f3c', '#b49e6c', '#5a4c30'];
  for (let i = 0; i < 30; i++) {
    const x0 = 64 + (r() - 0.5) * 34, lean = (r() - 0.5) * 80, h = 50 + r() * 70;
    g.strokeStyle = cols[i % cols.length];
    g.lineWidth = 1.6 + r() * 1.6;
    g.beginPath(); g.moveTo(x0, 128); g.quadraticCurveTo(x0 + lean * 0.25, 128 - h * 0.6, x0 + lean, 128 - h); g.stroke();
    if (r() < 0.3) { // seed head
      g.fillStyle = '#7a6a44';
      g.beginPath(); g.ellipse(x0 + lean, 128 - h, 2.5, 6, lean * 0.01, 0, Math.PI * 2); g.fill();
    }
  }
  return tex(c);
});

export const mistTex = () => cached('mist', () => tex(paint(128, 128, (u, v, o) => {
  const d = Math.hypot(u - 0.5, v - 0.5) * 2;
  const n = fbm(u * 4, v * 4, 4, 4);
  o[0] = o[1] = o[2] = 255;
  o[3] = clamp01(Math.pow(Math.max(0, 1 - d), 1.6) * (0.35 + n * 0.9)) * 255;
})));

// Ribbed knit for beanies and scarves.
export const knit = () => cached('knit', () => tex(paint(128, 128, (u, v, o) => {
  const col = (u * 16) % 1, row = (v * 24) % 1;
  const vee = Math.abs(col - 0.5) * 2;
  const st = 1 - Math.abs(((row + vee * 0.5) % 1) - 0.5) * 2;
  const k = (0.72 + st * 0.22 + fbm(u * 8, v * 8, 8, 2) * 0.12) * 255;
  o[0] = k; o[1] = k; o[2] = k;
})));

// Footprints pressed into the snow: a bluish shadowed hollow with a soft rim.
function printCanvas(draw) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  draw(g);
  return tex(c);
}
export const bootPrint = () => cached('bootPrint', () => printCanvas((g) => {
  const shape = (inset) => {
    g.beginPath();
    g.ellipse(32, 38, 25 - inset, 34 - inset, 0, 0, Math.PI * 2);
    g.ellipse(32, 100, 20 - inset, 24 - inset, 0, 0, Math.PI * 2);
  };
  g.filter = 'blur(4px)';
  g.fillStyle = 'rgba(60,80,120,0.6)';
  shape(0); g.fill();
  g.filter = 'blur(1px)';
  g.fillStyle = 'rgba(28,40,70,0.82)';
  shape(6); g.fill();
  g.filter = 'none';
  g.strokeStyle = 'rgba(14,22,44,0.75)';
  g.lineWidth = 4;
  for (let y = 14; y < 68; y += 9) { g.beginPath(); g.moveTo(14, y); g.lineTo(50, y + 3); g.stroke(); }
  for (let y = 84; y < 120; y += 9) { g.beginPath(); g.moveTo(18, y); g.lineTo(46, y); g.stroke(); }
}));
export const clawPrint = () => cached('clawPrint', () => printCanvas((g) => {
  g.filter = 'blur(3px)';
  g.fillStyle = 'rgba(30,42,72,0.85)';
  g.beginPath(); g.ellipse(32, 102, 12, 22, 0, 0, Math.PI * 2); g.fill();
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(22,32,58,0.9)';
  for (const [dx, len] of [[-14, 64], [-1, 76], [13, 64], [-24, 42]]) {
    g.lineWidth = 10;
    g.beginPath(); g.moveTo(32, 86); g.lineTo(32 + dx, 86 - len); g.stroke();
    g.lineWidth = 3.5;
    g.beginPath(); g.moveTo(32 + dx, 86 - len); g.lineTo(32 + dx * 1.15, 86 - len - 11); g.stroke();
  }
}));
