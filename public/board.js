// Definición del tablero. Se comparte entre servidor (Node) y cliente (navegador).
(function (root) {
  'use strict';

  const GROUP_COLOR = {
    brown: '#955436', lightblue: '#aae0fa', pink: '#d93a96', orange: '#f7941d',
    red: '#ed1b24', yellow: '#fef200', green: '#1fb25a', darkblue: '#0072bb',
  };

  const P = (name, group, price, house, rent) => ({ t: 'prop', name, group, price, house, rent });

  const BOARD = [
    { t: 'go', name: 'Salida' },
    P('Calle Olivo', 'brown', 60, 50, [2, 10, 30, 90, 160, 250]),
    { t: 'chest', name: 'Fondo Común' },
    P('Calle Pinar', 'brown', 60, 50, [4, 20, 60, 180, 320, 450]),
    { t: 'tax', name: 'Impuesto sobre la renta', amount: 200 },
    { t: 'rail', name: 'Estación Norte', price: 200 },
    P('Av. Marina', 'lightblue', 100, 50, [6, 30, 90, 270, 400, 550]),
    { t: 'chance', name: 'Suerte' },
    P('Av. del Faro', 'lightblue', 100, 50, [6, 30, 90, 270, 400, 550]),
    P('Av. del Puerto', 'lightblue', 120, 50, [8, 40, 100, 300, 450, 600]),
    { t: 'jail', name: 'Cárcel' },
    P('Plaza Jazmín', 'pink', 140, 100, [10, 50, 150, 450, 625, 750]),
    { t: 'util', name: 'Central Eléctrica', price: 150 },
    P('Plaza Azahar', 'pink', 140, 100, [10, 50, 150, 450, 625, 750]),
    P('Plaza Magnolia', 'pink', 160, 100, [12, 60, 180, 500, 700, 900]),
    { t: 'rail', name: 'Estación Este', price: 200 },
    P('Paseo Cedro', 'orange', 180, 100, [14, 70, 200, 550, 750, 950]),
    { t: 'chest', name: 'Fondo Común' },
    P('Paseo Roble', 'orange', 180, 100, [14, 70, 200, 550, 750, 950]),
    P('Paseo Nogal', 'orange', 200, 100, [16, 80, 220, 600, 800, 1000]),
    { t: 'parking', name: 'Parking Gratis' },
    P('Gran Vía Sol', 'red', 220, 150, [18, 90, 250, 700, 875, 1050]),
    { t: 'chance', name: 'Suerte' },
    P('Gran Vía Luna', 'red', 220, 150, [18, 90, 250, 700, 875, 1050]),
    P('Gran Vía Estrella', 'red', 240, 150, [20, 100, 300, 750, 925, 1100]),
    { t: 'rail', name: 'Estación Sur', price: 200 },
    P('Rambla Oro', 'yellow', 260, 150, [22, 110, 330, 800, 975, 1150]),
    P('Rambla Plata', 'yellow', 260, 150, [22, 110, 330, 800, 975, 1150]),
    { t: 'util', name: 'Planta de Agua', price: 150 },
    P('Rambla Cobre', 'yellow', 280, 150, [24, 120, 360, 850, 1025, 1200]),
    { t: 'gotojail', name: 'Ve a la Cárcel' },
    P('Bulevar Norte', 'green', 300, 200, [26, 130, 390, 900, 1100, 1275]),
    P('Bulevar Sur', 'green', 300, 200, [26, 130, 390, 900, 1100, 1275]),
    { t: 'chest', name: 'Fondo Común' },
    P('Bulevar Este', 'green', 320, 200, [28, 150, 450, 1000, 1200, 1400]),
    { t: 'rail', name: 'Estación Oeste', price: 200 },
    { t: 'chance', name: 'Suerte' },
    P('Torre Zafiro', 'darkblue', 350, 200, [35, 175, 500, 1100, 1300, 1500]),
    { t: 'tax', name: 'Impuesto de lujo', amount: 100 },
    P('Torre Diamante', 'darkblue', 400, 200, [50, 200, 600, 1400, 1700, 2000]),
  ];

  const GROUPS = {};
  const RAILS = [];
  const UTILS = [];
  BOARD.forEach((sq, i) => {
    if (sq.price) sq.mortgage = sq.price / 2;
    if (sq.t === 'prop') (GROUPS[sq.group] = GROUPS[sq.group] || []).push(i);
    if (sq.t === 'rail') RAILS.push(i);
    if (sq.t === 'util') UTILS.push(i);
  });

  const api = { BOARD, GROUPS, RAILS, UTILS, GROUP_COLOR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MAG = api;
})(typeof self !== 'undefined' ? self : globalThis);
