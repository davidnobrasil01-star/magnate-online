'use strict';
// Motor de reglas (autoritativo, corre solo en el servidor).
const crypto = require('crypto');
const { BOARD, GROUPS, RAILS, UTILS } = require('./public/board.js');

const GO_SALARY = 200;
const JAIL_POS = 10;
const JAIL_FINE = 50;
// Fichas: el índice de ficha define emoji, modelo 3D y color.
const PIECES = ['🚗', '🎩', '🚢', '👢', '🚀', '♟️'];
const PCOLORS = ['#e74c3c', '#3498db', '#27ae60', '#f1c40f', '#9b59b6', '#e67e22'];
const OWNABLE = new Set(['prop', 'rail', 'util']);

const DEFAULTS = { startMoney: 1500, parkingPot: false, doubleGo: false, auctions: true, jailRent: true };
const START_OPTIONS = [1000, 1500, 2000, 2500, 3000];
function cleanSettings(s) {
  s = s && typeof s === 'object' ? s : {};
  return {
    startMoney: START_OPTIONS.includes(s.startMoney) ? s.startMoney : DEFAULTS.startMoney,
    parkingPot: typeof s.parkingPot === 'boolean' ? s.parkingPot : DEFAULTS.parkingPot,
    doubleGo: typeof s.doubleGo === 'boolean' ? s.doubleGo : DEFAULTS.doubleGo,
    auctions: typeof s.auctions === 'boolean' ? s.auctions : DEFAULTS.auctions,
    jailRent: typeof s.jailRent === 'boolean' ? s.jailRent : DEFAULTS.jailRent,
  };
}

const rnd = (n) => crypto.randomInt(n);
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const isInt = (x, max = 1e6) => Number.isInteger(x) && x >= 0 && x <= max;
const money = (n) => '$' + n;

const CHANCE = [
  { text: 'Avanza hasta la Salida y cobra $200.', k: 'goto', to: 0 },
  { text: 'Avanza hasta Torre Diamante.', k: 'goto', to: 39 },
  { text: 'Avanza hasta Plaza Jazmín. Si pasas por la Salida, cobra $200.', k: 'goto', to: 11 },
  { text: 'Avanza hasta Paseo Cedro. Si pasas por la Salida, cobra $200.', k: 'goto', to: 16 },
  { text: 'Avanza hasta la estación más cercana. Si tiene dueño, paga el doble del alquiler.', k: 'nearest', type: 'rail' },
  { text: 'Avanza hasta la estación más cercana. Si tiene dueño, paga el doble del alquiler.', k: 'nearest', type: 'rail' },
  { text: 'Avanza hasta la compañía más cercana. Si tiene dueño, tira los dados y paga 10 veces lo que salga.', k: 'nearest', type: 'util' },
  { text: 'El banco te paga dividendos de $50.', k: 'gain', n: 50 },
  { text: 'Sal gratis de la cárcel. Guarda esta carta hasta que la necesites.', k: 'jailcard' },
  { text: 'Retrocede 3 casillas.', k: 'back', n: 3 },
  { text: 'Ve directamente a la cárcel. No pases por la Salida.', k: 'jail' },
  { text: 'Reparaciones: paga $25 por cada casa y $100 por cada hotel.', k: 'repairs', house: 25, hotel: 100 },
  { text: 'Multa por exceso de velocidad: paga $15.', k: 'pay', n: 15 },
  { text: 'Viaja a la Estación Norte. Si pasas por la Salida, cobra $200.', k: 'goto', to: 5 },
  { text: 'Te eligen presidente de la junta: paga $50 a cada jugador.', k: 'payeach', n: 50 },
  { text: 'Vence tu préstamo: cobra $150.', k: 'gain', n: 150 },
];

const CHEST = [
  { text: 'Avanza hasta la Salida y cobra $200.', k: 'goto', to: 0 },
  { text: 'Error del banco a tu favor: cobra $200.', k: 'gain', n: 200 },
  { text: 'Honorarios del médico: paga $50.', k: 'pay', n: 50 },
  { text: 'Vendes unas acciones: cobras $50.', k: 'gain', n: 50 },
  { text: 'Sal gratis de la cárcel. Guarda esta carta hasta que la necesites.', k: 'jailcard' },
  { text: 'Ve directamente a la cárcel. No pases por la Salida.', k: 'jail' },
  { text: 'Fondo de vacaciones: cobra $100.', k: 'gain', n: 100 },
  { text: 'Devolución de impuestos: cobra $20.', k: 'gain', n: 20 },
  { text: 'Seguro de vida: cobra $100.', k: 'gain', n: 100 },
  { text: 'Gastos del hospital: paga $100.', k: 'pay', n: 100 },
  { text: 'Matrícula escolar: paga $50.', k: 'pay', n: 50 },
  { text: 'Honorarios de consultoría: cobra $25.', k: 'gain', n: 25 },
  { text: 'Reparaciones en la calle: paga $40 por casa y $115 por hotel.', k: 'repairs', house: 40, hotel: 115 },
  { text: 'Recibes una herencia: cobra $100.', k: 'gain', n: 100 },
  { text: 'Ganas un concurso de belleza: cobra $10.', k: 'gain', n: 10 },
  { text: 'Vendes objetos viejos: cobras $45.', k: 'gain', n: 45 },
];

class Game {
  // players: [{ name, piece }] o lista de nombres
  constructor(players, settings) {
    this.s = cleanSettings(settings);
    this.id = crypto.randomBytes(4).toString('hex');
    this.players = players.map((pl, i) => {
      const name = typeof pl === 'string' ? pl : pl.name;
      const piece = typeof pl === 'object' && Number.isInteger(pl.piece) && pl.piece >= 0 && pl.piece < PIECES.length ? pl.piece : i;
      return {
        name, piece, color: PCOLORS[piece], emoji: PIECES[piece], money: this.s.startMoney, pos: 0,
        inJail: false, jailTurns: 0, jailRefs: [], bankrupt: false,
      };
    });
    this.props = BOARD.map((sq) => (OWNABLE.has(sq.t) ? { owner: null, houses: 0, mortgaged: false } : null));
    this.turn = rnd(this.players.length);
    this.phase = 'roll'; // roll | buy | auction | debt | end | over
    this.dice = [1, 1];
    this.rollSeq = 0;
    this.doubles = 0;
    this.extraRoll = false;
    this.buy = null;
    this.auction = null;
    this.debt = null;
    this.trade = null;
    this.tradeSeq = 0;
    this.winner = null;
    this.outOrder = [];
    this.pot = 0;
    this.turnCount = 1;
    this.log = [];
    this.logSeq = 0;
    this.lastCard = null;
    this.cardSeq = 0;
    this.decks = {
      chance: shuffle(CHANCE.map((_, i) => i)),
      chest: shuffle(CHEST.map((_, i) => i)),
    };
    this.say(`🎲 ¡Empieza la partida! Comienza ${this.players[this.turn].name}.`, 'start', this.turn);
  }

  // ---------- utilidades ----------
  // k: tipo de evento (para sonidos y estilo en el cliente); p: jugador; to: receptor.
  say(text, k = 'info', p = null, to = null) {
    this.log.push({ id: ++this.logSeq, text, k, p, to });
    if (this.log.length > 80) this.log.shift();
  }
  alive() { return this.players.map((_, i) => i).filter((i) => !this.players[i].bankrupt); }
  hasMonopoly(pi, group) { return GROUPS[group].every((i) => this.props[i].owner === pi); }
  groupHasHouses(idx) {
    const sq = BOARD[idx];
    return sq.t === 'prop' && GROUPS[sq.group].some((j) => this.props[j].houses > 0);
  }
  debtTotal() {
    const d = this.debt;
    if (!d) return 0;
    if (d.each) return d.each * this.alive().filter((i) => i !== d.player).length;
    return d.amount;
  }
  toBank(amount) { if (this.s.parkingPot) this.pot += amount; }

  rentFor(idx) {
    const sq = BOARD[idx], st = this.props[idx];
    if (sq.t === 'prop') {
      if (st.houses > 0) return sq.rent[st.houses];
      return this.hasMonopoly(st.owner, sq.group) ? sq.rent[0] * 2 : sq.rent[0];
    }
    if (sq.t === 'rail') {
      const n = RAILS.filter((i) => this.props[i].owner === st.owner).length;
      return 25 * 2 ** (n - 1);
    }
    const n = UTILS.filter((i) => this.props[i].owner === st.owner).length;
    return (n === 2 ? 10 : 4) * (this.dice[0] + this.dice[1]);
  }

  // ---------- acciones de los jugadores ----------
  // Devuelve null si todo fue bien, o un texto de error.
  act(pi, a, d) {
    d = d && typeof d === 'object' ? d : {};
    const p = this.players[pi];
    if (!p || p.bankrupt) return 'No participas en la partida.';
    if (this.phase === 'over') return 'La partida ya terminó.';
    switch (a) {
      case 'roll': return this.aRoll(pi);
      case 'buy': return this.aBuy(pi);
      case 'decline': return this.aDecline(pi);
      case 'end': return this.aEnd(pi);
      case 'payjail': return this.aPayJail(pi);
      case 'usecard': return this.aUseCard(pi);
      case 'bid': return this.aBid(pi, d.amount);
      case 'pass': return this.aPass(pi);
      case 'build': case 'sellhouse': case 'mortgage': case 'unmortgage':
        return this.aManage(pi, a, d.sq);
      case 'bankrupt': return this.aBankrupt(pi);
      case 'tradeoffer': return this.aTradeOffer(pi, d);
      case 'tradeaccept': return this.aTradeAccept(pi);
      case 'tradedecline': return this.aTradeEnd(pi, false);
      case 'tradecancel': return this.aTradeEnd(pi, true);
      case 'tradecounter': return this.aTradeCounter(pi, d);
      default: return 'Acción desconocida.';
    }
  }

  aRoll(pi) {
    if (pi !== this.turn) return 'No es tu turno.';
    if (this.phase !== 'roll') return 'No puedes tirar ahora.';
    const p = this.players[pi];
    const d1 = rnd(6) + 1, d2 = rnd(6) + 1;
    const dbl = d1 === d2;
    this.dice = [d1, d2];
    this.rollSeq++;
    this.lastCard = null;
    this.say(`🎲 ${p.name} saca ${d1} y ${d2}${dbl ? ' (¡dobles!)' : ''}.`, 'roll', pi);
    this.phase = 'moving';

    if (p.inJail) {
      if (dbl) {
        p.inJail = false; p.jailTurns = 0; this.extraRoll = false;
        this.say(`🔓 ${p.name} sale de la cárcel con dobles.`, 'free', pi);
        this.moveAndLand(pi, d1 + d2);
        this.settle();
        return null;
      }
      p.jailTurns++;
      if (p.jailTurns >= 3) {
        this.say(`⛓️ Tercer intento fallido: ${p.name} paga la fianza de ${money(JAIL_FINE)} y sale.`, 'info', pi);
        if (this.charge(pi, JAIL_FINE, null, 'fianza', { then: { type: 'jailMove', steps: d1 + d2 } })) {
          p.inJail = false; p.jailTurns = 0;
          this.moveAndLand(pi, d1 + d2);
        }
        this.settle();
        return null;
      }
      this.say(`⛓️ ${p.name} sigue en la cárcel (intento ${p.jailTurns}/3).`, 'info', pi);
      this.extraRoll = false;
      this.phase = 'end';
      return null;
    }

    if (dbl) {
      this.doubles++;
      if (this.doubles >= 3) {
        this.say(`🚨 ${p.name} saca dobles tres veces seguidas.`, 'info', pi);
        this.sendToJail(pi);
        this.settle();
        return null;
      }
      this.extraRoll = true;
    } else {
      this.extraRoll = false;
    }
    this.moveAndLand(pi, d1 + d2);
    this.settle();
    return null;
  }

  aBuy(pi) {
    if (pi !== this.turn || this.phase !== 'buy') return 'No hay nada que comprar ahora.';
    const sq = BOARD[this.buy], p = this.players[pi];
    if (p.money < sq.price) return 'No tienes suficiente dinero.';
    p.money -= sq.price;
    this.props[this.buy].owner = pi;
    this.say(`🏷️ ${p.name} compra ${sq.name} por ${money(sq.price)}.`, 'buy', pi);
    this.buy = null;
    this.phase = 'moving';
    this.settle();
    return null;
  }

  aDecline(pi) {
    if (pi !== this.turn || this.phase !== 'buy') return 'No hay nada que rechazar ahora.';
    if (this.s.auctions) { this.startAuction(this.buy); return null; }
    this.say(`${this.players[pi].name} decide no comprar ${BOARD[this.buy].name}.`, 'info', pi);
    this.buy = null;
    this.phase = 'moving';
    this.settle();
    return null;
  }

  aEnd(pi) {
    if (pi !== this.turn) return 'No es tu turno.';
    if (this.phase !== 'end') return 'Todavía no puedes terminar el turno.';
    this.nextTurn();
    return null;
  }

  aPayJail(pi) {
    const p = this.players[pi];
    if (pi !== this.turn || this.phase !== 'roll' || !p.inJail) return 'No puedes pagar la fianza ahora.';
    if (p.money < JAIL_FINE) return 'No tienes suficiente dinero.';
    p.money -= JAIL_FINE; p.inJail = false; p.jailTurns = 0;
    this.toBank(JAIL_FINE);
    this.say(`🔓 ${p.name} paga ${money(JAIL_FINE)} y sale de la cárcel.`, 'free', pi);
    return null;
  }

  aUseCard(pi) {
    const p = this.players[pi];
    if (pi !== this.turn || this.phase !== 'roll' || !p.inJail) return 'No puedes usar la carta ahora.';
    if (!p.jailRefs.length) return 'No tienes ninguna carta.';
    const ref = p.jailRefs.pop();
    this.decks[ref.deck].push(ref.ci);
    p.inJail = false; p.jailTurns = 0;
    this.say(`🃏 ${p.name} usa su carta y sale de la cárcel.`, 'free', pi);
    return null;
  }

  aManage(pi, a, idx) {
    if (pi !== this.turn) return 'Solo puedes gestionar propiedades en tu turno.';
    if (!['roll', 'end', 'debt', 'buy'].includes(this.phase)) return 'No puedes hacerlo ahora.';
    if (!Number.isInteger(idx) || idx < 0 || idx >= 40 || !this.props[idx]) return 'Casilla inválida.';
    const sq = BOARD[idx], st = this.props[idx], p = this.players[pi];
    if (st.owner !== pi) return 'Esa propiedad no es tuya.';
    const grp = sq.t === 'prop' ? GROUPS[sq.group] : null;
    if (a === 'build') {
      if (this.phase === 'debt') return 'No puedes construir mientras tienes una deuda.';
      if (!grp) return 'Solo puedes construir en calles.';
      if (!grp.every((j) => this.props[j].owner === pi)) return 'Necesitas todo el grupo de color.';
      if (grp.some((j) => this.props[j].mortgaged)) return 'Hay propiedades hipotecadas en el grupo.';
      if (st.houses >= 5) return 'Ya tiene hotel.';
      if (grp.some((j) => this.props[j].houses < st.houses)) return 'Debes construir de forma pareja en el grupo.';
      if (p.money < sq.house) return 'No tienes suficiente dinero.';
      p.money -= sq.house; st.houses++;
      this.say(`🏗️ ${p.name} construye ${st.houses === 5 ? 'un hotel' : 'una casa'} en ${sq.name}.`, 'build', pi);
    } else if (a === 'sellhouse') {
      if (!grp || st.houses <= 0) return 'No hay edificios que vender.';
      if (grp.some((j) => this.props[j].houses > st.houses)) return 'Debes vender de forma pareja en el grupo.';
      p.money += sq.house / 2; st.houses--;
      this.say(`🔨 ${p.name} vende ${st.houses === 4 ? 'un hotel' : 'una casa'} de ${sq.name} por ${money(sq.house / 2)}.`, 'sell', pi);
    } else if (a === 'mortgage') {
      if (st.mortgaged) return 'Ya está hipotecada.';
      if (grp && grp.some((j) => this.props[j].houses > 0)) return 'Vende primero los edificios del grupo.';
      p.money += sq.mortgage; st.mortgaged = true;
      this.say(`🏦 ${p.name} hipoteca ${sq.name} y recibe ${money(sq.mortgage)}.`, 'mortgage', pi);
    } else {
      if (!st.mortgaged) return 'No está hipotecada.';
      const cost = Math.ceil(sq.mortgage * 1.1);
      if (p.money < cost) return `Necesitas ${money(cost)} para deshipotecar.`;
      p.money -= cost; st.mortgaged = false;
      this.say(`🏦 ${p.name} deshipoteca ${sq.name} por ${money(cost)}.`, 'mortgage', pi);
    }
    if (this.phase === 'debt') this.tryPayDebt();
    return null;
  }

  aBankrupt(pi) {
    if (pi !== this.turn || this.phase !== 'debt') return 'Solo puedes declararte en bancarrota si tienes una deuda.';
    const d = this.debt;
    this.eliminate(pi, d.each ? null : d.to);
    return null;
  }

  // ---------- subastas ----------
  aBid(pi, amount) {
    const a = this.auction;
    if (this.phase !== 'auction' || !a) return 'No hay ninguna subasta.';
    if (a.order[a.cur] !== pi) return 'No es tu turno de pujar.';
    if (!isInt(amount, 1e7) || amount <= a.bid) return `Debes pujar más de ${money(a.bid)}.`;
    if (amount > this.players[pi].money) return 'No tienes tanto dinero.';
    a.bid = amount; a.bidder = pi;
    this.say(`🔨 ${this.players[pi].name} puja ${money(amount)} por ${BOARD[a.square].name}.`, 'bid', pi);
    a.cur = (a.cur + 1) % a.order.length;
    this.auctionCheck();
    return null;
  }

  aPass(pi) {
    const a = this.auction;
    if (this.phase !== 'auction' || !a) return 'No hay ninguna subasta.';
    if (a.order[a.cur] !== pi) return 'No es tu turno de pujar.';
    this.say(`✋ ${this.players[pi].name} se retira de la subasta.`, 'info', pi);
    this.auctionRemove(pi);
    return null;
  }

  startAuction(idx) {
    const n = this.players.length;
    const order = [];
    for (let k = 1; k <= n; k++) {
      const j = (this.turn + k) % n;
      if (!this.players[j].bankrupt) order.push(j);
    }
    this.auction = { square: idx, order, cur: 0, bid: 0, bidder: null };
    this.buy = null;
    this.phase = 'auction';
    this.say(`🔨 Subasta de ${BOARD[idx].name}.`, 'auction');
    this.auctionCheck();
  }

  auctionRemove(pi) {
    const a = this.auction;
    const i = a.order.indexOf(pi);
    if (i < 0) return;
    a.order.splice(i, 1);
    if (i < a.cur) a.cur--;
    if (a.cur >= a.order.length) a.cur = 0;
    if (a.bidder === pi) { a.bidder = null; a.bid = 0; }
    this.auctionCheck();
  }

  auctionCheck() {
    const a = this.auction;
    if (!a) return;
    if (a.order.length === 0) {
      this.say(`Nadie puja: ${BOARD[a.square].name} queda sin dueño.`, 'info');
      this.auction = null; this.phase = 'moving'; this.settle();
      return;
    }
    if (a.order.length === 1 && a.bidder === a.order[0]) {
      const w = this.players[a.bidder];
      w.money -= a.bid;
      this.props[a.square].owner = a.bidder;
      this.say(`🏷️ ${w.name} gana la subasta y se queda con ${BOARD[a.square].name} por ${money(a.bid)}.`, 'buy', a.bidder);
      this.auction = null; this.phase = 'moving'; this.settle();
      return;
    }
    const actor = a.order[a.cur];
    if (actor === a.bidder) { a.cur = (a.cur + 1) % a.order.length; return this.auctionCheck(); }
    if (this.players[actor].money <= a.bid) {
      this.say(`✋ ${this.players[actor].name} no puede pujar más y se retira.`, 'info', actor);
      this.auctionRemove(actor);
    }
  }

  // ---------- tratos ----------
  checkTrade(t) {
    const A = this.players[t.from], B = this.players[t.to];
    if (A.bankrupt || B.bankrupt) return 'Uno de los jugadores ya no está en la partida.';
    const sides = [[t.give, t.from], [t.want, t.to]];
    for (const [side, owner] of sides) {
      const o = this.players[owner];
      for (const idx of side.props) {
        const st = this.props[idx];
        if (!st || st.owner !== owner) return 'Una de las propiedades ya no pertenece a su dueño.';
        if (this.groupHasHouses(idx)) return 'No se pueden intercambiar propiedades de un grupo con edificios. Vende las casas primero.';
      }
      if (side.cards > o.jailRefs.length) return `${o.name} no tiene tantas cartas de salir de la cárcel.`;
      if (side.cash > o.money) return `${o.name} no tiene tanto efectivo.`;
    }
    return null;
  }

  aTradeOffer(pi, d) {
    if (this.phase === 'auction') return 'No se puede negociar durante una subasta.';
    if (this.trade) return 'Ya hay un trato pendiente.';
    const to = d.to;
    if (!Number.isInteger(to) || to === pi || !this.players[to] || this.players[to].bankrupt) return 'Jugador inválido.';
    const side = (s) => ({
      cash: s && isInt(s.cash) ? s.cash : 0,
      props: s && Array.isArray(s.props) ? [...new Set(s.props.filter((x) => Number.isInteger(x)))].slice(0, 28) : [],
      cards: s && isInt(s.cards, 10) ? s.cards : 0,
    });
    const t = { id: ++this.tradeSeq, from: pi, to, give: side(d.give), want: side(d.want) };
    const empty = (s) => !s.cash && !s.props.length && !s.cards;
    if (empty(t.give) && empty(t.want)) return 'El trato está vacío.';
    const err = this.checkTrade(t);
    if (err) return err;
    this.trade = t;
    this.say(`🤝 ${this.players[pi].name} propone un trato a ${this.players[to].name}.`, 'trade', pi, to);
    return null;
  }

  aTradeAccept(pi) {
    const t = this.trade;
    if (!t || t.to !== pi) return 'No tienes ningún trato que aceptar.';
    const err = this.checkTrade(t);
    if (err) { this.trade = null; return err; }
    const A = this.players[t.from], B = this.players[t.to];
    const fee = (idx) => (this.props[idx].mortgaged ? Math.ceil(BOARD[idx].mortgage * 0.1) : 0);
    const feeA = t.want.props.reduce((s, i) => s + fee(i), 0); // A recibe lo que pide
    const feeB = t.give.props.reduce((s, i) => s + fee(i), 0); // B recibe lo que A da
    const newA = A.money - t.give.cash + t.want.cash - feeA;
    const newB = B.money + t.give.cash - t.want.cash - feeB;
    if (newA < 0 || newB < 0) return 'No alcanza el dinero para pagar el 10% de las propiedades hipotecadas que se reciben.';
    A.money = newA; B.money = newB;
    t.give.props.forEach((i) => { this.props[i].owner = t.to; });
    t.want.props.forEach((i) => { this.props[i].owner = t.from; });
    for (let k = 0; k < t.give.cards; k++) B.jailRefs.push(A.jailRefs.pop());
    for (let k = 0; k < t.want.cards; k++) A.jailRefs.push(B.jailRefs.pop());
    this.trade = null;
    this.say(`🤝 ${A.name} y ${B.name} cierran un trato.`, 'tradeok', t.from, t.to);
    if (this.phase === 'debt') this.tryPayDebt();
    return null;
  }

  // El receptor responde con una propuesta distinta que sustituye a la original.
  aTradeCounter(pi, d) {
    const old = this.trade;
    if (!old || old.to !== pi) return 'No hay ningún trato que contestar.';
    this.trade = null;
    const err = this.aTradeOffer(pi, { ...d, to: old.from });
    if (err) { this.trade = old; return err; }
    const last = this.log[this.log.length - 1];
    last.text = `🔁 ${this.players[pi].name} hace una contraoferta a ${this.players[old.from].name}.`;
    this.trade.counter = true;
    return null;
  }

  aTradeEnd(pi, cancel) {
    const t = this.trade;
    if (!t) return 'No hay ningún trato.';
    if (cancel ? t.from !== pi : t.to !== pi) return 'No puedes hacer eso.';
    this.trade = null;
    this.say(cancel ? `🤝 ${this.players[pi].name} cancela su propuesta.` : `🤝 ${this.players[pi].name} rechaza el trato.`, 'info', pi);
    return null;
  }

  // ---------- movimiento y casillas ----------
  collectGo(pi, exact) {
    const p = this.players[pi];
    const amount = exact && this.s.doubleGo ? GO_SALARY * 2 : GO_SALARY;
    p.money += amount;
    this.say(exact && this.s.doubleGo
      ? `💰 ${p.name} cae justo en la Salida y cobra ${money(amount)}.`
      : `💰 ${p.name} pasa por la Salida y cobra ${money(amount)}.`, 'go', pi);
  }

  moveAndLand(pi, steps) {
    const p = this.players[pi];
    const np = p.pos + steps;
    if (np >= 40) this.collectGo(pi, np % 40 === 0);
    p.pos = np % 40;
    this.land(pi);
  }

  advanceTo(pi, to, ctx) {
    const p = this.players[pi];
    if (to < p.pos) this.collectGo(pi, to === 0);
    p.pos = to;
    this.land(pi, ctx);
  }

  sendToJail(pi) {
    const p = this.players[pi];
    p.pos = JAIL_POS; p.inJail = true; p.jailTurns = 0;
    this.extraRoll = false;
    this.say(`🚔 ${p.name} va a la cárcel.`, 'jail', pi);
  }

  land(pi, ctx = {}) {
    const p = this.players[pi];
    const idx = p.pos, sq = BOARD[idx], st = this.props[idx];
    switch (sq.t) {
      case 'prop': case 'rail': case 'util': {
        if (st.owner === null) {
          this.phase = 'buy'; this.buy = idx;
          this.say(`📍 ${p.name} cae en ${sq.name} (libre por ${money(sq.price)}).`, 'land', pi);
          return;
        }
        if (st.owner === pi) { this.say(`📍 ${p.name} cae en ${sq.name}, que ya es suya.`, 'info', pi); return; }
        if (st.mortgaged) { this.say(`📍 ${p.name} cae en ${sq.name} (hipotecada): no paga alquiler.`, 'info', pi); return; }
        if (!this.s.jailRent && this.players[st.owner].inJail) {
          this.say(`📍 ${p.name} cae en ${sq.name}, pero su dueño está en la cárcel: no paga alquiler.`, 'info', pi);
          return;
        }
        let rent;
        if (sq.t === 'util' && ctx.utilTen) {
          const t = rnd(6) + rnd(6) + 2;
          rent = 10 * t;
          this.say(`🎲 ${p.name} tira ${t} para pagar la compañía.`, 'info', pi);
        } else {
          rent = this.rentFor(idx);
          if (ctx.railDouble) rent *= 2;
        }
        this.charge(pi, rent, st.owner, `alquiler de ${sq.name}`);
        return;
      }
      case 'tax':
        this.say(`📍 ${p.name} cae en ${sq.name}.`, 'info', pi);
        this.charge(pi, sq.amount, null, sq.name);
        return;
      case 'parking':
        if (this.s.parkingPot && this.pot > 0) {
          const won = this.pot;
          p.money += won; this.pot = 0;
          this.say(`🅿️ ¡${p.name} se lleva el bote del Parking: ${money(won)}!`, 'pot', pi);
        }
        return;
      case 'gotojail': this.sendToJail(pi); return;
      case 'chance': this.drawCard(pi, 'chance'); return;
      case 'chest': this.drawCard(pi, 'chest'); return;
      default: return; // salida, cárcel (de visita)
    }
  }

  drawCard(pi, deck) {
    const cards = deck === 'chance' ? CHANCE : CHEST;
    const order = this.decks[deck];
    const ci = order.shift();
    const c = cards[ci];
    const p = this.players[pi];
    this.lastCard = { deck, text: c.text, player: pi, n: ++this.cardSeq };
    this.say(`🃏 ${p.name} roba una carta de ${deck === 'chance' ? 'Suerte' : 'Fondo Común'}: «${c.text}»`, 'card', pi);
    if (c.k === 'jailcard') { p.jailRefs.push({ deck, ci }); return; }
    order.push(ci);
    switch (c.k) {
      case 'goto': this.advanceTo(pi, c.to); break;
      case 'nearest': {
        const list = c.type === 'rail' ? RAILS : UTILS;
        const to = list.find((i) => i > p.pos) ?? list[0];
        this.advanceTo(pi, to, c.type === 'rail' ? { railDouble: true } : { utilTen: true });
        break;
      }
      case 'gain':
        p.money += c.n;
        this.say(`💰 ${p.name} cobra ${money(c.n)}.`, 'gain', pi);
        break;
      case 'pay': this.charge(pi, c.n, null, 'carta'); break;
      case 'back': p.pos = (p.pos - c.n + 40) % 40; this.land(pi); break;
      case 'jail': this.sendToJail(pi); break;
      case 'repairs': {
        let h = 0, ho = 0;
        this.props.forEach((st) => { if (st && st.owner === pi) { if (st.houses === 5) ho++; else h += st.houses; } });
        const cost = h * c.house + ho * c.hotel;
        if (cost > 0) this.charge(pi, cost, null, 'reparaciones');
        else this.say(`${p.name} no tiene edificios: no paga nada.`, 'info', pi);
        break;
      }
      case 'payeach': this.chargeEach(pi, c.n, 'presidente de la junta'); break;
      default: break;
    }
  }

  // ---------- dinero y deudas ----------
  charge(pi, amount, to, reason, opts = {}) {
    const p = this.players[pi];
    if (amount <= 0) return true;
    if (p.money >= amount) {
      p.money -= amount;
      if (to !== null) this.players[to].money += amount;
      else this.toBank(amount);
      this.say(`💸 ${p.name} paga ${money(amount)}${to !== null ? ` a ${this.players[to].name}` : ''} (${reason}).`, to !== null ? 'rent' : 'pay', pi, to);
      return true;
    }
    this.phase = 'debt';
    this.debt = { player: pi, amount, to, reason, each: 0, then: opts.then || null };
    this.say(`⚠️ ${p.name} debe ${money(amount)} (${reason}) pero solo tiene ${money(p.money)}. Debe vender, hipotecar o declararse en bancarrota.`, 'debt', pi);
    return false;
  }

  chargeEach(pi, per, reason) {
    const p = this.players[pi];
    const others = this.alive().filter((i) => i !== pi);
    const total = per * others.length;
    if (!total) return true;
    if (p.money >= total) {
      p.money -= total;
      others.forEach((i) => { this.players[i].money += per; });
      this.say(`💸 ${p.name} paga ${money(per)} a cada jugador (${reason}).`, 'rent', pi);
      return true;
    }
    this.phase = 'debt';
    this.debt = { player: pi, amount: total, to: null, reason, each: per, then: null };
    this.say(`⚠️ ${p.name} debe ${money(total)} (${reason}) pero solo tiene ${money(p.money)}.`, 'debt', pi);
    return false;
  }

  tryPayDebt() {
    const d = this.debt;
    if (!d) return;
    const p = this.players[d.player];
    const total = this.debtTotal();
    if (p.money < total) return;
    p.money -= total;
    if (d.each) this.alive().filter((i) => i !== d.player).forEach((i) => { this.players[i].money += d.each; });
    else if (d.to !== null && !this.players[d.to].bankrupt) this.players[d.to].money += total;
    else this.toBank(total);
    this.say(`✅ ${p.name} salda su deuda de ${money(total)}.`, d.to !== null ? 'rent' : 'pay', d.player, d.to);
    this.debt = null;
    this.phase = 'moving';
    if (d.then && d.then.type === 'jailMove') {
      p.inJail = false; p.jailTurns = 0;
      this.moveAndLand(d.player, d.then.steps);
    }
    this.settle();
  }

  // Quiebra de un jugador. creditor = índice del acreedor o null (banco).
  eliminate(pi, creditor) {
    const p = this.players[pi];
    if (p.bankrupt) return;
    this.props.forEach((st, i) => {
      if (st && st.owner === pi && st.houses > 0) { p.money += st.houses * BOARD[i].house / 2; st.houses = 0; }
    });
    if (creditor !== null && creditor !== undefined && !this.players[creditor].bankrupt) {
      const c = this.players[creditor];
      c.money += p.money;
      this.props.forEach((st) => { if (st && st.owner === pi) st.owner = creditor; });
      c.jailRefs.push(...p.jailRefs);
      this.say(`💥 ${p.name} quiebra y entrega todo a ${c.name}.`, 'bankrupt', pi, creditor);
    } else {
      this.props.forEach((st) => { if (st && st.owner === pi) { st.owner = null; st.mortgaged = false; } });
      p.jailRefs.forEach((r) => this.decks[r.deck].push(r.ci));
      this.say(`💥 ${p.name} quiebra. Sus propiedades vuelven al banco.`, 'bankrupt', pi);
    }
    p.money = 0; p.jailRefs = []; p.bankrupt = true; p.inJail = false;
    this.outOrder.push(pi);
    if (this.trade && (this.trade.from === pi || this.trade.to === pi)) this.trade = null;
    const wasTurn = pi === this.turn;
    if (this.checkWinner()) return;
    if (wasTurn) {
      if (this.auction) this.say(`Se cancela la subasta de ${BOARD[this.auction.square].name}.`, 'info');
      this.auction = null; this.debt = null; this.buy = null;
      this.nextTurn();
    } else if (this.auction) {
      this.auctionRemove(pi);
    }
  }

  checkWinner() {
    const al = this.alive();
    if (al.length > 1) return false;
    this.winner = al.length ? al[0] : null;
    this.phase = 'over';
    this.debt = null; this.auction = null; this.buy = null; this.trade = null;
    if (this.winner !== null) this.say(`🏆 ¡${this.players[this.winner].name} gana la partida!`, 'win', this.winner);
    return true;
  }

  settle() {
    if (['buy', 'debt', 'auction', 'over'].includes(this.phase)) return;
    const p = this.players[this.turn];
    if (this.extraRoll && !p.inJail && !p.bankrupt) {
      this.phase = 'roll';
      this.say(`🎲 ${p.name} vuelve a tirar por sacar dobles.`, 'double', this.turn);
    } else {
      this.phase = 'end';
    }
  }

  nextTurn() {
    this.doubles = 0; this.extraRoll = false; this.buy = null;
    if (this.checkWinner()) return;
    const n = this.players.length;
    let i = this.turn;
    do { i = (i + 1) % n; } while (this.players[i].bankrupt);
    this.turn = i;
    this.turnCount++;
    this.phase = 'roll';
    const p = this.players[i];
    this.say(`➡️ Turno de ${p.name}${p.inJail ? ' (en la cárcel)' : ''}.`, 'turn', i);
  }

  // Patrimonio: efectivo + propiedades (hipotecadas a la mitad) + edificios.
  worth(pi) {
    let w = this.players[pi].money;
    this.props.forEach((st, i) => {
      if (!st || st.owner !== pi) return;
      w += st.mortgaged ? BOARD[i].mortgage : BOARD[i].price;
      if (st.houses) w += st.houses * BOARD[i].house;
    });
    return w;
  }

  pub() {
    return {
      id: this.id,
      settings: this.s,
      players: this.players.map((p, i) => ({
        name: p.name, piece: p.piece, color: p.color, emoji: p.emoji, money: p.money, pos: p.pos,
        inJail: p.inJail, jailTurns: p.jailTurns, jailCards: p.jailRefs.length, bankrupt: p.bankrupt,
        worth: p.bankrupt ? 0 : this.worth(i),
      })),
      props: this.props,
      turn: this.turn,
      turnCount: this.turnCount,
      phase: this.phase,
      dice: this.dice,
      rollSeq: this.rollSeq,
      doubles: this.doubles,
      buy: this.buy,
      auction: this.auction,
      debt: this.debt && { player: this.debt.player, amount: this.debtTotal(), to: this.debt.to, reason: this.debt.reason, each: this.debt.each },
      trade: this.trade,
      winner: this.winner,
      outOrder: this.outOrder,
      pot: this.pot,
      lastCard: this.lastCard,
      log: this.log,
    };
  }
}

module.exports = { Game, CHANCE, CHEST, PIECES, PCOLORS, cleanSettings, DEFAULTS, START_OPTIONS };
