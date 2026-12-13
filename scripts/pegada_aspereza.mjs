// Pegada con ventanas fijas y procedencia de los picos nuevos del preset Brillo.
import * as dsp from '../js/dsp.js';
const { dbToGain, highpass4, lowpass4, filterChannel, generateRapDemo, analyze, detectClicks, integratedLoudness } = dsp;
const { runMasterPipeline } = await import('../js/dsp/pipeline.js');
const { RAP } = await import('../js/app/state.js');
const { presetTargetBands } = await import('../js/dsp/presets.js');

const fs = 44100;
const band = (ch, lo, hi) => lowpass4(fs, hi).reduce((c, k) => filterChannel(c, k), highpass4(fs, lo).reduce((c, k) => filterChannel(c, k), ch));

const demo = generateRapDemo({ sampleRate: fs, duration: 12, lowBoostDb: 6, seed: 777 });
const original = demo.channels;

// Onsets fijos: se detectan una sola vez sobre el original y se usan las mismas
// ventanas de tiempo para todas las versiones.
const env = band(original[0], 40, 130);
const win = Math.round(fs * 0.01);
const flux = [];
let last = 0;
for (let i = 0; i < env.length; i += win) {
  let p = 0;
  for (let j = i; j < Math.min(i + win, env.length); j++) p += env[j] * env[j];
  const v = Math.sqrt(p / win);
  flux.push(Math.max(0, v - last));
  last = v;
}
const sorted = [...flux].sort((a, b) => a - b);
const med = sorted[Math.floor(sorted.length * 0.5)];
const p95 = sorted[Math.floor(sorted.length * 0.95)];
const thr = Math.max(med + 0.25 * (p95 - med), med * 1.6);
const onsets = [];
for (let i = 1; i < flux.length; i++) {
  if (flux[i] > thr && flux[i] >= flux[i - 1] && (!onsets.length || i - onsets[onsets.length - 1] > 0.16 * fs / win)) onsets.push(Math.round(i * win));
}
function attackFixed(channels) {
  const e = band(channels[0], 40, 130);
  let sum = 0, n = 0;
  for (const s0 of onsets) {
    const s1 = s0 + Math.round(fs * 0.025), s2 = s1 + Math.round(fs * 0.15);
    if (s2 >= e.length) continue;
    const en = (x, y) => { let p = 0; for (let j = x; j < y; j++) p += e[j] * e[j]; return p / (y - x); };
    const a = en(s0, s1), b = en(s1, s2);
    if (a > 1e-12 && b > 1e-12) { sum += 10 * Math.log10(a / b); n++; }
  }
  return +(sum / n).toFixed(2);
}
function crest(channels) {
  let pk = 0, rms = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) { pk = Math.max(pk, Math.abs(ch[i])); rms += ch[i] * ch[i]; }
  return +(20 * Math.log10(pk) - 10 * Math.log10(rms / (channels[0].length * channels.length))).toFixed(2);
}

const out = {};
out.original = { lufs: +integratedLoudness(original, fs).toFixed(2), ataque: attackFixed(original), crest: crest(original), ...detectClicks(original, fs) };
for (const preset of ['grave', 'clara', 'brillo']) {
  const track = { name: 'a.wav', sampleRate: fs, channels: original, analysis: analyze(original, fs) };
  const r = runMasterPipeline({ tracks: [track], targetBands: presetTargetBands(preset), preset, rap: { ...RAP }, hasReference: false }, () => {});
  const ch = r.entries[0].processed.channels;
  out[preset] = { lufs: +r.entries[0].processed.analysis.lufs.toFixed(2), ataque: attackFixed(ch), crest: crest(ch), ...detectClicks(ch, fs) };
}
console.log('PEGADA con las mismas ventanas de tiempo (dB ataque/cuerpo, 42 onsets fijos):');
for (const [k, v] of Object.entries(out)) {
  console.log(' ', k.padEnd(8), 'ataque', String(v.ataque).padStart(5), '| crest', String(v.crest).padStart(5),
    '| lufs', String(v.lufs).padStart(6), '| eventos', v.count, '| picos', v.spikes, '| escalones', v.steps, '| peor', v.worstDb.toFixed(2), 'dBFS');
}

// Procedencia de los picos: posicion + banda dominante del salto (agudo 6-20k, medio 1-4k, grave 40-500).
function spikeProfile(channels) {
  const c = detectClicks(channels, fs);
  const prof = { agudo: 0, medio: 0, grave: 0 };
  for (const chIdx of [0, 1]) {
    const ch = channels[chIdx];
    const hi = band(ch, 6000, 20000), mid = band(ch, 1000, 4000), lo = band(ch, 40, 500);
    const d = new Float64Array(ch.length);
    for (let i = 1; i < ch.length; i++) d[i] = Math.abs(ch[i] - ch[i - 1]);
    const win2 = Math.max(8, Math.round(0.04 * fs));
    let sum = 0;
    const mean = new Float64Array(ch.length);
    for (let i = 0; i < ch.length; i++) { sum += d[i]; if (i >= win2) sum -= d[i - win2]; mean[i] = sum / Math.min(i + 1, win2); }
    let lastI = -999;
    for (let i = 2; i < ch.length - 2; i++) {
      if (d[i] < 0.002 || i - lastI < 3) continue;
      if (d[i] <= 8 * (mean[i] + 1e-12)) continue;
      const back = Math.abs((ch[i] - ch[i - 1]) + (ch[i + 1] - ch[i]));
      const isSpike = back < 0.35 * d[i];
      const isStep = d[i + 1] < 0.25 * d[i] && d[i - 1] < 0.25 * d[i];
      if (!isSpike && !isStep) continue;
      const w0 = Math.max(0, i - 16), w1 = Math.min(ch.length, i + 64);
      const en = (a) => { let p = 0; for (let j = w0; j < w1; j++) p += a[j] * a[j]; return p; };
      const e = { hi: en(hi), mid: en(mid), lo: en(lo) };
      if (e.hi >= e.mid && e.hi >= e.lo) prof.agudo++;
      else if (e.mid >= e.lo) prof.medio++;
      else prof.grave++;
      lastI = i;
    }
  }
  return prof;
}
console.log('\nBANDA DOMINANTE DE CADA EVENTO SENALADO:');
for (const [k, v] of Object.entries(out)) {
  const ch = k === 'original' ? original : null;
  if (!ch) continue;
  console.log(' ', k, JSON.stringify(spikeProfile(ch)));
}
for (const preset of ['grave', 'clara', 'brillo']) {
  const track = { name: 'a.wav', sampleRate: fs, channels: original, analysis: analyze(original, fs) };
  const r = runMasterPipeline({ tracks: [track], targetBands: presetTargetBands(preset), preset, rap: { ...RAP }, hasReference: false }, () => {});
  console.log(' ', preset, JSON.stringify(spikeProfile(r.entries[0].processed.channels)));
}
