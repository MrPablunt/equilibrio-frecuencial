// Auditoría de la doctrina TBT sobre la cadena en vigor: pegada, dinámica,
// separación, identidad por preset y transparencia de lo que se reporta.
// Uso: node scripts/doctrina_audit.mjs
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as dsp from '../js/dsp.js';

const {
  dbToGain, scaleChannels, integratedLoudness, loudnessRange, truePeakEstimate,
  kWeightChannel, detectClicks, generateRapDemo, analyze, thirdOctave, encodeWav,
} = dsp;
const { runMasterPipeline } = await import('../js/dsp/pipeline.js');
const { RAP } = await import('../js/app/state.js');
const { presetTargetBands } = await import('../js/dsp/presets.js');

const FFMPEG = 'C:/Users/pablu/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.2-full_build/bin/ffmpeg.exe';
const fs = 44100;
const TMP = mkdtempSync(join(tmpdir(), 'tbt-doctrina-'));

function ffmpegMeasure(path) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  const text = `${r.stdout || ''}\n${r.stderr || ''}`;
  const num = (re) => { const m = text.match(re); return m ? Number(m[1]) : null; };
  return {
    lufs: num(/Integrated loudness:\s*[\r\n]*\s*I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/),
    truePeak: num(/True peak:\s*[\r\n]*\s*Peak:\s+(-?\d+(?:\.\d+)?)\s+dBFS/),
    lra: num(/Loudness range:\s*[\r\n]*\s*LRA:\s+(-?\d+(?:\.\d+)?)\s+LU/),
  };
}

const rmsDb = (ch) => {
  let s = 0;
  for (let i = 0; i < ch.length; i++) s += ch[i] * ch[i];
  return 10 * Math.log10(Math.max(s / ch.length, 1e-12));
};
const crestDb = (channels) => +(truePeakEstimate(channels) - rmsDb(channels[0])).toFixed(2);

// Zonas propias para la doctrina: sub, cuerpo del kick, barro, medios, presencia, aire.
const GROUPS = {
  sub: [20, 50, 63, 80, 100, 125],
  kick: [63, 80, 100, 125],
  mud: [200, 250, 315, 400, 500],
  mid: [630, 800, 1000, 1250, 1600],
  presence: [2000, 2500, 3150, 4000],
  air: [10000, 12500, 16000, 20000],
};
function groups(bands) {
  const map = new Map(bands.map((b) => [b.center, b.db]));
  const out = {};
  for (const [name, centers] of Object.entries(GROUPS)) {
    const vals = centers.map((c) => map.get(c)).filter((v) => Number.isFinite(v));
    out[name] = +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2);
  }
  return out;
}

// Banda del kick (40-130 Hz) y ataque: energía de los primeros 25 ms frente a los
// 150 ms siguientes, promediada sobre los golpes detectados por flujo de envolvente.
function kickBand(channels) {
  return channels.map((ch) => {
    let c = highpassAll(ch);
    c = lowpassAll(c);
    return c;
  });
}
const { highpass4, lowpass4, filterChannel } = dsp;
const highpassAll = (ch) => highpass4(fs, 40).reduce((c, k) => filterChannel(c, k), ch);
const lowpassAll = (ch) => lowpass4(fs, 130).reduce((c, k) => filterChannel(c, k), ch);

function attackRatio(channels) {
  const env = kickBand(channels)[0];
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
  const p95 = sorted[Math.floor(sorted.length * 0.95)];
  const thr = Math.max(med + 0.25 * (p95 - med), med * 1.6);
  const hop = win / fs;
  const onsets = [];
  for (let i = 1; i < flux.length; i++) {
    if (flux[i] > thr && flux[i] >= flux[i - 1] && (!onsets.length || (i - onsets[onsets.length - 1]) * hop > 0.16)) onsets.push(i);
  }
  let sum = 0, n = 0;
  for (const o of onsets) {
    const s0 = Math.round(o * hop * fs);
    const s1 = s0 + Math.round(fs * 0.025);
    const s2 = s1 + Math.round(fs * 0.15);
    if (s2 >= env.length) continue;
    const e = (x, y) => { let p = 0; for (let j = x; j < y; j++) p += env[j] * env[j]; return p / (y - x); };
    const at = e(s0, s1), bo = e(s1, s2);
    if (at > 1e-12 && bo > 1e-12) { sum += 10 * Math.log10(at / bo); n++; }
  }
  return { golpes: onsets.length, medidos: n, ataqueDb: n ? +(sum / n).toFixed(2) : null };
}

// Rango de sonoridad en ventanas de 400 ms (K-weighted): proxy de movimiento
// macro cuando la pista de prueba es un bucle sin secciones.
function shortTermSpread(channels) {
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

const demo = generateRapDemo({ sampleRate: fs, duration: 12, lowBoostDb: 6, seed: 777 });
const original = demo.channels;
const origLufs = integratedLoudness(original, fs);
const base = {
  lufs: +origLufs.toFixed(2), tp: +truePeakEstimate(original).toFixed(2),
  lra: +loudnessRange(original, fs).toFixed(2), crest: crestDb(original),
  ataque: attackRatio(original), st: shortTermSpread(original),
  chasquidos: detectClicks(original, fs).count, zonas: groups(thirdOctave(original, fs)),
};

const rows = { base }, audio = {};
for (const preset of ['grave', 'clara', 'brillo']) {
  const track = { name: `${preset}.wav`, sampleRate: fs, channels: original, analysis: analyze(original, fs) };
  const out = runMasterPipeline(
    { tracks: [track], targetBands: presetTargetBands(preset), preset, rap: { ...RAP }, hasReference: false },
    () => {},
  );
  const p = out.entries[0].processed;
  const ch = p.channels;
  audio[preset] = { ch, lufs: p.analysis.lufs };
  const matched = scaleChannels(ch, dbToGain(origLufs - p.analysis.lufs));
  const path = join(TMP, `${preset}.wav`);
  writeFileSync(path, Buffer.from(encodeWav(ch, fs, { bitDepth: 24 })));
  const cm = detectClicks(matched, fs);
  rows[preset] = {
    interfaz: {
      pedido: p.requestedLufs, aplicado: +p.appliedLufs.toFixed(2), tp: +p.analysis.truePeak.toFixed(2),
      lra: +p.analysis.lra.toFixed(2), grMax: +p.limiter.maxGrDb.toFixed(2), grAvg: +p.limiter.avgGrDb.toFixed(2),
      saltos: p.limiter.gainJumps, peorSalto: p.limiter.worstGainJump, duck: p.kick.maxDuck,
      achievable: p.achievable !== false, adaptado: !!p.adapted,
    },
    ffmpeg: ffmpegMeasure(path),
    lufs: +p.analysis.lufs.toFixed(2), tp: +truePeakEstimate(ch).toFixed(2),
    lra: +loudnessRange(ch, fs).toFixed(2), crest: crestDb(ch), crestMatch: crestDb(matched),
    ataque: attackRatio(ch), ataqueMatch: attackRatio(matched),
    st: shortTermSpread(ch), stMatch: shortTermSpread(matched),
    chasquidosMatch: cm.count, peorMatch: cm.worstDb ?? null,
    zonas: groups(thirdOctave(matched, fs)),
    subioLufs: +(p.analysis.lufs - origLufs).toFixed(2),
  };
}

const names = Object.keys(audio);
const dist = {};
for (let i = 0; i < names.length; i++) {
  for (let j = i + 1; j < names.length; j++) {
    const a = thirdOctave(scaleChannels(audio[names[i]].ch, dbToGain(origLufs - audio[names[i]].lufs)), fs);
    const b = thirdOctave(scaleChannels(audio[names[j]].ch, dbToGain(origLufs - audio[names[j]].lufs)), fs);
    let s = 0;
    for (let k = 0; k < a.length; k++) { const d = a[k].db - b[k].db; s += d * d; }
    dist[`${names[i]} vs ${names[j]}`] = +Math.sqrt(s / a.length).toFixed(2);
  }
}
console.log(JSON.stringify({ base, rows, distTonalsRMS_dB: dist }, null, 1));
rmSync(TMP, { recursive: true, force: true });
