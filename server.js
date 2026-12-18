'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game, PIECES, cleanSettings } = require('./game');
const { botMove, fallback } = require('./bots');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MAX_PLAYERS = 6;
const DROP_AFTER_MS = 20000; // tiempo de desconexión antes de poder expulsar a un jugador
const BOT_NAMES = ['Lucía', 'Mateo', 'Sofía', 'Diego', 'Valentina', 'Tomás'];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json',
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
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': /\/(vendor|fonts)\//.test(file.replace(/\\/g, '/')) ? 'public, max-age=86400' : 'no-cache',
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
    for (let i = 0; i < 4; i++) c += A[crypto.randomInt(A.length)];
    if (!rooms.has(c)) return c;
  }
}

const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
const cleanToken = (s) => String(s || '').replace(/[^\w-]/g, '').slice(0, 64);

function hostIdx(room) { return room.members.findIndex((m) => m.token === room.hostToken); }
function freePiece(room) {
  for (let i = 0; i < PIECES.length; i++) if (!room.members.some((m) => m.piece === i)) return i;
  return 0;
}
function reassignHost(room) {
  if (room.members.some((m) => m.token === room.hostToken && !m.bot)) return;
  const h = room.members.find((m) => !m.bot && !m.left);
  if (h) room.hostToken = h.token;
}

function roomView(room) {
  return {
    code: room.code,
    host: hostIdx(room),
    started: !!room.game,
    settings: room.settings,
    members: room.members.map((m) => ({ name: m.name, online: !!m.ws || !!m.bot, left: !!m.left, bot: !!m.bot, piece: m.piece })),
    game: room.game ? room.game.pub() : null,
    chat: room.chat.slice(-60),
  };
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function broadcast(room) {
  room.touched = Date.now();
  const tr = room.game && room.game.trade;
  if (tr && tr.id !== room.tradeId) { room.tradeId = tr.id; room.tradeAt = Date.now(); }
  const view = roomView(room);
  room.members.forEach((m, i) => send(m.ws, { t: 'room', you: i, ...view }));
  scheduleBots(room);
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
  }
  reassignHost(room);
}

// ---------- Bots ----------
function botActor(room) {
  const g = room.game;
  if (!g || g.phase === 'over') return -1;
  const isBot = (i) => i >= 0 && room.members[i] && room.members[i].bot && !g.players[i].bankrupt;
  if (g.trade && isBot(g.trade.to)) return g.trade.to;
  if (g.phase === 'auction') { const a = g.auction.order[g.auction.cur]; return isBot(a) ? a : -1; }
  return isBot(g.turn) ? g.turn : -1;
}

function scheduleBots(room) {
  if (room.botTimer || !room.game || room.game.phase === 'over') return;
  if (!room.members.some((m) => m.ws)) return; // sin humanos conectados, los bots esperan
  if (botActor(room) < 0) return;
  const delay = room.lastBotRoll ? 3000 : 900 + crypto.randomInt(600); // tras tirar, deja ver la animación
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    if (!rooms.has(room.code) || !room.game) return;
    const g = room.game, who = botActor(room);
    if (who < 0) return;
    let mv = botMove(g, who, room.botMemo);
    let err = mv ? g.act(who, mv.a, mv.d) : 'sin acción';
    if (err) {
      mv = fallback(g, who);
      err = mv ? g.act(who, mv.a, mv.d) : 'sin acción';
      if (err) { console.error('Bot atascado:', err); return; }
    }
    room.lastBotRoll = mv.a === 'roll';
    broadcast(room);
  }, delay);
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

function startGame(room) {
  room.lastBotRoll = false;
  room.botMemo = {};
  room.game = new Game(room.members.map((m) => ({ name: m.name, piece: m.piece })), room.settings);
}

function newBot(room) {
  const used = new Set(room.members.map((m) => m.name.toLowerCase()));
  const base = BOT_NAMES.find((n) => !used.has(('🤖 ' + n).toLowerCase())) || 'Bot';
  return { token: 'bot-' + crypto.randomBytes(6).toString('hex'), name: '🤖 ' + base, ws: null, discAt: null, left: false, bot: true, piece: freePiece(room) };
}

function handle(ws, msg) {
  const ctx = ws.ctx;
  const err = (m) => send(ws, { t: 'error', msg: m });

  if (msg.t === 'create' || msg.t === 'quick') {
    if (ctx) return err('Ya estás en una sala.');
    const name = cleanName(msg.name), token = cleanToken(msg.token);
    if (!name) return err('Escribe tu nombre.');
    if (!token) return err('Identificador inválido.');
    const room = { code: newCode(), members: [], hostToken: token, game: null, chat: [], touched: Date.now(), settings: cleanSettings({}), botTimer: null };
    const member = { token, name, ws: null, discAt: null, left: false, bot: false, piece: Number.isInteger(msg.piece) && msg.piece >= 0 && msg.piece < PIECES.length ? msg.piece : 0 };
    room.members.push(member);
    rooms.set(room.code, room);
    attach(ws, room, member);
    if (msg.t === 'quick') { // partida inmediata contra la computadora
      const n = Math.min(5, Math.max(1, Number(msg.bots) || 3));
      for (let i = 0; i < n; i++) room.members.push(newBot(room));
      startGame(room);
    }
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
    let member = room.members.find((m) => m.token === token && !m.left && !m.bot);
    if (!member && room.game) {
      // recuperar el asiento de un jugador desconectado con el mismo nombre
      member = room.members.find((m) => !m.ws && !m.left && !m.bot && m.name.toLowerCase() === name.toLowerCase());
      if (!member) return send(ws, { t: 'error', msg: 'La partida ya empezó.', fatal: 'join' });
      if (room.hostToken === member.token) room.hostToken = token;
      member.token = token;
    }
    if (!member) {
      if (room.members.length >= MAX_PLAYERS) return err('La sala está llena (máximo 6 jugadores).');
      if (room.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) return err('Ese nombre ya está en uso en la sala.');
      member = { token, name, ws: null, discAt: null, left: false, bot: false, piece: freePiece(room) };
      room.members.push(member);
    }
    attach(ws, room, member);
    reassignHost(room);
    return broadcast(room);
  }

  if (!ctx) return;
  const { room, member } = ctx;
  const idx = room.members.indexOf(member);
  const isHost = room.hostToken === member.token;

  switch (msg.t) {
    case 'settings': {
      if (room.game) return;
      if (!isHost) return err('Solo el anfitrión puede cambiar los ajustes.');
      room.settings = cleanSettings({ ...room.settings, ...(msg.s || {}) });
      return broadcast(room);
    }
    case 'piece': {
      if (room.game) return;
      const p = msg.piece;
      if (!Number.isInteger(p) || p < 0 || p >= PIECES.length) return;
      if (room.members.some((m) => m !== member && m.piece === p)) return err('Esa ficha ya la tiene otro jugador.');
      member.piece = p;
      return broadcast(room);
    }
    case 'addbot': {
      if (room.game) return;
      if (!isHost) return err('Solo el anfitrión puede añadir bots.');
      if (room.members.length >= MAX_PLAYERS) return err('La sala está llena.');
      room.members.push(newBot(room));
      return broadcast(room);
    }
    case 'removebot': {
      if (room.game) return;
      if (!isHost) return err('Solo el anfitrión puede quitar bots.');
      const m = room.members[msg.idx];
      if (!m || !m.bot) return;
      room.members.splice(msg.idx, 1);
      return broadcast(room);
    }
    case 'start': {
      if (room.game) return;
      if (!isHost) return err('Solo el anfitrión puede empezar.');
      if (room.members.length < 2) return err('Hacen falta al menos 2 jugadores (puedes añadir bots).');
      startGame(room);
      return broadcast(room);
    }
    case 'act': {
      if (!room.game) return;
      const e = room.game.act(idx, String(msg.a), msg.d);
      if (e) return err(e);
      room.lastBotRoll = false;
      return broadcast(room);
    }
    case 'drop': { // expulsar a un jugador que lleva un rato desconectado
      if (!room.game || room.game.phase === 'over') return;
      const target = room.members[msg.target];
      if (!target || target === member || target.left || target.ws || target.bot) return err('Ese jugador está conectado.');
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
      if (!isHost) return err('Solo el anfitrión puede hacerlo.');
      clearTimeout(room.botTimer); room.botTimer = null;
      room.game = null;
      room.members = room.members.filter((m) => !m.left && (m.ws || m.bot));
      reassignHost(room);
      return broadcast(room);
    }
    case 'leave': {
      ws.ctx = null;
      member.ws = null;
      removeMember(room, member);
      send(ws, { t: 'left' });
      if (!room.members.some((m) => !m.left && !m.bot)) { clearTimeout(room.botTimer); rooms.delete(room.code); }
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
    if (!room.game) { // en la sala de espera, quita a los desconectados (los bots se quedan)
      const before = room.members.length;
      room.members = room.members.filter((m) => m.bot || m.ws || now - m.discAt < 15000);
      if (!room.members.some((m) => !m.bot)) room.members = [];
      reassignHost(room);
      if (room.members.length && room.members.length !== before) broadcast(room);
    }
    // un bot retira su propuesta si nadie la contesta en 30 segundos
    const tr = room.game && room.game.trade;
    if (tr && room.members[tr.from] && room.members[tr.from].bot && tr.id === room.tradeId && now - room.tradeAt > 30000) {
      if (!room.game.act(tr.from, 'tradecancel')) broadcast(room);
    }
    const anyone = room.members.some((m) => m.ws);
    if (!room.members.length || (!anyone && now - room.touched > (room.game ? 30 * 60 * 1000 : 60 * 1000))) {
      clearTimeout(room.botTimer);
      rooms.delete(code);
    }
  }
}, 5000);

server.listen(PORT, () => console.log(`Magnate escuchando en http://localhost:${PORT}`));
