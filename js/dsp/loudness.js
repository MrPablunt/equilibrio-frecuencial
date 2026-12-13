import { EPS, clamp, filterChannel, percentile } from './core.js';

// BS.1770-4: coeficientes de ponderacion K exactos (etapa shelving + paso alto).
function kShelf(fs) {
  const f0 = 1681.974450955533;
  const G = 3.999843853973347;
  const Q = 0.7071752369554196;
  const K = Math.tan((Math.PI * f0) / fs);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0 = 1 + K / Q + K * K;
  return {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
}

function kHighpass(fs) {
  const f0 = 38.13547087602444;
  const Q = 0.5003270373238773;
  const K = Math.tan((Math.PI * f0) / fs);
  const a0 = 1 + K / Q + K * K;
  return {
    b0: 1 / a0,
    b1: -2 / a0,
    b2: 1 / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
}

export function kWeightChannel(channel, fs) {
  return filterChannel(filterChannel(channel, kShelf(fs)), kHighpass(fs));
}

function meanSquareBlock(channels, start, len) {
  let total = 0;
  for (const ch of channels) {
    let sum = 0;
    for (let i = start; i < start + len; i++) {
      const x = ch[i];
      sum += x * x;
    }
    total += sum / len;
  }
  return total;
}

export function integratedLoudness(channels, fs) {
  const filtered = channels.map((ch) => kWeightChannel(ch, fs));
  const n = Math.min(...filtered.map((c) => c.length));
  if (!n) return -Infinity;
  const block = Math.round(0.4 * fs);
  const step = Math.round(0.1 * fs);
  const blocks = [];
  if (n < block) {
    const ms = meanSquareBlock(filtered, 0, n);
    const l = -0.691 + 10 * Math.log10(Math.max(ms, 1e-30));
    return l > -70 ? l : -Infinity;
  }
  for (let start = 0; start + block <= n; start += step) {
    const ms = meanSquareBlock(filtered, start, block);
    const l = -0.691 + 10 * Math.log10(Math.max(ms, 1e-30));
    if (l > -70) blocks.push({ ms, l });
  }
  if (!blocks.length) return -Infinity;
  const meanMs = blocks.reduce((s, b) => s + b.ms, 0) / blocks.length;
  const relGate = -0.691 + 10 * Math.log10(meanMs) - 10;
  const gated = blocks.filter((b) => b.l > relGate);
  if (!gated.length) return -Infinity;
  const gatedMs = gated.reduce((s, b) => s + b.ms, 0) / gated.length;
  return -0.691 + 10 * Math.log10(gatedMs);
}


// EBU Tech 3342: bloques de 3 s con solape de 2 s, puertas absoluta y relativa.
export function loudnessRange(channels, fs) {
  const filtered = channels.map((ch) => kWeightChannel(ch, fs));
  const n = Math.min(...filtered.map((c) => c.length));
  const block = Math.round(3 * fs);
  const step = Math.round(fs);
  if (n < block) return 0;
  const blocks = [];
  for (let start = 0; start + block <= n; start += step) {
    const ms = meanSquareBlock(filtered, start, block);
    const l = -0.691 + 10 * Math.log10(Math.max(ms, 1e-30));
    if (l > -70) blocks.push({ ms, l });
  }
  if (blocks.length < 2) return 0;
  const meanMs = blocks.reduce((s, b) => s + b.ms, 0) / blocks.length;
  const relGate = -0.691 + 10 * Math.log10(meanMs) - 20;
  const values = blocks.filter((b) => b.l > relGate).map((b) => b.l).sort((a, b) => a - b);
  if (values.length < 2) return 0;
  return Math.max(0, percentile(values, 0.9) - percentile(values, 0.1));
}

// Interpolador sinc ventaneado por fases para picos entre muestras. Se generan las
// dos mitades de cada fraccion (+p/os y -p/os) porque el pico continuo suele caer en
// la rampa que sube al maximo local, no despues de el.
let tpKernelCache = null;
function truePeakKernel(oversample = 4, taps = 32) {
  const key = `${oversample}:${taps}`;
  if (tpKernelCache?.key === key) return tpKernelCache.phases;
  const half = taps / 2;
  const phases = [];
  for (let p = 1; p < oversample; p++) {
    for (const sign of [1, -1]) {
      const off = (sign * p) / oversample;
      const h = new Float64Array(taps);
      let sum = 0;
      for (let k = 0; k < taps; k++) {
        const j = k - half + 1;
        const x = j - off;
        const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
        const w = Math.abs(x) <= half
          ? 0.42 + 0.5 * Math.cos((Math.PI * x) / half) + 0.08 * Math.cos((2 * Math.PI * x) / half)
          : 0;
        h[k] = sinc * w;
        sum += h[k];
      }
      for (let k = 0; k < taps; k++) h[k] /= sum;
      phases.push({ h, half });
    }
  }
  tpKernelCache = { key, phases };
  return phases;
}

export function truePeakEstimate(channels, { oversample = 4 } = {}) {
  let maxAbs = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > maxAbs) maxAbs = a;
    }
  }
  if (maxAbs < 1e-9) return -Infinity;
  let peak = maxAbs;
  const threshold = maxAbs * 0.2;
  const phases = truePeakKernel(oversample, 32);
  for (const ch of channels) {
    const n = ch.length;
    for (let i = 1; i < n - 1; i++) {
      // Basta con los maximos locales porque cada fraccion se evalua a los dos lados.
      const a = Math.abs(ch[i]);
      if (a < threshold) continue;
      if (a < Math.abs(ch[i - 1]) || a < Math.abs(ch[i + 1])) continue;
      for (const { h, half } of phases) {
        let y = 0;
        for (let k = 0; k < h.length; k++) {
          const idx = clamp(i + k - half + 1, 0, n - 1);
          y += h[k] * ch[idx];
        }
        const ay = Math.abs(y);
        if (ay > peak) peak = ay;
      }
    }
  }
  return 20 * Math.log10(Math.max(peak, EPS));
}

export function samplePeakDb(channels) {
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
    }
  }
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}

export function dcOffsetAbs(channel) {
  let sum = 0;
  for (let i = 0; i < channel.length; i++) sum += channel[i];
  return Math.abs(sum / Math.max(1, channel.length));
}

export function channelCorrelation(channels) {
  if (channels.length < 2) return 1;
  const a = channels[0];
  const b = channels[1];
  const n = Math.min(a.length, b.length);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += a[i] * b[i];
    sxx += a[i] * a[i];
    syy += b[i] * b[i];
  }
  if (sxx <= EPS || syy <= EPS) return 0;
  return sxy / Math.sqrt(sxx * syy);
}

export function clippingStats(channels) {
  let count = 0;
  let runs = 0;
  let maxRun = 0;
  for (const ch of channels) {
    let run = 0;
    for (let i = 0; i < ch.length; i++) {
      if (Math.abs(ch[i]) >= 0.999999) {
        count++;
        if (run === 0) runs++;
        run++;
        if (run > maxRun) maxRun = run;
      } else {
        run = 0;
      }
    }
  }
  return { count, runs, maxRun };
}
