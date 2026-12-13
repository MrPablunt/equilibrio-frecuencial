// Curva nivel/dinámica de la cadena: qué LUFS, LRA, movimiento macro y pegada
// entrega cada tope de reducción del limitador, por preset.
// Uso: node scripts/dinamica_curva.mjs
import * as dsp from '../js/dsp.js';
const { dbToGain, scaleChannels, integratedLoudness, loudnessRange, kWeightChannel, generateRapDemo, analyze } = dsp;
const { runMasterPipeline } = await import('../js/dsp/pipeline.js');
const { RAP } = await import('../js/app/state.js');
const { presetTargetBands } = await import('../js/dsp/presets.js');

const fs = 44100;
function stSpread(channels) {
  const k = channels.map((ch) => kWeightChannel(ch, fs));
  const w = Math.round(fs * 0.4);
  const vals = [];
  for (let i = 0; i + w <= k[0].length; i += Math.round(fs * 0.1)) {
    let s = 0;
    for (let j = i; j < i + w; j++) s += (k[0][j] * k[0][j] + k[1][j] * k[1][j]) / 2;
    vals.push(10 * Math.log10(Math.max(s / w, 1e-12)));
  }
  vals.sort((a, b) => a - b);
  return +(vals[Math.floor(vals.length * 0.95)] - vals[Math.floor(vals.length * 0.05)]).toFixed(2);
}
function attack(channels) {
  const { highpass4, lowpass4, filterChannel } = dsp;
  const env = channels.map((ch) => lowpass4(fs, 130).reduce((c, k) => filterChannel(c, k), highpass4(fs, 40).reduce((c, k) => filterChannel(c, k), ch)))[0];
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
  const med = sorted[Math.floor(sorted.length * 0.5)] || 1e-9;
  const thr = Math.max(med + 0.25 * ((sorted[Math.floor(sorted.length * 0.95)]) - med), med * 1.6);
  const hop = win / fs;
  const onsets = [];
  for (let i = 1; i < flux.length; i++) {
    if (flux[i] > thr && flux[i] >= flux[i - 1] && (!onsets.length || (i - onsets[onsets.length - 1]) * hop > 0.16)) onsets.push(i);
  }
  let sum = 0, n = 0;
  for (const o of onsets) {
    const s0 = Math.round(o * hop * fs), s1 = s0 + Math.round(fs * 0.025), s2 = s1 + Math.round(fs * 0.15);
    if (s2 >= env.length) continue;
    const e = (x, y) => { let p = 0; for (let j = x; j < y; j++) p += env[j] * env[j]; return p / (y - x); };
    const at = e(s0, s1), bo = e(s1, s2);
    if (at > 1e-12 && bo > 1e-12) { sum += 10 * Math.log10(at / bo); n++; }
  }
  return n ? +(sum / n).toFixed(2) : null;
}

const demo = generateRapDemo({ sampleRate: fs, duration: 12, lowBoostDb: 6, seed: 777 });
const original = demo.channels;
const orig = { lufs: +integratedLoudness(original, fs).toFixed(2), lra: +loudnessRange(original, fs).toFixed(2), st: stSpread(original), atk: attack(original) };
console.log('ORIGINAL', JSON.stringify(orig));

for (const preset of ['grave', 'clara', 'brillo']) {
  console.log('==', preset);
  for (const cap of [4, 5, 6, 7, 8, 10]) {
    const track = { name: 'a.wav', sampleRate: fs, channels: original, analysis: analyze(original, fs) };
    const out = runMasterPipeline(
      { tracks: [track], targetBands: presetTargetBands(preset), preset, rap: { ...RAP, maxStableGrDb: cap }, hasReference: false },
      () => {},
    );
    const p = out.entries[0].processed;
    const ch = p.channels;
    console.log('  tope', cap, '→', p.analysis.lufs.toFixed(2), 'LUFS | LRA', loudnessRange(ch, fs).toFixed(2),
      '| st', stSpread(ch), '| ataque', attack(ch), '| GR', p.limiter.maxGrDb.toFixed(1),
      '| TP', p.analysis.truePeak.toFixed(2), '| subio', (p.analysis.lufs - orig.lufs).toFixed(2));
  }
}
