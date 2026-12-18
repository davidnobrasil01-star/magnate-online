'use strict';
// Inteligencia sencilla para los bots. Devuelve la próxima acción { a, d } del bot pi, o null si no le toca.
const { BOARD, GROUPS } = require('./public/board.js');

const RESERVE = 150;

const ownedBy = (g, pi) => g.props.map((st, i) => (st && st.owner === pi ? i : -1)).filter((i) => i >= 0);
const completesGroup = (g, pi, idx) => BOARD[idx].t === 'prop' && GROUPS[BOARD[idx].group].every((j) => j === idx || g.props[j].owner === pi);
const value = (g, idx) => (g.props[idx].mortgaged ? BOARD[idx].price * 0.5 : BOARD[idx].price);

function tradeOk(g, pi) {
  const t = g.trade, p = g.players[pi];
  let receive = t.give.cash + t.give.cards * 50;
  let pay = t.want.cash + t.want.cards * 50;
  for (const i of t.give.props) receive += value(g, i) * (completesGroup(g, pi, i) ? 2 : 1);
  for (const i of t.want.props) pay += value(g, i) * (completesGroup(g, t.from, i) ? 1.6 : 1);
  return receive >= pay * 1.15 && p.money - t.want.cash >= 0;
}

function manage(g, pi, spare) {
  const p = g.players[pi];
  // construir: el grupo completo, sin hipotecas, de forma pareja
  const buildable = ownedBy(g, pi).filter((i) => {
    const sq = BOARD[i], st = g.props[i];
    if (sq.t !== 'prop' || st.houses >= 5) return false;
    const grp = GROUPS[sq.group];
    if (!grp.every((j) => g.props[j].owner === pi && !g.props[j].mortgaged)) return false;
    return !grp.some((j) => g.props[j].houses < st.houses) && p.money - sq.house >= spare;
  }).sort((a, b) => g.props[a].houses - g.props[b].houses || BOARD[a].house - BOARD[b].house);
  if (buildable.length) return { a: 'build', d: { sq: buildable[0] } };
  // deshipotecar si sobra dinero
  const mort = ownedBy(g, pi).filter((i) => g.props[i].mortgaged && p.money - Math.ceil(BOARD[i].mortgage * 1.1) >= spare + 300);
  if (mort.length) return { a: 'unmortgage', d: { sq: mort[0] } };
  return null;
}

function raiseFunds(g, pi) {
  const mine = ownedBy(g, pi);
  const withHouses = mine.filter((i) => g.props[i].houses > 0 &&
    !GROUPS[BOARD[i].group].some((j) => g.props[j].houses > g.props[i].houses));
  if (withHouses.length) return { a: 'sellhouse', d: { sq: withHouses[0] } };
  const canMortgage = mine.filter((i) => !g.props[i].mortgaged &&
    !(BOARD[i].t === 'prop' && GROUPS[BOARD[i].group].some((j) => g.props[j].houses > 0)))
    .sort((a, b) => (completesGroup(g, pi, a) ? 1 : 0) - (completesGroup(g, pi, b) ? 1 : 0) || BOARD[a].price - BOARD[b].price);
  if (canMortgage.length) return { a: 'mortgage', d: { sq: canMortgage[0] } };
  return { a: 'bankrupt' };
}

// Si al bot le falta una sola calle de un grupo y la tiene otro jugador (sin casas), le ofrece comprarla.
// memo guarda cuándo propuso por última vez cada bot, para no agobiar a nadie.
function tradeIdea(g, pi, memo) {
  if (g.trade || !memo) return null;
  const last = memo[pi];
  if (last !== undefined && g.turnCount - last < 8) return null;
  const p = g.players[pi];
  for (const group of Object.keys(GROUPS)) {
    const grp = GROUPS[group];
    const missing = grp.filter((j) => g.props[j].owner !== pi);
    if (missing.length !== 1 || grp.length - missing.length < 1) continue;
    const idx = missing[0], st = g.props[idx];
    if (st.owner === null || g.players[st.owner].bankrupt || g.groupHasHouses(idx)) continue;
    // ¿tengo yo la calle que a él le falta? entonces propongo un intercambio
    const swap = ownedBy(g, pi).find((j) => j !== idx && BOARD[j].t === 'prop' && BOARD[j].group !== group &&
      !g.groupHasHouses(j) && completesGroup(g, st.owner, j));
    if (swap !== undefined) {
      memo[pi] = g.turnCount;
      return { a: 'tradeoffer', d: { to: st.owner, give: { cash: 0, props: [swap], cards: 0 }, want: { cash: 0, props: [idx], cards: 0 } } };
    }
    const offer = Math.ceil((BOARD[idx].price * (p.money > 1200 ? 2 : 1.6)) / 10) * 10;
    if (p.money - offer < 200) continue;
    memo[pi] = g.turnCount;
    return { a: 'tradeoffer', d: { to: st.owner, give: { cash: offer, props: [], cards: 0 }, want: { cash: 0, props: [idx], cards: 0 } } };
  }
  return null;
}

function botMove(g, pi, memo) {
  const p = g.players[pi];
  if (!p || p.bankrupt || g.phase === 'over') return null;
  if (g.trade && g.trade.to === pi) return { a: tradeOk(g, pi) ? 'tradeaccept' : 'tradedecline' };
  if (g.phase === 'auction') {
    const a = g.auction;
    if (a.order[a.cur] !== pi) return null;
    const sq = BOARD[a.square];
    const max = Math.min(sq.price * (completesGroup(g, pi, a.square) ? 1.4 : 0.85), p.money - 80);
    const next = a.bid + 10 + 10 * Math.floor(Math.random() * 3);
    return next <= max ? { a: 'bid', d: { amount: Math.floor(next) } } : { a: 'pass' };
  }
  if (g.turn !== pi) return null;
  switch (g.phase) {
    case 'roll': {
      const m = manage(g, pi, 350) || tradeIdea(g, pi, memo);
      if (m) return m;
      if (p.inJail) {
        if (p.jailRefs.length) return { a: 'usecard' };
        const free = g.props.filter((st) => st && st.owner === null).length;
        if (p.money >= 400 && free > 10) return { a: 'payjail' };
      }
      return { a: 'roll' };
    }
    case 'buy': {
      const sq = BOARD[g.buy];
      const want = p.money - sq.price >= RESERVE || (completesGroup(g, pi, g.buy) && p.money >= sq.price);
      return { a: want ? 'buy' : 'decline' };
    }
    case 'debt': return raiseFunds(g, pi);
    case 'end': return manage(g, pi, 350) || { a: 'end' };
    default: return null;
  }
}

// Si la acción elegida falla, una alternativa que siempre hace avanzar la partida.
function fallback(g, pi) {
  if (g.trade && g.trade.to === pi) return { a: 'tradedecline' };
  if (g.turn !== pi && g.phase !== 'auction') return null;
  switch (g.phase) {
    case 'auction': return { a: 'pass' };
    case 'roll': return { a: 'roll' };
    case 'buy': return { a: 'decline' };
    case 'debt': return { a: 'bankrupt' };
    case 'end': return { a: 'end' };
    default: return null;
  }
}

module.exports = { botMove, fallback };
