import { EPS, applyBiquadInPlace, applyFilterStages, clamp, dbToGain, gainToDb, highpass, highpass4, lowpass, lowpass4, peaking, percentile } from './core.js';

// 30 ms de pre-enfriamiento: suficiente para que un Butterworth de 20 Hz-120 Hz
// asiente antes del primer sample audible.
export const PREROLL_MS = 30;
export const prerollSamples = (fs) => Math.max(0, Math.round((PREROLL_MS / 1000) * fs));

export function monoLows(channels, fs, crossover = 120) {
  if (channels.length < 2) return channels.map((ch) => new Float32Array(ch));
  const [l, r] = channels;
  const n = Math.min(l.length, r.length);
  const mid = new Float32Array(n);
  const side = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mid[i] = (l[i] + r[i]) * 0.5;
    side[i] = (l[i] - r[i]) * 0.5;
  }
  const pre = prerollSamples(fs);
  for (const stage of highpass4(fs, crossover)) applyBiquadInPlace(side, stage, pre);
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    outL[i] = mid[i] + side[i];
    outR[i] = mid[i] - side[i];
  }
  return [outL, outR];
}

// Escucha el ataque del kick en 60-130 Hz y aplica un corte dinamico estrecho
// en el sub (45 Hz). No trocea ni resta bandas: un solo filtro con ganancia
// variable evita la cancelacion de fase y deja intacto el cuerpo del kick.
export function kickBassSeparate(
  channels,
  fs,
  { centerHz = 45, q = 2, kickLo = 60, kickHi = 130, duckDb = 3, releaseMs = 90, holdMs = 50 } = {},
) {
  const n = Math.min(...channels.map((c) => c.length));
  const meta = {
    centerHz,
    q,
    kickBand: [kickLo, kickHi],
    duckDbSetting: Math.max(0, duckDb),
    maxDuck: 0,
    activePct: 0,
    onsetRef: 0,
    triggerCount: 0,
    firstTriggerMs: null,
    applied: false,
  };
  if (!(duckDb > 0) || n < fs * 0.2) {
    return { channels: channels.map((ch) => new Float32Array(ch)), ...meta };
  }

  const det = applyFilterStages(channels, [
    highpass(fs, clamp(kickLo, 55, 150), Math.SQRT1_2),
    lowpass(fs, clamp(kickHi, kickLo + 20, 400), Math.SQRT1_2),
  ], prerollSamples(fs));

  const atkFast = 1 - Math.exp(-1 / (0.002 * fs));
  const relFast = 1 - Math.exp(-1 / (0.06 * fs));
  const atkSlow = 1 - Math.exp(-1 / (0.025 * fs));
  const relSlow = 1 - Math.exp(-1 / (0.45 * fs));

  // Pasada 1: onsets cada 2 ms y referencia robusta (percentil 90).
  const stride = Math.max(1, Math.round(fs * 0.002));
  const samples = [];
  let fast = 0;
  let slow = 0;
  for (let i = 0; i < n; i++) {
    const level = maxAbsAcross(det, i);
    fast = level > fast ? fast + (level - fast) * atkFast : fast + (level - fast) * relFast;
    slow = level > slow ? slow + (level - slow) * atkSlow : slow + (level - slow) * relSlow;
    if (i % stride === 0) {
      const onset = fast - slow;
      if (onset > 0) samples.push({ index: i, onset });
    }
  }
  if (samples.length < 8) {
    return { channels: channels.map((ch) => new Float32Array(ch)), ...meta };
  }
  const sorted = samples.map((s) => s.onset).sort((a, b) => a - b);
  const onsetRef = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
  if (!(onsetRef > 1e-5)) {
    return { channels: channels.map((ch) => new Float32Array(ch)), ...meta };
  }
  const triggers = [];
  let lastTrigger = -Infinity;
  // Un golpe puede superar el umbral varias veces mientras decae; el refractario
  // evita re-disparos dentro del mismo cuerpo (hold + medio release).
  const retrigger = Math.round(fs * Math.max(0.12, (holdMs + releaseMs) / 1000));
  for (const s of samples) {
    if (s.onset > onsetRef * 0.15 && s.index - lastTrigger > retrigger) {
      triggers.push(s.index);
      lastTrigger = s.index;
    }
  }
  if (!triggers.length) {
    return { channels: channels.map((ch) => new Float32Array(ch)), ...meta };
  }

  // Pasada 2: corte dinamico del sub, con retencion durante el cuerpo del golpe.
  const atkDuck = 1 - Math.exp(-1 / (0.0015 * fs));
  const relDuck = 1 - Math.exp(-1 / ((releaseMs / 1000) * fs));
  const outs = channels.map(() => new Float32Array(n));
  const states = channels.map(() => ({ x1: 0, x2: 0, y1: 0, y2: 0 }));
  const holdSamples = Math.round((holdMs / 1000) * fs);
  // Filtro fijo: el corte no cambia de coeficientes; solo se mezcla con la señal
  // seca. Asi no hay transitorios de zipper ni picos al entrar el golpe.
  const coeffs = peaking(fs, centerHz, -duckDb, q);
  // El procesado es offline: adelantamos 10 ms el disparo para que el corte ya
  // este activo cuando llega el ataque, sin retrasar ni recortar la pista.
  const lead = Math.round(fs * 0.010);
  let triggerAt = 0;
  let duck = 0;
  let maxDuck = 0;
  let active = 0;
  let hold = 0;
  // Estados asentados con las primeras 30 ms antes de procesar: si el primer golpe
  // cae al inicio, el filtro no arranca desde cero y suena un golpe falso.
  const pre = prerollSamples(fs);
  for (let c = 0; c < channels.length; c++) {
    const st = states[c];
    for (let i = 0; i < pre; i++) stepBiquad(st, coeffs, channels[c][i]);
  }
  for (let i = 0; i < n; i++) {
    while (triggerAt < triggers.length && triggers[triggerAt] - lead <= i) {
      hold = holdSamples;
      triggerAt++;
    }
    const target = hold > 0 ? duckDb : 0;
    if (hold > 0) hold--;
    duck = target > duck ? duck + (target - duck) * atkDuck : duck + (target - duck) * relDuck;
    const mix = Math.min(1, duck / duckDb);
    for (let c = 0; c < channels.length; c++) {
      const st = states[c];
      const x = channels[c][i];
      const y = stepBiquad(st, coeffs, x);
      outs[c][i] = x + (y - x) * mix;
    }
    if (duck > maxDuck) maxDuck = duck;
    if (duck > 0.25) active++;
  }
  return {
    channels: outs,
    ...meta,
    maxDuck,
    activePct: (active / Math.max(1, n)) * 100,
    onsetRef,
    triggerCount: triggers.length,
    firstTriggerMs: (triggers[0] / fs) * 1000,
    applied: true,
  };
}

// Energia side por debajo del crossover, relativa a la energia mid de banda completa.
export function sideLowLevelDb(channels, fs, crossover = 120) {
  if (channels.length < 2) return -Infinity;
  const [l, r] = channels;
  const n = Math.min(l.length, r.length);
  const mid = new Float32Array(n);
  const side = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mid[i] = (l[i] + r[i]) * 0.5;
    side[i] = (l[i] - r[i]) * 0.5;
  }
  let midPower = 0;
  for (let i = 0; i < n; i++) midPower += mid[i] * mid[i];
  for (const stage of lowpass4(fs, crossover)) applyBiquadInPlace(side, stage);
  let sidePower = 0;
  for (let i = 0; i < n; i++) sidePower += side[i] * side[i];
  if (sidePower <= EPS) return -Infinity;
  if (midPower <= EPS) return Infinity;
  return 10 * Math.log10(sidePower / midPower);
}

function stepBiquad(st, c, x) {
  const y = c.b0 * x + c.b1 * st.x1 + c.b2 * st.x2 - c.a1 * st.y1 - c.a2 * st.y2;
  st.x2 = st.x1;
  st.x1 = x;
  st.y2 = st.y1;
  st.y1 = y;
  return y;
}

function maxAbsAcross(channels, i) {
  let m = 0;
  for (const ch of channels) {
    const a = Math.abs(ch[i]);
    if (a > m) m = a;
  }
  return m;
}

export function glueCompressor(channels, fs, params) {
  const n = Math.min(...channels.map((c) => c.length));
  const outs = channels.map(() => new Float32Array(n));
  const attack = Math.max(params.attack ?? 0.03, 0.001);
  const release = Math.max(params.release ?? 0.12, 0.001);
  const atk = 1 - Math.exp(-1 / (attack * fs));
  const rel = 1 - Math.exp(-1 / (release * fs));
  const threshold = params.threshold ?? -18;
  const ratio = Math.max(params.ratio ?? 3, 1);
  const knee = Math.max(params.knee ?? 6, 0);
  const slope = 1 - 1 / ratio;
  let env = 0;
  let maxGr = 0;
  let sumGr = 0;
  let activeCount = 0;
  for (let i = 0; i < n; i++) {
    const level = maxAbsAcross(channels, i);
    env = level > env ? env + (level - env) * atk : env + (level - env) * rel;
    const over = gainToDb(env) - threshold;
    let gr = 0;
    if (knee > 0 && over > -knee / 2 && over < knee / 2) {
      const t = over + knee / 2;
      gr = (slope * t * t) / (2 * knee);
    } else if (over >= knee / 2) {
      gr = slope * over;
    }
    const g = dbToGain(-gr);
    for (let c = 0; c < channels.length; c++) outs[c][i] = channels[c][i] * g;
    if (gr > 0) {
      if (gr > maxGr) maxGr = gr;
      sumGr += gr;
      if (gr > 0.25) activeCount++;
    }
  }
  return {
    channels: outs,
    maxGr,
    avgGr: activeCount ? sumGr / activeCount : 0,
    activePct: (activeCount / Math.max(1, n)) * 100,
  };
}

export function estimateGlueThreshold(
  channels,
  fs,
  { targetGr = 2.5, ratio = 3, attack = 0.03, release = 0.12 } = {},
) {
  const n = Math.min(...channels.map((c) => c.length));
  if (!n) return -18;
  const atk = 1 - Math.exp(-1 / (Math.max(attack, 0.001) * fs));
  const rel = 1 - Math.exp(-1 / (Math.max(release, 0.001) * fs));
  const levels = [];
  let env = 0;
  const stride = Math.max(1, Math.round(0.01 * fs));
  for (let i = 0; i < n; i++) {
    const level = maxAbsAcross(channels, i);
    env = level > env ? env + (level - env) * atk : env + (level - env) * rel;
    if (i % stride === 0 && env > 0) levels.push(gainToDb(env));
  }
  if (!levels.length) return -18;
  levels.sort((a, b) => a - b);
  const p95 = percentile(levels, 0.95);
  const slope = 1 - 1 / Math.max(ratio, 1);
  return p95 - targetGr / slope;
}

// Kernel paso bajo centrado (fase lineal y retardo de grupo cero) para decimar la
// rejilla rapida. Al ser simetrico, la via humeda queda alineada con la seca y el
// mezclador paralelo no produce peine.
let osKernelCache = null;
function halfbandKernel(factor, taps = 25) {
  const key = `${factor}:${taps}`;
  if (osKernelCache?.key === key) return osKernelCache.h;
  const half = taps >> 1;
  const fc = 0.5 / factor;
  const h = new Float64Array(taps);
  let sum = 0;
  for (let k = 0; k < taps; k++) {
    const j = k - half;
    const x = 2 * fc * j;
    const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const w = Math.abs(j) <= half
      ? 0.42 + 0.5 * Math.cos((Math.PI * j) / half) + 0.08 * Math.cos((2 * Math.PI * j) / half)
      : 0;
    h[k] = 2 * fc * sinc * w;
    sum += h[k];
  }
  for (let k = 0; k < taps; k++) h[k] /= sum;
  osKernelCache = { key, h };
  return h;
}

// El tanh a 1x genera armonicos por encima de Nyquist que se pliegan dentro de la
// banda audible: eso es el crepitar en los transitorios. Se moldea al doble de
// frecuencia de muestreo (4x por defecto) y se filtra antes de volver a 1x.
export function saturate(channels, drive = 1.2, mix = 0.15, { oversample = 4 } = {}) {
  const d = Math.max(drive, 0.01);
  const norm = Math.tanh(d);
  const wet = clamp(mix, 0, 1);
  const factor = Math.max(1, Math.round(oversample));
  if (factor === 1) {
    return channels.map((ch) => {
      const out = new Float32Array(ch.length);
      for (let i = 0; i < ch.length; i++) {
        const x = ch[i];
        out[i] = x * (1 - wet) + (Math.tanh(d * x) / norm) * wet;
      }
      return out;
    });
  }
  const h = halfbandKernel(factor);
  const half = h.length >> 1;
  return channels.map((ch) => {
    const n = ch.length;
    const m = n * factor;
    const up = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      const pos = i / factor;
      const i0 = Math.min(n - 1, Math.floor(pos));
      const i1 = Math.min(n - 1, i0 + 1);
      const x = ch[i0] + (ch[i1] - ch[i0]) * (pos - i0);
      up[i] = Math.tanh(d * x) / norm;
    }
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const c = i * factor;
      let acc = 0;
      for (let k = 0; k < h.length; k++) {
        let j = c + k - half;
        if (j < 0) j = 0;
        else if (j >= m) j = m - 1;
        acc += h[k] * up[j];
      }
      out[i] = ch[i] * (1 - wet) + acc * wet;
    }
    return out;
  });
}

function slidingMin(values, window) {
  const n = values.length;
  const out = new Float32Array(n);
  const dq = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < n; i++) {
    while (tail > head && values[dq[tail - 1]] >= values[i]) tail--;
    dq[tail++] = i;
    while (dq[head] <= i - window) head++;
    out[i] = values[dq[head]];
  }
  return out;
}

// La bajada de ganancia se aproxima con un ataque corto en lugar de saltar al
// objetivo: un escalon de ganancia en plena onda es un chasquido. Con 5 ms de
// anticipacion la rampa de 0,8 ms llega a tiempo de contener el pico.
export function lookaheadLimiter(channels, fs, { ceilingDb = -1, lookaheadMs = 5, releaseMs = 80, attackMs = 0.8 } = {}) {
  const n = Math.min(...channels.map((c) => c.length));
  const ceil = dbToGain(ceilingDb);
  const look = Math.max(1, Math.round((lookaheadMs / 1000) * fs));
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const peak = maxAbsAcross(channels, i);
    need[i] = peak > ceil ? ceil / peak : 1;
  }
  const reversed = new Float32Array(n);
  for (let i = 0; i < n; i++) reversed[i] = need[n - 1 - i];
  const minRev = slidingMin(reversed, look + 1);
  const rmin = new Float32Array(n);
  for (let i = 0; i < n; i++) rmin[i] = minRev[n - 1 - i];

  const rel = 1 - Math.exp(-1 / (Math.max(releaseMs, 1) * 0.001 * fs));
  const atk = 1 - Math.exp(-1 / (Math.max(attackMs, 0.05) * 0.001 * fs));
  const outs = channels.map(() => new Float32Array(n));
  // Arrancamos con la ganancia que ya exige la ventana: si el primer pico cae en la
  // muestra 0, la rampa no tiene historial y el techo se rebasa antes de enfriarse.
  let env = n ? Math.min(1, rmin[0]) : 1;
  let maxGr = 0;
  let sumGr = 0;
  let active = 0;
  let jumps = 0;
  let worstJump = 0;
  for (let i = 0; i < n; i++) {
    const target = rmin[i];
    const prev = env;
    if (target < env) env += (target - env) * atk;
    else env = Math.min(env + (1 - env) * rel, target);
    const step = Math.abs(env - prev);
    if (step > worstJump) worstJump = step;
    if (step > 0.01) jumps++;
    const gr = -gainToDb(env);
    if (gr > 0.01) {
      if (gr > maxGr) maxGr = gr;
      sumGr += gr;
      active++;
    }
    for (let c = 0; c < channels.length; c++) outs[c][i] = channels[c][i] * env;
  }
  return {
    channels: outs,
    maxGr,
    avgGr: active ? sumGr / active : 0,
    ceilingDb,
    lookaheadSamples: look,
    attackMs: Math.max(attackMs, 0.05),
    gainJumps: jumps,
    worstGainJump: worstJump,
  };
}
