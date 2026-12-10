import { applyFilterStages, filterChannel, highpass, lowShelf, lowpass } from './core.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateDemo({ sampleRate = 44100, duration = 12, lowBoostDb = 5, seed = 1234 } = {}) {
  const n = Math.floor(sampleRate * duration);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rnd = mulberry32(seed);
  const beat = 0.5;
  const add = (i, value, pan = 0) => {
    const l = value * Math.sqrt((1 - pan) / 2);
    const r = value * Math.sqrt((1 + pan) / 2);
    left[i] += l;
    right[i] += r;
  };

  for (let b = 0; b * beat < duration; b++) {
    const start = Math.floor(b * beat * sampleRate);
    const len = Math.floor(0.42 * sampleRate);
    for (let i = 0; i < len && start + i < n; i++) {
      const t = i / sampleRate;
      const f = 45 + 65 * Math.exp(-t / 0.035);
      const env = Math.exp(-t / 0.16);
      const body = Math.sin(2 * Math.PI * f * t) * env * 0.55;
      const click = (rnd() * 2 - 1) * Math.exp(-t / 0.004) * 0.12;
      add(start + i, body + click, 0);
    }
  }

  const bassNotes = [55, 55, 65.41, 49];
  for (let q = 0; q * beat < duration; q++) {
    const f = bassNotes[q % bassNotes.length];
    const start = Math.floor(q * beat * sampleRate);
    const len = Math.floor(0.46 * sampleRate);
    for (let i = 0; i < len && start + i < n; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.006) * Math.exp(-t / 0.26);
      const raw = Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t);
      add(start + i, Math.tanh(1.6 * raw) * env * 0.17, 0);
    }
  }

  const chords = [
    [220, 261.63, 329.63],
    [196, 246.94, 293.66],
  ];
  for (let c = 0; c * 2 * beat < duration; c++) {
    const triad = chords[c % 2];
    const start = Math.floor(c * 2 * beat * sampleRate);
    const len = Math.floor(2.2 * beat * sampleRate);
    for (let i = 0; i < len && start + i < n; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.12) * Math.exp(-t / 0.9);
      let value = 0;
      for (const f of triad) {
        value += Math.sin(2 * Math.PI * f * t) + 0.2 * Math.sin(4 * Math.PI * f * t);
      }
      add(start + i, value * env * 0.035, 0);
    }
  }

  const leadNotes = [440, 523.25, 659.25, 587.33];
  for (let s = 0; s * 2 * beat < duration; s++) {
    const f = leadNotes[s % leadNotes.length];
    const start = Math.floor(s * 2 * beat * sampleRate);
    const len = Math.floor(0.9 * sampleRate);
    for (let i = 0; i < len && start + i < n; i++) {
      const t = i / sampleRate;
      const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 5 * t);
      const env = Math.min(1, t / 0.02) * Math.exp(-t / 0.5);
      const value = Math.sin(2 * Math.PI * f * vib * t) + 0.18 * Math.sin(4 * Math.PI * f * vib * t);
      add(start + i, value * env * 0.055, s % 2 === 0 ? -0.25 : 0.25);
    }
  }

  for (let h = 0; h * 0.25 + 0.125 < duration; h++) {
    const start = Math.floor((h * 0.25 + 0.125) * sampleRate);
    const len = Math.floor(0.04 * sampleRate);
    let prev = 0;
    for (let i = 0; i < len && start + i < n; i++) {
      const noise = rnd() * 2 - 1;
      const hp = noise - prev;
      prev = noise;
      const env = Math.exp(-i / (0.012 * sampleRate));
      add(start + i, hp * env * 0.035, h % 2 === 0 ? -0.4 : 0.4);
    }
  }

  let outL = left;
  let outR = right;
  if (lowBoostDb !== 0) {
    const shelf = lowShelf(sampleRate, 120, lowBoostDb, 1);
    outL = filterChannel(left, shelf);
    outR = filterChannel(right, shelf);
  }

  let peak = 0;
  for (let i = 0; i < n; i++) {
    peak = Math.max(peak, Math.abs(outL[i]), Math.abs(outR[i]));
  }
  const gain = peak > 0 ? 0.501187 / peak : 1;
  for (let i = 0; i < n; i++) {
    outL[i] *= gain;
    outR[i] *= gain;
  }
  return { channels: [outL, outR], sampleRate, name: lowBoostDb ? 'Demo track (graves realzados)' : 'Demo referencia (equilibrada)' };
}

export function generateRapDemo({ sampleRate = 44100, duration = 12, lowBoostDb = 0, seed = 777 } = {}) {
  const n = Math.floor(sampleRate * duration);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rnd = mulberry32(seed);
  const beat = 60 / 140;
  const bar = beat * 4;
  const add = (i, value, pan = 0) => {
    const l = value * Math.sqrt((1 - pan) / 2);
    const r = value * Math.sqrt((1 + pan) / 2);
    left[i] += l;
    right[i] += r;
  };

  const roots = [82.41, 73.42, 65.41, 55];
  for (let b = 0; b * 2 * beat < duration; b++) {
    const base = roots[b % roots.length];
    const start = Math.floor(b * 2 * beat * sampleRate);
    const len = Math.min(n - start, Math.floor(1.9 * beat * sampleRate));
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const f = base * (1 + 0.28 * Math.exp(-t / 0.05));
      const env = Math.min(1, t / 0.004) * Math.exp(-t / 0.62);
      const raw = Math.sin(2 * Math.PI * f * t) + 0.22 * Math.sin(4 * Math.PI * f * t);
      add(start + i, Math.tanh(1.5 * raw) * env * 0.10, 0);
    }
  }

  for (let barIdx = 0; barIdx * bar < duration; barIdx++) {
    for (const offset of [0, 0.5]) {
      const start = Math.floor((barIdx + offset) * bar * sampleRate);
      const len = Math.min(n - start, Math.floor(0.3 * sampleRate));
      for (let i = 0; i < len; i++) {
        const t = i / sampleRate;
        const f = 105 * Math.exp(-t / 0.03) + 55;
        const env = Math.exp(-t / 0.11);
        const click = (rnd() * 2 - 1) * Math.exp(-t / 0.003) * 0.10;
        add(start + i, Math.tanh(1.5 * (Math.sin(2 * Math.PI * f * t) * env + click)) * 0.30, 0);
      }
    }
  }

  const snare = [new Float32Array(n), new Float32Array(n)];
  for (let barIdx = 0; barIdx * bar < duration; barIdx++) {
    const start = Math.floor((barIdx + 0.75) * bar * sampleRate);
    const len = Math.min(n - start, Math.floor(0.26 * sampleRate));
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const noise = rnd() * 2 - 1;
      const env = Math.exp(-t / 0.075);
      const body = 0.12 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t / 0.045);
      const value = (noise * env + body) * 0.26;
      snare[0][start + i] += value * Math.SQRT1_2;
      snare[1][start + i] += value * Math.SQRT1_2;
    }
    const echo = start + Math.floor(0.012 * sampleRate);
    if (echo < n) {
      for (let i = 0; i < 400 && echo + i < n; i++) {
        const value = (rnd() * 2 - 1) * Math.exp(-i / (0.02 * sampleRate)) * 0.08;
        add(echo + i, value, 0.15);
      }
    }
  }
  const clapStages = [highpass(sampleRate, 250), lowpass(sampleRate, 7500)];
  const clap = applyFilterStages(snare, clapStages);
  for (let i = 0; i < n; i++) {
    left[i] += clap[0][i];
    right[i] += clap[1][i];
  }

  const hats = [new Float32Array(n), new Float32Array(n)];
  for (let h = 0; h * 0.5 * beat < duration; h++) {
    const start = Math.floor(h * 0.5 * beat * sampleRate);
    const accent = h % 4 === 0 ? 1.4 : h % 2 === 0 ? 1 : 0.7;
    const len = Math.min(n - start, Math.floor(0.05 * sampleRate));
    const pan = h % 2 === 0 ? -0.35 : 0.35;
    for (let i = 0; i < len; i++) {
      const env = Math.exp(-i / (0.01 * sampleRate));
      const value = (rnd() * 2 - 1) * env * 0.025 * accent;
      hats[0][start + i] += value * Math.sqrt((1 - pan) / 2);
      hats[1][start + i] += value * Math.sqrt((1 + pan) / 2);
    }
  }
  const hatStages = [highpass(sampleRate, 7000), lowpass(sampleRate, 10000)];
  const hihat = applyFilterStages(hats, hatStages);
  for (let i = 0; i < n; i++) {
    left[i] += hihat[0][i];
    right[i] += hihat[1][i];
  }

  const pad = [
    [110, 130.81, 164.81],
    [98, 123.47, 146.83],
  ];
  for (let barIdx = 0; barIdx * bar < duration; barIdx++) {
    const chord = pad[barIdx % pad.length];
    const start = Math.floor(barIdx * bar * sampleRate);
    const len = Math.min(n - start, Math.floor(bar * sampleRate));
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.25) * Math.exp(-t / 2.2);
      let value = 0;
      for (const f of chord) {
        value += Math.sin(2 * Math.PI * f * t) + 0.16 * Math.sin(4 * Math.PI * f * t) + 0.08 * Math.sin(6 * Math.PI * f * t);
      }
      add(start + i, value * env * 0.018, 0);
    }
  }

  const voice = [
    [220, 261.63, 329.63],
    [196, 246.94, 293.66],
  ];
  for (let barIdx = 0; barIdx * bar < duration; barIdx++) {
    const chord = voice[barIdx % voice.length];
    const start = Math.floor(barIdx * bar * sampleRate);
    const len = Math.min(n - start, Math.floor(bar * sampleRate));
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.06) * Math.min(1, (len / sampleRate - t) / 0.08) * (0.7 + 0.3 * Math.exp(-t / 0.5));
      let value = 0;
      for (const f of chord) {
        const vib = 1 + 0.003 * Math.sin(2 * Math.PI * 4.5 * t);
        for (let h = 1; h <= 12; h++) {
          value += Math.sin(2 * Math.PI * f * h * vib * t) / h;
        }
      }
      add(start + i, value * env * 0.045, 0);
    }
  }

  let outL = left;
  let outR = right;
  if (lowBoostDb !== 0) {
    const shelf = lowShelf(sampleRate, 120, lowBoostDb, 1);
    outL = filterChannel(left, shelf);
    outR = filterChannel(right, shelf);
  }

  let peak = 0;
  for (let i = 0; i < n; i++) {
    peak = Math.max(peak, Math.abs(outL[i]), Math.abs(outR[i]));
  }
  const gain = peak > 0 ? 0.501187 / peak : 1;
  for (let i = 0; i < n; i++) {
    outL[i] *= gain;
    outR[i] *= gain;
  }
  return { channels: [outL, outR], sampleRate };
}
