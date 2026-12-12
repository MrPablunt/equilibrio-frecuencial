// Deteccion de chasquidos: separa un transitorio musical de un defecto. Un golpe
// real reparte su pendiente en varios samples y sigue su curso; un click es un
// pico que vuelve en el sample siguiente, o un escalon despues del cual la senal
// cambia de nivel y se queda.

import { EPS } from './core.js';

// Salto minimo en amplitud absoluta para considerar algo un defecto (-54 dBFS).
const FLOOR = 0.002;

export function detectClicks(channels, fs, {
  sensitivity = 8,
  windowMs = 40,
  refractoryMs = 3,
  floor = FLOOR,
} = {}) {
  const win = Math.max(8, Math.round((windowMs / 1000) * fs));
  const refr = Math.max(1, Math.round((refractoryMs / 1000) * fs));
  let count = 0;
  let spikes = 0;
  let steps = 0;
  let worst = 0;
  const positions = [];
  for (const ch of channels) {
    const n = ch.length;
    if (n < win * 2) continue;
    const s = new Float64Array(n);
    const d = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      s[i] = ch[i] - ch[i - 1];
      d[i] = Math.abs(s[i]);
    }
    let sum = 0;
    const mean = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      sum += d[i];
      if (i >= win) sum -= d[i - win];
      mean[i] = sum / Math.min(i + 1, win);
    }
    let last = -refr;
    for (let i = 2; i < n - 2; i++) {
      const jump = d[i];
      if (jump < floor) continue;
      if (i - last < refr) continue;
      if (jump <= sensitivity * (mean[i] + EPS)) continue;
      const back = Math.abs(s[i] + s[i + 1]);
      const isSpike = back < 0.35 * jump;
      const isStep = d[i + 1] < 0.25 * jump && d[i - 1] < 0.25 * jump;
      if (!isSpike && !isStep) continue;
      count++;
      if (isSpike) spikes++;
      else steps++;
      if (jump > worst) worst = jump;
      if (positions.length < 8) positions.push(Math.round((i / fs) * 1000));
      last = i;
    }
  }
  return {
    count,
    spikes,
    steps,
    worstDb: worst > EPS ? 20 * Math.log10(worst) : -Infinity,
    worstJump: worst,
    positionsMs: positions,
  };
}

// Mayor salto entre samples consecutivos: la huella de un escalon de ganancia.
export function maxSampleJump(channels) {
  let worst = 0;
  let at = -1;
  let channel = -1;
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    for (let i = 1; i < ch.length; i++) {
      const d = Math.abs(ch[i] - ch[i - 1]);
      if (d > worst) {
        worst = d;
        at = i;
        channel = c;
      }
    }
  }
  return { worst, at, channel };
}
