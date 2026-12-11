// One lobby (identified by a 4-digit code) and the game played in it:
// items, the creature's AI, win/lose. The RoomManager in rooms.js routes
// connections here and calls tick().

import { performance } from 'node:perf_hooks';
import { createWorld, mulberry32, localToWorld, VARIANTS } from '../public/shared/world.js';
import * as C from '../public/shared/constants.js';

const now = () => performance.now() / 1000;
const rand = Math.random;
const r2 = (v) => Math.round(v * 100) / 100;
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

export function cleanText(s, max) {
  return String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
}

export class Room {
  constructor(code, onEmpty) {
    this.code = code;
    this.onEmpty = onEmpty;
    this.players = new Map();
    this.hostId = null;
    this.phase = 'lobby'; // lobby | countdown | playing | ended
    this.countdown = 0;
    this.world = null;
    this.items = [];
    this.monster = null;
    this.lastTick = now();
  }

  // ---------------- membership ----------------
  addPlayer(c, name) {
    if (this.players.size >= C.MAX_PLAYERS) return false;
    const used = new Set([...this.players.values()].map((q) => q.color));
    Object.assign(c, {
      name: cleanText(name, 16) || `Camper ${c.id}`,
      color: C.PLAYER_COLORS.find((col) => !used.has(col)) || C.PLAYER_COLORS[c.id % C.PLAYER_COLORS.length],
      ready: false, inGame: false, alive: false,
      x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fl: false, moving: false,
      fovH: 1.6, fovV: 0.77, lastState: 0, carrying: [],
      stare: 0, blinkAt: 6, blinkUntil: 0, lastChat: 0,
      room: this,
    });
    this.players.set(c.id, c);
    if (this.hostId == null) this.hostId = c.id;
    this.send(c, { t: 'joined', id: c.id, color: c.color, name: c.name, code: this.code });
    this.sendLobby();
    if (this.phase === 'playing' || this.phase === 'ended') this.send(c, this.startPacket(c));
    else this.checkStart();
    return true;
  }

  removePlayer(c) {
    if (!this.players.has(c.id)) return;
    if (this.world && (this.phase === 'playing' || this.phase === 'ended')) this.dropItems(c);
    this.players.delete(c.id);
    c.room = null;
    if (this.hostId === c.id) this.hostId = this.players.size ? this.players.keys().next().value : null;
    if (!this.players.size) { this.onEmpty(); return; }
    if (this.phase === 'playing' || this.phase === 'ended') {
      this.broadcast({ t: 'ev', k: 'left', id: c.id, name: c.name });
      if (this.phase === 'playing') this.checkLose();
    }
    this.sendLobby();
    if (this.phase === 'lobby' || this.phase === 'countdown') this.checkStart();
  }

  send(p, msg) {
    if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
  }

  broadcast(msg, filter) {
    const s = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.ws.readyState === 1 && (!filter || filter(p))) p.ws.send(s);
    }
  }

  joined() { return [...this.players.values()]; }
  alivePlayers() { return [...this.players.values()].filter((p) => p.inGame && p.alive); }

  sendLobby() {
    this.broadcast({
      t: 'lobby',
      code: this.code,
      host: this.hostId,
      phase: this.phase,
      players: this.joined().map((p) => ({ id: p.id, name: p.name, color: p.color, ready: p.ready })),
    });
  }

  // ---------------- messages ----------------
  handle(p, m) {
    switch (m.t) {
      case 'ready':
        if (this.phase !== 'lobby' && this.phase !== 'countdown') return;
        p.ready = !!m.v;
        this.sendLobby();
        this.checkStart();
        break;
      case 'st':
        if (!p.inGame || !p.alive) return;
        if (![m.x, m.y, m.z, m.yaw, m.pitch].every(finite)) return;
        p.x = Math.max(-C.PLAY_HALF, Math.min(C.PLAY_HALF, m.x));
        p.z = Math.max(-C.PLAY_HALF, Math.min(C.PLAY_HALF, m.z));
        p.y = m.y; p.yaw = m.yaw; p.pitch = Math.max(-1.6, Math.min(1.6, m.pitch));
        p.fl = !!m.fl; p.moving = !!m.mv; p.speed = finite(m.sp) ? Math.max(0, Math.min(8, m.sp)) : 0;
        p.lastState = now();
        break;
      case 'fov':
        if (finite(m.h) && finite(m.v)) {
          p.fovH = Math.max(0.3, Math.min(4, m.h));
          p.fovV = Math.max(0.3, Math.min(3, m.v));
        }
        break;
      case 'use':
        this.interact(p);
        break;
      case 'chat': {
        const t = now();
        if (t - p.lastChat < 0.4) return;
        p.lastChat = t;
        const msg = cleanText(m.msg, 140);
        if (!msg) return;
        const ghost = this.phase === 'playing' && !(p.inGame && p.alive);
        this.broadcast(
          { t: 'chat', id: p.id, name: p.name, color: p.color, msg, dead: ghost },
          ghost ? (q) => !(q.inGame && q.alive) : null,
        );
        break;
      }
    }
  }

  // ---------------- lobby flow ----------------
  checkStart() {
    const j = this.joined();
    const allReady = j.length > 0 && j.every((p) => p.ready);
    if (this.phase === 'lobby' && allReady) {
      this.phase = 'countdown';
      this.countdown = 3.5;
      this.broadcast({ t: 'countdown', n: 3 });
    } else if (this.phase === 'countdown' && !allReady) {
      this.phase = 'lobby';
      this.sendLobby();
    }
  }

  toLobby() {
    this.phase = 'lobby';
    this.world = null;
    this.monster = null;
    for (const p of this.players.values()) {
      p.ready = false; p.inGame = false; p.alive = false; p.carrying = [];
    }
    this.sendLobby();
  }

  startRound() {
    const seed = (Math.random() * 2 ** 31) | 0;
    // a different kind of forest from last night
    let variant;
    do variant = Math.floor(rand() * VARIANTS.length);
    while (VARIANTS.length > 1 && variant === this.variant);
    this.variant = variant;
    this.round = (this.round || 0) + 1;
    const W = (this.world = createWorld(seed, variant));
    const rng = mulberry32(seed ^ 0x5bd1e995);
    this.seed = seed;

    // Car parts go to four random landmarks; spare flashlight cells elsewhere.
    const lms = W.landmarks.slice();
    for (let i = lms.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [lms[i], lms[j]] = [lms[j], lms[i]];
    }
    this.items = [];
    let id = 1;
    C.PART_TYPES.forEach((type, i) => {
      const l = lms[i % lms.length];
      const s = l.spots[Math.floor(rng() * l.spots.length)];
      const p = localToWorld(l, s[0], s[1]);
      this.items.push({ id: id++, type, state: 'ground', x: p.x, z: p.z, carrier: null });
    });
    for (const l of lms.slice(4)) {
      const a = rng() * Math.PI * 2;
      const p = W.collide(l.x + Math.cos(a) * (l.clear * 0.6), l.z + Math.sin(a) * (l.clear * 0.6), 0.4);
      this.items.push({ id: id++, type: 'cells', state: 'ground', x: p.x, z: p.z, carrier: null });
    }
    // a pack of cells in the cabin, and a few lost in the woods
    this.items.push({ id: id++, type: 'cells', state: 'ground', x: W.cabin.x - 3.1, z: W.cabin.z + 0.1, carrier: null });
    let extra = 0;
    for (let tries = 0; tries < 400 && extra < 5; tries++) {
      const t = W.trees[Math.floor(rng() * W.trees.length)];
      if (Math.abs(t.x) > 92 || Math.abs(t.z) > 92 || Math.hypot(t.x, t.z) < 25) continue;
      const a = rng() * Math.PI * 2;
      const x = t.x + Math.cos(a) * 1.4, z = t.z + Math.sin(a) * 1.4;
      if (!W.isOpen(x, z, 0.3)) continue;
      this.items.push({ id: id++, type: 'cells', state: 'ground', x, z, carrier: null });
      extra++;
    }

    const parts = this.joined();
    parts.forEach((p, i) => {
      // everyone wakes up inside the cabin, facing the door
      const [sx, sz] = W.cabin.spawns[i % W.cabin.spawns.length];
      p.inGame = true; p.alive = true; p.ready = false; p.carrying = [];
      p.x = W.cabin.x + sx; p.z = W.cabin.z + sz; p.y = W.height(p.x, p.z);
      p.yaw = Math.atan2(-(W.doorIn.x - p.x), -(W.doorIn.z - 1 - p.z)); p.pitch = 0;
      p.lastState = now(); p.stare = 0; p.blinkAt = 4.5 + rand() * 3; p.blinkUntil = 0;
    });

    this.monster = {
      active: false, x: 0, z: 0, yaw: 0, pose: 0, mode: 'stalk', modeTimer: 0, target: null,
      seenBy: [], wasSeen: true, moving: false, teleportCd: 0, side: 1, retreat: false,
    };
    this.elapsed = 0;
    this.fire = 1;
    this.fireOutSent = false;
    this.installed = new Set();
    this.engine = null;
    this.phase = 'playing';
    for (const p of this.players.values()) this.send(p, this.startPacket(p));
  }

  startPacket(p) {
    return {
      t: 'start',
      seed: this.seed,
      variant: this.variant,
      round: this.round,
      you: { x: p.x, z: p.z, yaw: p.yaw, inGame: p.inGame, alive: p.alive },
      items: this.items.map((i) => ({ id: i.id, type: i.type, state: i.state, x: r2(i.x), z: r2(i.z), carrier: i.carrier })),
      players: this.joined().map((q) => ({ id: q.id, name: q.name, color: q.color, inGame: q.inGame, alive: q.alive })),
      installed: [...this.installed],
      elapsed: this.elapsed,
      engine: this.engine ? this.engine.t : -1,
      ended: this.phase === 'ended',
    };
  }

  // ---------------- interaction ----------------
  interact(p) {
    if (this.phase !== 'playing' || !p.inGame || !p.alive) return;
    const W = this.world;
    if (Math.hypot(p.x - W.car.x, p.z - W.car.z) < C.CAR_RANGE + 0.6) {
      if (p.carrying.length) {
        for (const id of p.carrying) {
          const it = this.items.find((i) => i.id === id);
          if (!it) continue;
          it.state = 'installed'; it.carrier = null;
          this.installed.add(it.type);
          this.broadcast({ t: 'ev', k: 'install', item: id, by: p.id, n: this.installed.size });
        }
        p.carrying = [];
        return;
      }
      if (this.installed.size === C.PART_TYPES.length && !this.engine) {
        this.engine = { t: C.ENGINE_TIME, by: p.id };
        this.broadcast({ t: 'ev', k: 'engine', by: p.id, d: C.ENGINE_TIME });
        return;
      }
    }
    let best = null, bd = C.PICKUP_RANGE + 0.6;
    for (const it of this.items) {
      if (it.state !== 'ground') continue;
      const d = Math.hypot(it.x - p.x, it.z - p.z);
      if (d < bd) { bd = d; best = it; }
    }
    if (!best) return;
    if (best.type === 'cells') {
      best.state = 'used';
      this.broadcast({ t: 'ev', k: 'cells', item: best.id, by: p.id });
    } else {
      best.state = 'carried'; best.carrier = p.id;
      p.carrying.push(best.id);
      this.broadcast({ t: 'ev', k: 'pickup', item: best.id, by: p.id });
    }
  }

  dropItems(p) {
    for (const id of p.carrying) {
      const it = this.items.find((i) => i.id === id);
      if (!it) continue;
      const c = this.world.collide(p.x + (rand() - 0.5) * 1.6, p.z + (rand() - 0.5) * 1.6, 0.3);
      it.state = 'ground'; it.carrier = null; it.x = c.x; it.z = c.z;
      this.broadcast({ t: 'ev', k: 'drop', item: id, x: r2(c.x), z: r2(c.z) });
    }
    p.carrying = [];
  }

  // ---------------- main loop ----------------
  tick() {
    if (!this.players.size) return;
    const t = now();
    const dt = Math.min(0.1, t - this.lastTick);
    this.lastTick = t;
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) this.startRound();
    } else if (this.phase === 'playing') {
      this.updatePlaying(dt, t);
      if (this.phase === 'playing') this.sendSnapshot();
    } else if (this.phase === 'ended') {
      this.endTimer -= dt;
      if (this.endTimer <= 0) this.toLobby();
    }
  }

  updatePlaying(dt, t) {
    this.elapsed += dt;
    this.fire = Math.max(0, 1 - this.elapsed / C.FIRE_DURATION);
    if (this.fire <= 0 && !this.fireOutSent) {
      this.fireOutSent = true;
      this.broadcast({ t: 'ev', k: 'fireout' });
    }
    if (this.engine) {
      this.engine.t -= dt;
      if (this.engine.t <= 0) { this.finishEscape(); return; }
    }
    this.updateMonster(dt, t);
  }

  aggression() {
    return Math.min(1, this.elapsed / 600 + this.installed.size * 0.1 + (this.fire <= 0 ? 0.25 : 0));
  }

  // Can player p possibly see a creature standing at (mx, mz)? Deliberately
  // generous: if any part of it could be on their screen, it counts.
  canSee(p, mx, mz) {
    const W = this.world;
    const ex = p.x, ey = p.y + C.EYE_HEIGHT, ez = p.z;
    const dxh = mx - ex, dzh = mz - ez;
    const dh = Math.hypot(dxh, dzh);
    if (dh > C.SEE_RANGE) return false;
    if (dh < 0.9) return true;
    const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
    const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
    const fx = -sy * cp, fy = sp, fz = -cy * cp;      // forward
    const rx = cy, rz = -sy;                           // right (ry = 0)
    const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy; // up = right x forward
    const px = -dzh / dh, pz = dxh / dh;               // sideways from the viewer's view
    const my = W.height(mx, mz);
    const tanH = p.fovH * 1.12, tanV = p.fovV * 1.12;
    const pts = [[0, 0.3], [0, 1.9], [0, 3.15], [-0.5, 1.9], [0.5, 1.9]];
    for (const [lat, h] of pts) {
      const qx = mx + px * lat, qz = mz + pz * lat, qy = my + h;
      const dx = qx - ex, dy = qy - ey, dz = qz - ez;
      const depth = dx * fx + dy * fy + dz * fz;
      if (depth <= 0.05) continue;
      const sx = dx * rx + dz * rz;
      const sy2 = dx * ux + dy * uy + dz * uz;
      if (Math.abs(sx / depth) > tanH || Math.abs(sy2 / depth) > tanV) continue;
      if (!W.segmentBlocked(ex, ez, qx, qz)) return true;
    }
    return false;
  }

  findHiddenSpot(target, minD, maxD, behind) {
    const W = this.world;
    const alive = this.alivePlayers();
    const margin = C.safeMargin(this.fire);
    for (let i = 0; i < 50; i++) {
      const a = behind ? target.yaw + (rand() - 0.5) * 2.8 : rand() * Math.PI * 2;
      const d = minD + rand() * (maxD - minD);
      const x = target.x + Math.sin(a) * d, z = target.z + Math.cos(a) * d;
      if (Math.abs(x) > C.PLAY_HALF - 3 || Math.abs(z) > C.PLAY_HALF - 3) continue;
      if (margin > 0 && W.cabinDist(x, z) < margin + 3) continue;
      if (!W.isOpen(x, z, 0.5, true)) continue;
      if (alive.some((p) => Math.hypot(p.x - x, p.z - z) < minD * 0.8)) continue;
      if (alive.some((p) => this.canSee(p, x, z))) continue;
      return { x, z };
    }
    return null;
  }

  // A spot just behind a tree trunk (as seen from the target), offset so it
  // leans out around the side. Returns the lean pose: 4 = to its left, 5 = right.
  findPeekSpot(target) {
    const W = this.world;
    const alive = this.alivePlayers();
    const margin = C.safeMargin(this.fire);
    const cands = [];
    for (const t of W.trees) {
      if (t.kind !== 1) continue; // bare dead trees: pine branches would swallow it
      const d = Math.hypot(t.x - target.x, t.z - target.z);
      if (d > 9 && d < 26) cands.push(t);
    }
    for (let i = 0; i < 25 && cands.length; i++) {
      const t = cands.splice(Math.floor(rand() * cands.length), 1)[0];
      const dx = t.x - target.x, dz = t.z - target.z, d = Math.hypot(dx, dz);
      const ux = dx / d, uz = dz / d;
      const side = rand() < 0.5 ? 1 : -1;
      const px = -uz * side, pz = ux * side;
      const back = 0.24 * t.s + 0.06 + 0.5;
      const x = t.x + ux * back + px * 0.42, z = t.z + uz * back + pz * 0.42;
      if (Math.abs(x) > C.PLAY_HALF - 3 || Math.abs(z) > C.PLAY_HALF - 3) continue;
      if (margin > 0 && W.cabinDist(x, z) < margin + 3) continue;
      if (!W.isOpen(x, z, 0.38, true)) continue;
      if (alive.some((p) => Math.hypot(p.x - x, p.z - z) < 9)) continue;
      if (alive.some((p) => this.canSee(p, x, z))) continue;
      return { x, z, pose: side > 0 ? 4 : 5 };
    }
    return null;
  }

  // Knocking on the cabin walls while people hide inside.
  maybeKnock(dt, t, margin, alive) {
    const m = this.monster, W = this.world;
    if (t < (m.knockAt || 0) || this.fire > 0.8) return;
    if (W.cabinDist(m.x, m.z) > Math.max(margin, 0) + 4) return;
    if (!alive.some((p) => W.inCabin(p.x, p.z))) return;
    if (rand() > dt * 0.3) return;
    m.knockAt = t + 14 + rand() * 14;
    const c = W.cabin;
    const x = Math.max(c.x - c.hx, Math.min(c.x + c.hx, m.x));
    const z = Math.max(c.z - c.hz, Math.min(c.z + c.hz, m.z));
    this.broadcast({ t: 'ev', k: 'knock', x: r2(x), z: r2(z) });
  }

  // Is this player sheltered by the cabin while the fire burns?
  sheltered(p, margin) {
    return margin > 0 && this.world.cabinDist(p.x, p.z) < margin + 1;
  }

  pickHuntTarget(alive, margin) {
    let best = null, bs = -1;
    for (const p of alive) {
      if (this.sheltered(p, margin)) continue;
      let iso = 60;
      for (const q of alive) if (q !== p) iso = Math.min(iso, dist(p, q));
      const score = iso + rand() * 15;
      if (score > bs) { bs = score; best = p; }
    }
    return best;
  }

  updateMonster(dt, t) {
    const m = this.monster, W = this.world;
    const alive = this.alivePlayers();
    if (!alive.length) return;

    if (!m.active) {
      if (this.elapsed < C.GRACE_PERIOD) return;
      const target = alive[Math.floor(rand() * alive.length)];
      const s = this.findHiddenSpot(target, 38, 52, false);
      if (!s) return;
      Object.assign(m, { active: true, x: s.x, z: s.z, mode: 'stalk', modeTimer: 16 + rand() * 10, target: target.id });
      this.broadcast({ t: 'ev', k: 'spawn', x: r2(s.x), z: r2(s.z) });
      return;
    }

    const aggr = this.aggression();
    const margin = C.safeMargin(this.fire);

    // Who is looking at it right now? If any living player can see it, it does not move.
    const seen = [];
    for (const p of alive) {
      if (t - p.lastState > 1.5) continue;
      if (this.canSee(p, m.x, m.z)) seen.push(p);
    }
    m.seenBy = seen.map((p) => p.id);

    // Behaviour switching: stalk (creep in, circle round behind), then hunt.
    m.modeTimer -= dt;
    if (this.engine) {
      m.mode = 'hunt';
    } else if (m.modeTimer <= 0) {
      if (m.mode === 'stalk') {
        const tgt = this.pickHuntTarget(alive, margin);
        if (tgt) { m.mode = 'hunt'; m.target = tgt.id; m.modeTimer = 14 + 14 * aggr + rand() * 6; }
        else m.modeTimer = 5;
      } else {
        m.mode = 'stalk';
        m.target = alive[Math.floor(rand() * alive.length)].id;
        m.modeTimer = lerp(24, 9, aggr) + rand() * 8;
      }
    }

    let target = this.players.get(m.target);
    if (!target || !target.alive || !target.inGame || this.engine) {
      target = alive.reduce((a, b) => (dist(a, m) < dist(b, m) ? a : b));
      m.target = target.id;
    }

    if (seen.length) { m.moving = false; m.wasSeen = true; return; }

    // ---------- nobody is looking: it moves ----------
    m.teleportCd -= dt;
    const dT = dist(target, m);

    const relocate = (minD, maxD, behind) => {
      const s = this.findHiddenSpot(target, minD, maxD, behind);
      if (!s) return false;
      m.x = s.x; m.z = s.z; m.teleportCd = 5; m.pose = Math.floor(rand() * 4); m.peek = false;
      m.yaw = Math.atan2(target.x - m.x, target.z - m.z);
      m.moving = true; m.wasSeen = false;
      return true;
    };
    // Lean out from behind a tree trunk, watching.
    const peek = () => {
      const s = this.findPeekSpot(target);
      if (!s) return false;
      m.x = s.x; m.z = s.z; m.teleportCd = 7; m.pose = s.pose; m.peek = true; m.peekHold = 3 + rand() * 2;
      m.yaw = Math.atan2(target.x - m.x, target.z - m.z);
      m.moving = true; m.wasSeen = false;
      return true;
    };
    if (m.retreat) { if (relocate(30, 42, false)) m.retreat = false; return; }
    if (m.teleportCd <= 0) {
      if (dT > (m.mode === 'hunt' ? 36 : 40) && relocate(m.mode === 'hunt' ? 22 : 16, m.mode === 'hunt' ? 30 : 24, true)) return;
      if (m.mode === 'stalk' && rand() < dt / 14 && ((rand() < 0.5 && peek()) || relocate(12, 20, false))) return;
    }
    this.maybeKnock(dt, t, margin, alive);
    // After leaning out from behind a tree it waits a moment to be noticed.
    if (m.peek && m.peekHold > 0) { m.peekHold -= dt; m.moving = false; return; }

    // Anyone who wanders close with their back turned is fair game.
    if (m.mode === 'stalk') {
      const close = alive.find((p) => dist(p, m) < 6 && !this.sheltered(p, margin));
      if (close) { m.mode = 'hunt'; m.target = close.id; m.modeTimer = 8 + rand() * 6; target = close; }
    }

    let gx = m.x, gz = m.z, speed = 0;
    if (m.mode === 'hunt') {
      gx = target.x; gz = target.z;
      // Getting into (or out of) the cabin means going through the door.
      const tIn = W.inCabin(target.x, target.z), mIn = W.inCabin(m.x, m.z);
      if (tIn !== mIn) {
        const first = mIn ? W.doorIn : W.doorOut, second = mIn ? W.doorOut : W.doorIn;
        if (!m.viaDoor && Math.hypot(m.x - first.x, m.z - first.z) > 0.9) { gx = first.x; gz = first.z; }
        else { m.viaDoor = true; gx = second.x; gz = second.z; }
      } else {
        m.viaDoor = false;
      }
      speed = (6 + 4.5 * aggr) * (dT < 9 ? 1.35 : 1);
      if (this.engine) speed = 10.5;
    } else {
      // Stalking: creep in to about 9 m, then keep circling round behind them.
      const want = 9;
      if (dT > want + 1.5) {
        const ux = (m.x - target.x) / (dT || 1), uz = (m.z - target.z) / (dT || 1);
        gx = target.x + ux * want; gz = target.z + uz * want;
        speed = 3.6 + 2 * aggr;
      } else {
        const a = Math.atan2(m.x - target.x, m.z - target.z);
        const da = Math.atan2(Math.sin(target.yaw - a), Math.cos(target.yaw - a));
        const a2 = a + Math.max(-0.5, Math.min(0.5, da));
        const r = Math.abs(da) < 0.45 ? want - 3 : want; // right behind them: edge closer
        gx = target.x + Math.sin(a2) * r; gz = target.z + Math.cos(a2) * r;
        speed = 2.8 + aggr * 1.5;
      }
    }

    let mx = m.x, mz = m.z;
    const ddx = gx - mx, ddz = gz - mz, dd = Math.hypot(ddx, ddz);
    if (dd > 0.05 && speed > 0) {
      const step = Math.min(dd, speed * dt);
      let nx = mx + (ddx / dd) * step, nz = mz + (ddz / dd) * step;
      let c = W.collide(nx, nz, 0.4, true);
      if (Math.hypot(c.x - mx, c.z - mz) < step * 0.3) {
        // stuck on something: slide sideways
        nx = mx + (-ddz / dd) * step * m.side; nz = mz + (ddx / dd) * step * m.side;
        c = W.collide(nx, nz, 0.4, true);
        if (rand() < 0.05) m.side *= -1;
      }
      mx = c.x; mz = c.z;
    }
    // While the fireplace burns it won't come near the cabin.
    if (margin > 0 && W.cabinDist(mx, mz) < margin + 0.5) {
      const q = W.pushOutOfZone(mx, mz, margin + 0.5);
      const c = W.collide(q.x, q.z, 0.4, true);
      mx = c.x; mz = c.z;
    }
    m.moving = Math.hypot(mx - m.x, mz - m.z) > 0.01;
    m.x = mx; m.z = mz;
    // Every time it moves while unwatched, it is in a different pose when you look back.
    if (m.moving && m.wasSeen) { m.wasSeen = false; m.peek = false; m.pose = (m.pose + 1 + Math.floor(rand() * 3)) % 4; }
    const near = alive.reduce((a, b) => (dist(a, m) < dist(b, m) ? a : b));
    const face = m.peek ? target : near;
    m.yaw = Math.atan2(face.x - m.x, face.z - m.z);

    for (const p of alive) {
      // it can reach through an open window, but not through a log wall
      if (dist(p, m) < C.KILL_RANGE && !W.segmentBlocked(m.x, m.z, p.x, p.z)) { this.kill(p); break; }
    }
  }

  kill(p) {
    const m = this.monster;
    p.alive = false;
    this.dropItems(p);
    this.broadcast({ t: 'ev', k: 'death', id: p.id, x: r2(p.x), z: r2(p.z), mx: r2(m.x), mz: r2(m.z) });
    m.mode = 'stalk';
    m.modeTimer = 16 + rand() * 8;
    m.retreat = true;
    this.checkLose();
  }

  checkLose() {
    if (this.phase !== 'playing') return;
    if (this.alivePlayers().length === 0) this.end(false, []);
  }

  finishEscape() {
    const W = this.world;
    const escaped = this.alivePlayers().filter((p) => Math.hypot(p.x - W.car.x, p.z - W.car.z) < C.ESCAPE_RANGE);
    this.end(escaped.length > 0, escaped);
  }

  end(win, escaped) {
    const ids = new Set(escaped.map((p) => p.id));
    const inGame = [...this.players.values()].filter((p) => p.inGame);
    this.phase = 'ended';
    this.endTimer = 14;
    this.broadcast({
      t: 'end',
      win,
      time: Math.round(this.elapsed),
      escaped: inGame.filter((p) => ids.has(p.id)).map((p) => p.name),
      taken: inGame.filter((p) => !p.alive).map((p) => p.name),
      left: inGame.filter((p) => p.alive && !ids.has(p.id)).map((p) => p.name),
    });
  }

  sendSnapshot() {
    const m = this.monster;
    const ps = [];
    for (const p of this.players.values()) {
      if (!p.inGame) continue;
      ps.push([p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), p.fl ? 1 : 0, p.alive ? 1 : 0, p.moving ? 1 : 0, r2(p.speed || 0)]);
    }
    this.broadcast({
      t: 's',
      e: Math.round(this.elapsed * 10) / 10,
      f: Math.round(this.fire * 1000) / 1000,
      p: ps,
      m: m && m.active ? [r2(m.x), r2(m.z), r2(m.yaw), m.pose, m.moving ? 1 : 0] : null,
      sb: m ? m.seenBy : [],
      en: this.engine ? r2(this.engine.t) : -1,
    });
  }
}
