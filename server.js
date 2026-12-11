import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { RoomManager } from './server/rooms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const THREE_DIR = path.join(__dirname, 'node_modules', 'three', 'build');
const ADDONS_DIR = path.join(__dirname, 'node_modules', 'three', 'examples', 'jsm');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function resolvePath(url) {
  let p;
  try { p = decodeURIComponent(url.split('?')[0]); } catch { return null; }
  if (p === '/') p = '/index.html';
  let root = PUBLIC, rel = p;
  if (p.startsWith('/vendor/three/')) { root = THREE_DIR; rel = p.slice('/vendor/three/'.length); }
  else if (p.startsWith('/vendor/three-addons/')) { root = ADDONS_DIR; rel = p.slice('/vendor/three-addons/'.length); }
  const full = path.normalize(path.join(root, rel));
  if (!full.startsWith(root + path.sep)) return null;
  return full;
}

const server = http.createServer((req, res) => {
  const file = resolvePath(req.url);
  if (!file) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
const rooms = new RoomManager();
wss.on('connection', (ws) => rooms.connect(ws));

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  COLD HOLLOW server running\n');
  console.log(`  On this computer:   http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  On your network:    http://${a.address}:${PORT}`);
    }
  }
  console.log('');
});
