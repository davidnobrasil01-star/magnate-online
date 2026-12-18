'use strict';
// Prueba de estrés: juega muchas partidas con acciones aleatorias (válidas e inválidas)
// y comprueba invariantes del motor. Uso: node test/fuzz.js [partidas]
const { Game } = require('../game');
const { BOARD, GROUPS } = require('../public/board.js');

const rint = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rint(a.length)];

function invariants(g, ctx) {
  const fail = (m) => { throw new Error(`${m}\n${ctx}\n${g.log.slice(-8).map((l) => l.text).join('\n')}`); };
  g.players.forEach((p, i) => {
    if (!Number.isInteger(p.money)) fail(`dinero no entero (${p.name}: ${p.money})`);
    if (p.bankrupt && p.money !== 0) fail('quebrado con dinero');
    if (!p.bankrupt && p.money < 0) fail(`dinero negativo ${p.name} ${p.money}`);
    if (p.pos < 0 || p.pos > 39) fail('posición inválida');
  });
  g.props.forEach((st, i) => {
    if (!st) return;
    if (st.owner !== null && g.players[st.owner].bankrupt) fail(`propiedad ${i} de un jugador quebrado`);
    if (st.houses < 0 || st.houses > 5) fail('casas fuera de rango');
    if (st.houses > 0) {
      const sq = BOARD[i];
      if (sq.t !== 'prop') fail('casas en algo que no es calle');
      if (!GROUPS[sq.group].every((j) => g.props[j].owner === st.owner)) fail('casas sin monopolio');
      if (GROUPS[sq.group].some((j) => g.props[j].mortgaged)) fail('casas con hipoteca en el grupo');
      const hs = GROUPS[sq.group].map((j) => g.props[j].houses);
      if (Math.max(...hs) - Math.min(...hs) > 1) fail('construcción despareja');
    }
  });
  if (g.phase === 'moving') fail('fase transitoria expuesta');
  if (g.phase === 'buy' && g.buy === null) fail('buy sin casilla');
  if (g.phase === 'auction' && !g.auction) fail('auction sin datos');
  if (g.phase === 'debt' && !g.debt) fail('debt sin datos');
  if (g.phase !== 'over' && g.players[g.turn].bankrupt) fail('turno de un quebrado');
  JSON.stringify(g.pub());
}

function randomManage(g, pi) {
  const mine = [];
  g.props.forEach((st, i) => { if (st && st.owner === pi) mine.push(i); });
  if (!mine.length) return;
  g.act(pi, pick(['build', 'build', 'sellhouse', 'mortgage', 'unmortgage']), { sq: pick(mine) });
}

function randomTrade(g) {
  const alive = g.alive();
  if (alive.length < 2) return;
  const from = pick(alive);
  const to = pick(alive.filter((i) => i !== from));
  const own = (pi) => { const r = []; g.props.forEach((st, i) => { if (st && st.owner === pi && Math.random() < 0.3) r.push(i); }); return r; };
  g.act(from, 'tradeoffer', {
    to,
    give: { cash: rint(300), props: own(from), cards: 0 },
    want: { cash: rint(300), props: own(to), cards: rint(2) },
  });
}

function step(g) {
  const t = g.turn;
  // acciones "ruidosas" de cualquier jugador (muchas serán rechazadas)
  if (Math.random() < 0.15) randomTrade(g);
  if (g.trade && Math.random() < 0.6) g.act(g.trade.to, pick(['tradeaccept', 'tradeaccept', 'tradedecline']));
  else if (g.trade && Math.random() < 0.1) g.act(g.trade.from, 'tradecancel');
  if (Math.random() < 0.05) g.act(rint(g.players.length), pick(['roll', 'end', 'buy', 'payjail', 'bankrupt', 'pass']));
  if (g.phase === 'over') return;
  switch (g.phase) {
    case 'roll': {
      const p = g.players[t];
      if (p.inJail && Math.random() < 0.3) g.act(t, pick(['payjail', 'usecard']));
      if (Math.random() < 0.4) randomManage(g, t);
      g.act(t, 'roll');
      break;
    }
    case 'buy':
      if (Math.random() < 0.6) g.act(t, 'buy'); else g.act(t, 'decline');
      break;
    case 'auction': {
      const a = g.auction;
      const actor = a.order[a.cur];
      if (Math.random() < 0.5) g.act(actor, 'bid', { amount: a.bid + 1 + rint(80) });
      else g.act(actor, 'pass');
      break;
    }
    case 'debt': {
      const mine = [];
      g.props.forEach((st, i) => { if (st && st.owner === t) mine.push(i); });
      for (let k = 0; k < 4 && g.phase === 'debt'; k++) {
        if (!mine.length) break;
        g.act(t, pick(['sellhouse', 'mortgage']), { sq: pick(mine) });
      }
      if (g.phase === 'debt') g.act(t, 'bankrupt');
      break;
    }
    case 'end':
      for (let k = 0; k < rint(4); k++) randomManage(g, t);
      if (Math.random() < 0.02) g.eliminate(rint(g.players.length), null); // expulsión de un desconectado
      if (g.phase === 'end') g.act(g.turn, 'end');
      break;
    default: break;
  }
}

const N = Number(process.argv[2]) || 300;
let finished = 0, totalSteps = 0, longest = 0;
for (let n = 0; n < N; n++) {
  const players = 2 + rint(5);
  const g = new Game(Array.from({ length: players }, (_, i) => 'J' + (i + 1)));
  let steps = 0;
  while (g.phase !== 'over' && steps < 40000) {
    step(g);
    steps++;
    invariants(g, `partida ${n}, paso ${steps}, fase ${g.phase}`);
  }
  if (g.phase === 'over') finished++;
  totalSteps += steps; longest = Math.max(longest, steps);
}
console.log(`OK: ${N} partidas sin errores. Terminaron ${finished}/${N}. Pasos medios ${Math.round(totalSteps / N)}, máximo ${longest}.`);
