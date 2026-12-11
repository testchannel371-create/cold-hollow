// Private lobbies: each has a random 4-digit code. Connections create or
// join a lobby by code; everything else is handled by that lobby's Room.

import { Room } from './game.js';
import * as C from '../public/shared/constants.js';

const MAX_ROOMS = 500;

function send(c, msg) {
  if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
}

export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.nextId = 1;
    this.timer = setInterval(() => { for (const r of this.rooms.values()) r.tick(); }, 1000 / C.TICK_RATE);
  }

  connect(ws) {
    const c = { id: this.nextId++, ws, room: null, lastCreate: 0 };
    ws.on('message', (data) => {
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (m && typeof m === 'object') this.handle(c, m);
    });
    ws.on('close', () => { if (c.room) c.room.removePlayer(c); });
    ws.on('error', () => {});
    send(c, { t: 'hello', id: c.id });
    return c;
  }

  handle(c, m) {
    switch (m.t) {
      case 'create': {
        if (c.room) return;
        const t = Date.now();
        if (t - c.lastCreate < 1500) return;
        c.lastCreate = t;
        if (this.rooms.size >= MAX_ROOMS) { send(c, { t: 'error', msg: 'The server is busy. Try again in a moment.' }); return; }
        const code = this.newCode();
        const room = new Room(code, () => this.rooms.delete(code));
        this.rooms.set(code, room);
        room.addPlayer(c, m.name);
        return;
      }
      case 'join': {
        if (c.room) return;
        const code = String(m.code ?? '').replace(/\D/g, '').slice(0, 4);
        const room = this.rooms.get(code);
        if (code.length !== 4 || !room) { send(c, { t: 'error', msg: `There's no lobby with the code ${code || '----'}.` }); return; }
        if (!room.addPlayer(c, m.name)) send(c, { t: 'error', msg: 'That lobby is full (6 players).' });
        return;
      }
      case 'leave':
        if (c.room) c.room.removePlayer(c);
        send(c, { t: 'left_room' });
        return;
      default:
        if (c.room) c.room.handle(c, m);
    }
  }

  newCode() {
    let code;
    do code = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
    while (this.rooms.has(code));
    return code;
  }
}
