import { THIRD_CENTERS, clamp, lowShelf, highShelf, peaking, biquadResponseDb } from './core.js';

// Plano sonoro único del método: la base de rap declarada, sin inclinaciones por
// carácter. Cargar una referencia del género sustituye esta curva por su espectro
// medido, que es exactamente lo que manda el equilibrio frecuencial.
const RAP_BASE_ANCHORS = [
  [20, -38], [25, -34], [31.5, -24], [40, -16], [50, -11],
  [63, -9], [80, -9], [100, -12], [125, -15], [160, -18],
  [200, -18], [250, -20], [315, -21], [400, -22], [500, -22],
  [630, -22], [800, -22], [1000, -22], [1250, -22], [1600, -22],
  [2000, -22], [2500, -23], [3150, -24], [4000, -25], [5000, -26],
  [6300, -27], [8000, -28], [10000, -29], [12500, -31], [16000, -34], [20000, -38],
];

export const MASTER = {
  id: 'master',
  name: 'MASTER',
  summary: 'Graves dominantes, medios controlados y aire abierto; el kick conserva su hueco frente al sub.',
  duckDb: 3.5,
};

function anchorDb(freq) {
  if (freq <= RAP_BASE_ANCHORS[0][0]) return RAP_BASE_ANCHORS[0][1];
  const last = RAP_BASE_ANCHORS[RAP_BASE_ANCHORS.length - 1];
  if (freq >= last[0]) return last[1];
  for (let i = 1; i < RAP_BASE_ANCHORS.length; i++) {
    const [f1, db1] = RAP_BASE_ANCHORS[i];
    if (freq <= f1) {
      const [f0, db0] = RAP_BASE_ANCHORS[i - 1];
      const t = Math.log2(freq / f0) / Math.log2(f1 / f0);
      return db0 + (db1 - db0) * t;
    }
  }
  return last[1];
}

// La curva se normaliza para que sus potencias sumen 1, igual que las bandas
// medidas; así el objetivo es una distribución real y no una forma arbitraria.
export function masterTargetBands(centers = THIRD_CENTERS) {
  const raw = centers.map(anchorDb);
  const total = raw.reduce((sum, db) => sum + Math.pow(10, db / 10), 0);
  const offset = 10 * Math.log10(Math.max(total, 1e-12));
  return centers.map((center, i) => ({ center, db: raw[i] - offset }));
}

// Cinco etapas de EQ automático: sub y kick tienen ventana y tope propios para
// que la corrección no engorde el bajo a costa del golpe.
const PROFILE_EQ = [
  { id: 'sub', type: 'lowShelf', freq: 50, q: 1, lo: 25, hi: 60, maxDb: 4.5 },
  { id: 'kick', type: 'peaking', freq: 90, q: 1.1, lo: 60, hi: 140, maxDb: 2.5 },
  { id: 'mud', type: 'peaking', freq: 300, q: 0.9, lo: 180, hi: 500, maxDb: 3.5 },
  { id: 'presence', type: 'peaking', freq: 3000, q: 0.8, lo: 1800, hi: 5000, maxDb: 3 },
  { id: 'air', type: 'highShelf', freq: 10000, q: 1, lo: 7000, hi: 16000, maxDb: 3.5 },
];

function stageFilter(stage, fs) {
  if (stage.type === 'lowShelf') return lowShelf(fs, stage.freq, stage.gain, stage.q ?? 1);
  if (stage.type === 'highShelf') return highShelf(fs, stage.freq, stage.gain, stage.q ?? 1);
  return peaking(fs, stage.freq, stage.gain, stage.q ?? 1);
}

export function suggestProfileCorrection(
  userBands,
  targetBands,
  { strength = 1, eqBands = PROFILE_EQ, fs = 48000 } = {},
) {
  const result = { valid: false, stages: [], rmsBefore: 0, rmsAfter: 0 };
  if (!userBands?.length || !targetBands?.length) return result;

  const deltas = [];
  for (let i = 0; i < userBands.length; i++) {
    const u = userBands[i]?.db;
    const t = targetBands[i]?.db;
    if (!Number.isFinite(u) || !Number.isFinite(t) || u < -70 || t < -70) continue;
    deltas.push({ center: userBands[i].center, userDb: u, target: t, delta: u - t });
  }
  if (!deltas.length) return result;

  const rms = (vals) => (vals.length ? Math.sqrt(vals.reduce((s, d) => s + d * d, 0) / vals.length) : 0);
  result.rmsBefore = rms(deltas.map((d) => d.delta));

  for (const spec of eqBands) {
    const inWindow = deltas.filter((d) => d.center >= spec.lo && d.center <= spec.hi);
    if (!inWindow.length) continue;
    const mean = inWindow.reduce((s, d) => s + d.delta, 0) / inWindow.length;
    const gain = clamp(-mean * strength, -spec.maxDb, spec.maxDb);
    if (Math.abs(gain) < 0.15) continue;
    result.stages.push({
      id: spec.id,
      type: spec.type,
      freq: spec.freq,
      q: spec.q,
      gain: Math.round(gain * 10) / 10,
      window: [spec.lo, spec.hi],
      devMean: mean,
    });
  }

  // Predicción en dominio de energía: un EQ cambia el total, y las bandas se
  // expresan relativas al total, así que hay que renormalizar tras el filtro.
  const powers = deltas.map((d) => ({ center: d.center, target: d.target, w: Math.pow(10, d.userDb / 10) }));
  for (const p of powers) {
    let gainDb = 0;
    for (const stage of result.stages) {
      gainDb += biquadResponseDb(stageFilter(stage, fs), p.center, fs);
    }
    p.w *= Math.pow(10, gainDb / 10);
  }
  const totalPower = powers.reduce((s, p) => s + p.w, 0);
  let sumSq = 0;
  for (const p of powers) {
    const predicted = 10 * Math.log10(Math.max(p.w / totalPower, 1e-12)) - p.target;
    sumSq += predicted * predicted;
  }
  result.rmsAfter = Math.sqrt(sumSq / powers.length);
  result.valid = true;
  return result;
}
