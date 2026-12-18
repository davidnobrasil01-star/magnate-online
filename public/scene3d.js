// Escena 3D del tablero: Three.js, fichas, casas, dados y cámara cinemática.
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import * as Sound from './sound.js';

const { BOARD, GROUP_COLOR } = window.MAG;
const U = 12.2;          // tamaño del tablero en "unidades de casilla" (esquinas de 1.6)
const B = 24;            // tamaño del tablero en el mundo 3D
const K = B / U;
const FONT = 'Fredoka, "Segoe UI", system-ui, sans-serif';
const EMOJI = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
const PIECE_NAMES = ['Coche', 'Sombrero', 'Barco', 'Bota', 'Cohete', 'Peón'];
export { PIECE_NAMES };

// ---------- geometría del tablero ----------
const SIDES = {
  bottom: { out: [0, 1], along: [1, 0], yaw: 0 },
  left: { out: [-1, 0], along: [0, 1], yaw: -Math.PI / 2 },
  top: { out: [0, -1], along: [1, 0], yaw: Math.PI },
  right: { out: [1, 0], along: [0, 1], yaw: Math.PI / 2 },
};
const CORNER_THETA = { 0: Math.PI / 4, 10: -Math.PI / 4, 20: -3 * Math.PI / 4, 30: 3 * Math.PI / 4 };

function rc(i) {
  if (i === 0) return [11, 11, 'corner'];
  if (i < 10) return [11, 11 - i, 'bottom'];
  if (i === 10) return [11, 1, 'corner'];
  if (i < 20) return [11 - (i - 10), 1, 'left'];
  if (i === 20) return [1, 1, 'corner'];
  if (i < 30) return [1, 1 + (i - 20), 'top'];
  if (i === 30) return [1, 11, 'corner'];
  return [1 + (i - 30), 11, 'right'];
}
const span = (n) => (n === 1 ? [0, 1.6] : n === 11 ? [10.6, 12.2] : [1.6 + (n - 2), 1.6 + (n - 1)]);
const CELLS = BOARD.map((_, i) => {
  const [r, c, side] = rc(i);
  const [x0, x1] = span(c), [y0, y1] = span(r);
  return { i, r, c, side, x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
});
const RC_INDEX = new Map(CELLS.map((cl) => [cl.r * 100 + cl.c, cl.i]));
const toWorld = (bx, by, y = 0) => new THREE.Vector3((bx - U / 2) * K, y, (by - U / 2) * K);

function cellTheta(i) {
  if (i % 10 === 0) return CORNER_THETA[i];
  return SIDES[CELLS[i].side].yaw;
}

// Posición de una ficha dentro de su casilla (cada jugador tiene su hueco).
function spot(i, slot, jailed) {
  const cl = CELLS[i];
  if (i === 10) {
    if (jailed) {
      const off = [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22], [0, -0.05], [0, 0.4]][slot];
      return toWorld(1.03 + off[0], 11.17 + off[1]);
    }
    const vis = [[0.4, 11.98], [0.8, 11.98], [1.2, 11.98], [0.22, 11.55], [0.22, 11.15], [0.22, 10.8]][slot];
    return toWorld(vis[0], vis[1]);
  }
  if (cl.side === 'corner') {
    const a = [-0.38, 0, 0.38][slot % 3], o = slot < 3 ? -0.25 : 0.25;
    return toWorld(cl.cx + a, cl.cy + o);
  }
  const s = SIDES[cl.side];
  const a = slot % 2 ? 0.22 : -0.22, o = 0.18 + [-0.3, 0.1, 0.48][Math.floor(slot / 2)];
  return toWorld(cl.cx + s.along[0] * a + s.out[0] * o, cl.cy + s.along[1] * a + s.out[1] * o);
}

// ---------- texturas dibujadas ----------
function wrap(ctx, text, maxW) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
function lines(ctx, arr, y, lh) { arr.forEach((l, k) => ctx.fillText(l, 0, y + k * lh)); }

function drawBoardTexture(S) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const x = cv.getContext('2d');
  const u = S / U;
  x.fillStyle = '#d6ead6';
  x.fillRect(0, 0, S, S);

  // centro
  const g = x.createRadialGradient(S / 2, S / 2, u, S / 2, S / 2, 6 * u);
  g.addColorStop(0, '#e6f3e4'); g.addColorStop(1, '#c4dfc6');
  x.fillStyle = g;
  x.fillRect(1.6 * u, 1.6 * u, 9 * u, 9 * u);
  // logotipo en diagonal
  x.save();
  x.translate(S / 2, S / 2);
  x.rotate(-Math.PI / 4);
  const lw = 7.4 * u, lh = 1.55 * u;
  x.fillStyle = '#0b4d2c';
  x.strokeStyle = '#e9b949';
  x.lineWidth = u * 0.09;
  roundRect(x, -lw / 2, -lh / 2, lw, lh, u * 0.25); x.fill(); x.stroke();
  x.lineWidth = u * 0.025;
  roundRect(x, -lw / 2 + u * 0.12, -lh / 2 + u * 0.12, lw - u * 0.24, lh - u * 0.24, u * 0.18); x.stroke();
  x.fillStyle = '#ffffff';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `700 ${u * 1.05}px ${FONT}`;
  x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = u * 0.08; x.shadowOffsetY = u * 0.04;
  x.fillText('MAGNATE', 0, u * 0.05);
  x.shadowColor = 'transparent';
  x.font = `${u * 0.75}px ${EMOJI}`;
  x.fillText('🎩', 0, -lh / 2 - u * 0.55);
  x.fillStyle = '#0b4d2c';
  x.font = `600 ${u * 0.28}px ${FONT}`;
  x.fillText('EL JUEGO DE COMPRAR, CONSTRUIR Y COBRAR', 0, lh / 2 + u * 0.38);
  x.restore();
  // huecos de los mazos
  deckSlot(x, u, 4.1, 4.1, '#f08a24', '?', 'SUERTE');
  deckSlot(x, u, 8.1, 8.1, '#2f8fd8', '💰', 'FONDO COMÚN');

  CELLS.forEach((cl) => drawCell(x, cl, u));
  x.strokeStyle = '#163222';
  x.lineWidth = u * 0.04;
  x.strokeRect(1.6 * u, 1.6 * u, 9 * u, 9 * u);
  x.strokeRect(u * 0.01, u * 0.01, S - u * 0.02, S - u * 0.02);
  return cv;
}

function roundRect(x, a, b, w, h, r) {
  x.beginPath();
  x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r);
  x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
}

function deckSlot(x, u, cx, cy, color, icon, label) {
  x.save();
  x.translate(cx * u, cy * u);
  x.rotate(-Math.PI / 4);
  x.setLineDash([u * 0.12, u * 0.08]);
  x.strokeStyle = color; x.lineWidth = u * 0.05;
  roundRect(x, -1.35 * u, -0.9 * u, 2.7 * u, 1.8 * u, u * 0.15); x.stroke();
  x.setLineDash([]);
  x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `700 ${u * 0.24}px ${FONT}`;
  x.fillText(label, 0, 1.15 * u);
  x.restore();
}

function drawCell(x, cl, u) {
  const sq = BOARD[cl.i];
  const corner = cl.side === 'corner';
  x.save();
  x.translate(cl.cx * u, cl.cy * u);
  x.rotate(corner ? -cellTheta(cl.i) + (cl.i === 0 ? 0 : 0) : SIDES[cl.side].yaw * -1);
  // el texto "mira" hacia fuera del tablero: lo giramos según el lado
  x.restore();
  x.save();
  x.translate(cl.cx * u, cl.cy * u);
  const rot = corner ? { 0: -Math.PI / 4, 10: Math.PI / 4, 20: 3 * Math.PI / 4, 30: -3 * Math.PI / 4 }[cl.i]
    : { bottom: 0, left: Math.PI / 2, top: Math.PI, right: -Math.PI / 2 }[cl.side];
  const w = corner ? 1.6 * u : u, h = 1.6 * u;
  if (!corner) {
    x.rotate(rot);
    x.fillStyle = '#f5faf1';
    x.fillRect(-w / 2, -h / 2, w, h);
  } else {
    x.fillStyle = '#f5faf1';
    x.fillRect(-h / 2, -h / 2, h, h);
  }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const ink = '#13261a';
  const name = (fs, y, maxLines = 3) => {
    x.fillStyle = ink;
    x.font = `600 ${fs}px ${FONT}`;
    const ls = wrap(x, sq.name.toUpperCase(), w * 0.86).slice(0, maxLines);
    lines(x, ls, y, fs * 1.05);
    return ls.length;
  };
  const price = (txt) => { x.fillStyle = ink; x.font = `500 ${u * 0.15}px ${FONT}`; x.fillText(txt, 0, h / 2 - u * 0.17); };
  const icon = (e, y, size) => { x.font = `${size}px ${EMOJI}`; x.fillText(e, 0, y); };

  if (corner) {
    drawCorner(x, cl.i, u, rot);
  } else if (sq.t === 'prop') {
    const bh = h * 0.26;
    x.fillStyle = GROUP_COLOR[sq.group];
    x.fillRect(-w / 2, -h / 2, w, bh);
    x.fillStyle = 'rgba(255,255,255,.25)';
    x.fillRect(-w / 2, -h / 2, w, bh * 0.18);
    x.strokeStyle = ink; x.lineWidth = u * 0.02;
    x.beginPath(); x.moveTo(-w / 2, -h / 2 + bh); x.lineTo(w / 2, -h / 2 + bh); x.stroke();
    name(u * 0.135, -h / 2 + bh + u * 0.2);
    price(`$${sq.price}`);
  } else if (sq.t === 'rail') {
    name(u * 0.13, -h / 2 + u * 0.2, 2);
    icon('🚂', u * 0.05, u * 0.42);
    price(`$${sq.price}`);
  } else if (sq.t === 'util') {
    name(u * 0.13, -h / 2 + u * 0.2, 2);
    icon(cl.i === 12 ? '💡' : '🚰', u * 0.08, u * 0.42);
    price(`$${sq.price}`);
  } else if (sq.t === 'chance') {
    x.fillStyle = '#c2410c'; x.font = `700 ${u * 0.16}px ${FONT}`;
    x.fillText('SUERTE', 0, -h / 2 + u * 0.22);
    x.font = `700 ${u * 0.85}px ${FONT}`;
    x.lineWidth = u * 0.05; x.strokeStyle = '#7c2d12';
    x.strokeText('?', 0, u * 0.12); x.fillStyle = '#f97316'; x.fillText('?', 0, u * 0.12);
  } else if (sq.t === 'chest') {
    x.fillStyle = '#1d4ed8'; x.font = `700 ${u * 0.14}px ${FONT}`;
    lines(x, ['FONDO', 'COMÚN'], -h / 2 + u * 0.2, u * 0.16);
    icon('💰', u * 0.18, u * 0.5);
  } else if (sq.t === 'tax') {
    name(u * 0.13, -h / 2 + u * 0.2, 3);
    icon(cl.i === 4 ? '💸' : '💎', u * 0.15, u * 0.4);
    price(`PAGA $${sq.amount}`);
  }
  x.restore();
  // borde de la casilla
  x.strokeStyle = '#163222';
  x.lineWidth = u * 0.025;
  x.strokeRect(cl.x0 * u, cl.y0 * u, (cl.x1 - cl.x0) * u, (cl.y1 - cl.y0) * u);
}

function drawCorner(x, i, u, rot) {
  const s = 1.6 * u;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  if (i === 10) { // cárcel: celda interior + franja "de visita"
    x.fillStyle = '#f59e0b';
    x.fillRect(-s / 2 + 0.45 * u, -s / 2, s - 0.45 * u, s - 0.45 * u);
    x.strokeStyle = '#1f2937'; x.lineWidth = u * 0.035;
    for (let k = 1; k < 6; k++) {
      const xx = -s / 2 + 0.45 * u + k * ((s - 0.45 * u) / 6);
      x.beginPath(); x.moveTo(xx, -s / 2); x.lineTo(xx, s / 2 - 0.45 * u); x.stroke();
    }
    x.strokeRect(-s / 2 + 0.45 * u, -s / 2, s - 0.45 * u, s - 0.45 * u);
    x.save();
    x.translate(0.22 * u, -0.22 * u); x.rotate(Math.PI / 4);
    x.fillStyle = '#fff'; x.strokeStyle = '#1f2937'; x.lineWidth = u * 0.05;
    x.font = `700 ${u * 0.22}px ${FONT}`;
    x.strokeText('CÁRCEL', 0, 0); x.fillText('CÁRCEL', 0, 0);
    x.restore();
    x.fillStyle = '#13261a'; x.font = `700 ${u * 0.15}px ${FONT}`;
    x.fillText('DE VISITA', 0.2 * u, s / 2 - 0.2 * u);
    x.save(); x.rotate(Math.PI / 2); x.fillText('DE VISITA', -0.2 * u, s / 2 - 0.2 * u); x.restore();
    return;
  }
  x.rotate(rot);
  if (i === 0) {
    x.fillStyle = '#13261a'; x.font = `600 ${u * 0.14}px ${FONT}`;
    x.fillText('COBRA $200', 0, -0.42 * u);
    x.fillText('AL PASAR', 0, -0.26 * u);
    x.fillStyle = '#dc2626'; x.font = `700 ${u * 0.42}px ${FONT}`;
    x.lineWidth = u * 0.04; x.strokeStyle = '#7f1d1d';
    x.strokeText('SALIDA', 0, 0.08 * u); x.fillText('SALIDA', 0, 0.08 * u);
    // flecha en el sentido de la marcha
    x.fillStyle = '#dc2626';
    x.beginPath();
    x.moveTo(-0.55 * u, 0.48 * u); x.lineTo(-0.25 * u, 0.33 * u); x.lineTo(-0.25 * u, 0.43 * u);
    x.lineTo(0.5 * u, 0.43 * u); x.lineTo(0.5 * u, 0.53 * u); x.lineTo(-0.25 * u, 0.53 * u);
    x.lineTo(-0.25 * u, 0.63 * u); x.closePath(); x.fill();
  } else if (i === 20) {
    x.font = `${u * 0.55}px ${EMOJI}`; x.fillText('🅿️', 0, -0.05 * u);
    x.fillStyle = '#13261a'; x.font = `700 ${u * 0.18}px ${FONT}`;
    x.fillText('PARKING', 0, -0.5 * u); x.fillText('GRATIS', 0, 0.45 * u);
  } else if (i === 30) {
    x.font = `${u * 0.55}px ${EMOJI}`; x.fillText('👮', 0, 0);
    x.fillStyle = '#13261a'; x.font = `700 ${u * 0.17}px ${FONT}`;
    x.fillText('VE A LA', 0, -0.5 * u); x.fillText('CÁRCEL', 0, 0.48 * u);
  }
}

function canvasTex(cv, renderer) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function woodTexture(renderer) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1024;
  const x = cv.getContext('2d');
  x.fillStyle = '#5b3a22'; x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * 1024;
    x.strokeStyle = `rgba(${30 + Math.random() * 40},${15 + Math.random() * 20},5,${0.08 + Math.random() * 0.18})`;
    x.lineWidth = 1 + Math.random() * 4;
    x.beginPath(); x.moveTo(0, y);
    for (let xx = 0; xx <= 1024; xx += 64) x.lineTo(xx, y + Math.sin(xx / 120 + i) * 6 + (Math.random() - 0.5) * 3);
    x.stroke();
  }
  const t = canvasTex(cv, renderer);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  return t;
}

function dieFace(n, renderer) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const x = cv.getContext('2d');
  x.fillStyle = '#fbfaf5'; x.fillRect(0, 0, 256, 256);
  const P = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] }[n];
  P.forEach(([a, b]) => {
    const g = x.createRadialGradient(64 + a * 64 - 6, 64 + b * 64 - 6, 2, 64 + a * 64, 64 + b * 64, 24);
    g.addColorStop(0, n === 1 ? '#ef4444' : '#374151'); g.addColorStop(1, n === 1 ? '#991b1b' : '#0b0f19');
    x.fillStyle = g;
    x.beginPath(); x.arc(64 + a * 64, 64 + b * 64, n === 1 ? 30 : 22, 0, Math.PI * 2); x.fill();
  });
  return canvasTex(cv, renderer);
}

function textPlaneTexture(renderer, draw, w = 256, h = 410) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  return canvasTex(cv, renderer);
}

// ---------- fichas ----------
function pieceMesh(kind, color) {
  const metal = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, metalness: 0.92, roughness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2f38, metalness: 0.6, roughness: 0.35 });
  const col = new THREE.MeshStandardMaterial({ color, metalness: 0.35, roughness: 0.35, emissive: new THREE.Color(color).multiplyScalar(0.18) });
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.4, 0.09, 40), col);
  base.position.y = 0.045;
  g.add(base);
  const b = new THREE.Group();
  b.position.y = 0.09;
  g.add(b);
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); b.add(m); return m; };
  switch (kind) {
    case 0: { // coche
      add(new RoundedBoxGeometry(0.8, 0.2, 0.4, 3, 0.07), metal, 0, 0.2, 0);
      add(new RoundedBoxGeometry(0.42, 0.18, 0.34, 3, 0.07), metal, -0.06, 0.36, 0);
      const wg = new THREE.CylinderGeometry(0.1, 0.1, 0.08, 20);
      [[-0.25, -0.19], [0.25, -0.19], [-0.25, 0.19], [0.25, 0.19]].forEach(([a, c]) => { add(wg, dark, a, 0.1, c).rotation.x = Math.PI / 2; });
      add(new THREE.SphereGeometry(0.035, 12, 8), col, 0.41, 0.24, 0.1);
      add(new THREE.SphereGeometry(0.035, 12, 8), col, 0.41, 0.24, -0.1);
      break;
    }
    case 1: { // sombrero de copa
      add(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 40), metal, 0, 0.02, 0);
      add(new THREE.CylinderGeometry(0.22, 0.24, 0.55, 40), metal, 0, 0.31, 0);
      add(new THREE.CylinderGeometry(0.245, 0.245, 0.09, 40), dark, 0, 0.1, 0);
      break;
    }
    case 2: { // barco
      const sh = new THREE.Shape();
      sh.moveTo(-0.38, 0); sh.lineTo(0.28, 0); sh.lineTo(0.46, 0.2); sh.lineTo(-0.44, 0.2); sh.closePath();
      const hull = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
      hull.translate(0, 0, -0.15);
      add(hull, metal, 0, 0, 0);
      add(new RoundedBoxGeometry(0.36, 0.16, 0.24, 2, 0.04), metal, -0.06, 0.29, 0);
      add(new THREE.CylinderGeometry(0.045, 0.05, 0.24, 16), col, -0.12, 0.47, 0);
      add(new THREE.CylinderGeometry(0.045, 0.05, 0.2, 16), col, 0.04, 0.45, 0);
      break;
    }
    case 3: { // bota
      add(new RoundedBoxGeometry(0.24, 0.52, 0.26, 3, 0.06), metal, -0.13, 0.34, 0);
      add(new RoundedBoxGeometry(0.52, 0.18, 0.27, 3, 0.07), metal, 0.03, 0.1, 0);
      add(new THREE.CylinderGeometry(0.16, 0.16, 0.07, 24), dark, -0.13, 0.6, 0).scale.set(1, 1, 0.9);
      add(new RoundedBoxGeometry(0.16, 0.06, 0.28, 2, 0.02), dark, -0.13, 0.03, 0);
      break;
    }
    case 4: { // cohete
      const pts = [[0, 0.08], [0.13, 0.08], [0.17, 0.25], [0.17, 0.5], [0.13, 0.66], [0.07, 0.78], [0, 0.84]].map(([a, c]) => new THREE.Vector2(a, c));
      add(new THREE.LatheGeometry(pts, 32), metal);
      add(new THREE.SphereGeometry(0.06, 16, 12), col, 0, 0.5, 0.16);
      for (let k = 0; k < 3; k++) {
        const f = add(new THREE.BoxGeometry(0.03, 0.24, 0.16), col);
        const ang = (k * Math.PI * 2) / 3;
        f.position.set(Math.sin(ang) * 0.16, 0.2, Math.cos(ang) * 0.16);
        f.rotation.y = ang + Math.PI / 2;
      }
      add(new THREE.CylinderGeometry(0.08, 0.11, 0.09, 20), dark, 0, 0.05, 0);
      break;
    }
    default: { // peón
      const pts = [[0, 0], [0.3, 0], [0.3, 0.05], [0.24, 0.09], [0.2, 0.13], [0.13, 0.21], [0.1, 0.44], [0.18, 0.47], [0.18, 0.51], [0.09, 0.54], [0, 0.54]].map(([a, c]) => new THREE.Vector2(a, c));
      add(new THREE.LatheGeometry(pts, 36), metal);
      add(new THREE.SphereGeometry(0.15, 28, 20), metal, 0, 0.66, 0);
    }
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

function houseMesh(hotel) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: hotel ? 0xdc2626 : 0x16a34a, roughness: 0.45, metalness: 0.05 });
  const roof = new THREE.MeshStandardMaterial({ color: hotel ? 0x991b1b : 0x166534, roughness: 0.5 });
  if (hotel) {
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.34, 0.4, 2, 0.04), mat);
    body.position.y = 0.17;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.28, 0.2, 4, 1), roof);
    top.scale.set(1.9, 1, 0.85); top.rotation.y = Math.PI / 4; top.position.y = 0.44;
    g.add(body, top);
  } else {
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.22, 0.3, 2, 0.03), mat);
    body.position.y = 0.11;
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.18, 4), roof);
    top.rotation.y = Math.PI / 4; top.position.y = 0.31;
    g.add(body, top);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

const ease = (t) => 1 - Math.pow(1 - t, 3);
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const angLerp = (a, b, f) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * f; };

// ---------- escena ----------
export class Board3D {
  constructor(container, { onCellClick } = {}) {
    this.container = container;
    this.onCellClick = onCellClick || (() => {});
    this.mobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, this.mobile ? 1.75 : 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    container.appendChild(r.domElement);

    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b1220');
    scene.fog = new THREE.Fog('#0b1220', 90, 190);
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.5, 300);
    this.controls = new OrbitControls(this.camera, r.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 9, maxDistance: 105, maxPolarAngle: 1.3, minPolarAngle: 0.15, enablePan: true, panSpeed: 0.6 });
    this.controls.addEventListener('start', () => { this.userActive = true; });
    this.controls.addEventListener('end', () => { this.userActive = false; this.userUntil = performance.now() + 6000; });

    // luces
    scene.add(new THREE.HemisphereLight(0xfff7e8, 0x1b2a44, 0.55));
    const sun = this.sun = new THREE.DirectionalLight(0xfff3dd, 2.1);
    sun.position.set(11, 32, 15);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 5, far: 70 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x88aaff, 0.5);
    rim.position.set(-20, 12, -18);
    scene.add(rim);

    // mesa y tablero
    const table = new THREE.Mesh(new THREE.CircleGeometry(70, 64), new THREE.MeshStandardMaterial({ map: woodTexture(r), roughness: 0.75 }));
    table.rotation.x = -Math.PI / 2; table.position.y = -0.55; table.receiveShadow = true;
    scene.add(table);
    const frame = new THREE.Mesh(new RoundedBoxGeometry(B + 1, 0.55, B + 1, 3, 0.18), new THREE.MeshStandardMaterial({ color: 0x0f3d24, roughness: 0.55, metalness: 0.1 }));
    frame.position.y = -0.27; frame.castShadow = true; frame.receiveShadow = true;
    scene.add(frame);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(B + 0.3, 0.02, B + 0.3), new THREE.MeshStandardMaterial({ color: 0xe9b949, metalness: 0.8, roughness: 0.3 }));
    trim.position.y = 0.0; scene.add(trim);
    const S = Math.min(r.capabilities.maxTextureSize, this.mobile ? 2048 : 4096);
    this.boardCanvasSize = S;
    this.boardTex = canvasTex(drawBoardTexture(S), r);
    const top = this.boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(B, B), new THREE.MeshStandardMaterial({ map: this.boardTex, roughness: 0.82, metalness: 0 }));
    top.rotation.x = -Math.PI / 2; top.position.y = 0.015; top.receiveShadow = true;
    scene.add(top);
    document.fonts && document.fonts.ready.then(() => {
      Promise.all(['500', '600', '700'].map((w) => document.fonts.load(`${w} 40px Fredoka`))).then(() => {
        this.boardTex.image = drawBoardTexture(S);
        this.boardTex.needsUpdate = true;
      });
    });

    // mazos de cartas
    this.decks = {};
    [['chance', 4.1, '#f08a24', '?'], ['chest', 8.1, '#2f8fd8', '💰']].forEach(([key, c, color, sym]) => {
      const tex = textPlaneTexture(r, (x, w, h) => {
        x.fillStyle = color; x.fillRect(0, 0, w, h);
        x.strokeStyle = '#fff'; x.lineWidth = 10; x.strokeRect(14, 14, w - 28, h - 28);
        x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.font = sym === '?' ? `700 220px ${FONT}` : `170px ${EMOJI}`;
        x.fillText(sym, w / 2, h / 2 + 8);
      }, 384, 256);
      const side = new THREE.MeshStandardMaterial({ color: 0xf6f1e4, roughness: 0.8 });
      const topM = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.32, 1.66), [side, side, topM, side, side, side]);
      deck.position.copy(toWorld(c, c, 0.17));
      deck.rotation.y = Math.PI / 4;
      deck.castShadow = true; deck.receiveShadow = true;
      scene.add(deck);
      this.decks[key] = { mesh: deck, topM, side };
    });

    // capas por casilla: dueño, hipoteca, casas
    this.cellFx = BOARD.map((sq, i) => this.makeCellFx(i));
    this.hover = this.makeCellPlane(0, 0xffffff, 0.28, 0.03);
    this.hover.visible = false;
    this.landFx = this.makeCellPlane(0, 0xffe066, 0.5, 0.032);
    this.landFx.visible = false;

    // dados
    const faces = [1, 6, 2, 5, 3, 4].map((n) => new THREE.MeshStandardMaterial({ map: dieFace(n, r), roughness: 0.35, metalness: 0.02 }));
    this.dice = [0, 1].map((k) => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.95, 0.95, 4, 0.14), faces);
      m.castShadow = true;
      m.position.set(k ? 1.1 : -1.1, 0.49, 1.6 + k * 0.3);
      scene.add(m);
      return m;
    });
    this.diceRest = [new THREE.Vector3(-1.1, 0.49, 1.7), new THREE.Vector3(1.1, 0.49, 2.1)];

    this.tokens = [];
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.6, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.03; this.ring.visible = false;
    scene.add(this.ring);

    this.tweens = [];
    this.particles = [];
    this.gameId = null;
    this.mode = 'home';
    this.autoCam = localStorage.getItem('mg_autocam') !== '0';
    this.cam = { target: new THREE.Vector3(), r: 34, phi: 0.92, theta: 0 };
    this.want = { target: new THREE.Vector3(), r: 34, phi: 0.92, theta: 0 };
    this.focusUntil = 0;
    this.homeSpin = 0;
    this.applyCam();

    // interacción con casillas
    this.ray = new THREE.Raycaster();
    this.ptr = new THREE.Vector2();
    let down = null;
    r.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; Sound.unlock(); });
    r.domElement.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      const i = this.pick(e);
      if (i !== null && this.mode === 'game') { Sound.play('click'); this.onCellClick(i); }
    });
    r.domElement.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || this.mode !== 'game') return;
      const i = this.pick(e);
      if (i !== this.hoverIdx) {
        this.hoverIdx = i;
        if (i === null || !BOARD[i].price) { this.hover.visible = false; r.domElement.style.cursor = ''; return; }
        this.placeCellPlane(this.hover, i);
        this.hover.visible = true;
        r.domElement.style.cursor = 'pointer';
      }
    });

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.controls.enabled = false;
    this.demo();
    this.last = performance.now();
    r.setAnimationLoop(() => this.frame());
  }

  // ---------- planos por casilla ----------
  makeCellPlane(i, color, opacity, y, map) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, map: map || null }));
    m.rotation.order = 'YXZ';
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    this.placeCellPlane(m, i);
    this.scene.add(m);
    return m;
  }
  placeCellPlane(m, i, inset = 0.03) {
    const cl = CELLS[i];
    const corner = cl.side === 'corner';
    const w = corner ? 1.6 : 1, h = 1.6;
    m.scale.set((w - inset) * K, (h - inset) * K, 1);
    m.rotation.y = corner ? 0 : SIDES[cl.side].yaw;
    const p = toWorld(cl.cx, cl.cy, m.position.y);
    m.position.set(p.x, m.position.y, p.z);
  }
  makeCellFx(i) {
    const sq = BOARD[i];
    if (!sq.price) return null;
    if (!this.mortTex) {
      this.mortTex = textPlaneTexture(this.renderer, (x, w, h) => {
        x.fillStyle = 'rgba(15,18,28,0.62)'; x.fillRect(0, 0, w, h);
        x.save(); x.translate(w / 2, h / 2); x.rotate(-Math.PI / 2.6);
        x.fillStyle = '#ff6b6b'; x.font = `700 46px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText('HIPOTECADA', 0, 0); x.restore();
      });
    }
    const tint = this.makeCellPlane(i, 0xffffff, 0.2, 0.02);
    tint.visible = false;
    const strip = this.makeCellPlane(i, 0xffffff, 1, 0.022);
    const cl = CELLS[i], s = SIDES[cl.side];
    strip.scale.set(0.97 * K, 0.13 * K, 1);
    const sp = toWorld(cl.cx + s.out[0] * 0.72, cl.cy + s.out[1] * 0.72, 0.022);
    strip.position.set(sp.x, 0.022, sp.z);
    strip.visible = false;
    const mort = this.makeCellPlane(i, 0xffffff, 1, 0.026, this.mortTex);
    mort.visible = false;
    const houses = new THREE.Group();
    houses.rotation.y = s.yaw;
    const hp = toWorld(cl.cx - s.out[0] * 0.59, cl.cy - s.out[1] * 0.59, 0.015);
    houses.position.copy(hp);
    this.scene.add(houses);
    return { tint, strip, mort, houses, owner: undefined, mortgaged: false, count: 0 };
  }

  pick(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ptr.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.ptr, this.camera);
    const hit = this.ray.intersectObject(this.boardMesh)[0];
    if (!hit) return null;
    const bx = hit.point.x / K + U / 2, by = hit.point.z / K + U / 2;
    if (bx < 0 || by < 0 || bx > U || by > U) return null;
    const col = bx < 1.6 ? 1 : bx >= 10.6 ? 11 : 2 + Math.floor(bx - 1.6);
    const row = by < 1.6 ? 1 : by >= 10.6 ? 11 : 2 + Math.floor(by - 1.6);
    const i = RC_INDEX.get(row * 100 + col);
    return i === undefined ? null : i;
  }

  // ---------- cámara ----------
  overview() {
    const a = this.aspect || 1.6;
    const portrait = a < 0.9;
    return { target: new THREE.Vector3(0, 0, portrait ? 1.5 : 0.8), r: a >= 1 ? Math.max(40, 66 - a * 11) : Math.min(100, 44 / a), phi: portrait ? 0.55 : 0.82, theta: this.seatTheta || 0 };
  }
  setWant(w) { Object.assign(this.want, { r: w.r, phi: w.phi, theta: w.theta }); this.want.target.copy(w.target); }
  focusCell(i, ms = 1600, r = 13) {
    this.setWant({ target: toWorld(CELLS[i].cx, CELLS[i].cy), r, phi: 0.78, theta: cellTheta(i) });
    this.focusUntil = performance.now() + ms;
  }
  resetCamera() { this.userUntil = 0; this.userActive = false; this.focusUntil = 0; this.setWant(this.overview()); this.syncFromCamera(); }
  setAutoCam(on) { this.autoCam = on; localStorage.setItem('mg_autocam', on ? '1' : '0'); if (on) this.resetCamera(); }
  syncFromCamera() {
    const off = this.camera.position.clone().sub(this.controls.target);
    const s = new THREE.Spherical().setFromVector3(off);
    this.cam.target.copy(this.controls.target);
    Object.assign(this.cam, { r: s.radius, phi: s.phi, theta: s.theta });
  }
  applyCam() {
    const c = this.cam;
    const off = new THREE.Vector3().setFromSpherical(new THREE.Spherical(c.r, c.phi, c.theta));
    this.camera.position.copy(c.target).add(off);
    this.controls.target.copy(c.target);
    this.camera.lookAt(c.target);
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.aspect = w / h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = this.aspect;
    // desplaza el centro de la vista para que el tablero quede en el hueco libre entre paneles
    const ins = this.insets || { left: 0, right: 0, top: 0, bottom: 0 };
    const ox = (ins.right - ins.left) / 2, oy = (ins.bottom - ins.top) / 2;
    if (ox || oy) this.camera.setViewOffset(w, h, ox, oy, w, h); else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    if (!this.busyCam()) this.setWant(this.overview());
  }
  setInsets(ins) { this.insets = ins; this.resize(); }
  busyCam() { return performance.now() < this.focusUntil || this.moving; }

  // ---------- bucle ----------
  frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.tweens = this.tweens.filter((tw) => {
      const t = Math.min(1, Math.max(0, (now - tw.start) / tw.dur));
      if (now >= tw.start) tw.fn(t, dt);
      if (t >= 1) { tw.done && tw.done(); return false; }
      return true;
    });
    this.particles = this.particles.filter((p) => {
      p.life -= dt;
      p.v.y -= 14 * dt;
      p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += p.spin * dt; p.m.rotation.z += p.spin * 0.7 * dt;
      if (p.m.position.y < 0.05) { p.m.position.y = 0.05; p.v.multiplyScalar(0.4); p.v.y = Math.abs(p.v.y) * 0.5; }
      p.m.material.opacity = Math.min(1, p.life * 2);
      if (p.life <= 0) { this.scene.remove(p.m); return false; }
      return true;
    });
    // anillo del turno
    if (this.ring.visible && this.ringFollow) {
      this.ring.position.x = this.ringFollow.position.x; this.ring.position.z = this.ringFollow.position.z;
      const s = 1 + Math.sin(now / 260) * 0.08;
      this.ring.scale.set(s, s, s);
    }
    if (this.landFx.visible) this.landFx.material.opacity = 0.25 + Math.sin(now / 120) * 0.2;

    // cámara
    const free = !this.autoCam || this.userActive || now < (this.userUntil || 0);
    if (this.mode === 'home') {
      this.homeSpin += dt * 0.07;
      this.setWant({ target: new THREE.Vector3(0, 0, 0), r: Math.min(85, Math.max(30, 36 / Math.min(this.aspect, 1.3))), phi: 0.88, theta: this.homeSpin });
    } else if (!this.busyCam() && !free) {
      const o = this.overview();
      o.theta += Math.sin(now / 9000) * 0.12; // respiración suave
      this.setWant(o);
    }
    if (free && this.mode === 'game') {
      this.controls.update();
      this.syncFromCamera();
    } else {
      const f = 1 - Math.exp(-dt * (this.moving ? 3.2 : 2.2));
      this.cam.target.lerp(this.want.target, f);
      this.cam.r += (this.want.r - this.cam.r) * f;
      this.cam.phi += (this.want.phi - this.cam.phi) * f;
      this.cam.theta = angLerp(this.cam.theta, this.want.theta, this.mode === 'home' ? 1 : f);
      this.applyCam();
    }
    this.renderer.render(this.scene, this.camera);
  }

  tween(dur, fn, delay = 0, done) { this.tweens.push({ start: performance.now() + delay, dur: Math.max(1, dur), fn, done }); }

  // ---------- efectos ----------
  coins(i, n = 14, color = 0xf5c542) {
    if (document.hidden) return;
    const p = toWorld(CELLS[i].cx, CELLS[i].cy, 0.6);
    const geo = this.coinGeo || (this.coinGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.035, 18));
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, metalness: 0.9, roughness: 0.25, transparent: true }));
      m.position.copy(p);
      m.castShadow = true;
      this.scene.add(m);
      const a = Math.random() * Math.PI * 2;
      this.particles.push({ m, v: new THREE.Vector3(Math.cos(a) * (1 + Math.random() * 2), 5 + Math.random() * 4, Math.sin(a) * (1 + Math.random() * 2)), spin: 6 + Math.random() * 10, life: 1.3 + Math.random() * 0.5 });
    }
  }

  rollDice(values, instant) {
    const qFace = {
      1: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)),
      6: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -Math.PI / 2)),
      2: new THREE.Quaternion(),
      5: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0)),
      3: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)),
      4: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
    };
    const DUR = 1150;
    this.dice.forEach((d, k) => {
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 1.2);
      const target = yaw.multiply(qFace[values[k]]);
      const end = new THREE.Vector3((k ? 1 : -1) * (0.9 + Math.random() * 0.6), 0.49, 1.2 + Math.random() * 1.6);
      if (instant) { d.quaternion.copy(target); d.position.copy(end); return; }
      const camDir = this.camera.position.clone().setY(0).normalize();
      const start = camDir.multiplyScalar(9).add(new THREE.Vector3((k ? 1 : -1) * 1.2, 4.5, 0));
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const spins = (5 + Math.random() * 4) * Math.PI;
      let lastB = -1;
      this.tween(DUR, (t) => {
        const e = ease(t);
        d.position.lerpVectors(start, end, e);
        const bounces = 2.5;
        d.position.y = 0.49 + Math.abs(Math.sin(Math.PI * bounces * t)) * Math.pow(1 - t, 1.6) * 3.2 + (1 - e) * 1.2;
        const b = Math.floor(bounces * t);
        if (b !== lastB) { lastB = b; if (b > 0) Sound.play('clack'); }
        const spin = new THREE.Quaternion().setFromAxisAngle(axis, spins * (1 - e));
        d.quaternion.copy(target).multiply(spin);
      }, k * 60);
    });
    if (!instant) Sound.play('dice');
    return instant ? 0 : DUR + 80;
  }

  flyCard(deck, delay) {
    const dk = this.decks[deck];
    if (!dk) return 0;
    const card = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.04, 1.5), [dk.side, dk.side, dk.topM, dk.side, dk.side, dk.side]);
    card.position.copy(dk.mesh.position).setY(0.36);
    card.rotation.y = Math.PI / 4;
    card.castShadow = true;
    const start = card.position.clone();
    const peak = this.camera.position.clone().sub(this.cam.target).normalize().multiplyScalar(6).add(new THREE.Vector3(0, 3, 0));
    this.tween(900, (t) => {
      if (!card.parent) { this.scene.add(card); Sound.play('card'); }
      const e = easeIO(t);
      card.position.lerpVectors(start, peak, e);
      card.position.y += Math.sin(Math.PI * t) * 2;
      card.rotation.z = Math.PI * e;
      card.material.forEach?.(() => {});
    }, delay, () => { this.tween(400, (t) => { card.scale.setScalar(1 - t); }, 300, () => this.scene.remove(card)); });
    return 900;
  }

  // ---------- modo portada / partida ----------
  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.controls.enabled = mode === 'game';
    if (mode === 'home') { this.clearGame(); this.demo(); }
    else { this.focusUntil = 0; this.userUntil = 0; this.setWant(this.overview()); }
  }

  clearGame() {
    this.tokens.forEach((t) => this.scene.remove(t.mesh));
    this.tokens = [];
    this.cellFx.forEach((fx) => { if (!fx) return; fx.tint.visible = fx.strip.visible = fx.mort.visible = false; fx.houses.clear(); fx.count = 0; fx.owner = undefined; fx.mortgaged = false; });
    this.ring.visible = false;
    this.landFx.visible = false;
    this.gameId = null;
  }

  // Estado de muestra para la portada.
  demo() {
    const props = BOARD.map((sq) => (sq.price ? { owner: null, houses: 0, mortgaged: false } : null));
    const own = { 37: [0, 3], 39: [0, 4], 21: [1, 2], 23: [1, 2], 24: [1, 3], 5: [2, 0], 15: [2, 0], 31: [3, 5], 32: [3, 5], 34: [3, 5], 16: [4, 1], 11: [5, 0] };
    Object.entries(own).forEach(([i, [o, h]]) => { props[i] = { owner: o, houses: h, mortgaged: false }; });
    const colors = ['#e74c3c', '#3498db', '#27ae60', '#f1c40f', '#9b59b6', '#e67e22'];
    const g = {
      id: 'demo', players: [0, 7, 19, 24, 33, 10].map((pos, k) => ({ piece: k, color: colors[k], pos, inJail: false, bankrupt: false })),
      props, turn: 0, phase: 'roll', dice: [5, 6], rollSeq: 0, lastCard: null,
    };
    this.update(g, -1, { instant: true });
    this.ring.visible = false;
  }

  // ---------- sincronizar con el estado de la partida ----------
  // Devuelve una promesa que se resuelve cuando terminan las animaciones.
  update(g, me, { instant = false } = {}) {
    instant = instant || document.hidden;
    const fresh = this.gameId !== g.id;
    if (fresh) {
      this.clearGame();
      this.gameId = g.id;
      this.rollSeq = g.rollSeq;
      this.cardN = g.lastCard ? g.lastCard.n : null;
      this.tokens = g.players.map((p, i) => {
        const mesh = pieceMesh(p.piece, p.color);
        this.scene.add(mesh);
        return { mesh, cell: p.pos, jailed: p.inJail, out: p.bankrupt, yaw: 0 };
      });
      this.rollDice(g.dice, true);
      instant = true;
      if (me >= 0 && g.players[me]) this.seatTheta = 0;
    }
    let delay = 0;
    // dados
    if (!fresh && g.rollSeq !== this.rollSeq) {
      this.rollSeq = g.rollSeq;
      delay = this.rollDice(g.dice, instant);
    }
    // fichas
    let moveEnd = delay, mover = -1;
    g.players.forEach((p, i) => {
      const tk = this.tokens[i];
      if (!tk) return;
      if (p.bankrupt) {
        if (!tk.out) { tk.out = true; this.tween(instant ? 1 : 800, (t) => { tk.mesh.position.y = -t * 1.5; tk.mesh.scale.setScalar(1 - t * 0.6); }, delay, () => { tk.mesh.visible = false; }); }
        return;
      }
      const target = spot(p.pos, i, p.inJail);
      if (tk.cell === p.pos && tk.jailed === p.inJail && !fresh) return;
      const from = tk.cell, to = p.pos;
      const dist = (to - from + 40) % 40;
      const toJail = p.inJail && !tk.jailed;
      tk.cell = to; tk.jailed = p.inJail;
      if (instant || fresh) {
        tk.mesh.position.copy(target);
        tk.mesh.rotation.y = SIDES[CELLS[to].side] ? SIDES[CELLS[to].side].yaw + Math.PI : tk.mesh.rotation.y;
        return;
      }
      mover = i;
      if (dist > 0 && dist <= 24 && !toJail) {
        const path = [];
        for (let k = 0; k <= dist; k++) path.push((from + k) % 40);
        const pts = path.map((c, k) => (k === path.length - 1 ? target : spot(c, i, false)));
        pts[0] = tk.mesh.position.clone();
        const stepMs = dist > 12 ? 120 : 210;
        const dur = stepMs * dist;
        let lastK = 0;
        this.moving = true;
        this.tween(dur, (t) => {
          const s = t * dist, k = Math.min(dist - 1, Math.floor(s)), f = s - k;
          const a = pts[k], b = pts[k + 1];
          tk.mesh.position.lerpVectors(a, b, f);
          tk.mesh.position.y = Math.sin(Math.PI * f) * 0.75;
          const sideNow = CELLS[path[k]].side;
          if (SIDES[sideNow]) tk.mesh.rotation.y = angLerp(tk.mesh.rotation.y, SIDES[sideNow].yaw + Math.PI, 0.25);
          if (k + (f > 0.92 ? 1 : 0) > lastK) { lastK = k + 1; Sound.play('step'); }
          // la cámara sigue a la ficha
          if (this.autoCam && !this.userActive) {
            this.want.target.lerp(new THREE.Vector3(tk.mesh.position.x * 0.8, 0, tk.mesh.position.z * 0.8), 0.15);
            this.want.r = 19; this.want.phi = 0.82;
            this.want.theta = angLerp(this.want.theta, cellTheta(path[k]), 0.06);
          }
        }, delay, () => {
          this.moving = false;
          tk.mesh.position.copy(target);
          Sound.play('land');
          this.flash(to);
          if (this.autoCam) this.focusCell(to, 1500, 14);
        });
        moveEnd = Math.max(moveEnd, delay + dur);
      } else {
        // salto directo (cárcel, retroceder, cartas lejanas)
        const a = tk.mesh.position.clone();
        const dur = toJail ? 900 : 700;
        this.moving = true;
        this.tween(dur, (t) => {
          const e = easeIO(t);
          tk.mesh.position.lerpVectors(a, target, e);
          tk.mesh.position.y = Math.sin(Math.PI * t) * (toJail ? 5 : 3);
          tk.mesh.rotation.y += toJail ? 0.25 : 0.12;
        }, delay, () => {
          this.moving = false;
          tk.mesh.position.copy(target);
          Sound.play('land');
          this.flash(to);
          if (this.autoCam) this.focusCell(to, 1500, 14);
        });
        moveEnd = Math.max(moveEnd, delay + dur);
      }
    });
    // carta robada
    let end = moveEnd;
    if (g.lastCard && g.lastCard.n !== this.cardN) {
      this.cardN = g.lastCard.n;
      if (!instant) end = moveEnd + this.flyCard(g.lastCard.deck, moveEnd);
    }
    // propiedades: dueño, hipoteca, casas
    g.props.forEach((st, i) => {
      const fx = this.cellFx[i];
      if (!fx || !st) return;
      const owner = st.owner;
      if (fx.owner !== owner) {
        fx.owner = owner;
        const on = owner !== null && g.players[owner];
        fx.tint.visible = fx.strip.visible = !!on;
        if (on) { const c = new THREE.Color(g.players[owner].color); fx.tint.material.color.copy(c); fx.strip.material.color.copy(c); }
      }
      if (fx.mortgaged !== st.mortgaged) { fx.mortgaged = st.mortgaged; fx.mort.visible = st.mortgaged; }
      if (fx.count !== st.houses) {
        const grew = st.houses > fx.count;
        fx.count = st.houses;
        fx.houses.clear();
        const list = st.houses === 5 ? [0] : [-0.33, -0.11, 0.11, 0.33].slice(0, st.houses);
        list.forEach((a, k) => {
          const h = houseMesh(st.houses === 5);
          h.position.x = a * K;
          fx.houses.add(h);
          if (grew && !instant && (k === list.length - 1 || st.houses === 5)) {
            h.scale.setScalar(0.01);
            this.tween(450, (t) => { const s = t < 0.7 ? (t / 0.7) * 1.2 : 1.2 - ((t - 0.7) / 0.3) * 0.2; h.scale.setScalar(Math.max(0.01, s)); h.position.y = (1 - t) * 1.2; }, end);
          }
        });
      }
    });
    // anillo del jugador en turno
    const cur = g.players[g.turn];
    if (cur && !cur.bankrupt && g.phase !== 'over' && this.tokens[g.turn]) {
      this.ring.visible = true;
      this.ring.material.color.set(cur.color);
      this.ringFollow = this.tokens[g.turn].mesh;
    } else this.ring.visible = false;
    if (instant) return Promise.resolve();
    return new Promise((res) => setTimeout(res, end + 120));
  }

  flash(i) {
    this.placeCellPlane(this.landFx, i);
    this.landFx.visible = true;
    clearTimeout(this.flashT);
    this.flashT = setTimeout(() => { this.landFx.visible = false; }, 1400);
  }

  // Posición en pantalla de una casilla (para colocar etiquetas HTML encima).
  screenPos(i) {
    const p = toWorld(CELLS[i].cx, CELLS[i].cy, 0.8).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }
  tokenScreenPos(pi) {
    const tk = this.tokens[pi];
    if (!tk) return null;
    const p = tk.mesh.position.clone().setY(1.3).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }
}

export function webglAvailable() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
