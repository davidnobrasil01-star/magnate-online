'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { Game } = require('./game');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MAX_PLAYERS = 6;
const DROP_AFTER_MS = 20000; // tiempo de desconexión antes de poder expulsar a un jugador

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

// ---------- HTTP estático ----------
const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { res.writeHead(400); return res.end('Bad request'); }
  if (pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (pathname === '/') pathname = '/index.html';
  const file = path.normalize(path.join(PUBLIC, pathname));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  });
});

// ---------- Salas ----------
const rooms = new Map();

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)];
    if (!rooms.has(c)) return c;
  }
}

const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
const cleanToken = (s) => String(s || '').replace(/[^\w-]/g, '').slice(0, 64);

function hostIdx(room) { return room.members.findIndex((m) => m.token === room.hostToken); }

function roomView(room) {
  return {
    code: room.code,
    host: hostIdx(room),
    started: !!room.game,
    members: room.members.map((m) => ({ name: m.name, online: !!m.ws, left: !!m.left })),
    game: room.game ? room.game.pub() : null,
    chat: room.chat.slice(-60),
  };
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function broadcast(room) {
  room.touched = Date.now();
  const view = roomView(room);
  room.members.forEach((m, i) => send(m.ws, { t: 'room', you: i, ...view }));
}

function attach(ws, room, member) {
  if (member.ws && member.ws !== ws) {
    const old = member.ws;
    old.ctx = null;
    send(old, { t: 'kicked', msg: 'Te has conectado desde otra pestaña.' });
    old.close(4000);
  }
  member.ws = ws;
  member.discAt = null;
  ws.ctx = { room, member };
}

function removeMember(room, member) {
  const idx = room.members.indexOf(member);
  if (idx < 0) return;
  if (room.game) { // los índices deben mantenerse estables durante la partida
    room.game.eliminate(idx, null);
    member.left = true;
    member.token = '';
  } else {
    room.members.splice(idx, 1);
    if (room.hostToken === member.token && room.members.length) room.hostToken = room.members[0].token;
  }
}

// ---------- WebSocket ----------
// ALLOWED_ORIGINS (opcional): lista separada por comas de webs que pueden conectarse,
// además del propio servidor. Vacío = cualquiera (útil en local).
const ALLOWED = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const wss = new WebSocketServer({
  server,
  maxPayload: 16 * 1024,
  verifyClient: ({ origin, req }) => {
    if (!ALLOWED.length || !origin) return true;
    if (ALLOWED.includes(origin)) return true;
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  },
});

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.ctx = null;
  ws.bucket = { n: 30, ts: Date.now() };
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    // límite de mensajes: 30 de ráfaga, 15 por segundo
    const now = Date.now();
    ws.bucket.n = Math.min(30, ws.bucket.n + ((now - ws.bucket.ts) / 1000) * 15);
    ws.bucket.ts = now;
    if (ws.bucket.n < 1) return;
    ws.bucket.n -= 1;

    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    try { handle(ws, msg); } catch (e) {
      console.error('Error al procesar mensaje:', e);
      send(ws, { t: 'error', msg: 'Error interno del servidor.' });
    }
  });

  ws.on('close', () => {
    const ctx = ws.ctx;
    if (!ctx) return;
    const { room, member } = ctx;
    if (member.ws !== ws) return;
    member.ws = null;
    member.discAt = Date.now();
    broadcast(room);
  });
});

function handle(ws, msg) {
  const ctx = ws.ctx;
  const err = (m) => send(ws, { t: 'error', msg: m });

  if (msg.t === 'create') {
    if (ctx) return err('Ya estás en una sala.');
    const name = cleanName(msg.name), token = cleanToken(msg.token);
    if (!name) return err('Escribe tu nombre.');
    if (!token) return err('Identificador inválido.');
    const room = { code: newCode(), members: [], hostToken: token, game: null, chat: [], touched: Date.now() };
    const member = { token, name, ws: null, discAt: null, left: false };
    room.members.push(member);
    rooms.set(room.code, room);
    attach(ws, room, member);
    return broadcast(room);
  }

  if (msg.t === 'join') {
    if (ctx) return err('Ya estás en una sala.');
    const code = String(msg.code || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    const room = rooms.get(code);
    const name = cleanName(msg.name), token = cleanToken(msg.token);
    if (!room) return send(ws, { t: 'error', msg: 'No existe una sala con ese código.', fatal: 'join' });
    if (!name) return err('Escribe tu nombre.');
    if (!token) return err('Identificador inválido.');
    let member = room.members.find((m) => m.token === token && !m.left);
    if (!member && room.game) {
      // recuperar el asiento de un jugador desconectado con el mismo nombre
      member = room.members.find((m) => !m.ws && !m.left && m.name.toLowerCase() === name.toLowerCase());
      if (!member) return send(ws, { t: 'error', msg: 'La partida ya empezó.', fatal: 'join' });
      if (room.hostToken === member.token) room.hostToken = token;
      member.token = token;
    }
    if (!member) {
      if (room.members.length >= MAX_PLAYERS) return err('La sala está llena (máximo 6 jugadores).');
      if (room.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) return err('Ese nombre ya está en uso en la sala.');
      member = { token, name, ws: null, discAt: null, left: false };
      room.members.push(member);
    }
    attach(ws, room, member);
    return broadcast(room);
  }

  if (!ctx) return;
  const { room, member } = ctx;
  const idx = room.members.indexOf(member);

  switch (msg.t) {
    case 'start': {
      if (room.game) return;
      if (room.hostToken !== member.token) return err('Solo el anfitrión puede empezar.');
      if (room.members.length < 2) return err('Hacen falta al menos 2 jugadores.');
      room.game = new Game(room.members.map((m) => m.name));
      return broadcast(room);
    }
    case 'act': {
      if (!room.game) return;
      const e = room.game.act(idx, String(msg.a), msg.d);
      if (e) return err(e);
      return broadcast(room);
    }
    case 'drop': { // expulsar a un jugador que lleva un rato desconectado
      if (!room.game || room.game.phase === 'over') return;
      const target = room.members[msg.target];
      if (!target || target === member || target.left || target.ws) return err('Ese jugador está conectado.');
      if (Date.now() - target.discAt < DROP_AFTER_MS) return err('Espera unos segundos más antes de expulsarlo.');
      room.game.eliminate(msg.target, null);
      target.left = true;
      target.token = '';
      return broadcast(room);
    }
    case 'chat': {
      const text = String(msg.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);
      if (!text) return;
      room.chat.push({ name: member.name, text, ts: Date.now() });
      if (room.chat.length > 100) room.chat.shift();
      return broadcast(room);
    }
    case 'lobby': { // volver a la sala de espera tras terminar
      if (!room.game || room.game.phase !== 'over') return;
      if (room.hostToken !== member.token) return err('Solo el anfitrión puede hacerlo.');
      room.game = null;
      room.members = room.members.filter((m) => !m.left && m.ws);
      return broadcast(room);
    }
    case 'leave': {
      ws.ctx = null;
      member.ws = null;
      removeMember(room, member);
      send(ws, { t: 'left' });
      if (!room.members.some((m) => !m.left)) rooms.delete(room.code);
      else broadcast(room);
      return;
    }
    default: return;
  }
}

// ---------- Mantenimiento ----------
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 25000);

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.game) { // en la sala de espera, quita a los desconectados
      const before = room.members.length;
      room.members = room.members.filter((m) => m.ws || now - m.discAt < 15000);
      if (room.members.length && !room.members.some((m) => m.token === room.hostToken)) room.hostToken = room.members[0].token;
      if (room.members.length !== before) broadcast(room);
    }
    const anyone = room.members.some((m) => m.ws);
    if (!anyone && now - room.touched > (room.game ? 30 * 60 * 1000 : 60 * 1000)) rooms.delete(code);
  }
}, 5000);

server.listen(PORT, () => console.log(`Magnate escuchando en http://localhost:${PORT}`));
