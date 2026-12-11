import { PART_TYPES, PART_NAMES } from '/shared/constants.js';

const $ = (id) => document.getElementById(id);

export function show(id, on = true) { $(id).classList.toggle('hidden', !on); }

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// ---------- notifications ----------
export function note(text, secs = 4.5, cls = '') {
  const n = el('div', `note ${cls}`, text);
  $('notes').appendChild(n);
  setTimeout(() => n.classList.add('fade'), secs * 1000);
  setTimeout(() => n.remove(), secs * 1000 + 1200);
  while ($('notes').children.length > 4) $('notes').firstChild.remove();
}

// ---------- chat ----------
export function chatLine(name, color, msg, dead) {
  const line = el('div', `chat ${dead ? 'ghost' : ''}`);
  const who = el('b', null, dead ? `${name} (dead): ` : `${name}: `);
  who.style.color = color;
  line.append(who, document.createTextNode(msg));
  $('chatLog').appendChild(line);
  setTimeout(() => line.classList.add('fade'), 12000);
  while ($('chatLog').children.length > 7) $('chatLog').firstChild.remove();
}

// ---------- HUD ----------
export function setObjective(installed, carryingTypes, fire, engineT, alive) {
  const box = $('objective');
  box.textContent = '';
  box.appendChild(el('div', 'title', `CAR PARTS ${installed.size}/${PART_TYPES.length}`));
  for (const t of PART_TYPES) {
    const done = installed.has(t);
    const held = carryingTypes.includes(t);
    box.appendChild(el('div', `part ${done ? 'done' : held ? 'held' : ''}`, `${done ? '[x]' : held ? '[>]' : '[ ]'} ${PART_NAMES[t]}${held ? ' (carrying)' : ''}`));
  }
  const bars = Math.ceil(fire * 8);
  box.appendChild(el('div', 'fire', fire > 0 ? `FIREPLACE ${'|'.repeat(bars)}${'.'.repeat(8 - bars)}` : 'FIREPLACE  out'));
  if (engineT >= 0) box.appendChild(el('div', 'engine', `ENGINE ${engineT.toFixed(1)}s - GET TO THE CAR`));
  else if (installed.size === PART_TYPES.length && alive) box.appendChild(el('div', 'engine', 'The car is ready. Start the engine.'));
}

export function setTeam(list) {
  const box = $('team');
  box.textContent = '';
  for (const p of list) {
    const row = el('div', `mate ${p.alive ? '' : 'dead'}`);
    const n = el('span', null, p.name + (p.me ? ' (you)' : ''));
    n.style.color = p.color;
    row.appendChild(n);
    row.appendChild(el('span', 'st', p.spectator ? ' spectating' : p.alive ? (p.carry.length ? ` + ${p.carry.join(', ')}` : '') : ' taken'));
    if (p.watching && p.alive) row.appendChild(el('span', 'eye', ' 👁 has eyes on it'));
    box.appendChild(row);
  }
}

export function setBars(battery, stamina) {
  $('batteryBar').style.width = `${Math.round(battery * 100)}%`;
  $('batteryBar').classList.toggle('low', battery < 0.2);
  $('staminaBar').style.width = `${Math.round(stamina * 100)}%`;
}

export function setPrompt(text) {
  const p = $('prompt');
  if (p.textContent !== text) p.textContent = text;
}

// ---------- compass ----------
// heading: radians, 0 = north (-z), increasing clockwise (east = +x).
// markers: [{ name, bearing, dist, kind: 'landmark'|'cabin'|'car'|'mate', color }]
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function drawCompass(heading, markers) {
  const cv = $('compass');
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height, mid = W / 2;
  const ppd = W / 180;
  const deg = (heading * 180) / Math.PI;
  g.clearRect(0, 0, W, H);

  const bg = g.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0, 'rgba(4,6,10,0)');
  bg.addColorStop(0.2, 'rgba(4,6,10,0.6)');
  bg.addColorStop(0.8, 'rgba(4,6,10,0.6)');
  bg.addColorStop(1, 'rgba(4,6,10,0)');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, 28);

  g.textAlign = 'center';
  for (let a = Math.ceil((deg - 90) / 15) * 15; a <= deg + 90; a += 15) {
    const x = mid + (a - deg) * ppd;
    const n = ((a % 360) + 360) % 360;
    g.globalAlpha = Math.max(0, 1 - Math.abs(a - deg) / 92);
    if (n % 45 === 0) {
      g.font = n % 90 === 0 ? 'bold 16px monospace' : 'bold 12px monospace';
      g.fillStyle = '#000';
      g.fillText(DIRS[n / 45], x + 1, 20);
      g.fillStyle = n === 0 ? '#ff8a6a' : '#e6ebf2';
      g.fillText(DIRS[n / 45], x, 19);
    } else {
      g.fillStyle = '#8a94a3';
      g.fillRect(x - 0.5, 9, 1, 9);
    }
  }

  let focus = null;
  for (const m of markers) {
    let rel = (m.bearing * 180) / Math.PI - deg;
    rel = ((rel % 360) + 540) % 360 - 180;
    if (Math.abs(rel) > 88) continue;
    const x = mid + rel * ppd, y = 36;
    g.globalAlpha = Math.max(0.15, 1 - Math.abs(rel) / 95);
    g.fillStyle = '#000';
    g.strokeStyle = '#000';
    g.lineWidth = 2;
    g.beginPath();
    if (m.kind === 'cabin') {
      g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x + 5, y); g.lineTo(x + 5, y + 6);
      g.lineTo(x - 5, y + 6); g.lineTo(x - 5, y); g.lineTo(x - 7, y); g.closePath();
      g.fillStyle = '#f0a050';
    } else if (m.kind === 'car') {
      g.rect(x - 7, y - 3, 14, 7);
      g.fillStyle = '#d04a3a';
    } else if (m.kind === 'mate') {
      g.arc(x, y, 4.5, 0, Math.PI * 2);
      g.fillStyle = m.color;
    } else {
      g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y); g.closePath();
      g.fillStyle = '#c9d0da';
    }
    g.stroke();
    g.fill();
    if (Math.abs(rel) < 9 && (!focus || Math.abs(rel) < Math.abs(focus.rel))) focus = { ...m, rel, x };
  }
  g.globalAlpha = 1;

  // centre caret
  g.fillStyle = '#e6ebf2';
  g.beginPath(); g.moveTo(mid - 5, 0); g.lineTo(mid + 5, 0); g.lineTo(mid, 6); g.closePath(); g.fill();

  if (focus) {
    const text = `${focus.name.toUpperCase()}  ${Math.round(focus.dist)}m`;
    g.font = 'bold 13px monospace';
    const x = Math.max(80, Math.min(W - 80, focus.x));
    g.fillStyle = '#000';
    g.fillText(text, x + 1, 58);
    g.fillStyle = focus.kind === 'mate' ? focus.color : '#e6ebf2';
    g.fillText(text, x, 57);
  }
}


// ---------- map (M) ----------
const MAP = 720;
const MAP_HALF = 120;
const MS = MAP / (MAP_HALF * 2);
const mx = (x) => MAP / 2 + x * MS;
const mz = (z) => MAP / 2 + z * MS;
let mapBase = null, mapWorld = null;

// Small pictograms for each kind of place, drawn centred on (0, 0).
function pictogram(g, type) {
  g.strokeStyle = '#e8ecf2';
  g.fillStyle = '#e8ecf2';
  g.lineWidth = 1.8;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.beginPath();
  switch (type) {
    case 'campsite': // tent
      g.moveTo(-8, 6); g.lineTo(0, -7); g.lineTo(8, 6); g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(0, -7); g.lineTo(0, 6); g.stroke();
      break;
    case 'shed': // little hut
      g.moveTo(-7, -1); g.lineTo(0, -7); g.lineTo(7, -1); g.stroke();
      g.strokeRect(-6, -1, 12, 8);
      g.fillRect(-1.5, 2, 3, 5);
      break;
    case 'stand': // platform on legs
      g.fillRect(-7, -6, 14, 3);
      g.moveTo(-5, -3); g.lineTo(-7, 7); g.moveTo(5, -3); g.lineTo(7, 7);
      g.moveTo(-6, 2); g.lineTo(6, 2); g.stroke();
      break;
    case 'lake': // ripples
      for (const y of [-4, 0, 4]) {
        g.moveTo(-8, y);
        g.bezierCurveTo(-5, y - 3, -2, y + 3, 0, y);
        g.bezierCurveTo(2, y - 3, 5, y + 3, 8, y);
      }
      g.stroke();
      break;
    case 'truck':
      g.strokeRect(-8, -2, 10, 6);
      g.strokeRect(2, -5, 6, 9);
      g.stroke();
      g.beginPath(); g.arc(-5, 5, 2, 0, Math.PI * 2); g.arc(5, 5, 2, 0, Math.PI * 2); g.fill();
      break;
    case 'tower': // radio mast
      g.moveTo(-6, 8); g.lineTo(0, -8); g.lineTo(6, 8);
      g.moveTo(-3, 1); g.lineTo(3, 1); g.moveTo(-4.5, 5); g.lineTo(4.5, 5); g.stroke();
      g.fillStyle = '#ff5544';
      g.beginPath(); g.arc(0, -8, 2, 0, Math.PI * 2); g.fill();
      break;
    case 'stones':
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.moveTo(Math.cos(a) * 6.5 + 1.6, Math.sin(a) * 6.5);
        g.arc(Math.cos(a) * 6.5, Math.sin(a) * 6.5, 1.6, 0, Math.PI * 2);
      }
      g.fill();
      break;
    case 'graves': // cross
      g.moveTo(0, -8); g.lineTo(0, 8); g.moveTo(-5, -3); g.lineTo(5, -3); g.lineWidth = 2.6; g.stroke();
      break;
    case 'cabin':
      g.fillStyle = '#f0a050';
      g.moveTo(-9, 0); g.lineTo(0, -9); g.lineTo(9, 0); g.lineTo(7, 0); g.lineTo(7, 8); g.lineTo(-7, 8); g.lineTo(-7, 0); g.closePath(); g.fill();
      g.fillStyle = '#2a1608'; g.fillRect(-2, 2, 4, 6);
      break;
    case 'car':
      g.fillStyle = '#e05a48';
      g.fillRect(-10, -2, 20, 6);
      g.fillRect(-5, -6, 9, 4);
      g.fillStyle = '#111';
      g.beginPath(); g.arc(-6, 5, 2.4, 0, Math.PI * 2); g.arc(6, 5, 2.4, 0, Math.PI * 2); g.fill();
      break;
  }
}

function badge(g, x, y, type, label, ring) {
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgba(10,13,20,0.92)';
  g.strokeStyle = ring;
  g.lineWidth = 2;
  g.beginPath(); g.arc(0, 0, 15, 0, Math.PI * 2); g.fill(); g.stroke();
  pictogram(g, type);
  g.restore();
  g.font = '600 11px "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.fillStyle = 'rgba(0,0,0,0.8)';
  g.fillText(label.toUpperCase(), x + 1, y + 29);
  g.fillStyle = '#d5dbe4';
  g.fillText(label.toUpperCase(), x, y + 28);
}

export function prepareMap(world) {
  mapWorld = world;
  const c = document.createElement('canvas');
  c.width = c.height = MAP;
  const g = c.getContext('2d');
  // relief: higher ground is lighter
  const step = 6;
  for (let py = 0; py < MAP; py += step) {
    for (let px = 0; px < MAP; px += step) {
      const x = (px + step / 2) / MS - MAP_HALF, z = (py + step / 2) / MS - MAP_HALF;
      const h = world.height(x, z);
      const k = Math.max(0, Math.min(1, 0.45 + h * 0.07));
      g.fillStyle = `rgb(${18 + k * 26},${24 + k * 30},${36 + k * 36})`;
      g.fillRect(px, py, step, step);
    }
  }
  // road
  g.fillStyle = 'rgba(120,124,132,0.5)';
  g.fillRect(0, mz(world.road.z - world.road.half), MAP, world.road.half * 2 * MS);
  // trees
  const treeCol = ['rgba(40,90,60,0.55)', 'rgba(120,105,95,0.5)', 'rgba(220,220,210,0.45)'];
  for (const t of world.trees) {
    if (Math.abs(t.x) > MAP_HALF || Math.abs(t.z) > MAP_HALF) continue;
    g.fillStyle = treeCol[t.kind];
    g.beginPath(); g.arc(mx(t.x), mz(t.z), 1.4 + t.s * 0.8, 0, Math.PI * 2); g.fill();
  }
  // ice: creeks, ponds, the lake
  g.strokeStyle = 'rgba(140,185,220,0.85)';
  g.lineWidth = 4;
  g.lineCap = 'round';
  for (const line of world.creeks) {
    g.beginPath();
    line.forEach((p, i) => (i ? g.lineTo(mx(p.x), mz(p.z)) : g.moveTo(mx(p.x), mz(p.z))));
    g.stroke();
  }
  g.fillStyle = 'rgba(140,185,220,0.7)';
  for (const p of world.ponds) { g.beginPath(); g.arc(mx(p.x), mz(p.z), p.r * MS, 0, Math.PI * 2); g.fill(); }
  for (const l of world.landmarks) if (l.type === 'lake') { g.beginPath(); g.arc(mx(l.x), mz(l.z), 15 * MS, 0, Math.PI * 2); g.fill(); }
  // trails
  g.setLineDash([6, 5]);
  g.strokeStyle = 'rgba(230,210,170,0.55)';
  g.lineWidth = 2;
  for (const tr of world.trails) {
    g.beginPath();
    tr.points.forEach((p, i) => (i ? g.lineTo(mx(p.x), mz(p.z)) : g.moveTo(mx(p.x), mz(p.z))));
    g.stroke();
  }
  g.setLineDash([]);
  // places
  for (const l of world.landmarks) badge(g, mx(l.x), mz(l.z), l.type, l.name, '#6f7a8c');
  badge(g, mx(world.cabin.x), mz(world.cabin.z), 'cabin', 'Cabin', '#f0a050');
  badge(g, mx(world.car.x), mz(world.car.z), 'car', 'Car', '#e05a48');
  // title and north
  g.font = '300 22px "Segoe UI", sans-serif';
  g.textAlign = 'left';
  g.fillStyle = '#eef1f5';
  g.fillText(world.variant.name.toUpperCase(), 18, 34);
  g.font = '700 14px "Segoe UI", sans-serif';
  g.fillText('N', MAP - 30, 30);
  g.beginPath(); g.moveTo(MAP - 25, 36); g.lineTo(MAP - 30, 48); g.lineTo(MAP - 20, 48); g.closePath(); g.fill();
  mapBase = c;
}

// Small yellow arrow pointing down at the top-right of an icon.
function partArrow(g, x, y, t) {
  const bob = Math.sin(t * 4) * 2;
  g.save();
  g.translate(x, y + bob);
  g.fillStyle = '#ffd23a';
  g.strokeStyle = '#1a1200';
  g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(-5, -6); g.lineTo(5, -6); g.lineTo(0, 3); g.closePath();
  g.fill(); g.stroke();
  g.restore();
}

export function drawMap(world, self, mates, lostParts) {
  if (!mapBase || mapWorld !== world) return;
  const g = $('mapCanvas').getContext('2d');
  const t = performance.now() / 1000;
  g.drawImage(mapBase, 0, 0);
  // yellow arrows where lost car parts are lying
  const marked = new Set();
  for (const it of lostParts) {
    const l = world.landmarks.find((q) => Math.hypot(q.x - it.x, q.z - it.z) < q.clear + 3);
    if (l) { if (!marked.has(l)) { marked.add(l); partArrow(g, mx(l.x) + 14, mz(l.z) - 12, t); } }
    else {
      g.fillStyle = '#ffd23a';
      g.beginPath(); g.arc(mx(it.x), mz(it.z), 3, 0, Math.PI * 2); g.fill();
      partArrow(g, mx(it.x) + 6, mz(it.z) - 8, t);
    }
  }
  g.font = '600 11px "Segoe UI", sans-serif';
  g.textAlign = 'center';
  for (const m of mates) {
    g.fillStyle = m.color;
    g.strokeStyle = '#000';
    g.lineWidth = 2;
    g.beginPath(); g.arc(mx(m.x), mz(m.z), 5, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillText(m.name, mx(m.x), mz(m.z) - 9);
  }
  if (self) {
    g.save();
    g.translate(mx(self.x), mz(self.z));
    g.rotate(-self.yaw);
    g.fillStyle = self.color;
    g.strokeStyle = '#000';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath();
    g.fill(); g.stroke();
    g.restore();
  }
  // legend
  g.fillStyle = 'rgba(8,10,15,0.8)';
  g.fillRect(12, MAP - 40, 330, 28);
  partArrow(g, 28, MAP - 22, 0);
  g.font = '12px "Segoe UI", sans-serif';
  g.textAlign = 'left';
  g.fillStyle = '#d5dbe4';
  g.fillText('lost car part          - - trail          M to close', 42, MAP - 21);
}

export function showLocation(name, round) {
  const box = $('location');
  box.querySelector('.night').textContent = round ? `Night ${round}` : '';
  box.querySelector('.name').textContent = name;
  box.classList.remove('hidden');
  box.style.animation = 'none';
  void box.offsetWidth;
  box.style.animation = '';
  clearTimeout(showLocation.t);
  showLocation.t = setTimeout(() => box.classList.add('hidden'), 4200);
}

// ---------- intro / end ----------
export function showIntro(lines) {
  const box = $('intro');
  box.textContent = '';
  lines.forEach((t, i) => {
    const p = el('p', null, t);
    p.style.animationDelay = `${i * 2.2}s`;
    box.appendChild(p);
  });
  show('intro');
  clearTimeout(showIntro.t);
  showIntro.t = setTimeout(() => show('intro', false), lines.length * 2200 + 4500);
}

export function showEnd(m) {
  const box = $('endScreen');
  box.textContent = '';
  box.appendChild(el('h1', m.win ? 'win' : 'lose', m.win ? 'YOU GOT OUT' : 'NOBODY MADE IT OUT'));
  const mins = Math.floor(m.time / 60), secs = String(m.time % 60).padStart(2, '0');
  box.appendChild(el('p', 'time', `Time in the woods: ${mins}:${secs}`));
  if (m.escaped.length) box.appendChild(el('p', null, `Escaped: ${m.escaped.join(', ')}`));
  if (m.left.length) box.appendChild(el('p', null, `Left behind in the dark: ${m.left.join(', ')}`));
  if (m.taken.length) box.appendChild(el('p', 'taken', `Taken: ${m.taken.join(', ')}`));
  box.appendChild(el('p', 'small', 'Back to the lobby in a few seconds...'));
  show('endScreen');
}

export function setLobby(players, myId, phase, hostId, code) {
  $('lobbyCode').textContent = code || '----';
  const list = $('lobbyList');
  list.textContent = '';
  for (const p of players) {
    const li = el('li');
    const left = el('span');
    const n = el('span', null, p.name + (p.id === myId ? ' (you)' : ''));
    n.style.color = p.color;
    left.appendChild(n);
    if (p.id === hostId) left.appendChild(el('span', 'host', 'host'));
    li.append(left, el('span', p.ready ? 'ready' : 'waiting', p.ready ? 'Ready' : 'Not ready'));
    list.appendChild(li);
  }
  const me = players.find((p) => p.id === myId);
  $('readyBtn').textContent = me && me.ready ? 'Not ready' : 'Ready';
  $('readyBtn').classList.toggle('on', !!(me && me.ready));
  const status = phase === 'playing' || phase === 'ended'
    ? 'A night is already underway. You will watch until the next round.'
    : players.length && players.every((p) => p.ready) ? 'Everyone is ready...' : `The night starts when everyone is ready (${players.filter((p) => p.ready).length}/${players.length}).`;
  $('lobbyStatus').textContent = status;
}
