(() => {
'use strict';
const { BOARD, GROUPS, GROUP_COLOR } = window.MAG;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => '$' + Number(n).toLocaleString('en-US');

// ---------- estado local ----------
let ws = null, noReconnect = false;
let token = sessionStorage.getItem('mg_token');
if (!token) {
  const b = new Uint8Array(16); crypto.getRandomValues(b);
  token = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem('mg_token', token);
}
let myName = localStorage.getItem('mg_name') || '';
let room = null, g = null, me = -1;
let builtFor = null;
const shown = [], anim = [];
let modal = { kind: null, sig: '' };
let builder = null;
let tab = 'log', unread = 0, lastChatLen = 0, lastLogId = 0, lastChatKey = '';
let lastRollSeq = null, diceTimer = null, diceRolling = false;
let wasMyTurn = false;

// ---------- red ----------
function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); else toast('Sin conexión con el servidor…'); }
const act = (a, d) => send({ t: 'act', a, d });

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(window.MAGNATE_WS || `${proto}://${location.host}`);
  // Los servidores gratuitos se duermen: si tarda en conectar, avisamos.
  const slow = setTimeout(() => banner('Conectando con el servidor… si estaba dormido puede tardar hasta un minuto.'), 3000);
  ws.onopen = () => {
    clearTimeout(slow);
    banner('');
    const code = sessionStorage.getItem('mg_code');
    if (code && myName) send({ t: 'join', code, name: myName, token });
  };
  ws.onmessage = (e) => { try { onMsg(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = () => {
    clearTimeout(slow);
    if (noReconnect) return;
    banner('Conexión perdida. Reconectando…');
    setTimeout(connect, 1500);
  };
}

function onMsg(m) {
  switch (m.t) {
    case 'room': onRoom(m); break;
    case 'error':
      toast(m.msg);
      if (m.fatal === 'join') { sessionStorage.removeItem('mg_code'); resetToHome(); }
      break;
    case 'left': sessionStorage.removeItem('mg_code'); resetToHome(); break;
    case 'kicked': noReconnect = true; banner(m.msg + ' Recarga esta página para volver a entrar.'); break;
    default: break;
  }
}

function resetToHome() {
  room = null; g = null; me = -1; builtFor = null; hideModal();
  $$('#board .sq').forEach((el) => el.remove());
  showScreen('home');
}

function onRoom(m) {
  room = m; me = m.you; g = m.game;
  sessionStorage.setItem('mg_code', m.code);
  if (!g) { hideModal(); showScreen('lobby'); renderLobby(); return; }
  showScreen('game');
  if (builtFor !== g.id) buildBoard();
  renderGame();
}

// ---------- utilidades de UI ----------
function showScreen(n) { ['home', 'lobby', 'game'].forEach((s) => $('#' + s).classList.toggle('hidden', s !== n)); }
function banner(t) { const b = $('#banner'); b.textContent = t; b.classList.toggle('hidden', !t); }
function toast(t, ok) {
  const d = document.createElement('div'); d.textContent = t; if (ok) d.className = 'ok';
  $('#toast').appendChild(d); setTimeout(() => d.remove(), 3500);
}
function beep() {
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)();
    const o = c.createOscillator(), gn = c.createGain();
    o.connect(gn); gn.connect(c.destination); o.type = 'sine';
    o.frequency.setValueAtTime(660, c.currentTime); o.frequency.setValueAtTime(880, c.currentTime + .12);
    gn.gain.setValueAtTime(.15, c.currentTime); gn.gain.exponentialRampToValueAtTime(.001, c.currentTime + .4);
    o.start(); o.stop(c.currentTime + .4);
  } catch { /* sin audio */ }
}

// ---------- pantalla de inicio y sala ----------
$('#name').value = myName;
const urlCode = new URLSearchParams(location.search).get('sala');
if (urlCode) $('#code').value = urlCode.toUpperCase().slice(0, 4);
function readName() {
  const n = $('#name').value.trim();
  if (!n) { toast('Escribe tu nombre primero.'); $('#name').focus(); return null; }
  myName = n; localStorage.setItem('mg_name', n); return n;
}
$('#btnCreate').onclick = () => { const n = readName(); if (n) send({ t: 'create', name: n, token }); };
$('#btnJoin').onclick = () => {
  const n = readName(); if (!n) return;
  const code = $('#code').value.trim().toUpperCase();
  if (code.length !== 4) return toast('El código tiene 4 letras.');
  send({ t: 'join', code, name: n, token });
};
$('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btnJoin').click(); });
$('#name').addEventListener('keydown', (e) => { if (e.key === 'Enter') (($('#code').value.trim()) ? $('#btnJoin') : $('#btnCreate')).click(); });
$('#btnStart').onclick = () => send({ t: 'start' });
$('#btnLeaveLobby').onclick = () => send({ t: 'leave' });
$('#btnCopy').onclick = () => {
  const i = $('#shareLink'); i.select();
  (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).then(() => toast('Enlace copiado', true), () => { document.execCommand('copy'); toast('Enlace copiado', true); });
};
$('#btnLeaveGame').onclick = () => { if (confirm('¿Abandonar la partida? Quedarás eliminado y tus propiedades volverán al banco.')) send({ t: 'leave' }); };

function renderLobby() {
  $('#lobbyCode').textContent = room.code;
  $('#shareLink').value = `${location.origin}/?sala=${room.code}`;
  $('#lobbyMembers').innerHTML = room.members.map((m, i) =>
    `<li><span class="dot ${m.online ? 'on' : ''}"></span>${esc(m.name)}${i === me ? ' (tú)' : ''}${i === room.host ? '<span class="tag">ANFITRIÓN</span>' : ''}</li>`).join('');
  const host = room.host === me;
  $('#btnStart').classList.toggle('hidden', !host);
  $('#btnStart').disabled = room.members.length < 2;
  $('#lobbyHint').textContent = host
    ? (room.members.length < 2 ? 'Comparte el código o el enlace. Hacen falta al menos 2 jugadores.' : `Listos ${room.members.length}/6. Cuando quieras, empieza.`)
    : 'Esperando a que el anfitrión empiece la partida…';
}

// ---------- tablero ----------
function cellPos(i) {
  if (i === 0) return [11, 11, 'corner'];
  if (i < 10) return [11, 11 - i, 'bottom'];
  if (i === 10) return [11, 1, 'corner'];
  if (i < 20) return [11 - (i - 10), 1, 'left'];
  if (i === 20) return [1, 1, 'corner'];
  if (i < 30) return [1, 1 + (i - 20), 'top'];
  if (i === 30) return [1, 11, 'corner'];
  return [1 + (i - 30), 11, 'right'];
}

function cellHTML(i) {
  const sq = BOARD[i];
  const [r, c, side] = cellPos(i);
  let inner;
  if (sq.t === 'prop') {
    inner = `<div class="band" style="background:${GROUP_COLOR[sq.group]}"><span class="hs"></span></div>
      <div class="body"><div class="nm">${esc(sq.name)}</div><div class="pr">${fmt(sq.price)}</div></div>`;
  } else if (side === 'corner') {
    const t = {
      go: '<div class="big">SALIDA</div><div class="ic">➜</div><div>Cobra $200</div>',
      jail: '<div class="ic">⛓️</div><div class="big">CÁRCEL</div><div>De visita</div>',
      parking: '<div class="ic">🅿️</div><div class="big">PARKING</div><div>Gratis</div>',
      gotojail: '<div class="ic">👮</div><div class="big">A LA CÁRCEL</div>',
    }[sq.t];
    inner = `<div class="body">${t}</div>`;
  } else {
    const ic = { chance: '❓', chest: '📦', rail: '🚂', util: i === 12 ? '💡' : '🚰', tax: i === 4 ? '💸' : '💎' }[sq.t];
    const price = sq.price ? `<div class="pr">${fmt(sq.price)}</div>` : sq.amount ? `<div class="pr">Paga ${fmt(sq.amount)}</div>` : '';
    inner = `<div class="body"><div class="ic">${ic}</div><div class="nm">${esc(sq.name)}</div>${price}</div>`;
  }
  return `<div class="sq ${side}${side === 'corner' ? ' corner' : ''}" id="sq${i}" data-i="${i}" style="grid-row:${r};grid-column:${c}">${inner}<div class="ownmark"></div><div class="mtag">HIPOTECADA</div><div class="tokens"></div></div>`;
}

function buildBoard() {
  $$('#board .sq').forEach((el) => el.remove());
  $('#board').insertAdjacentHTML('beforeend', BOARD.map((_, i) => cellHTML(i)).join(''));
  builtFor = g.id;
  shown.length = 0; anim.forEach((t) => clearInterval(t)); anim.length = 0;
  lastRollSeq = null; lastLogId = 0; lastChatLen = 0; lastChatKey = ''; unread = 0;
  $('#log').innerHTML = '';
}
$('#board').addEventListener('click', (e) => {
  const el = e.target.closest('.sq'); if (!el) return;
  const i = Number(el.dataset.i);
  if (g && g.props[i]) showDeed(i);
});

function updateBoard() {
  BOARD.forEach((sq, i) => {
    const st = g.props[i]; if (!st) return;
    const el = $('#sq' + i);
    const owned = st.owner !== null;
    el.classList.toggle('owned', owned);
    el.classList.toggle('mort', st.mortgaged);
    if (owned) { el.style.setProperty('--own', g.players[st.owner].color); $('.ownmark', el).textContent = g.players[st.owner].emoji; }
    if (sq.t === 'prop') $('.hs', el).innerHTML = st.houses === 5 ? '<i class="hotel"></i>' : '<i class="h"></i>'.repeat(st.houses);
  });
}

function paintTokens() {
  $$('#board .tokens').forEach((el) => { el.innerHTML = ''; });
  g.players.forEach((p, i) => {
    if (p.bankrupt) return;
    const at = shown[i] ?? p.pos;
    const el = $('#sq' + at + ' .tokens'); if (!el) return;
    const s = document.createElement('span');
    s.className = 'tk' + (g.turn === i ? ' turn' : '') + (p.inJail && at === 10 ? ' jailed' : '');
    s.style.borderColor = p.color; s.title = p.name; s.textContent = p.emoji;
    el.appendChild(s);
  });
}

function animateTokens() {
  g.players.forEach((p, i) => {
    if (shown[i] === undefined) { shown[i] = p.pos; return; }
    if (shown[i] === p.pos) return;
    if (anim[i]) { clearInterval(anim[i]); anim[i] = null; }
    const target = p.pos, dist = (target - shown[i] + 40) % 40;
    if (dist > 0 && dist <= 24 && !(p.inJail && target === 10)) {
      anim[i] = setInterval(() => {
        shown[i] = (shown[i] + 1) % 40; paintTokens();
        if (shown[i] === target) { clearInterval(anim[i]); anim[i] = null; }
      }, dist > 12 ? 55 : 130);
    } else shown[i] = target;
  });
  paintTokens();
}

// ---------- dados ----------
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const dieHTML = (n, rolling) => `<div class="die${rolling ? ' rolling' : ''}">${[...Array(9).keys()].map((k) => `<i class="${PIPS[n].includes(k) ? 'on' : ''}"></i>`).join('')}</div>`;
function renderDice() {
  if (diceRolling) return;
  $('#dice').innerHTML = g.rollSeq ? dieHTML(g.dice[0]) + dieHTML(g.dice[1]) : '';
}
function startDiceAnim() {
  diceRolling = true;
  let n = 0;
  clearInterval(diceTimer);
  diceTimer = setInterval(() => {
    $('#dice').innerHTML = dieHTML(1 + Math.floor(Math.random() * 6), true) + dieHTML(1 + Math.floor(Math.random() * 6), true);
    if (++n >= 7) { clearInterval(diceTimer); diceRolling = false; renderDice(); }
  }, 85);
}

// ---------- reglas (espejo para habilitar/deshabilitar botones; el servidor valida de verdad) ----------
const ownedBy = (pi) => { const r = []; BOARD.forEach((_, i) => { const st = g.props[i]; if (st && st.owner === pi) r.push(i); }); return r; };
const hasMono = (pi, grp) => GROUPS[grp].every((j) => g.props[j].owner === pi);
const groupHasHouses = (i) => BOARD[i].t === 'prop' && GROUPS[BOARD[i].group].some((j) => g.props[j].houses > 0);
const canManage = () => g.turn === me && ['roll', 'end', 'debt', 'buy'].includes(g.phase);
function canBuild(i) {
  const sq = BOARD[i], st = g.props[i];
  if (sq.t !== 'prop' || !canManage() || g.phase === 'debt' || st.owner !== me || !hasMono(me, sq.group)) return false;
  const grp = GROUPS[sq.group];
  if (grp.some((j) => g.props[j].mortgaged) || st.houses >= 5 || grp.some((j) => g.props[j].houses < st.houses)) return false;
  return g.players[me].money >= sq.house;
}
function canSell(i) {
  const sq = BOARD[i], st = g.props[i];
  return sq.t === 'prop' && canManage() && st.owner === me && st.houses > 0 && !GROUPS[sq.group].some((j) => g.props[j].houses > st.houses);
}
function canMortgage(i) {
  const sq = BOARD[i], st = g.props[i];
  return canManage() && st.owner === me && !st.mortgaged && !(sq.t === 'prop' && GROUPS[sq.group].some((j) => g.props[j].houses > 0));
}
const unmortCost = (i) => Math.ceil(BOARD[i].mortgage * 1.1);
const canUnmortgage = (i) => canManage() && g.props[i].owner === me && g.props[i].mortgaged && g.players[me].money >= unmortCost(i);
const dotColor = (i) => BOARD[i].t === 'prop' ? GROUP_COLOR[BOARD[i].group] : BOARD[i].t === 'rail' ? '#333' : '#8a8f98';
const dot = (i) => `<span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${dotColor(i)};border:1px solid #0008"></span>`;

// ---------- render del juego ----------
function renderGame() {
  updateBoard();
  animateTokens();
  if (lastRollSeq !== null && g.rollSeq !== lastRollSeq) startDiceAnim();
  lastRollSeq = g.rollSeq;
  renderDice();
  renderCenter();
  renderPlayers();
  renderMine();
  renderTradeBar();
  renderLog();
  renderChat();
  renderModals();
  const mine = g.turn === me && g.phase !== 'over' && !g.players[me].bankrupt;
  if (mine && !wasMyTurn) { beep(); if (document.hidden) document.title = '🔔 ¡Tu turno! · Magnate'; }
  wasMyTurn = mine;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = 'Magnate · Juego de mesa online'; });

function renderCenter() {
  const cur = g.players[g.turn], mine = g.turn === me, p = g.players[me];
  const t = $('#cTurn');
  t.className = mine && g.phase !== 'over' ? 'mine' : '';
  t.innerHTML = g.phase === 'over' ? '🏁 Fin de la partida' : mine ? `${cur.emoji} ¡Es tu turno!` : `${cur.emoji} Turno de <b>${esc(cur.name)}</b>`;
  let h = '';
  const sq = g.buy !== null ? BOARD[g.buy] : null;
  switch (g.phase) {
    case 'roll':
      if (mine) {
        if (p.inJail) {
          h = `<div>⛓️ Estás en la cárcel (intento ${p.jailTurns + 1}/3). Saca dobles para salir.</div><div class="btns">
            <button class="primary" data-act="roll">🎲 Tirar dados</button>
            <button data-act="payjail" ${p.money < 50 ? 'disabled' : ''}>Pagar $50</button>
            ${p.jailCards ? '<button data-act="usecard">🃏 Usar carta</button>' : ''}</div>`;
        } else h = `<div class="btns"><button class="primary" data-act="roll">🎲 ${g.doubles ? 'Tirar otra vez (dobles)' : 'Tirar dados'}</button></div>`;
      } else h = `<div>Esperando a que ${esc(cur.name)} tire los dados…</div>`;
      break;
    case 'buy': {
      const deed = `<div class="deedmini"><div class="hd" ${sq.group ? `style="background:${GROUP_COLOR[sq.group]};${['yellow', 'lightblue'].includes(sq.group) ? '' : 'color:#fff'}"` : ''}>${esc(sq.name)}</div><div class="pp">${fmt(sq.price)}</div></div>`;
      h = mine
        ? `${deed}<div class="btns"><button class="primary" data-act="buy" ${p.money < sq.price ? 'disabled' : ''}>Comprar por ${fmt(sq.price)}</button><button data-act="decline">Subastar</button></div>`
        : `${deed}<div>${esc(cur.name)} decide si compra…</div>`;
      break;
    }
    case 'auction': h = `<div>🔨 Subasta de <b>${esc(BOARD[g.auction.square].name)}</b> en curso…</div>`; break;
    case 'debt':
      h = mine
        ? `<div>⚠️ Debes <b>${fmt(g.debt.amount)}</b> (${esc(g.debt.reason)}). Tienes ${fmt(p.money)}.<br>Hipoteca, vende edificios o negocia para pagar.</div><div class="btns"><button class="danger" data-act="bankrupt">💥 Declararme en bancarrota</button></div>`
        : `<div>${esc(cur.name)} debe ${fmt(g.debt.amount)} y está reuniendo fondos…</div>`;
      break;
    case 'end':
      h = mine ? '<div class="btns"><button class="primary" data-act="end">Terminar turno ➜</button></div>' : `<div>${esc(cur.name)} está terminando su turno…</div>`;
      break;
    case 'over': h = g.winner !== null ? `<div>🏆 <b>${esc(g.players[g.winner].name)}</b> gana la partida</div>` : '<div>Nadie ganó.</div>'; break;
    default: break;
  }
  $('#cMain').innerHTML = h;
  const c = g.lastCard;
  $('#cCard').innerHTML = c ? `<div class="gcard ${c.deck}"><b>${c.deck === 'chance' ? '❓ Suerte' : '📦 Fondo Común'}</b>${esc(c.text)}</div>` : '';
}

function renderPlayers() {
  const html = g.players.map((p, i) => {
    const m = room.members[i];
    const chips = ownedBy(i).map((j) => `<span class="chip ${g.props[j].mortgaged ? 'mort' : ''}" style="background:${dotColor(j)}" title="${esc(BOARD[j].name)}${g.props[j].houses ? ' · ' + (g.props[j].houses === 5 ? 'hotel' : g.props[j].houses + ' casa(s)') : ''}" data-act="deed" data-sq="${j}"></span>`).join('');
    const status = p.bankrupt ? '💀 En bancarrota' : [p.inJail ? '⛓️ En la cárcel' : '', p.jailCards ? `🃏 ${p.jailCards}` : '', m && !m.online ? '🔌 Desconectado' : ''].filter(Boolean).join(' · ');
    const canTrade = i !== me && !p.bankrupt && !g.players[me].bankrupt && g.phase !== 'auction' && !g.trade && g.phase !== 'over';
    const acts = [];
    if (i !== me && !p.bankrupt) acts.push(`<button class="small" data-act="trade" data-to="${i}" ${canTrade ? '' : 'disabled'}>🤝 Tratar</button>`);
    if (i !== me && !p.bankrupt && m && !m.online && g.phase !== 'over') acts.push(`<button class="small danger" data-act="drop" data-to="${i}">Expulsar</button>`);
    return `<div class="pl ${g.turn === i && g.phase !== 'over' ? 'cur' : ''} ${p.bankrupt ? 'out' : ''}">
      <div class="top"><div class="tkn" style="border-color:${p.color}">${p.emoji}</div><div class="nm">${esc(p.name)}${i === me ? ' (tú)' : ''}</div><div class="mn">${fmt(p.money)}</div></div>
      ${status ? `<div class="st">${status}</div>` : ''}${chips ? `<div class="chips">${chips}</div>` : ''}${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}</div>`;
  }).join('');
  $('#players').innerHTML = `<h3>Jugadores</h3>${html}`;
}

function renderMine() {
  const el = $('#mine');
  if (g.players[me].bankrupt) { el.innerHTML = '<h3>Tus propiedades</h3><div class="sub">Estás eliminado. Puedes seguir mirando la partida.</div>'; return; }
  const mine = ownedBy(me);
  const rows = mine.map((i) => {
    const sq = BOARD[i], st = g.props[i];
    const hs = st.houses ? (st.houses === 5 ? '🏨' : '🏠'.repeat(st.houses)) : '';
    const b = [];
    if (sq.t === 'prop') {
      b.push(`<button data-act="build" data-sq="${i}" title="Construir (${fmt(sq.house)})" ${canBuild(i) ? '' : 'disabled'}>＋🏠</button>`);
      if (st.houses) b.push(`<button data-act="sellhouse" data-sq="${i}" title="Vender (${fmt(sq.house / 2)})" ${canSell(i) ? '' : 'disabled'}>－🏠</button>`);
    }
    b.push(st.mortgaged
      ? `<button data-act="unmortgage" data-sq="${i}" ${canUnmortgage(i) ? '' : 'disabled'}>Deship. ${fmt(unmortCost(i))}</button>`
      : `<button data-act="mortgage" data-sq="${i}" ${canMortgage(i) ? '' : 'disabled'}>Hipotecar +${fmt(sq.mortgage)}</button>`);
    return `<div class="prow">${dot(i)}<span class="pn" data-act="deed" data-sq="${i}" style="cursor:pointer">${esc(sq.name)}${st.mortgaged ? ' <i>(hip.)</i>' : ''}</span><span class="ph">${hs}</span>${b.join('')}</div>`;
  }).join('');
  el.innerHTML = `<h3>Tus propiedades</h3>${rows || '<div class="sub">Todavía no tienes ninguna.</div>'}`;
}

function sideText(s) {
  const parts = [];
  if (s.cash) parts.push('💵 ' + fmt(s.cash));
  s.props.forEach((i) => parts.push(`${dot(i)} ${esc(BOARD[i].name)}${g.props[i].mortgaged ? ' (hip.)' : ''}`));
  if (s.cards) parts.push(`🃏 ${s.cards} carta(s) de cárcel`);
  return parts.join('<br>') || '<i>nada</i>';
}

function renderTradeBar() {
  const t = g.trade, el = $('#tradeBar');
  if (!t) { el.innerHTML = ''; return; }
  const A = g.players[t.from], B = g.players[t.to];
  if (t.from === me) el.innerHTML = `<div class="tb"><span>🤝 Esperando respuesta de <b>${esc(B.name)}</b>…</span><button class="small" data-act="tradecancel">Cancelar</button></div>`;
  else if (t.to === me) el.innerHTML = `<div class="tb"><span>🤝 ${esc(A.name)} te ha propuesto un trato.</span></div>`;
  else el.innerHTML = `<div class="tb"><span>🤝 ${esc(A.name)} y ${esc(B.name)} están negociando.</span></div>`;
}

function renderLog() {
  const last = g.log.length ? g.log[g.log.length - 1].id : 0;
  if (last === lastLogId) return;
  lastLogId = last;
  const el = $('#log');
  el.innerHTML = g.log.map((l) => `<div>${esc(l.text)}</div>`).join('');
  el.scrollTop = el.scrollHeight;
}

function renderChat() {
  const msgs = room.chat;
  const key = msgs.length + ':' + (msgs.length ? msgs[msgs.length - 1].ts : 0);
  if (key === lastChatKey) return;
  const fresh = Math.max(0, msgs.length - lastChatLen);
  lastChatKey = key;
  if (tab !== 'chat' && lastChatLen) unread += fresh;
  lastChatLen = msgs.length;
  const el = $('#chatLog');
  el.innerHTML = msgs.map((c) => `<div><b>${esc(c.name)}:</b> ${esc(c.text)}</div>`).join('');
  el.scrollTop = el.scrollHeight;
  const b = $('#unread'); b.textContent = unread; b.classList.toggle('hidden', !unread);
}

$$('.tabs button').forEach((b) => b.addEventListener('click', () => {
  tab = b.dataset.tab;
  $$('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
  $('#log').classList.toggle('hidden', tab !== 'log');
  $('#chatWrap').classList.toggle('hidden', tab !== 'chat');
  if (tab === 'chat') { unread = 0; $('#unread').classList.add('hidden'); const c = $('#chatLog'); c.scrollTop = c.scrollHeight; }
}));
$('#chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const i = $('#chatInput'); const text = i.value.trim();
  if (text) send({ t: 'chat', text });
  i.value = '';
});

// ---------- modales ----------
function showModal(kind, html, sig) {
  if (modal.kind === kind && modal.sig === sig) return;
  modal = { kind, sig };
  $('#modalBox').innerHTML = html;
  $('#modal').classList.remove('hidden');
}
function hideModal(kind) {
  if (kind && modal.kind !== kind) return;
  modal = { kind: null, sig: '' };
  $('#modalBox').innerHTML = '';
  $('#modal').classList.add('hidden');
}
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal' && ['deed', 'builder'].includes(modal.kind)) hideModal(); });

function renderModals() {
  if (g.phase === 'over') {
    const w = g.winner !== null ? g.players[g.winner] : null;
    const host = room.host === me;
    showModal('over', `<div class="winner"><div class="big">🏆</div><h3>${w ? esc(w.name) + ' gana la partida' : 'Fin de la partida'}</h3>
      <p class="sub">${w && g.winner === me ? '¡Felicidades, eres el magnate!' : 'Buena partida.'}</p>
      <div class="btns" style="justify-content:center">${host ? '<button class="primary" data-act="lobby">Volver a la sala</button>' : '<span class="sub">Esperando al anfitrión…</span>'}<button data-act="leaveover">Salir</button></div></div>`, 'over' + room.host);
    return;
  }
  if (g.phase === 'auction' && g.auction) { showModal('auction', auctionHTML(), JSON.stringify(g.auction) + g.players[me].money); return; }
  if (g.trade && g.trade.to === me && !g.players[me].bankrupt) { showModal('tradein', tradeInHTML(), 'tr' + g.trade.id); return; }
  if (['auction', 'tradein', 'over'].includes(modal.kind)) hideModal();
  if (modal.kind === 'builder' && g.trade && g.trade.from === me) hideModal('builder');
}

function auctionHTML() {
  const a = g.auction, sq = BOARD[a.square], actor = a.order[a.cur], p = g.players[me];
  const deed = deedHTML(a.square);
  const who = a.order.map((i) => `<span title="${esc(g.players[i].name)}" style="${i === actor ? 'outline:2px solid var(--accent);border-radius:50%;padding:0 2px' : ''}">${g.players[i].emoji}</span>`).join(' ');
  let ctrl;
  if (actor === me) {
    const def = Math.min(a.bid + 10, p.money);
    ctrl = `<div class="row"><input id="bidAmt" type="number" min="${a.bid + 1}" max="${p.money}" value="${def}"><button class="primary" data-act="bid">Pujar</button></div>
      <div class="btns"><button data-act="bidplus" data-n="10" ${p.money > a.bid + 10 - 1 ? '' : 'disabled'}>+$10</button><button data-act="bidplus" data-n="50" ${p.money >= a.bid + 50 ? '' : 'disabled'}>+$50</button><button data-act="bidplus" data-n="100" ${p.money >= a.bid + 100 ? '' : 'disabled'}>+$100</button><button class="danger" data-act="pass">Retirarme</button></div>`;
  } else if (a.order.includes(me)) ctrl = `<p class="sub">Turno de ${esc(g.players[actor].name)}…</p>`;
  else ctrl = '<p class="sub">Te has retirado de la subasta.</p>';
  return `<h3>🔨 Subasta: ${esc(sq.name)}</h3>${deed}
    <p>Puja actual: <b>${fmt(a.bid)}</b> ${a.bidder !== null ? `de ${g.players[a.bidder].emoji} ${esc(g.players[a.bidder].name)}` : '(nadie ha pujado)'}</p>
    <p>Participan: ${who} · Tu dinero: ${fmt(p.money)}</p>${ctrl}`;
}

function tradeInHTML() {
  const t = g.trade, A = g.players[t.from];
  return `<h3>🤝 ${esc(A.name)} te propone un trato</h3>
    <div class="cols"><div class="sidebox"><h4>Recibes</h4>${sideText(t.give)}</div><div class="sidebox"><h4>Entregas</h4>${sideText(t.want)}</div></div>
    <p class="sub">Las propiedades hipotecadas que recibas cuestan un 10% extra de su hipoteca.</p>
    <div class="btns"><button class="primary" data-act="tradeaccept">Aceptar</button><button class="danger" data-act="tradedecline">Rechazar</button></div>`;
}

function deedHTML(i) {
  const sq = BOARD[i], st = g.props[i];
  const owner = st && st.owner !== null ? g.players[st.owner] : null;
  let hd = '', rows = '';
  if (sq.t === 'prop') {
    const dark = !['yellow', 'lightblue'].includes(sq.group);
    hd = `<div class="hd" style="background:${GROUP_COLOR[sq.group]};${dark ? 'color:#fff' : ''}">${esc(sq.name)}</div>`;
    rows = `<tr><td>Alquiler</td><td>${fmt(sq.rent[0])}</td></tr><tr><td>Grupo completo</td><td>${fmt(sq.rent[0] * 2)}</td></tr>` +
      ['1 casa', '2 casas', '3 casas', '4 casas', 'Hotel'].map((n, k) => `<tr><td>${n}</td><td>${fmt(sq.rent[k + 1])}</td></tr>`).join('') +
      `<tr><td>Coste de edificar</td><td>${fmt(sq.house)}</td></tr>`;
  } else if (sq.t === 'rail') {
    hd = `<div class="hd">🚂 ${esc(sq.name)}</div>`;
    rows = '<tr><td>1 estación</td><td>$25</td></tr><tr><td>2 estaciones</td><td>$50</td></tr><tr><td>3 estaciones</td><td>$100</td></tr><tr><td>4 estaciones</td><td>$200</td></tr>';
  } else {
    hd = `<div class="hd">${i === 12 ? '💡' : '🚰'} ${esc(sq.name)}</div>`;
    rows = '<tr><td>Una compañía</td><td>4× dados</td></tr><tr><td>Las dos</td><td>10× dados</td></tr>';
  }
  return `<div class="deed">${hd}<table>${rows}<tr><td>Hipoteca</td><td>${fmt(sq.mortgage)}</td></tr><tr><td>Precio</td><td>${fmt(sq.price)}</td></tr></table>
    <div class="ft">${owner ? `${owner.emoji} Dueño: ${esc(owner.name)}${st.mortgaged ? ' (hipotecada)' : ''}` : 'Sin dueño'}</div></div>`;
}

function showDeed(i) {
  if (['auction', 'tradein', 'over'].includes(modal.kind)) return;
  showModal('deed', `${deedHTML(i)}<div class="btns" style="justify-content:center"><button data-act="closemodal">Cerrar</button></div>`, 'd' + i + JSON.stringify(g.props[i]));
}

// constructor de tratos
function openBuilder(to) {
  builder = { to, give: { cash: 0, props: new Set(), cards: 0 }, want: { cash: 0, props: new Set(), cards: 0 } };
  showModal('builder', builderHTML(), 'b' + Date.now());
}
function builderHTML() {
  const others = g.players.map((_, i) => i).filter((i) => i !== me && !g.players[i].bankrupt);
  const side = (pi, key) => {
    const p = g.players[pi], s = builder[key];
    const props = ownedBy(pi).filter((i) => !groupHasHouses(i));
    return `<h4>${key === 'give' ? 'Tú das' : 'Tú pides a ' + esc(p.name)}</h4>
      <label>Efectivo (máx. ${fmt(p.money)})<input type="number" min="0" max="${p.money}" value="${s.cash}" data-b="cash" data-k="${key}"></label>
      ${props.map((i) => `<label class="chk"><input type="checkbox" data-b="prop" data-k="${key}" data-sq="${i}" ${s.props.has(i) ? 'checked' : ''}> ${dot(i)} ${esc(BOARD[i].name)}${g.props[i].mortgaged ? ' (hip.)' : ''}</label>`).join('') || '<div class="sub">Sin propiedades intercambiables</div>'}
      ${p.jailCards ? `<label>Cartas de cárcel (tiene ${p.jailCards})<input type="number" min="0" max="${p.jailCards}" value="${s.cards}" data-b="cards" data-k="${key}"></label>` : ''}`;
  };
  return `<h3>🤝 Proponer un trato</h3>
    <label>Con<select data-b="to">${others.map((i) => `<option value="${i}" ${i === builder.to ? 'selected' : ''}>${g.players[i].emoji} ${esc(g.players[i].name)}</option>`).join('')}</select></label>
    <div class="cols"><div>${side(me, 'give')}</div><div>${side(builder.to, 'want')}</div></div>
    <p class="sub">No se pueden intercambiar propiedades de un grupo que tenga casas u hoteles.</p>
    <div class="btns"><button class="primary" data-act="sendtrade">Enviar propuesta</button><button data-act="closemodal">Cancelar</button></div>`;
}
$('#modalBox').addEventListener('input', (e) => {
  if (modal.kind !== 'builder' || !builder) return;
  const t = e.target, k = t.dataset.k;
  if (t.dataset.b === 'cash') builder[k].cash = Math.max(0, Math.floor(Number(t.value) || 0));
  if (t.dataset.b === 'cards') builder[k].cards = Math.max(0, Math.floor(Number(t.value) || 0));
});
$('#modalBox').addEventListener('change', (e) => {
  if (modal.kind !== 'builder' || !builder) return;
  const t = e.target, k = t.dataset.k;
  if (t.dataset.b === 'prop') { const sq = Number(t.dataset.sq); if (t.checked) builder[k].props.add(sq); else builder[k].props.delete(sq); }
  if (t.dataset.b === 'to') {
    builder.to = Number(t.value); builder.want = { cash: 0, props: new Set(), cards: 0 };
    showModal('builder', builderHTML(), 'b' + Date.now());
  }
});

// ---------- clics ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const a = el.dataset.act, sq = Number(el.dataset.sq);
  if (!g && !['closemodal'].includes(a)) return;
  switch (a) {
    case 'roll': case 'buy': case 'decline': case 'end': case 'payjail': case 'usecard': case 'pass':
    case 'tradeaccept': case 'tradedecline': case 'tradecancel':
      act(a); break;
    case 'bankrupt': if (confirm('¿Seguro que quieres declararte en bancarrota? Perderás todo.')) act('bankrupt'); break;
    case 'bid': act('bid', { amount: Math.floor(Number($('#bidAmt').value)) }); break;
    case 'bidplus': if (g.auction) act('bid', { amount: g.auction.bid + Number(el.dataset.n) }); break;
    case 'build': case 'sellhouse': case 'mortgage': case 'unmortgage': act(a, { sq }); break;
    case 'trade': openBuilder(Number(el.dataset.to)); break;
    case 'drop': send({ t: 'drop', target: Number(el.dataset.to) }); break;
    case 'deed': showDeed(sq); break;
    case 'closemodal': hideModal(); break;
    case 'sendtrade': {
      const s = (x) => ({ cash: x.cash, props: [...x.props], cards: x.cards });
      act('tradeoffer', { to: builder.to, give: s(builder.give), want: s(builder.want) });
      break;
    }
    case 'lobby': send({ t: 'lobby' }); break;
    case 'leaveover': send({ t: 'leave' }); break;
    default: break;
  }
});

connect();
})();
