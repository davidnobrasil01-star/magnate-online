// Cliente de Magnate: conexión, pantallas, HUD de la partida y puente con la escena 3D.
import { Board3D, webglAvailable } from './scene3d.js';
import * as Sound from './sound.js';

const { BOARD, GROUPS, GROUP_COLOR } = window.MAG;
const PIECES = ['🚗', '🎩', '🚢', '👢', '🚀', '♟️'];
const PIECE_NAMES = ['Coche', 'Sombrero', 'Barco', 'Bota', 'Cohete', 'Peón'];
const PCOLORS = ['#e74c3c', '#3498db', '#27ae60', '#f1c40f', '#9b59b6', '#e67e22'];
const GROUP_ORDER = ['brown', 'lightblue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkblue'];
const LIGHT_GROUPS = new Set(['lightblue', 'yellow']);

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '$' + Number(n).toLocaleString('es-ES');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- estado local ----------
const token = sessionStorage.getItem('mg_token') || (() => {
  const t = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem('mg_token', t);
  return t;
})();
let myName = localStorage.getItem('mg_name') || '';
let myPiece = Math.min(5, Math.max(0, Number(localStorage.getItem('mg_piece')) || 0));
let botN = 3;
let roomCode = sessionStorage.getItem('mg_room') || null;
let ws = null, retry = 0, noReconnect = false;
const outbox = [];
let room = null, you = -1;
let G = null;                // estado de partida mostrado
let lastLog = 0, lastCardN = null, lastTradeSeen = null;
const pending = [];
let busy = false;
let modalKind = null;
let pieceSyncedFor = null;
let screen = null;

// ---------- escena 3D ----------
let board = null;
if (webglAvailable()) {
  try { board = new Board3D($('#stage'), { onCellClick: (i) => openDeed(i) }); }
  catch (e) { console.error(e); board = null; }
}
if (!board) $('#stage').innerHTML = '<div style="height:100%;background:radial-gradient(circle at 60% 40%,#14532d,#0b1220 70%)"></div>';

// ---------- conexión ----------
function connect() {
  const url = window.MAGNATE_WS || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
  const sock = new WebSocket(url);
  ws = sock;
  const slow = setTimeout(() => showConn('Conectando con el servidor… si estaba dormido puede tardar hasta un minuto.'), 3000);
  sock.onopen = () => {
    clearTimeout(slow);
    hideConn();
    retry = 0;
    if (roomCode && myName) sock.send(JSON.stringify({ t: 'join', code: roomCode, name: myName, token }));
    while (outbox.length) sock.send(JSON.stringify(outbox.shift()));
  };
  sock.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  sock.onclose = () => {
    clearTimeout(slow);
    if (ws !== sock) return;
    ws = null;
    if (noReconnect) return;
    showConn('Se perdió la conexión. Reconectando…');
    setTimeout(connect, Math.min(8000, 800 * 2 ** retry++));
  };
}
function send(obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  else { outbox.push(obj); if (!ws) connect(); }
}
const act = (a, d) => send({ t: 'act', a, d });

function onMsg(m) {
  if (m.t === 'room') {
    room = m;
    you = m.you;
    roomCode = m.code;
    sessionStorage.setItem('mg_room', m.code);
    if (history.replaceState && !location.search.includes(m.code)) history.replaceState(null, '', `?sala=${m.code}`);
    if (!m.game) {
      pending.length = 0;
      if (G) { G = null; closeModal(); }
      showScreen('lobby');
      renderLobby();
    } else {
      renderChat();
      pending.push(m);
      if (!busy) pump();
    }
  } else if (m.t === 'error') {
    if (m.fatal === 'join') { forgetRoom(); showScreen('home'); }
    toast(m.msg, true);
    Sound.play('error');
  } else if (m.t === 'left') {
    forgetRoom();
    G = null;
    closeModal();
    showScreen('home');
  } else if (m.t === 'kicked') {
    noReconnect = true;
    showConn(m.msg + ' Recarga la página para volver aquí.');
  }
}
function forgetRoom() {
  roomCode = null;
  room = null;
  sessionStorage.removeItem('mg_room');
  if (history.replaceState) history.replaceState(null, '', location.pathname);
}

// ---------- pantallas ----------
function showScreen(name) {
  if (screen === name) return;
  screen = name;
  $('#home').classList.toggle('hidden', name !== 'home');
  $('#lobby').classList.toggle('hidden', name !== 'lobby');
  $('#game').classList.toggle('hidden', name !== 'game');
  document.body.classList.toggle('ingame', name === 'game');
  document.body.classList.remove('sideopen');
  if (board) board.setMode(name === 'game' ? 'game' : 'home');
  updateInsets();
  if (name !== 'game') { $('#action').innerHTML = ''; $('#feed').innerHTML = ''; }
  if (name === 'home') renderHome();
}

// Márgenes ocupados por los paneles, para centrar el tablero en el hueco libre.
function updateInsets() {
  if (!board) return;
  if (screen !== 'game') { board.setInsets({ left: 0, right: 0, top: 0, bottom: 0 }); return; }
  const wide = innerWidth > 980;
  board.setInsets(wide ? { left: 250, right: 345, top: 50, bottom: 90 } : { left: 0, right: 0, top: 110, bottom: 120 });
}
addEventListener('resize', updateInsets);

// ---------- portada ----------
const params = new URLSearchParams(location.search);
const invite = (params.get('sala') || location.hash.slice(1) || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

function pieceButtons(el, current, taken, onPick) {
  el.innerHTML = PIECES.map((p, i) => `<button type="button" data-p="${i}" style="--c:${PCOLORS[i]}" class="${i === current ? 'on' : ''} ${taken.has(i) ? 'taken' : ''}" title="${PIECE_NAMES[i]}">${p}</button>`).join('');
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.classList.contains('taken')) return;
    Sound.unlock(); Sound.play('click');
    onPick(Number(b.dataset.p));
  };
}

function renderHome() {
  $('#name').value = myName;
  pieceButtons($('#homePieces'), myPiece, new Set(), (p) => { myPiece = p; localStorage.setItem('mg_piece', p); renderHome(); });
  if (invite && !roomCode) {
    $('#code').value = invite;
    $('#homeHint').textContent = `Te invitaron a la sala ${invite}. Escribe tu nombre y pulsa «Unirse».`;
  }
}

function needName() {
  const n = $('#name').value.trim().slice(0, 16);
  if (!n) { $('#name').focus(); $('#homeHint').textContent = 'Primero escribe tu nombre.'; Sound.play('error'); return null; }
  myName = n;
  localStorage.setItem('mg_name', n);
  return n;
}

$('#botCount').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  botN = Number(b.dataset.n);
  $('#botCount').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  Sound.play('click');
};
$('#btnSolo').onclick = () => {
  Sound.unlock();
  if (!$('#name').value.trim()) $('#name').value = myName || 'Jugador';
  const n = needName(); if (!n) return;
  Sound.play('click');
  send({ t: 'quick', name: n, token, piece: myPiece, bots: botN });
};
$('#btnCreate').onclick = () => {
  Sound.unlock();
  const n = needName(); if (!n) return;
  Sound.play('click');
  send({ t: 'create', name: n, token, piece: myPiece });
};
$('#btnJoin').onclick = () => {
  Sound.unlock();
  const n = needName(); if (!n) return;
  const code = $('#code').value.toUpperCase().replace(/[^A-Z]/g, '');
  if (code.length !== 4) { $('#code').focus(); $('#homeHint').textContent = 'El código tiene 4 letras.'; return; }
  Sound.play('click');
  roomCode = code;
  send({ t: 'join', code, name: n, token });
};
$('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btnJoin').click(); });
$('#name').addEventListener('keydown', (e) => { if (e.key === 'Enter') ($('#code').value.length === 4 ? $('#btnJoin') : $('#btnSolo')).click(); });

// ---------- sala de espera ----------
const SETTINGS = [
  { k: 'parkingPot', t: 'Bote en el Parking', d: 'Impuestos y multas van a un bote que se lleva quien cae en Parking Gratis.' },
  { k: 'doubleGo', t: 'Salida doble', d: 'Caer justo en la Salida paga $400 en vez de $200.' },
  { k: 'auctions', t: 'Subastas', d: 'Si nadie compra una propiedad, se subasta entre todos.' },
  { k: 'jailRent', t: 'Cobrar desde la cárcel', d: 'Los dueños cobran alquiler aunque estén en la cárcel.' },
];

function renderLobby() {
  if (!room) return;
  const isHost = room.host === you;
  $('#lobbyCode').textContent = room.code;
  const link = `${location.origin}${location.pathname}?sala=${room.code}`;
  $('#btnWa').href = 'https://wa.me/?text=' + encodeURIComponent(`🎩 ¡Juega conmigo a Magnate, el juego de comprar propiedades online! Entra a la sala ${room.code}: ${link}`);
  $('#lobbyCount').textContent = `(${room.members.length}/6)`;
  $('#members').innerHTML = room.members.map((m, i) => `
    <li style="--c:${PCOLORS[m.piece]}" class="${m.online ? '' : 'off'}">
      <span class="em">${PIECES[m.piece]}</span>
      <span class="nm">${esc(m.name)}${i === you ? ' <span class="muted">(tú)</span>' : ''}</span>
      ${i === room.host ? '<span class="tag host">Anfitrión</span>' : ''}
      ${m.bot ? '<span class="tag">Bot</span>' : ''}
      ${!m.online ? '<span class="tag">Desconectado</span>' : ''}
      ${isHost && m.bot ? `<button data-rm="${i}" title="Quitar bot">✕</button>` : ''}
    </li>`).join('');
  $('#members').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) send({ t: 'removebot', idx: Number(b.dataset.rm) }); };
  $('#btnAddBot').classList.toggle('hidden', !isHost || room.members.length >= 6);
  const me = room.members[you];
  const taken = new Set(room.members.filter((_, i) => i !== you).map((m) => m.piece));
  if (me && pieceSyncedFor !== room.code) {
    pieceSyncedFor = room.code;
    if (me.piece !== myPiece && !taken.has(myPiece)) send({ t: 'piece', piece: myPiece });
  }
  pieceButtons($('#lobbyPieces'), me ? me.piece : -1, taken, (p) => { myPiece = p; localStorage.setItem('mg_piece', p); send({ t: 'piece', piece: p }); });
  const s = room.settings;
  $('#settingsWho').textContent = isHost ? '' : '(las elige el anfitrión)';
  $('#settings').innerHTML = `
    <div class="set"><div><div class="t">Dinero inicial</div><div class="d">Con cuánto empieza cada jugador.</div></div>
      <select id="setMoney" ${isHost ? '' : 'disabled'}>${[1000, 1500, 2000, 2500, 3000].map((v) => `<option value="${v}" ${v === s.startMoney ? 'selected' : ''}>${money(v)}</option>`).join('')}</select></div>
    ${SETTINGS.map((o) => `<div class="set"><div><div class="t">${o.t}</div><div class="d">${o.d}</div></div>
      <label class="sw"><input type="checkbox" data-k="${o.k}" ${s[o.k] ? 'checked' : ''} ${isHost ? '' : 'disabled'}><span></span></label></div>`).join('')}`;
  $('#settings').onchange = (e) => {
    if (e.target.id === 'setMoney') send({ t: 'settings', s: { startMoney: Number(e.target.value) } });
    else if (e.target.dataset.k) send({ t: 'settings', s: { [e.target.dataset.k]: e.target.checked } });
    Sound.play('click');
  };
  $('#btnStart').classList.toggle('hidden', !isHost);
  $('#btnStart').disabled = room.members.length < 2;
  $('#lobbyHint').textContent = isHost
    ? (room.members.length < 2 ? 'Comparte el código con tus amigos o añade bots para empezar.' : '¡Todo listo! Pulsa «Empezar partida» cuando estén todos.')
    : 'Esperando a que el anfitrión empiece la partida…';
}
$('#btnAddBot').onclick = () => { Sound.play('click'); send({ t: 'addbot' }); };
$('#btnStart').onclick = () => { Sound.unlock(); Sound.play('click'); send({ t: 'start' }); };
$('#btnLeaveLobby').onclick = () => send({ t: 'leave' });
$('#btnCopy').onclick = async () => {
  const link = `${location.origin}${location.pathname}?sala=${room.code}`;
  try { await navigator.clipboard.writeText(link); toast('¡Enlace copiado! Pégalo a tus amigos.'); }
  catch { prompt('Copia este enlace:', link); }
};

// ---------- cola de estados de partida ----------
async function pump() {
  busy = true;
  while (pending.length) {
    let m = pending.shift();
    const instant = document.hidden || pending.length > 4;
    if (instant && pending.length) { m = pending[pending.length - 1]; pending.length = 0; }
    try { await applyGame(m, instant); } catch (e) { console.error(e); }
  }
  busy = false;
}

async function applyGame(m, instant) {
  const g = m.game;
  const prev = G && G.id === g.id ? G : null;
  if (!prev) {
    instant = true;
    lastLog = g.log.length ? g.log[g.log.length - 1].id : 0;
    lastCardN = g.lastCard ? g.lastCard.n : null;
    lastTradeSeen = null;
    closeModal();
  }
  showScreen('game');
  if (board) await board.update(g, you, { instant });
  G = g;
  const fresh = g.log.filter((e) => e.id > lastLog);
  if (fresh.length) lastLog = fresh[fresh.length - 1].id;
  if (!instant) {
    events(fresh);
    if (prev) moneyFloats(prev, g);
    if (g.lastCard && g.lastCard.n !== lastCardN) showCard(g.lastCard, g);
  }
  if (g.lastCard) lastCardN = g.lastCard.n;
  renderGame();
  if (g.phase === 'over' && (!prev || prev.phase !== 'over')) gameOver(g, instant);
}

// ---------- eventos: sonidos, avisos, efectos ----------
const SOUND_OF = { buy: 'buy', pay: 'pay', gain: 'cash', go: 'go', jail: 'jail', free: 'free', build: 'build', sell: 'sell', mortgage: 'mortgage', auction: 'auction', bid: 'bid', trade: 'trade', tradeok: 'tradeok', debt: 'debt', bankrupt: 'bankrupt', double: 'double', pot: 'pot' };
function events(list) {
  let t = 0;
  for (const e of list.slice(-6)) {
    let snd = SOUND_OF[e.k];
    if (e.k === 'rent') snd = e.to === you ? 'cash' : 'pay';
    if ((e.k === 'turn' || e.k === 'start') && e.p === you) { snd = 'turn'; banner('¡Tu turno!', G.players[you].color); }
    if (e.k === 'double' && e.p === you) banner('¡Dobles! Tira otra vez', G.players[you].color);
    if (e.k === 'win') snd = null;
    if (snd) { Sound.play(snd, t); t += 0.22; }
    if (board && ['gain', 'go', 'pot'].includes(e.k) && e.p !== null && G.players[e.p]) board.coins(G.players[e.p].pos, e.k === 'pot' ? 30 : 12);
    if (board && e.k === 'rent' && e.to !== null && G.players[e.p]) board.coins(G.players[e.p].pos, 8);
    if (e.k !== 'roll' && e.k !== 'card') feed(e);
  }
}

function feed(e) {
  const el = document.createElement('div');
  el.className = 'ev k-' + e.k;
  const pl = e.p !== null && G && G.players[e.p];
  if (pl) el.style.setProperty('--c', pl.color);
  el.textContent = e.text;
  const f = $('#feed');
  f.appendChild(el);
  while (f.children.length > 3) f.firstChild.remove();
  setTimeout(() => el.remove(), 4800);
}

function moneyFloats(prev, g) {
  g.players.forEach((p, i) => {
    const d = p.money - prev.players[i].money;
    if (!d) return;
    let pos = board && board.tokenScreenPos(i);
    if (!pos || p.bankrupt) {
      const card = document.querySelector(`.pl[data-i="${i}"]`);
      if (!card) return;
      const r = card.getBoundingClientRect();
      pos = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    const el = document.createElement('div');
    el.className = 'float ' + (d > 0 ? 'plus' : 'minus');
    el.textContent = (d > 0 ? '+' : '−') + money(Math.abs(d));
    el.style.left = pos.x + 'px';
    el.style.top = pos.y + 'px';
    $('#floats').appendChild(el);
    setTimeout(() => el.remove(), 1900);
  });
}

function banner(text, color) {
  const b = $('#banner');
  b.textContent = text;
  b.style.setProperty('--c', color || '#e0a91b');
  b.classList.remove('hidden');
  b.style.animation = 'none';
  void b.offsetWidth;
  b.style.animation = '';
  clearTimeout(banner.t);
  banner.t = setTimeout(() => b.classList.add('hidden'), 1900);
}

function showCard(c, g) {
  const el = $('#cardPop');
  const chance = c.deck === 'chance';
  const color = chance ? '#f08a24' : '#2f8fd8';
  const who = g.players[c.player];
  el.style.setProperty('--c', color);
  el.innerHTML = `<div class="in"><div class="face back">${chance ? '?' : '💰'}</div>
    <div class="face front"><h3>${chance ? 'SUERTE' : 'FONDO COMÚN'}</h3><p>${esc(c.text)}</p><small>${who ? esc(who.name) : ''}</small></div></div>`;
  el.classList.remove('hidden', 'out');
  clearTimeout(showCard.t);
  const hide = () => { el.classList.add('out'); setTimeout(() => el.classList.add('hidden'), 340); };
  el.onclick = hide;
  showCard.t = setTimeout(hide, 4200);
}

// ---------- render de la partida ----------
function renderGame() {
  const g = G;
  if (!g) return;
  $('#roomChip').textContent = `Sala ${room.code}`;
  const pot = $('#potChip');
  pot.classList.toggle('hidden', !g.settings.parkingPot);
  pot.textContent = `🅿️ Bote ${money(g.pot)}`;
  renderPlayers();
  renderAction();
  renderMine();
  renderLog();
  renderTradeBox();
  // modales que dependen del estado
  if (g.trade && g.trade.to === you && lastTradeSeen !== g.trade.id) {
    lastTradeSeen = g.trade.id;
    openIncoming();
  }
  if (modalKind === 'incoming' && (!g.trade || g.trade.to !== you)) closeModal();
  if (modalKind === 'deed' && openDeed.idx !== undefined) openDeed(openDeed.idx, true);
}

function renderPlayers() {
  const g = G;
  $('#players').innerHTML = g.players.map((p, i) => {
    const m = room.members[i] || {};
    const props = g.props.filter((st) => st && st.owner === i).length;
    const tags = [];
    if (p.inJail) tags.push('🔒 Cárcel');
    if (p.jailCards) tags.push(`🃏×${p.jailCards}`);
    if (!p.bankrupt) tags.push(`🏠 ${props}`, `💎 ${money(p.worth)}`);
    const offline = !m.online && !m.bot && !p.bankrupt;
    return `<div class="pl ${i === g.turn && g.phase !== 'over' ? 'turn' : ''} ${p.bankrupt ? 'out' : ''} ${offline ? 'offline' : ''} ${i === you ? 'me' : ''}" data-i="${i}" style="--c:${p.color}">
      <div class="av">${p.emoji}</div>
      <div class="nm">${esc(p.name)}</div>
      <div class="mo">${p.bankrupt ? '💥' : money(p.money)}</div>
      <div class="sub">${tags.join(' · ')}${offline && i !== you ? ` <button class="kick" data-kick="${i}">Expulsar</button>` : ''}</div>
    </div>`;
  }).join('');
}
$('#players').onclick = (e) => {
  const k = e.target.closest('[data-kick]');
  if (k) { send({ t: 'drop', target: Number(k.dataset.kick) }); return; }
  const c = e.target.closest('.pl');
  if (!c || !G || G.phase === 'over') return;
  const i = Number(c.dataset.i);
  if (i !== you && !G.players[i].bankrupt && !G.players[you].bankrupt) openTrade(i);
};

function who(i) {
  const p = G.players[i];
  return p ? `<span class="who" style="--c:${p.color}">${p.emoji} ${esc(p.name)}</span>` : '';
}

function renderAction() {
  const g = G, me = g.players[you], el = $('#action');
  let html = '';
  const myTurn = g.turn === you && me && !me.bankrupt;
  if (g.phase === 'over') html = '';
  else if (g.phase === 'auction') html = auctionHTML();
  else if (!myTurn) {
    const cur = g.players[g.turn];
    const doing = { roll: cur.inJail ? 'está en la cárcel' : 'va a tirar los dados', buy: `piensa si compra ${esc(BOARD[g.buy] ? BOARD[g.buy].name : '')}`, debt: `tiene que pagar una deuda de ${money(g.debt ? g.debt.amount : 0)}`, end: 'está terminando su turno', moving: 'se está moviendo' }[g.phase] || '';
    html = `<div class="act wait"><div class="msg">${who(g.turn)} ${doing}…</div></div>`;
    if (me && me.bankrupt) html = `<div class="act wait"><div class="msg">Estás en bancarrota 💥 Puedes seguir mirando la partida.</div></div>`;
  } else if (g.phase === 'roll') {
    if (me.inJail) {
      html = `<div class="act"><div class="msg">🔒 Estás en la cárcel <small>Intento ${me.jailTurns + 1} de 3: saca dobles para salir gratis.</small></div><div class="btns">
        <button class="btn gold" data-a="roll">🎲 Tirar dobles</button>
        <button class="btn" data-a="payjail" ${me.money < 50 ? 'disabled' : ''}>Pagar $50</button>
        ${me.jailCards ? '<button class="btn blue" data-a="usecard">🃏 Usar carta</button>' : ''}</div></div>`;
    } else {
      html = `<div class="act"><div class="btns"><button class="btn gold big rollbtn" data-a="roll">🎲 Tirar dados</button></div></div>`;
    }
  } else if (g.phase === 'buy') {
    const sq = BOARD[g.buy];
    const can = me.money >= sq.price;
    html = `<div class="act"><div class="buyprev">${deedHTML(g.buy)}<div class="info">
      <div style="font-size:1.1rem"><b>${esc(sq.name)}</b> está libre.</div>
      <div class="muted">Precio ${money(sq.price)} · Tienes ${money(me.money)}</div>
      ${can ? '' : '<div style="color:#fca5a5">No te alcanza el dinero.</div>'}</div></div>
      <div class="btns"><button class="btn green" data-a="buy" ${can ? '' : 'disabled'}>🏷️ Comprar por ${money(sq.price)}</button>
      <button class="btn" data-a="decline">${g.settings.auctions ? '🔨 Subastar' : 'No comprar'}</button></div></div>`;
  } else if (g.phase === 'debt') {
    const d = g.debt;
    const to = d.each ? 'a cada jugador' : d.to !== null ? `a ${esc(g.players[d.to].name)}` : 'al banco';
    html = `<div class="act"><div class="msg">⚠️ Debes <b>${money(d.amount)}</b> ${to} <small>(${esc(d.reason)}). Tienes ${money(me.money)}: vende casas, hipoteca o negocia para pagar. Se paga solo al juntar el dinero.</small></div>
      <div class="btns"><button class="btn blue" data-x="myprops">🏠 Mis propiedades</button><button class="btn red" data-x="bankrupt">💥 Bancarrota</button></div></div>`;
  } else if (g.phase === 'end') {
    html = `<div class="act"><div class="msg"><small>Antes de terminar puedes construir, hipotecar o proponer tratos.</small></div>
      <div class="btns"><button class="btn blue" data-x="myprops">🏠 Gestionar</button><button class="btn gold" data-a="end">Terminar turno ➜</button></div></div>`;
  }
  const key = html + '|' + g.rollSeq + '|' + g.phase + '|' + g.turn;
  if (el.dataset.key !== key) { el.innerHTML = html; el.dataset.key = key; }
}

function auctionHTML() {
  const g = G, a = g.auction, sq = BOARD[a.square], me = g.players[you];
  const cur = a.order[a.cur];
  const mine = cur === you;
  const inIt = a.order.includes(you);
  const bidTxt = a.bidder !== null ? `de ${who(a.bidder)}` : '<span class="muted">sin pujas todavía</span>';
  let ctr = '';
  if (mine) {
    const opts = [10, 50, 100].map((s) => a.bid + s);
    ctr = `<div class="bidrow">${opts.map((v) => `<button class="btn green" data-bid="${v}" ${v > me.money ? 'disabled' : ''}>${money(v)}</button>`).join('')}
      <input id="bidIn" type="number" min="${a.bid + 1}" max="${me.money}" placeholder="Otra">
      <button class="btn gold" data-x="bidcustom">Pujar</button>
      <button class="btn red" data-a="pass">Retirarme</button></div>`;
  } else ctr = `<div class="muted">${inIt ? `Esperando a ${who(cur)}…` : 'Te retiraste de esta subasta.'}</div>`;
  return `<div class="act auction"><div class="msg">🔨 Subasta de <a href="#" data-deed="${a.square}" style="color:inherit"><b>${esc(sq.name)}</b></a> <small>Precio de lista ${money(sq.price)}</small></div>
    <div class="bidnow"><div class="amt">${money(a.bid)}</div><div>${bidTxt}</div></div>
    <div class="order">${a.order.map((i) => `<span class="${i === cur ? 'cur' : ''}" style="--c:${g.players[i].color}">${g.players[i].emoji} ${esc(g.players[i].name)}</span>`).join('')}</div>
    ${ctr}</div>`;
}

$('#action').onclick = (e) => {
  const t = e.target.closest('[data-a],[data-x],[data-bid],[data-deed]');
  if (!t || !G) return;
  Sound.unlock();
  if (t.dataset.deed) { e.preventDefault(); openDeed(Number(t.dataset.deed)); return; }
  if (t.dataset.bid) { act('bid', { amount: Number(t.dataset.bid) }); Sound.play('click'); return; }
  if (t.dataset.a) {
    if (t.dataset.a === 'roll') t.disabled = true;
    act(t.dataset.a);
    Sound.play('click');
    return;
  }
  const x = t.dataset.x;
  if (x === 'myprops') { setTab('props'); document.body.classList.add('sideopen'); }
  if (x === 'bankrupt') confirmBox('¿Declararte en bancarrota?', 'Perderás la partida y tus propiedades pasarán a tu acreedor (o al banco).', 'Sí, me rindo', () => act('bankrupt'));
  if (x === 'bidcustom') {
    const v = Number($('#bidIn').value);
    if (v) act('bid', { amount: Math.floor(v) });
  }
};
$('#action').addEventListener('keydown', (e) => { if (e.target.id === 'bidIn' && e.key === 'Enter') $('[data-x="bidcustom"]').click(); });

// teclado: espacio para tirar, E para terminar
document.addEventListener('keydown', (e) => {
  if (!G || screen !== 'game' || modalKind || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if (e.code === 'Space' || e.key === 'Enter') { const b = $('#action [data-a="roll"]') || $('#action [data-a="end"]'); if (b && !b.disabled) { e.preventDefault(); b.click(); } }
  if (e.key === 'e' || e.key === 'E') { const b = $('#action [data-a="end"]'); if (b) b.click(); }
});

// ---------- propiedades ----------
function ownedGroups(pi) {
  const out = [];
  for (const gname of GROUP_ORDER) {
    const list = GROUPS[gname].filter((i) => G.props[i].owner === pi);
    if (list.length) out.push({ color: GROUP_COLOR[gname], list, full: list.length === GROUPS[gname].length });
  }
  const rails = BOARD.map((sq, i) => (sq.t === 'rail' && G.props[i].owner === pi ? i : -1)).filter((i) => i >= 0);
  if (rails.length) out.push({ color: '#475569', list: rails });
  const utils = BOARD.map((sq, i) => (sq.t === 'util' && G.props[i].owner === pi ? i : -1)).filter((i) => i >= 0);
  if (utils.length) out.push({ color: '#64748b', list: utils });
  return out;
}

// Reglas de construcción (las mismas que valida el servidor).
function can(i, what) {
  const g = G, sq = BOARD[i], st = g.props[i], me = g.players[you];
  if (!st || st.owner !== you || g.turn !== you || !['roll', 'end', 'debt', 'buy'].includes(g.phase)) return false;
  const grp = sq.t === 'prop' ? GROUPS[sq.group] : null;
  if (what === 'build') return g.phase !== 'debt' && !!grp && grp.every((j) => g.props[j].owner === you && !g.props[j].mortgaged) && st.houses < 5 && !grp.some((j) => g.props[j].houses < st.houses) && me.money >= sq.house;
  if (what === 'sellhouse') return !!grp && st.houses > 0 && !grp.some((j) => g.props[j].houses > st.houses);
  if (what === 'mortgage') return !st.mortgaged && !(grp && grp.some((j) => g.props[j].houses > 0));
  if (what === 'unmortgage') return st.mortgaged && me.money >= Math.ceil(sq.mortgage * 1.1);
  return false;
}

const housesTxt = (n) => (n === 5 ? '🏨' : '🏠'.repeat(n));

function renderMine() {
  const g = G;
  const groups = ownedGroups(you);
  if (!groups.length) { $('#mine').innerHTML = '<div class="empty">Todavía no tienes propiedades.<br>¡Compra calles al caer en ellas!</div>'; return; }
  $('#mine').innerHTML = groups.map((gr) => `<div class="grp">${gr.list.map((i) => {
    const sq = BOARD[i], st = g.props[i];
    const status = st.mortgaged ? 'Hipotecada' : sq.t === 'prop' ? (st.houses ? housesTxt(st.houses) : gr.full ? 'Grupo completo ✔' : `Alquiler ${money(sq.rent[0])}`) : '';
    return `<div class="prop ${st.mortgaged ? 'mort' : ''}" data-deed="${i}" style="--c:${gr.color}">
      <span class="bar"></span>
      <div><div class="pn">${esc(sq.name)}</div><div class="ps">${status}</div></div>
      <div class="mini">
        ${sq.t === 'prop' ? `<button data-m="build" data-i="${i}" title="Construir (${money(sq.house)})" ${can(i, 'build') ? '' : 'disabled'}>＋🏠</button>
        <button data-m="sellhouse" data-i="${i}" title="Vender edificio" ${can(i, 'sellhouse') ? '' : 'disabled'}>－🏠</button>` : ''}
        ${st.mortgaged ? `<button data-m="unmortgage" data-i="${i}" title="Deshipotecar (${money(Math.ceil(sq.mortgage * 1.1))})" ${can(i, 'unmortgage') ? '' : 'disabled'}>🔓</button>`
        : `<button data-m="mortgage" data-i="${i}" title="Hipotecar (+${money(sq.mortgage)})" ${can(i, 'mortgage') ? '' : 'disabled'}>🏦</button>`}
      </div></div>`;
  }).join('')}</div>`).join('');
}
$('#mine').onclick = (e) => {
  const b = e.target.closest('[data-m]');
  if (b) { e.stopPropagation(); act(b.dataset.m, { sq: Number(b.dataset.i) }); return; }
  const r = e.target.closest('[data-deed]');
  if (r) openDeed(Number(r.dataset.deed));
};

function renderLog() {
  const g = G;
  $('#log').innerHTML = g.log.slice().reverse().map((e) => {
    const pl = e.p !== null && g.players[e.p];
    return `<div style="${pl ? `--c:${pl.color}` : ''}">${esc(e.text)}</div>`;
  }).join('');
}

let chatSeen = 0;
function renderChat() {
  if (!room) return;
  const players = G ? G.players : [];
  $('#chat').innerHTML = room.chat.map((c) => {
    const p = players.find((x) => x.name === c.name);
    return `<div style="${p ? `--c:${p.color}` : ''}"><b>${esc(c.name)}:</b> ${esc(c.text)}</div>`;
  }).join('') || '<div class="empty">Nadie ha escrito todavía. ¡Saluda! 👋</div>';
  const box = $('#chat');
  box.scrollTop = box.scrollHeight;
  const n = room.chat.length;
  const visible = !$('#tab-chat').classList.contains('hidden');
  if (visible) chatSeen = n;
  else if (n > chatSeen) {
    $('#chatDot').classList.remove('hidden');
    const last = room.chat[n - 1];
    if (last && last.name !== (room.members[you] || {}).name && screen === 'game') { Sound.play('click'); feed({ k: 'chat', p: null, text: `💬 ${last.name}: ${last.text}` }); }
    chatSeen = n;
  }
}
$('#chatForm').onsubmit = (e) => {
  e.preventDefault();
  const v = $('#chatInput').value.trim();
  if (v) send({ t: 'chat', text: v });
  $('#chatInput').value = '';
};

function setTab(name) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  ['props', 'log', 'chat'].forEach((t) => $('#tab-' + t).classList.toggle('hidden', t !== name));
  if (name === 'chat') { $('#chatDot').classList.add('hidden'); chatSeen = room ? room.chat.length : 0; const box = $('#chat'); box.scrollTop = box.scrollHeight; }
}
document.querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { setTab(b.dataset.tab); Sound.play('click'); } };

// ---------- escritura de propiedad ----------
function deedHTML(i) {
  const sq = BOARD[i], st = G ? G.props[i] : null;
  if (!sq.price) return '';
  if (sq.t === 'prop') {
    const lvl = st && st.owner !== null ? (st.houses || (G.props && GROUPS[sq.group].every((j) => G.props[j].owner === st.owner) ? 'm' : 0)) : -1;
    const row = (label, v, on) => `<div class="r ${on ? 'on' : ''}"><span>${label}</span><span>${money(v)}</span></div>`;
    return `<div class="deed"><div class="dh ${LIGHT_GROUPS.has(sq.group) ? 'light' : ''}" style="--c:${GROUP_COLOR[sq.group]}"><small>TÍTULO DE PROPIEDAD</small><b>${esc(sq.name.toUpperCase())}</b></div>
      <div class="db">${row('Alquiler', sq.rent[0], lvl === 0)}${row('Con el grupo completo', sq.rent[0] * 2, lvl === 'm')}
      ${[1, 2, 3, 4].map((h) => row(`Con ${h} casa${h > 1 ? 's' : ''}`, sq.rent[h], lvl === h)).join('')}${row('Con hotel', sq.rent[5], lvl === 5)}
      <hr>${row('Precio', sq.price)}${row('Cada casa / hotel', sq.house)}${row('Hipoteca', sq.mortgage)}</div></div>`;
  }
  const rail = sq.t === 'rail';
  const nOwned = st && st.owner !== null ? BOARD.filter((s, j) => s.t === sq.t && G.props[j].owner === st.owner).length : 0;
  const rows = rail
    ? [1, 2, 3, 4].map((n) => `<div class="r ${n === nOwned ? 'on' : ''}"><span>Con ${n} estación${n > 1 ? 'es' : ''}</span><span>${money(25 * 2 ** (n - 1))}</span></div>`).join('')
    : `<div class="r ${nOwned === 1 ? 'on' : ''}"><span>Con 1 compañía</span><span>4× dados</span></div><div class="r ${nOwned === 2 ? 'on' : ''}"><span>Con las 2</span><span>10× dados</span></div>`;
  return `<div class="deed"><div class="dh" style="--c:${rail ? '#1f2937' : '#475569'}"><small>${rail ? 'ESTACIÓN' : 'COMPAÑÍA'}</small><b>${esc(sq.name.toUpperCase())}</b></div>
    <div class="db"><div class="ic">${rail ? '🚂' : i === 12 ? '💡' : '🚰'}</div>${rows}<hr>
    <div class="r"><span>Precio</span><span>${money(sq.price)}</span></div><div class="r"><span>Hipoteca</span><span>${money(sq.mortgage)}</span></div></div></div>`;
}

function openDeed(i, refresh) {
  const sq = BOARD[i];
  if (!sq || !G) return;
  if (refresh && modalKind !== 'deed') return;
  openDeed.idx = i;
  if (!sq.price) {
    if (refresh) return;
    const info = { go: 'Cobra $200 cada vez que pases por aquí.', chest: 'Roba una carta de Fondo Común.', chance: 'Roba una carta de Suerte.', tax: `Paga ${money(sq.amount)} al banco.`, jail: 'Si solo estás de visita, no pasa nada.', parking: G.settings.parkingPot ? `Te llevas el bote: ${money(G.pot)}.` : 'Un lugar para descansar.', gotojail: '¡Directo a la cárcel, sin pasar por la Salida!' }[sq.t];
    showModal('info', `<h2>${esc(sq.name)}</h2><p>${info || ''}</p><div class="btns"><button class="btn" data-close>Cerrar</button></div>`);
    return;
  }
  const st = G.props[i];
  const owner = st.owner !== null ? G.players[st.owner] : null;
  const mine = st.owner === you;
  const acts = mine ? `
    ${sq.t === 'prop' ? `<button class="btn green" data-m="build" data-i="${i}" ${can(i, 'build') ? '' : 'disabled'}>＋ ${st.houses === 4 ? 'Hotel' : 'Casa'} (${money(sq.house)})</button>
    <button class="btn" data-m="sellhouse" data-i="${i}" ${can(i, 'sellhouse') ? '' : 'disabled'}>Vender edificio (+${money(sq.house / 2)})</button>` : ''}
    ${st.mortgaged ? `<button class="btn blue" data-m="unmortgage" data-i="${i}" ${can(i, 'unmortgage') ? '' : 'disabled'}>Deshipotecar (${money(Math.ceil(sq.mortgage * 1.1))})</button>`
    : `<button class="btn" data-m="mortgage" data-i="${i}" ${can(i, 'mortgage') ? '' : 'disabled'}>Hipotecar (+${money(sq.mortgage)})</button>`}
    ${G.turn !== you ? '<div class="muted" style="font-size:.85rem">Solo puedes construir o hipotecar en tu turno.</div>' : ''}` : '';
  const status = owner ? `Dueño: <b style="color:${owner.color}">${owner.emoji} ${esc(owner.name)}</b>${st.mortgaged ? ' · <b style="color:#f87171">Hipotecada</b>' : ''}${st.houses ? ' · ' + housesTxt(st.houses) : ''}` : 'Sin dueño: está a la venta.';
  const tradeBtn = owner && !mine && !owner.bankrupt && !G.players[you].bankrupt && G.phase !== 'over' ? `<button class="btn green" data-x="tradewith" data-p="${st.owner}">🤝 Negociar con ${esc(owner.name)}</button>` : '';
  showModal('deed', `<div class="deedwrap">${deedHTML(i)}<div class="acts"><div>${status}</div>${acts}${tradeBtn}<button class="btn ghost" data-close>Cerrar</button></div></div>`);
}

// ---------- tratos ----------
let tb = null; // borrador del trato
function openTrade(to, counter) {
  const others = G.players.map((p, i) => i).filter((i) => i !== you && !G.players[i].bankrupt);
  if (!others.length) return;
  if (G.phase === 'auction') { toast('Espera a que termine la subasta para negociar.'); return; }
  if (G.trade && !counter && (G.trade.from === you || G.trade.to === you)) { toast('Ya tienes un trato pendiente.'); return; }
  if (G.trade && !counter) { toast('Hay otro trato en curso. Espera un momento.'); return; }
  tb = counter || { to: others.includes(to) ? to : others[0], give: { props: new Set(), cash: 0, cards: 0 }, want: { props: new Set(), cash: 0, cards: 0 }, counter: false };
  renderTrade();
}
function renderTrade() {
  const g = G, me = g.players[you], them = g.players[tb.to];
  const others = g.players.map((p, i) => i).filter((i) => i !== you && !g.players[i].bankrupt);
  const houses = (i) => BOARD[i].t === 'prop' && GROUPS[BOARD[i].group].some((j) => g.props[j].houses > 0);
  const list = (pi, side) => {
    const items = ownedGroups(pi).flatMap((gr) => gr.list.map((i) => ({ i, c: gr.color })));
    if (!items.length) return '<div class="empty">Sin propiedades</div>';
    return items.map(({ i, c }) => {
      const dis = houses(i);
      return `<label class="tp ${dis ? 'dis' : ''}" style="--c:${c}" title="${dis ? 'Hay casas en este grupo: véndelas primero' : ''}"><input type="checkbox" data-side="${side}" data-i="${i}" ${tb[side].props.has(i) ? 'checked' : ''} ${dis ? 'disabled' : ''}><i></i><span>${esc(BOARD[i].name)}${g.props[i].mortgaged ? ' <span class="muted">(hip.)</span>' : ''}</span><span class="muted">${money(BOARD[i].price)}</span></label>`;
    }).join('');
  };
  const val = (s) => s.cash + [...s.props].reduce((a, i) => a + (g.props[i].mortgaged ? BOARD[i].mortgage : BOARD[i].price), 0) + s.cards * 50;
  const box = (title, pi, side) => `<div class="sidebox"><h3>${title}</h3><div class="plist">${list(pi, side)}</div>
    <div class="cash">💵 <input type="number" min="0" max="${g.players[pi].money}" step="10" value="${tb[side].cash || ''}" placeholder="Dinero (máx. ${money(g.players[pi].money)})" data-cash="${side}"></div>
    ${g.players[pi].jailCards ? `<div class="cash" style="margin-top:6px">🃏 <input type="number" min="0" max="${g.players[pi].jailCards}" value="${tb[side].cards || ''}" placeholder="Cartas de cárcel (máx. ${g.players[pi].jailCards})" data-cards="${side}"></div>` : ''}</div>`;
  const vg = val(tb.give), vw = val(tb.want);
  showModal('trade', `<div class="trade"><h2>${tb.counter ? '🔁 Contraoferta' : '🤝 Proponer un trato'}</h2>
    ${tb.counter ? '' : `<div class="who">${others.map((i) => `<button style="--c:${g.players[i].color}" class="${i === tb.to ? 'on' : ''}" data-to="${i}">${g.players[i].emoji} ${esc(g.players[i].name)}</button>`).join('')}</div>`}
    <div class="sides">${box(`Tú das <span class="muted">(${money(me.money)})</span>`, you, 'give')}${box(`Pides a ${esc(them.name)} <span class="muted">(${money(them.money)})</span>`, tb.to, 'want')}</div>
    <div class="sum">Valor aproximado: das <b>${money(vg)}</b> · recibes <b>${money(vw)}</b>${them && room.members[tb.to] && room.members[tb.to].bot ? '<br>🤖 Los bots aceptan tratos que les convienen claramente.' : ''}</div>
    <div class="btns"><button class="btn ghost" data-close>Cancelar</button><button class="btn gold" data-x="sendtrade">Enviar propuesta</button></div></div>`, 'wide');
}
function tradeInput(e) {
  if (modalKind !== 'trade' || !tb) return;
  const t = e.target;
  if (t.dataset.side) {
    const s = tb[t.dataset.side].props;
    if (t.checked) s.add(Number(t.dataset.i)); else s.delete(Number(t.dataset.i));
    renderTrade();
  } else if (t.dataset.cash && e.type === 'change') {
    tb[t.dataset.cash].cash = Math.max(0, Math.floor(Number(t.value) || 0));
    renderTrade();
  } else if (t.dataset.cards && e.type === 'change') {
    tb[t.dataset.cards].cards = Math.max(0, Math.floor(Number(t.value) || 0));
    renderTrade();
  }
}
function sendTrade() {
  const pack = (s) => ({ cash: s.cash, props: [...s.props], cards: s.cards });
  const d = { to: tb.to, give: pack(tb.give), want: pack(tb.want) };
  act(tb.counter ? 'tradecounter' : 'tradeoffer', d);
  Sound.play('trade');
  closeModal();
}

function offerHTML(t) {
  const g = G;
  const items = (s) => {
    const li = [];
    if (s.cash) li.push(`<li>💵 ${money(s.cash)}</li>`);
    s.props.forEach((i) => li.push(`<li><i style="--c:${BOARD[i].group ? GROUP_COLOR[BOARD[i].group] : '#64748b'}"></i>${esc(BOARD[i].name)}${g.props[i].mortgaged ? ' <span class="muted">(hipotecada, pagas 10%)</span>' : ''}</li>`));
    if (s.cards) li.push(`<li>🃏 ${s.cards} carta${s.cards > 1 ? 's' : ''} de salir de la cárcel</li>`);
    return li.length ? `<ul>${li.join('')}</ul>` : '<span class="muted">Nada</span>';
  };
  return `<div class="offer"><div class="col"><h4>${who(t.from)} da</h4>${items(t.give)}</div><div class="arrow">⇄</div><div class="col"><h4>${who(t.to)} da</h4>${items(t.want)}</div></div>`;
}

function openIncoming() {
  const t = G.trade;
  Sound.play('trade');
  showModal('incoming', `<h2>${t.counter ? '🔁 Contraoferta' : '🤝 Te proponen un trato'}</h2>${offerHTML(t)}
    <div class="btns"><button class="btn red" data-x="tdecline">Rechazar</button><button class="btn blue" data-x="tcounter">Contraoferta</button><button class="btn green" data-x="taccept">Aceptar</button></div>`);
}

function renderTradeBox() {
  const t = G.trade, el = $('#tradeBox');
  if (!t) { el.innerHTML = ''; return; }
  if (t.from === you) el.innerHTML = `<div class="tradebox">⏳ Esperando la respuesta de ${who(t.to)}…${offerHTML(t)}<button class="btn ghost" data-x="tcancel">Cancelar propuesta</button></div>`;
  else if (t.to === you) el.innerHTML = `<div class="tradebox">📨 ${who(t.from)} te propone un trato.<button class="btn gold" data-x="tview">Ver propuesta</button></div>`;
  else el.innerHTML = `<div class="tradebox">🤝 ${who(t.from)} negocia con ${who(t.to)}.</div>`;
}
$('#tradeBox').onclick = (e) => {
  const b = e.target.closest('[data-x]');
  if (!b) return;
  if (b.dataset.x === 'tcancel') act('tradecancel');
  if (b.dataset.x === 'tview') openIncoming();
};
$('#btnTrade').onclick = () => { if (G && G.phase !== 'over' && !G.players[you].bankrupt) openTrade(); };

// ---------- modales ----------
function showModal(kind, html, cls = '') {
  modalKind = kind;
  const box = $('#modalBox');
  box.className = 'mbox ' + cls + ' ' + kind;
  box.innerHTML = html;
  $('#modal').classList.remove('hidden');
}
function closeModal() {
  modalKind = null;
  openDeed.idx = undefined;
  $('#modal').classList.add('hidden');
  $('#modalBox').innerHTML = '';
}
function confirmBox(title, text, ok, cb) {
  showModal('confirm', `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="btns"><button class="btn ghost" data-close>Cancelar</button><button class="btn red" data-x="ok">${esc(ok)}</button></div>`);
  confirmBox.cb = cb;
}
$('#modal').addEventListener('click', (e) => {
  if (e.target.id === 'modal') { if (modalKind !== 'over') closeModal(); return; }
  const t = e.target.closest('[data-close],[data-x],[data-m],[data-to]');
  if (!t) return;
  Sound.play('click');
  if (t.hasAttribute('data-close')) { closeModal(); return; }
  if (t.dataset.m) { act(t.dataset.m, { sq: Number(t.dataset.i) }); return; }
  if (t.dataset.to) { tb.to = Number(t.dataset.to); tb.want = { props: new Set(), cash: 0, cards: 0 }; renderTrade(); return; }
  switch (t.dataset.x) {
    case 'ok': { const cb = confirmBox.cb; closeModal(); if (cb) cb(); break; }
    case 'tradewith': closeModal(); openTrade(Number(t.dataset.p)); break;
    case 'sendtrade': sendTrade(); break;
    case 'taccept': act('tradeaccept'); closeModal(); break;
    case 'tdecline': act('tradedecline'); closeModal(); break;
    case 'tcounter': {
      const tr = G.trade;
      // la contraoferta parte del trato original visto desde mi lado
      tb = { to: tr.from, counter: true,
        give: { props: new Set(tr.want.props), cash: tr.want.cash, cards: tr.want.cards },
        want: { props: new Set(tr.give.props), cash: tr.give.cash, cards: tr.give.cards } };
      renderTrade();
      break;
    }
    case 'tolobby': send({ t: 'lobby' }); closeModal(); break;
    case 'leave': send({ t: 'leave' }); closeModal(); break;
    case 'stay': closeModal(); break;
    default: break;
  }
});
$('#modal').addEventListener('change', tradeInput);
$('#modal').addEventListener('input', (e) => { if (e.target.type === 'checkbox') tradeInput(e); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalKind && modalKind !== 'over') closeModal(); });

// ---------- fin de partida ----------
function gameOver(g, instant) {
  const alive = g.players.map((p, i) => i).filter((i) => !g.players[i].bankrupt).sort((a, b) => g.players[b].worth - g.players[a].worth);
  const order = [...alive, ...g.outOrder.slice().reverse()];
  const medal = ['🥇', '🥈', '🥉'];
  const iWon = g.winner === you;
  const isHost = room.host === you;
  setTimeout(() => {
    if (!instant) { Sound.play(iWon ? 'win' : 'bankrupt'); confetti(iWon ? 220 : 90); }
    showModal('over', `<h2>${g.winner !== null ? `🏆 ¡${esc(g.players[g.winner].name)} gana!` : 'Fin de la partida'}</h2>
      <p style="text-align:center" class="muted">${iWon ? '¡Eres el gran magnate! 🎩' : 'Buena partida. ¿La revancha?'}</p>
      <ol class="rank">${order.map((i, k) => `<li style="--c:${g.players[i].color}"><span class="pos">${medal[k] || k + 1 + 'º'}</span><span>${g.players[i].emoji}</span><b>${esc(g.players[i].name)}</b><span>${g.players[i].bankrupt ? 'Quiebra' : money(g.players[i].worth)}</span></li>`).join('')}</ol>
      <div class="btns"><button class="btn ghost" data-x="stay">Ver tablero</button><button class="btn" data-x="leave">Salir</button>${isHost ? '<button class="btn gold" data-x="tolobby">🔁 Revancha</button>' : ''}</div>`);
  }, instant ? 0 : 900);
}

function confetti(n) {
  const cv = $('#confetti'), x = cv.getContext('2d');
  cv.width = innerWidth; cv.height = innerHeight;
  const cols = ['#f5c542', '#ef4444', '#22c55e', '#3b82f6', '#a855f7', '#f97316', '#fff'];
  const ps = Array.from({ length: n }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.5, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4, r: Math.random() * 6, s: 5 + Math.random() * 6, c: cols[Math.floor(Math.random() * cols.length)] }));
  const end = performance.now() + 5000;
  const loop = (t) => {
    x.clearRect(0, 0, cv.width, cv.height);
    ps.forEach((p) => {
      p.x += p.vx; p.y += p.vy; p.vy += 0.03; p.r += 0.1;
      x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore();
    });
    if (t < end) requestAnimationFrame(loop); else x.clearRect(0, 0, cv.width, cv.height);
  };
  requestAnimationFrame(loop);
}

// ---------- barra superior ----------
function syncTopButtons() {
  $('#btnMute').textContent = Sound.isMuted() ? '🔇' : '🔊';
  $('#btnCam').classList.toggle('off', !(board && board.autoCam));
}
$('#btnMute').onclick = () => { Sound.unlock(); Sound.setMuted(!Sound.isMuted()); syncTopButtons(); Sound.play('click'); };
$('#btnCam').onclick = () => {
  if (!board) return;
  board.setAutoCam(!board.autoCam);
  toast(board.autoCam ? '🎥 Cámara automática: sigue la acción.' : '🎥 Cámara libre: arrastra para girar, rueda o pellizca para hacer zoom.');
  syncTopButtons();
};
$('#btnRecenter').onclick = () => board && board.resetCamera();
$('#btnFull').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
};
$('#btnSide').onclick = () => document.body.classList.toggle('sideopen');
$('#btnLeaveGame').onclick = () => {
  const over = G && G.phase === 'over';
  confirmBox('¿Salir de la partida?', over ? 'Volverás a la portada.' : 'Si sales ahora te declaras en bancarrota y tus propiedades vuelven al banco.', 'Salir', () => send({ t: 'leave' }));
};
document.addEventListener('pointerdown', (e) => {
  if (document.body.classList.contains('sideopen') && !e.target.closest('#side') && !e.target.closest('#btnSide') && !e.target.closest('#modal') && !e.target.closest('#action')) document.body.classList.remove('sideopen');
}, true);

// ---------- avisos ----------
function toast(msg, err) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('err', !!err);
  t.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), 3500);
}
function showConn(msg) { const c = $('#conn'); c.textContent = msg; c.classList.remove('hidden'); }
function hideConn() { $('#conn').classList.add('hidden'); }

window.addEventListener('pointerdown', () => Sound.unlock(), { once: true });

// ---------- inicio ----------
syncTopButtons();
showScreen('home');
connect(); // conecta ya: así el servidor gratuito se despierta mientras eliges nombre
if (invite && !roomCode) $('#name').focus();
