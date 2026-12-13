import { THIRD_CENTERS, ZONES, clamp, fft, hannWindow } from './core.js';

export function computeSpectrum(channels, fs, opts = {}) {
  const n = Math.min(...channels.map((c) => c.length));
  if (n < 64) throw new Error('Audio demasiado corto para analizar');
  const cap = n > fs * 180 ? 8192 : 16384;
  const fftSize = opts.fftSize || Math.min(cap, 1 << Math.floor(Math.log2(n)));
  const hop = opts.hop || fftSize;
  const win = hannWindow(fftSize);
  let winPower = 0;
  for (let i = 0; i < fftSize; i++) winPower += win[i] * win[i];
  const bins = fftSize / 2 + 1;
  const power = new Float64Array(bins);
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  let frames = 0;
  for (let start = 0; start + fftSize <= n; start += hop) {
    for (const ch of channels) {
      for (let i = 0; i < fftSize; i++) re[i] = ch[start + i] * win[i];
      im.fill(0);
      fft(re, im);
      for (let k = 0; k < bins; k++) {
        power[k] += (re[k] * re[k] + im[k] * im[k]) / winPower;
      }
    }
    frames++;
  }
  const scale = 1 / Math.max(1, frames * channels.length);
  for (let k = 0; k < bins; k++) power[k] *= scale;
  const freqs = new Float64Array(bins);
  for (let k = 0; k < bins; k++) freqs[k] = (k * fs) / fftSize;
  return { freqs, power, fftSize, hop, frames };
}

export function thirdOctave(channels, fs, centers = THIRD_CENTERS) {
  const { freqs, power } = computeSpectrum(channels, fs);
  const raw = centers.map((center) => {
    const lo = center / Math.pow(2, 1 / 6);
    const hi = center * Math.pow(2, 1 / 6);
    let p = 0;
    for (let k = 1; k < freqs.length; k++) {
      if (freqs[k] >= lo && freqs[k] < hi) p += power[k];
    }
    return p;
  });
  const total = raw.reduce((a, b) => a + b, 0);
  return centers.map((center, i) => ({
    center,
    power: raw[i],
    db: total > 0 ? 10 * Math.log10(Math.max(raw[i] / total, 1e-10)) : -90,
  }));
}

// Resonancia aguda: un pico estrecho que se levanta por encima de la envolvente del
// propio espectro en la zona de aspereza (3,15-12,5 kHz). Es el tono que suena a pua
// o a silbido, no el aire general de la pista, y por eso se trata con una campana
// estrecha en su frecuencia exacta. La envolvente es la mediana a +-1/8 de octava,
// que un pico corto no desplaza; el disparo pide 6 dB por encima de ella.
export function harshnessStages(channels, fs, {
  lo = 3150,
  hi = 12500,
  minExcessDb = 6,
  maxCutDb = 4,
  maxStages = 2,
  pointsPerOctave = 48,
} = {}) {
  const { freqs, power } = computeSpectrum(channels, fs);
  const nyquist = fs / 2;
  // En pistas a 22,05 kHz la zona se recorta hasta debajo del techo: se mira lo que
  // hay, no se inventa.
  const top = Math.min(hi, nyquist * 0.94);
  if (!freqs.length || top < lo * 2) return [];
  const slots = [];
  const count = Math.max(8, Math.round(pointsPerOctave * Math.log2(top / lo)));
  let cursor = 1;
  for (let i = 0; i < count; i++) {
    const f0 = lo * Math.pow(2, i / pointsPerOctave);
    const f1 = lo * Math.pow(2, (i + 1) / pointsPerOctave);
    while (cursor < freqs.length && freqs[cursor] < f0) cursor++;
    let peak = 0;
    for (let k = cursor; k < freqs.length && freqs[k] < f1; k++) {
      if (power[k] > peak) peak = power[k];
    }
    slots.push({ freq: Math.sqrt(f0 * f1), db: 10 * Math.log10(Math.max(peak, 1e-24)) });
  }
  const baseline = slots.map((_, i) => {
    const from = Math.max(0, i - 3);
    const to = Math.min(slots.length, i + 4);
    const win = slots.slice(from, to).map((s) => s.db).sort((a, b) => a - b);
    const mid = win.length >> 1;
    return win.length % 2 ? win[mid] : (win[mid - 1] + win[mid]) / 2;
  });
  const found = [];
  for (let i = 1; i < slots.length - 1; i++) {
    const excess = slots[i].db - baseline[i];
    if (excess < minExcessDb) continue;
    if (slots[i].db <= slots[i - 1].db || slots[i].db <= slots[i + 1].db) continue;
    // Ancho a media altura sobre la envolvente: da el Q de la campana sin adivinarlo.
    const half = baseline[i] + excess / 2;
    let a = i;
    let b = i;
    while (a > 0 && slots[a - 1].db >= half) a--;
    while (b < slots.length - 1 && slots[b + 1].db >= half) b++;
    const bw = Math.max(60, slots[b].freq - slots[a].freq);
    found.push({
      freq: slots[i].freq,
      excess,
      gain: -Math.min(maxCutDb, Math.round((excess - minExcessDb + 2) * 10) / 10),
      q: Math.round(clamp(slots[i].freq / bw, 2, 12) * 10) / 10,
    });
  }
  found.sort((x, y) => y.excess - x.excess);
  const picked = [];
  for (const f of found) {
    if (picked.some((p) => Math.abs(Math.log2(p.freq / f.freq)) < 0.25)) continue;
    picked.push(f);
    if (picked.length >= maxStages) break;
  }
  return picked.map((f, i) => ({
    id: picked.length > 1 ? `harsh${i + 1}` : 'harsh',
    type: 'peaking',
    freq: Math.round(f.freq),
    q: f.q,
    gain: f.gain,
    window: [lo, hi],
    devMean: f.excess,
  }));
}

export function zoneDeviation(userBands, refBands, zoneName) {
  const zone = ZONES[zoneName];
  if (!zone) return { mean: null, count: 0 };
  let sum = 0;
  let count = 0;
  for (let i = 0; i < userBands.length; i++) {
    const c = userBands[i].center;
    if (c < zone.min || c >= zone.max) continue;
    const u = userBands[i].db;
    const r = refBands[i]?.db;
    if (!Number.isFinite(u) || !Number.isFinite(r) || u < -70 || r < -70) continue;
    sum += u - r;
    count++;
  }
  return { mean: count ? sum / count : null, count };
}

export function referenceShape(userBands, refBands) {
  const pairs = [];
  if (!userBands?.length || !refBands?.length) return { median: 0, map: new Map(), count: 0 };
  for (let i = 0; i < userBands.length; i++) {
    const u = userBands[i]?.db;
    const r = refBands[i]?.db;
    if (!Number.isFinite(u) || !Number.isFinite(r) || u < -70 || r < -70) continue;
    pairs.push({ center: userBands[i].center, delta: u - r });
  }
  if (!pairs.length) return { median: 0, map: new Map(), count: 0 };
  const sorted = pairs.map((p) => p.delta).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const map = new Map(pairs.map((p) => [p.center, p.delta - median]));
  return { median, map, count: pairs.length };
}

export function zoneShapeDeviation(userBands, refBands, zoneName) {
  const zone = ZONES[zoneName];
  if (!zone) return { mean: null, count: 0 };
  const shape = referenceShape(userBands, refBands);
  let sum = 0;
  let count = 0;
  for (const [center, value] of shape.map) {
    if (center < zone.min || center >= zone.max) continue;
    sum += value;
    count++;
  }
  return { mean: count ? sum / count : null, count };
}

// Ajuste por la forma del espectro: el nivel global se resuelve en el limitador,
// por eso se descuenta la mediana antes de derivar las ganancias de los filtros.
export function suggestCorrection(userBands, refBands, { strength = 1, maxDb = 6 } = {}) {
  const result = { low: 0, mid: 0, high: 0, valid: false, rmsDev: 0, rmsShape: 0, tiltDb: 0, zones: {}, bands: [] };
  if (!userBands?.length || !refBands?.length) return result;
  const shape = referenceShape(userBands, refBands);
  if (!shape.count) return result;

  const regionMean = (lo, hi) => {
    let sum = 0;
    let count = 0;
    for (const [center, value] of shape.map) {
      if (center >= lo && center <= hi) {
        sum += value;
        count++;
      }
    }
    return count ? sum / count : 0;
  };

  result.low = clamp(-regionMean(20, 100) * strength, -maxDb, maxDb);
  result.mid = clamp(-regionMean(500, 2000) * strength, -maxDb, maxDb);
  result.high = clamp(-regionMean(10000, 16000) * strength, -maxDb, maxDb);
  result.tiltDb = shape.median;
  result.valid = true;

  for (const key of Object.keys(ZONES)) {
    const d = zoneShapeDeviation(userBands, refBands, key);
    result.zones[key] = d;
  }

  result.bands = userBands.map((b, i) => {
    const refDb = refBands[i]?.db;
    const delta = Number.isFinite(refDb) ? b.db - refDb : null;
    const shapeDb = shape.map.get(b.center) ?? 0;
    return {
      center: b.center,
      db: b.db,
      refDb,
      delta,
      shape: shapeDb,
      suggest: delta == null ? 0 : clamp(-shapeDb * strength, -3, 3),
    };
  });

  const deltas = result.bands.filter((b) => Number.isFinite(b.delta)).map((b) => b.delta);
  const shaped = result.bands.filter((b) => Number.isFinite(b.shape)).map((b) => b.shape);
  result.rmsDev = deltas.length
    ? Math.sqrt(deltas.reduce((s, d) => s + d * d, 0) / deltas.length)
    : 0;
  result.rmsShape = shaped.length
    ? Math.sqrt(shaped.reduce((s, d) => s + d * d, 0) / shaped.length)
    : 0;
  return result;
}
