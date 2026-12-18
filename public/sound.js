// Efectos de sonido sintetizados con Web Audio (sin archivos externos).
let ctx = null, master = null, noiseBuf = null;
let muted = localStorage.getItem('mg_mute') === '1';
let volume = 0.55;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : volume;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}
export const isMuted = () => muted;
export function setMuted(m) {
  muted = m;
  localStorage.setItem('mg_mute', m ? '1' : '0');
  if (master) master.gain.setTargetAtTime(m ? 0 : volume, ctx.currentTime, 0.02);
}

// ---------- primitivas ----------
function tone(freq, t0, dur, { type = 'sine', gain = 0.3, attack = 0.005, slide = 0, filter = 0 } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let node = o;
  if (filter) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter; o.connect(f); node = f; }
  node.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
function noise(t0, dur, { gain = 0.3, freq = 2000, q = 1, type = 'bandpass', sweep = 0 } = {}) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  s.playbackRate.value = 0.8 + Math.random() * 0.4;
  f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.05);
}
const knock = (t, g = 0.5) => { noise(t, 0.06, { gain: g, freq: 900, q: 2 }); tone(140, t, 0.09, { gain: g * 0.8, slide: 0.6 }); };

// ---------- efectos ----------
const FX = {
  click: (t) => tone(880, t, 0.05, { type: 'triangle', gain: 0.12 }),
  hover: (t) => tone(1320, t, 0.03, { type: 'sine', gain: 0.04 }),
  dice: (t) => { for (let i = 0; i < 9; i++) noise(t + i * 0.055 + Math.random() * 0.02, 0.04, { gain: 0.35, freq: 2500 + Math.random() * 2500, q: 4 }); },
  clack: (t) => { noise(t, 0.05, { gain: 0.45, freq: 3200, q: 3 }); tone(220, t, 0.06, { gain: 0.15, slide: 0.5 }); },
  step: (t) => { tone(520 + Math.random() * 60, t, 0.07, { type: 'triangle', gain: 0.16, slide: 0.55 }); noise(t, 0.03, { gain: 0.08, freq: 4000, q: 2 }); },
  land: (t) => { tone(300, t, 0.12, { type: 'triangle', gain: 0.2, slide: 0.6 }); },
  buy: (t) => { // caja registradora
    noise(t, 0.05, { gain: 0.3, freq: 5000, q: 1 });
    [1046, 1318, 1568, 2093].forEach((f, i) => tone(f, t + 0.05 + i * 0.06, 0.25, { type: 'square', gain: 0.07, filter: 4000 }));
    tone(2637, t + 0.32, 0.5, { gain: 0.1 });
  },
  cash: (t) => [988, 1318, 1976].forEach((f, i) => tone(f, t + i * 0.07, 0.22, { type: 'square', gain: 0.06, filter: 3500 })),
  go: (t) => { [523, 659, 784, 1046].forEach((f, i) => tone(f, t + i * 0.08, 0.3, { type: 'triangle', gain: 0.18 })); },
  pay: (t) => { tone(523, t, 0.18, { type: 'sawtooth', gain: 0.08, filter: 1800 }); tone(392, t + 0.14, 0.3, { type: 'sawtooth', gain: 0.08, filter: 1500 }); },
  card: (t) => { noise(t, 0.28, { gain: 0.25, freq: 600, q: 0.7, sweep: 6 }); tone(1568, t + 0.22, 0.2, { gain: 0.06 }); },
  jail: (t) => { [220, 331, 587, 830].forEach((f) => tone(f, t, 1.1, { type: 'sine', gain: 0.09 })); knock(t, 0.6); tone(110, t + 0.15, 0.6, { type: 'sawtooth', gain: 0.06, filter: 400 }); },
  free: (t) => { [659, 880, 1175].forEach((f, i) => tone(f, t + i * 0.09, 0.25, { type: 'triangle', gain: 0.15 })); },
  turn: (t) => { tone(660, t, 0.3, { gain: 0.18 }); tone(990, t + 0.12, 0.45, { gain: 0.16 }); },
  build: (t) => { knock(t, 0.5); knock(t + 0.16, 0.45); tone(784, t + 0.3, 0.2, { type: 'triangle', gain: 0.12 }); },
  sell: (t) => { knock(t, 0.4); tone(392, t + 0.08, 0.2, { type: 'triangle', gain: 0.1, slide: 0.7 }); },
  mortgage: (t) => { tone(440, t, 0.15, { type: 'triangle', gain: 0.12 }); tone(330, t + 0.1, 0.25, { type: 'triangle', gain: 0.12 }); },
  bid: (t) => knock(t, 0.55),
  auction: (t) => { knock(t, 0.6); knock(t + 0.22, 0.6); knock(t + 0.44, 0.7); },
  trade: (t) => { tone(587, t, 0.2, { type: 'triangle', gain: 0.15 }); tone(880, t + 0.12, 0.3, { type: 'triangle', gain: 0.15 }); },
  tradeok: (t) => { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, t + i * 0.06, 0.3, { type: 'triangle', gain: 0.13 })); },
  debt: (t) => { tone(196, t, 0.35, { type: 'sawtooth', gain: 0.09, filter: 900 }); tone(185, t + 0.3, 0.45, { type: 'sawtooth', gain: 0.09, filter: 900 }); },
  bankrupt: (t) => { [392, 370, 349, 262].forEach((f, i) => tone(f, t + i * 0.28, i === 3 ? 0.9 : 0.3, { type: 'sawtooth', gain: 0.1, filter: 1200, slide: i === 3 ? 0.8 : 1 })); },
  double: (t) => { [1318, 1568, 1976, 2637].forEach((f, i) => tone(f, t + i * 0.05, 0.18, { gain: 0.08 })); },
  pot: (t) => { for (let i = 0; i < 8; i++) tone(1200 + Math.random() * 1600, t + i * 0.05, 0.15, { type: 'square', gain: 0.05, filter: 4000 }); FX.go(t + 0.35); },
  error: (t) => tone(150, t, 0.2, { type: 'square', gain: 0.08, filter: 600 }),
  win: (t) => {
    const notes = [523, 659, 784, 1046, 784, 1046, 1318];
    notes.forEach((f, i) => tone(f, t + i * 0.12, 0.35, { type: 'triangle', gain: 0.16 }));
    [523, 659, 784, 1046].forEach((f) => tone(f, t + 0.9, 1.4, { type: 'sawtooth', gain: 0.05, filter: 2500 }));
  },
  whoosh: (t) => noise(t, 0.4, { gain: 0.15, freq: 300, q: 0.6, sweep: 8 }),
};

export function play(name, delay = 0) {
  if (muted || !ctx || document.hidden) return;
  const fx = FX[name];
  if (!fx) return;
  try { fx(ctx.currentTime + 0.01 + delay); } catch { /* ignorar */ }
}
