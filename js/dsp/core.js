// Primitivas de senal: constantes, biquads RBJ, FFT y utilidades numericas.
// Motor DSP offline de TBT Mastering Bot.
// Referencias tecnicas: RBJ Audio EQ Cookbook (biquads), ITU-R BS.1770-4 (loudness),
// EBU Tech 3342 (LRA), ITU-R BS.1770-4 Anexo 2 (true peak por sobremuestreo).

export const THIRD_CENTERS = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630,
  800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000,
  12500, 16000, 20000,
];

export const ZONES = {
  low: { min: 20, max: 250, label: 'Graves', range: '20-250 Hz' },
  mid: { min: 250, max: 4000, label: 'Medios', range: '250 Hz-4 kHz' },
  high: { min: 4000, max: 20001, label: 'Agudos', range: '4-20 kHz' },
};

export const EPS = 1e-12;

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const dbToGain = (db) => Math.pow(10, db / 20);
export const gainToDb = (x) => 20 * Math.log10(Math.max(Math.abs(x), EPS));
export const powerToDb = (x) => 10 * Math.log10(Math.max(x, EPS));

function normalizeBiquad(b0, b1, b2, a0, a1, a2) {
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

export function lowShelf(fs, f0, gainDb, S = 1) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / fs;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = (sin / 2) * Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
  const sq = 2 * Math.sqrt(A) * alpha;
  return normalizeBiquad(
    A * (A + 1 - (A - 1) * cos + sq),
    2 * A * (A - 1 - (A + 1) * cos),
    A * (A + 1 - (A - 1) * cos - sq),
    A + 1 + (A - 1) * cos + sq,
    -2 * (A - 1 + (A + 1) * cos),
    A + 1 + (A - 1) * cos - sq,
  );
}

export function highShelf(fs, f0, gainDb, S = 1) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / fs;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = (sin / 2) * Math.sqrt((A + 1 / A) * (1 / S - 1) + 2);
  const sq = 2 * Math.sqrt(A) * alpha;
  return normalizeBiquad(
    A * (A + 1 + (A - 1) * cos + sq),
    -2 * A * (A - 1 + (A + 1) * cos),
    A * (A + 1 + (A - 1) * cos - sq),
    A + 1 - (A - 1) * cos + sq,
    2 * (A - 1 - (A + 1) * cos),
    A + 1 - (A - 1) * cos - sq,
  );
}

export function peaking(fs, f0, gainDb, Q = 1) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / fs;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * Q);
  return normalizeBiquad(
    1 + alpha * A,
    -2 * cos,
    1 - alpha * A,
    1 + alpha / A,
    -2 * cos,
    1 - alpha / A,
  );
}

export function highpass(fs, f0, Q = Math.SQRT1_2) {
  const w0 = (2 * Math.PI * f0) / fs;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * Q);
  return normalizeBiquad(
    (1 + cos) / 2,
    -(1 + cos),
    (1 + cos) / 2,
    1 + alpha,
    -2 * cos,
    1 - alpha,
  );
}

export function lowpass(fs, f0, Q = Math.SQRT1_2) {
  const w0 = (2 * Math.PI * f0) / fs;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * Q);
  return normalizeBiquad(
    (1 - cos) / 2,
    1 - cos,
    (1 - cos) / 2,
    1 + alpha,
    -2 * cos,
    1 - alpha,
  );
}

const BUTTERWORTH_Q = [0.541196100146197, 1.306562964876377];

export const highpass4 = (fs, f0) => BUTTERWORTH_Q.map((q) => highpass(fs, f0, q));
export const lowpass4 = (fs, f0) => BUTTERWORTH_Q.map((q) => lowpass(fs, f0, q));

export function biquadResponseDb(c, f, fs) {
  const w = (2 * Math.PI * f) / fs;
  const z1r = Math.cos(w);
  const z1i = -Math.sin(w);
  const z2r = Math.cos(2 * w);
  const z2i = -Math.sin(2 * w);
  const nr = c.b0 + c.b1 * z1r + c.b2 * z2r;
  const ni = c.b1 * z1i + c.b2 * z2i;
  const dr = 1 + c.a1 * z1r + c.a2 * z2r;
  const di = c.a1 * z1i + c.a2 * z2i;
  return 20 * Math.log10(Math.hypot(nr, ni) / Math.max(Math.hypot(dr, di), EPS));
}

// El pre-enfriamiento repite la primera muestra antes del indice 0 para que el
// filtro llegue estabilizado al inicio: sin eso, un paso brusco de DC al arrancar
// se convierte en un golpe audible en los primeros milisegundos.
export function applyBiquadInPlace(data, c, preroll = 0) {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const pre = Math.max(0, Math.min(Math.round(preroll) || 0, data.length));
  for (let i = -pre; i < data.length; i++) {
    const x = data[i < 0 ? 0 : i];
    const y = c.b0 * x + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    if (i >= 0) data[i] = y;
  }
}

export function filterChannel(channel, coeffs, preroll = 0) {
  const out = new Float32Array(channel);
  applyBiquadInPlace(out, coeffs, preroll);
  return out;
}

export function applyFilterStages(channels, stages, preroll = 0) {
  const out = channels.map((ch) => new Float32Array(ch));
  for (const stage of stages) {
    for (const ch of out) applyBiquadInPlace(ch, stage, preroll);
  }
  return out;
}

// Corte en los extremos de la pista: el ultimo sample suele quedar a mitad de onda
// y el primero entra de golpe, y ambos casos suenan como un chasquido al reproducir
// o al hacer loop. Son dos medias ondas elevadas, sin margen de ganancia en el medio.
export function edgeFade(channels, fs, inMs = 2, outMs = 8) {
  const ni = Math.max(0, Math.round((inMs / 1000) * fs));
  const no = Math.max(0, Math.round((outMs / 1000) * fs));
  return channels.map((ch) => {
    const out = new Float32Array(ch);
    const n = out.length;
    const a = Math.min(ni, Math.floor(n / 2));
    for (let i = 0; i < a; i++) out[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / a);
    const b = Math.min(no, Math.floor(n / 2));
    for (let k = 0; k < b; k++) {
      const i = n - 1 - k;
      out[i] *= 0.5 - 0.5 * Math.cos((Math.PI * k) / b);
    }
    return out;
  });
}

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let start = 0; start < n; start += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < half; j++) {
        const a = start + j;
        const b = a + half;
        const vr = re[b] * cr - im[b] * ci;
        const vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr;
        im[b] = im[a] - vi;
        re[a] += vr;
        im[a] += vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export function hannWindow(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  return w;
}

export function percentile(values, p) {
  if (!values.length) return 0;
  const idx = (values.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return values[lo] + (values[hi] - values[lo]) * (idx - lo);
}

export function scaleChannels(channels, gain) {
  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) out[i] = ch[i] * gain;
    return out;
  });
}
