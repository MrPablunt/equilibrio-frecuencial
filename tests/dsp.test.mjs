import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import * as dsp from '../js/dsp.js';
import { GLUE_TARGET_GR, PIPELINE_STEPS, analyzeTrack, runMasterPipeline } from '../js/dsp/pipeline.js';
import { RAP } from '../js/app/state.js';

const FFMPEG = 'C:/Users/pablu/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.2-full_build/bin/ffmpeg.exe';
const HAS_FFMPEG = existsSync(FFMPEG);
const TMP = mkdtempSync(join(tmpdir(), 'tbt-mastering-bot-'));
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));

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

function sine(fs, frequency, amplitude, duration, phase = 0, channels = 2) {
  const n = Math.floor(fs * duration);
  return Array.from({ length: channels }, () => {
    const ch = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      ch[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / fs + phase);
    }
    return ch;
  });
}

function whiteNoise(fs, amplitude, duration, seed = 7) {
  const n = Math.floor(fs * duration);
  const rnd = mulberry32(seed);
  return [0, 1].map(() => {
    const ch = new Float32Array(n);
    for (let i = 0; i < n; i++) ch[i] = (rnd() * 2 - 1) * amplitude;
    return ch;
  });
}

function pinkNoise(fs, amplitude, duration, seed = 11) {
  const n = Math.floor(fs * duration);
  const rnd = mulberry32(seed);
  const state = [0, 0, 0, 0, 0, 0, 0];
  const ch = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const w = rnd() * 2 - 1;
    state[0] = 0.99886 * state[0] + w * 0.0555179;
    state[1] = 0.99332 * state[1] + w * 0.0750759;
    state[2] = 0.969 * state[2] + w * 0.153852;
    state[3] = 0.8665 * state[3] + w * 0.3104856;
    state[4] = 0.55 * state[4] + w * 0.5329522;
    state[5] = -0.7616 * state[5] - w * 0.016898;
    ch[i] = (state[0] + state[1] + state[2] + state[3] + state[4] + state[5] + state[6] + w * 0.5362) * 0.11 * amplitude;
    state[6] = w * 0.115926;
  }
  return [ch, new Float32Array(ch)];
}

function wavPath(name, channels, fs, bitDepth = 32) {
  const buffer = dsp.encodeWav(channels, fs, { bitDepth });
  const path = join(TMP, name);
  writeFileSync(path, Buffer.from(buffer));
  return path;
}

function ffmpegMeasure(path) {
  const r = spawnSync(
    FFMPEG,
    ['-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  const text = `${r.stdout || ''}\n${r.stderr || ''}`;
  const i = text.match(/Integrated loudness:\s*[\r\n]*\s*I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/);
  const p = text.match(/True peak:\s*[\r\n]*\s*Peak:\s+(-?\d+(?:\.\d+)?)\s+dBFS/);
  const l = text.match(/Loudness range:\s*[\r\n]*\s*LRA:\s+(-?\d+(?:\.\d+)?)\s+LU/);
  if (!i) throw new Error(`ffmpeg sin resumen de loudness: ${text.slice(-800)}`);
  return { lufs: Number(i[1]), truePeak: p ? Number(p[1]) : null, lra: l ? Number(l[1]) : null };
}

function clampSweepCorrection(trackBands, refBands) {
  return dsp.suggestCorrection(trackBands, refBands, { strength: 1, maxDb: 6 });
}

test('FFT radix-2 coincide con la DFT directa', () => {
  const n = 64;
  const rnd = mulberry32(3);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    re[i] = rnd() * 2 - 1;
    im[i] = rnd() * 2 - 1;
  }
  const reRef = Float64Array.from(re);
  const imRef = Float64Array.from(im);
  dsp.fft(re, im);
  let maxErr = 0;
  for (let k = 0; k < n; k++) {
    let sr = 0;
    let si = 0;
    for (let t = 0; t < n; t++) {
      const ang = (-2 * Math.PI * k * t) / n;
      sr += reRef[t] * Math.cos(ang) - imRef[t] * Math.sin(ang);
      si += reRef[t] * Math.sin(ang) + imRef[t] * Math.cos(ang);
    }
    maxErr = Math.max(maxErr, Math.hypot(re[k] - sr, im[k] - si));
  }
  assert.ok(maxErr < 1e-8, `error FFT ${maxErr}`);
});

test('Respuesta de filtros RBJ segun diseno', () => {
  const fs = 44100;
  const shelf = dsp.lowShelf(fs, 100, 6, 1);
  assert.ok(Math.abs(dsp.biquadResponseDb(shelf, 20, fs) - 6) < 0.3);
  assert.ok(Math.abs(dsp.biquadResponseDb(shelf, 100, fs) - 3) < 0.6);
  assert.ok(Math.abs(dsp.biquadResponseDb(shelf, 20000, fs)) < 0.2);
  const hp = dsp.highpass(fs, 20, Math.SQRT1_2);
  assert.ok(dsp.biquadResponseDb(hp, 20, fs) < -2.9 && dsp.biquadResponseDb(hp, 20, fs) > -3.1);
  assert.ok(Math.abs(dsp.biquadResponseDb(hp, 1000, fs)) < 0.02);
});

test('Analisis por tercios de octava plano con ruido rosa', () => {
  const fs = 44100;
  const bands = dsp.thirdOctave(pinkNoise(fs, 0.5, 16), fs);
  const selected = bands.filter((b) => b.center >= 100 && b.center <= 10000);
  const values = selected.map((b) => b.db);
  const median = [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const maxDev = Math.max(...values.map((v) => Math.abs(v - median)));
  assert.ok(maxDev < 3, `desviacion ${maxDev.toFixed(2)} dB`);
});

test('LUFS BS.1770-4 coincide con ffmpeg ebur128', { skip: !HAS_FFMPEG }, () => {
  const fs = 44100;
  const ch = sine(fs, 1000, 0.1, 6);
  const path = wavPath('sine-1k.wav', ch, fs);
  const ff = ffmpegMeasure(path);
  const ours = dsp.integratedLoudness(ch, fs);
  assert.ok(Math.abs(ours - ff.lufs) < 0.25, `LUFS propio ${ours.toFixed(2)} vs ffmpeg ${ff.lufs}`);
  const tp = dsp.truePeakEstimate(ch);
  assert.ok(Math.abs(tp - ff.truePeak) < 0.4, `TP propio ${tp.toFixed(2)} vs ffmpeg ${ff.truePeak}`);
});

test('LUFS escala 1:1 con ganancia', () => {
  const fs = 48000;
  const ch = pinkNoise(fs, 0.2, 4);
  const base = dsp.integratedLoudness(ch, fs);
  const boosted = ch.map((c) => c.map((x) => x * dsp.dbToGain(6)));
  const after = dsp.integratedLoudness(boosted, fs);
  assert.ok(Math.abs(after - base - 6) < 0.05, `delta ${(after - base).toFixed(3)}`);
});

test('True peak detecta picos entre muestras (fs/4, 45 grados)', { skip: !HAS_FFMPEG }, () => {
  const fs = 44100;
  const ch = sine(fs, fs / 4, 0.9, 5, Math.PI / 4);
  const samplePeak = dsp.samplePeakDb(ch);
  const tp = dsp.truePeakEstimate(ch);
  const path = wavPath('intersample.wav', ch, fs);
  const ff = ffmpegMeasure(path);
  assert.ok(samplePeak < -3.8, `pico de muestra ${samplePeak}`);
  assert.ok(tp > samplePeak + 2.5, `TP ${tp} vs muestra ${samplePeak}`);
  assert.ok(Math.abs(tp - ff.truePeak) < 0.5, `TP propio ${tp.toFixed(2)} vs ffmpeg ${ff.truePeak}`);
});

test('WAV 24 bits ida y vuelta', () => {
  const fs = 44100;
  const n = 1000;
  const rnd = mulberry32(5);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    left[i] = (rnd() * 2 - 1) * 0.9;
    right[i] = (rnd() * 2 - 1) * 0.9;
  }
  const parsed = dsp.parseWav(dsp.encodeWav([left, right], fs, { bitDepth: 24 }));
  assert.equal(parsed.bitDepth, 24);
  assert.equal(parsed.sampleRate, fs);
  let maxErr = 0;
  for (let i = 0; i < n; i++) {
    maxErr = Math.max(maxErr, Math.abs(parsed.channels[0][i] - left[i]), Math.abs(parsed.channels[1][i] - right[i]));
  }
  assert.ok(maxErr < 2 / 8388608, `error ${maxErr}`);
});

test('Correccion por referencia reduce la desviacion de graves', () => {
  const fs = 44100;
  const ref = dsp.generateDemo({ sampleRate: fs, duration: 10, lowBoostDb: 0 });
  const track = dsp.generateDemo({ sampleRate: fs, duration: 10, lowBoostDb: 5 });
  const refBands = dsp.thirdOctave(ref.channels, fs);
  const trackBands = dsp.thirdOctave(track.channels, fs);
  const before = dsp.zoneShapeDeviation(trackBands, refBands, 'low').mean;
  assert.ok(before > 2.5, `desviacion de forma inicial ${before}`);
  const suggestion = clampSweepCorrection(trackBands, refBands);
  assert.ok(suggestion.valid);
  assert.ok(suggestion.low < -2, `ganancia sugerida ${suggestion.low}`);
  const plan = {
    hpf: { on: false },
    lpf: { on: false },
    eq: {
      low: { on: true, freq: 120, gain: suggestion.low },
      mid: { on: false, freq: 1000, q: 0.7, gain: 0 },
      high: { on: false, freq: 8000, gain: 0 },
    },
  };
  const corrected = dsp.applyEqStage(track.channels, fs, plan);
  const afterBands = dsp.thirdOctave(corrected, fs);
  const after = dsp.zoneDeviation(afterBands, refBands, 'low').mean;
  assert.ok(Math.abs(after) < 1.5, `desviacion final ${after}`);
  assert.ok(Math.abs(after) < Math.abs(before) * 0.5, `sin mejora suficiente: ${before} -> ${after}`);});

test('Compresor glue alcanza la reduccion objetivo 2-4 dB', () => {
  const fs = 44100;
  const ch = sine(fs, 1000, 0.3, 5);
  const threshold = dsp.estimateGlueThreshold(ch, fs, { targetGr: 2.5, ratio: 3 });
  const comp = dsp.glueCompressor(ch, fs, { threshold, ratio: 3, attack: 0.03, release: 0.12, knee: 6 });
  assert.ok(comp.maxGr > 1.5 && comp.maxGr < 5, `GR max ${comp.maxGr}`);
  assert.ok(comp.activePct > 50, `activo ${comp.activePct}`);
  const before = dsp.integratedLoudness(ch, fs);
  const after = dsp.integratedLoudness(comp.channels, fs);
  assert.ok(after < before - 0.5, `sin reduccion audible: ${before} -> ${after}`);
});

test('Umbral automatico sobre la senal ecualizada logra 2-4 dB de glue', () => {
  const fs = 44100;
  const demo = dsp.generateDemo({ sampleRate: fs, duration: 12, lowBoostDb: 5, seed: 2026 });
  const plan = {
    hpf: { on: true, freq: 20 },
    lpf: { on: true, freq: 20000 },
    eq: {
      low: { on: true, freq: 120, gain: -4.6 },
      mid: { on: true, freq: 1000, gain: 0, q: 0.8 },
      high: { on: true, freq: 12000, gain: 0 },
    },
    stereo: { monoLows: true, crossover: 120 },
  };
  const input = dsp.monoLows(dsp.applyEqStage(demo.channels, fs, plan), fs, 120);
  const threshold = dsp.estimateGlueThreshold(input, fs, { targetGr: 2.5, ratio: 3, attack: 0.03, release: 0.12 });
  const comp = dsp.glueCompressor(input, fs, { threshold, ratio: 3, attack: 0.03, release: 0.12, knee: 6 });
  assert.ok(comp.maxGr >= 1.5 && comp.maxGr <= 5, `GR max ${comp.maxGr} con umbral ${threshold}`);
});

test('Limitador respeta el techo de muestra', () => {
  const fs = 44100;
  const ch = whiteNoise(fs, 1.2, 4, 13);
  const lim = dsp.lookaheadLimiter(ch, fs, { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 });
  const peak = dsp.samplePeakDb(lim.channels);
  assert.ok(peak <= -0.99, `pico ${peak}`);
  assert.ok(lim.maxGr > 1, `GR ${lim.maxGr}`);
});

test('Master a objetivo -14 LUFS respeta true peak -1 dBTP', () => {
  const fs = 44100;
  const ch = whiteNoise(fs, 0.5, 5, 17);
  const result = dsp.masterToTarget(ch, fs, {
    targetLufs: -14,
    limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 },
  });
  assert.ok(result.truePeakDb <= -0.95, `TP ${result.truePeakDb}`);
  if (result.achievable) {
    assert.ok(Math.abs(result.lufs + 14) < 0.35, `LUFS ${result.lufs}`);
  }
});

test('Subgraves pasan a mono y se conservan los agudos', () => {
  const fs = 44100;
  const n = fs * 3;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const low = 0.5 * Math.sin((2 * Math.PI * 50 * i) / fs);
    const high = 0.1 * Math.sin((2 * Math.PI * 5000 * i) / fs);
    left[i] = low + high;
    right[i] = -low + high;
  }
  const before = dsp.sideLowLevelDb([left, right], fs, 120);
  const mono = dsp.monoLows([left, right], fs, 120);
  const after = dsp.sideLowLevelDb(mono, fs, 120);
  assert.ok(before > 5, `side low inicial ${before}`);
  assert.ok(after < -10, `side low final ${after}`);
  assert.ok(before - after > 25, `mejora ${before - after}`);
  const corr = dsp.channelCorrelation(mono);
  assert.ok(corr > 0.1, `correlacion ${corr}`);
});

test('Flujo completo: referencia, cadena, limitador y WAV verificado con ffmpeg', { skip: !HAS_FFMPEG }, () => {
  const fs = 44100;
  const ref = dsp.generateDemo({ sampleRate: fs, duration: 10, lowBoostDb: 0, seed: 99 });
  const track = dsp.generateDemo({ sampleRate: fs, duration: 10, lowBoostDb: 5, seed: 99 });
  const refBands = dsp.thirdOctave(ref.channels, fs);
  const suggestion = dsp.suggestCorrection(dsp.thirdOctave(track.channels, fs), refBands, { maxDb: 6 });
  const plan = {
    hpf: { on: true, freq: 20 },
    lpf: { on: true, freq: 20000 },
    eq: {
      low: { on: true, freq: 120, gain: suggestion.low },
      mid: { on: true, freq: 1000, q: 0.7, gain: suggestion.mid },
      high: { on: true, freq: 8000, gain: suggestion.high },
    },
    stereo: { monoLows: true, crossover: 120 },
    glue: {
      on: true,
      threshold: -18,
      ratio: 3,
      attack: 0.03,
      release: 0.12,
      knee: 6,
    },
    sat: { on: true, drive: 1.2, mix: 0.12 },
    limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 },
    targetLufs: -14,
  };
  const glueInput = dsp.monoLows(dsp.applyEqStage(track.channels, fs, plan), fs, 120);
  plan.glue.threshold = dsp.estimateGlueThreshold(glueInput, fs, { targetGr: 2.5, ratio: 3 });
  const chain = dsp.applyMasterChain(track.channels, fs, plan);
  assert.ok(chain.glue.maxGr >= 1.5 && chain.glue.maxGr <= 5, `GR ${chain.glue.maxGr}`);
  const mastered = dsp.masterToTarget(chain.channels, fs, plan);
  const analysis = dsp.analyze(mastered.channels, fs);
  assert.ok(analysis.truePeak <= -0.95, `TP ${analysis.truePeak}`);
  if (mastered.achievable) assert.ok(Math.abs(analysis.lufs + 14) < 0.4, `LUFS ${analysis.lufs}`);
  assert.ok(analysis.clip.count === 0, `clipping ${analysis.clip.count}`);
  const path = wavPath('master.wav', mastered.channels, fs, 24);
  const ff = ffmpegMeasure(path);
  assert.ok(Math.abs(ff.lufs - analysis.lufs) < 0.4, `ffmpeg ${ff.lufs} vs propio ${analysis.lufs}`);
  assert.ok(Math.abs(ff.truePeak - analysis.truePeak) < 0.8, `TP ffmpeg ${ff.truePeak} vs propio ${analysis.truePeak}`);
  assert.ok(ff.truePeak <= -0.9, `TP exportado ${ff.truePeak}`);
});

test('Sin referencia no se inventa correccion', () => {
  const s = dsp.suggestCorrection(null, null);
  assert.equal(s.valid, false);
  assert.equal(s.low, 0);
  assert.equal(s.mid, 0);
  assert.equal(s.high, 0);
});

test('Objetivo rap declarado: 31 bandas finitas con forma de graves y aire', () => {
  const bands = dsp.rapTargetBands();
  assert.equal(bands.length, 31);
  assert.ok(bands.every((b) => Number.isFinite(b.db)));
  const at = (f) => bands.find((b) => Math.abs(b.center - f) < 0.6)?.db;
  assert.ok(at(80) > at(40) && at(80) > at(160), 'pico en 80 Hz');
  assert.ok(at(80) > at(1000) + 8, 'graves por encima del medio');
  assert.ok(at(200) > at(400), 'barro con pendiente descendente');
  assert.ok(at(20000) < at(40) - 3, 'extremo agudo cae');
});

test('Tres presets declarados: curvas normalizadas, graves de rap y caracteres distintos', () => {
  const curves = {};
  for (const id of ['grave', 'clara', 'brillo']) {
    const bands = dsp.presetTargetBands(id);
    assert.equal(bands.length, 31);
    const sum = bands.reduce((s, b) => s + Math.pow(10, b.db / 10), 0);
    assert.ok(Math.abs(sum - 1) < 0.01, `${id} suma ${sum}`);
    const at = (f) => bands.find((b) => Math.abs(b.center - f) < 0.6).db;
    assert.ok(at(80) > at(1000) + 8, `${id}: graves por encima del medio`);
    curves[id] = at;
  }
  assert.ok(curves.grave(40) > curves.clara(40) + 1, 'Grave debe tener mas sub');
  assert.ok(curves.clara(3150) > curves.grave(3150) + 1, 'Clara debe tener mas presencia');
  assert.ok(curves.brillo(12500) > curves.grave(12500) + 2, 'Brillo debe tener mas aire');
});

test('Separacion kick/808: el sub baja en el golpe y el kick queda intacto', () => {
  const fs = 44100;
  const duration = 4;
  const n = fs * duration;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const sub = 0.25 * Math.sin(2 * Math.PI * 45 * t);
    const phase = t % 0.6;
    const kick = phase < 0.12 ? 0.5 * Math.sin(2 * Math.PI * 120 * phase) * Math.exp(-phase / 0.05) : 0;
    left[i] = sub + kick;
    right[i] = sub + kick;
  }
  const sep = dsp.kickBassSeparate([left, right], fs, { duckDb: 3, releaseMs: 90 });
  assert.ok(sep.applied, 'debe detectar golpes');
  assert.ok(sep.maxDuck > 2.5, `duck ${sep.maxDuck}`);
  assert.ok(sep.triggerCount > 0, 'sin disparos');

  const subStages = [dsp.lowpass(fs, 55, Math.SQRT1_2), dsp.lowpass(fs, 55, Math.SQRT1_2)];
  const kickStages = [dsp.highpass(fs, 100, Math.SQRT1_2), dsp.lowpass(fs, 130, Math.SQRT1_2)];
  const subBefore = dsp.applyFilterStages([left], subStages)[0];
  const subAfter = dsp.applyFilterStages([sep.channels[0]], subStages)[0];
  const kickBefore = dsp.applyFilterStages([left], kickStages)[0];
  const kickAfter = dsp.applyFilterStages([sep.channels[0]], kickStages)[0];
  const rms = (ch, t0, t1) => {
    let sum = 0;
    let count = 0;
    for (let i = Math.floor(t0 * fs); i < Math.floor(t1 * fs); i++) {
      sum += ch[i] * ch[i];
      count++;
    }
    return Math.sqrt(sum / count);
  };
  const hit = 0.6;
  const subDelta = 20 * Math.log10(rms(subAfter, hit + 0.02, hit + 0.06) / rms(subBefore, hit + 0.02, hit + 0.06));
  const kickDelta = 20 * Math.log10(rms(kickAfter, hit + 0.02, hit + 0.06) / rms(kickBefore, hit + 0.02, hit + 0.06));
  const gapDelta = 20 * Math.log10(rms(subAfter, 0.4, 0.55) / rms(subBefore, 0.4, 0.55));
  assert.ok(subDelta < -2.2, `sub solo bajo ${subDelta}`);
  assert.ok(subDelta > -4, `sub bajo demasiado ${subDelta}`);
  assert.ok(Math.abs(kickDelta) < 0.6, `kick alterado ${kickDelta}`);
  assert.ok(Math.abs(gapDelta) < 0.25, `sub alterado fuera del golpe ${gapDelta}`);
});

test('El preset rap corrige el desvio medido con cinco etapas acotadas', () => {
  const fs = 44100;
  const demo = dsp.generateRapDemo({ sampleRate: fs, duration: 10, lowBoostDb: 6, seed: 777 });
  const target = dsp.rapTargetBands();
  const suggestion = dsp.suggestProfileCorrection(dsp.thirdOctave(demo.channels, fs), target, { fs });
  assert.ok(suggestion.valid);
  assert.equal(suggestion.stages[0]?.id, 'sub');
  assert.ok(suggestion.stages.length >= 4, `etapas ${suggestion.stages.length}`);
  assert.ok(suggestion.stages.some((s) => s.id === 'kick'), 'falta la etapa kick');
  for (const stage of suggestion.stages) {
    const cap = stage.id === 'kick' ? 2.5 : 4.5;
    assert.ok(Math.abs(stage.gain) <= cap + 1e-9, `${stage.id} ${stage.gain} dB`);
  }
  assert.ok(suggestion.rmsAfter < suggestion.rmsBefore * 0.85, `prediccion ${suggestion.rmsBefore} -> ${suggestion.rmsAfter}`);
  const corrected = dsp.applyEqStage(demo.channels, fs, { eq: { stages: suggestion.stages } });
  const measured = dsp.suggestProfileCorrection(dsp.thirdOctave(corrected, fs), target, { fs });
  assert.ok(measured.rmsBefore < suggestion.rmsBefore * 0.9, `medido ${suggestion.rmsBefore} -> ${measured.rmsBefore}`);
});

test('El control de aspereza doma la resonancia aguda y no toca el material limpio', () => {
  const fs = 44100;
  const rnd = mulberry32(20261213);
  const n = Math.floor(fs * 5);
  const mk = (ring) => {
    const ch = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      const body = Math.sin(2 * Math.PI * 92 * t) * 0.3 + Math.sin(2 * Math.PI * 1400 * t) * 0.08;
      const hat = (rnd() - 0.5) * 0.09;
      ch[0][i] = body + hat + (ring ? Math.sin(2 * Math.PI * 6300 * t) * 0.075 : 0);
      ch[1][i] = (body + hat) * 0.95 + (ring ? Math.sin(2 * Math.PI * 6300 * t + 0.6) * 0.07 : 0);
    }
    return ch;
  };
  assert.deepEqual(dsp.harshnessStages(mk(false), fs), [], 'material sin resonancia');
  const stages = dsp.harshnessStages(mk(true), fs);
  assert.equal(stages.length, 1, JSON.stringify(stages));
  const [stage] = stages;
  assert.ok(Math.abs(stage.freq - 6300) < 400, `frecuencia detectada ${stage.freq}`);
  assert.ok(stage.gain <= -1 && stage.gain >= -4, `rebaje ${stage.gain} dB`);
  assert.ok(stage.q >= 4, `Q estrecha esperada, ${stage.q}`);

  const channels = mk(true);
  const track = { name: 'ring.wav', sampleRate: fs, channels, analysis: dsp.analyze(channels, fs) };
  const run = runMasterPipeline({
    tracks: [track],
    targetBands: dsp.presetTargetBands('brillo'),
    preset: 'brillo',
    rap: { ...RAP },
    hasReference: false,
  }, () => {});
  const ids = run.entries[0].processed.plan.eq.stages.map((s) => s.id);
  const tame = ids.findIndex((id) => String(id).startsWith('harsh'));
  assert.ok(tame >= 0, `etapas del plan: ${ids.join(', ')}`);
  assert.ok(ids.indexOf('charHigh') > tame, 'el caracter abre despues de domar la resonancia');
});

test('Flujo rap automatico: perfil, cadena, objetivo adaptativo y limite honesto', { skip: !HAS_FFMPEG }, () => {
  const fs = 44100;
  const demo = dsp.generateRapDemo({ sampleRate: fs, duration: 10, lowBoostDb: 3, seed: 777 });
  const targetBands = dsp.rapTargetBands();
  const correction = dsp.suggestProfileCorrection(dsp.thirdOctave(demo.channels, fs), targetBands, { fs });
  assert.ok(correction.valid);
  const plan = {
    hpf: { on: true, freq: 20 },
    lpf: { on: true, freq: 20000 },
    eq: { stages: [...correction.stages, ...dsp.presetCharacterStages('clara')] },
    stereo: { monoLows: true, crossover: 120 },
    kick: { on: true, centerHz: 45, q: 2, kickLo: 60, kickHi: 130, duckDb: 3, releaseMs: 90, holdMs: 50 },
    glue: { on: true, threshold: -18, ratio: 3, attack: 0.03, release: 0.12, knee: 6, makeupDb: 0 },
    sat: { on: true, drive: 1.2, mix: 0.1 },
    limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 },
  };
  const preGlue = dsp.kickBassSeparate(
    dsp.monoLows(dsp.applyEqStage(demo.channels, fs, plan), fs, 120),
    fs,
    plan.kick,
  ).channels;
  plan.glue.threshold = dsp.estimateGlueThreshold(preGlue, fs, {
    targetGr: 2.5, ratio: 3, attack: 0.03, release: 0.12,
  });
  const chain = dsp.applyMasterChain(demo.channels, fs, plan);
  assert.ok(chain.kick?.applied, 'sin separacion kick/808');
  assert.ok(chain.kick.maxDuck >= 2, `duck ${chain.kick.maxDuck}`);
  assert.ok(chain.glue.maxGr >= 1.5 && chain.glue.maxGr <= 5, `glue ${chain.glue.maxGr}`);

  const tries = [-9.5, -10, -10.5, -11, -11.5, -12, -12.5];
  const tried = [];
  let chosen = null;
  for (const target of tries) {
    const res = dsp.masterToTarget(chain.channels, fs, { ...plan, targetLufs: target });
    tried.push({ target, lufs: res.lufs, gr: res.maxGrDb, achievable: res.achievable });
    if (res.maxGrDb <= 6) { chosen = { target, res }; break; }
    chosen = { target, res };
  }
  const analysis = dsp.analyze(chosen.res.channels, fs);
  assert.ok(analysis.lufs >= -13 && analysis.lufs <= -10, `LUFS entregado ${analysis.lufs} (${JSON.stringify(tried)})`);
  assert.ok(chosen.res.maxGrDb <= 6.01, `GR excesivo ${chosen.res.maxGrDb}`);
  assert.ok(analysis.truePeak <= -0.95, `TP propio ${analysis.truePeak}`);
  assert.equal(analysis.clip.count, 0);
  const after = dsp.suggestProfileCorrection(analysis.bands, targetBands, { fs });
  assert.ok(after.rmsBefore < correction.rmsBefore, `desvio ${correction.rmsBefore} -> ${after.rmsBefore}`);
  const path = wavPath('rap-master.wav', chosen.res.channels, fs, 24);
  const ff = ffmpegMeasure(path);
  assert.ok(Math.abs(ff.lufs - analysis.lufs) < 0.4, `ffmpeg ${ff.lufs} vs propio ${analysis.lufs}`);
  assert.ok(ff.truePeak <= -0.9, `TP exportado ${ff.truePeak}`);
});

test('Tres presets entregan masters distintos, con kick separado y nivel estable', () => {
  const fs = 44100;
  const demo = dsp.generateRapDemo({ sampleRate: fs, duration: 8, lowBoostDb: 3, seed: 2026 });
  const results = {};
  for (const id of ['grave', 'clara', 'brillo']) {
    const target = dsp.presetTargetBands(id);
    const correction = dsp.suggestProfileCorrection(dsp.thirdOctave(demo.channels, fs), target, { fs });
    const plan = {
      hpf: { on: true, freq: 20 },
      lpf: { on: true, freq: 20000 },
      eq: { stages: [...correction.stages, ...dsp.presetCharacterStages(id)] },
      stereo: { monoLows: true, crossover: 120 },
      kick: {
        on: true, centerHz: 45, q: 2, kickLo: 60, kickHi: 130,
        duckDb: dsp.PRESETS[id].duckDb, releaseMs: 90, holdMs: 50,
      },
      glue: { on: true, threshold: -18, ratio: 3, attack: 0.03, release: 0.12, knee: 6, makeupDb: 0 },
      sat: { on: true, drive: 1.2, mix: 0.1 },
      limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 },
    };
    const preGlue = dsp.kickBassSeparate(
      dsp.monoLows(dsp.applyEqStage(demo.channels, fs, plan), fs, 120),
      fs,
      plan.kick,
    ).channels;
    plan.glue.threshold = dsp.estimateGlueThreshold(preGlue, fs, {
      targetGr: 2.5, ratio: 3, attack: 0.03, release: 0.12,
    });
    const chain = dsp.applyMasterChain(demo.channels, fs, plan);
    const mastered = dsp.masterToTarget(chain.channels, fs, { ...plan, targetLufs: -11 });
    const analysis = dsp.analyze(mastered.channels, fs);
    assert.ok(chain.kick?.applied, `${id}: sin golpes detectados`);
    assert.ok(chain.kick.maxDuck >= 2, `${id}: duck ${chain.kick.maxDuck}`);
    assert.ok(analysis.truePeak <= -0.95, `${id}: TP ${analysis.truePeak}`);
    assert.equal(analysis.clip.count, 0, `${id}: clipping`);
    assert.ok(analysis.lufs >= -11.6 && analysis.lufs <= -10.2, `${id}: LUFS ${analysis.lufs}`);
    results[id] = analysis.bands;
  }
  const at = (id, f) => results[id].find((b) => Math.abs(b.center - f) < 0.6).db;
  assert.ok(at('grave', 40) > at('clara', 40) + 0.5, `grave 40 ${at('grave', 40)} vs clara ${at('clara', 40)}`);
  assert.ok(at('brillo', 12500) > at('grave', 12500) + 0.5, `brillo 12.5k ${at('brillo', 12500)} vs grave ${at('grave', 12500)}`);
});

test('El nivel común deja varias pistas al mismo LUFS', () => {
  const fs = 8000;
  const rendered = dsp.masterSetToCommonTarget([
    { channels: sine(fs, 1000, 0.15, 2), plan: { limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 } } },
    { channels: sine(fs, 1000, 0.04, 2), plan: { limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 } } },
  ], fs, {
    targets: [-9.5, -10, -10.5, -11, -11.5, -12, -12.5],
    maxGrDb: 6,
    toleranceLu: 0.2,
  });
  assert.equal(rendered.sharedTarget, -9.5);
  assert.ok(rendered.matched, `dispersión ${rendered.spread}`);
  assert.ok(rendered.spread <= 0.2, `dispersión ${rendered.spread}`);
  for (const [i, result] of rendered.results.entries()) {
    const analysis = dsp.analyze(result.channels, fs);
    assert.ok(Math.abs(analysis.lufs - rendered.sharedTarget) <= 0.2, `pista ${i}: ${analysis.lufs} LUFS`);
    assert.ok(analysis.truePeak <= -0.95, `pista ${i}: TP ${analysis.truePeak}`);
    assert.equal(analysis.clip.count, 0, `pista ${i}: clipping`);
    assert.ok(result.maxGrDb <= 6.01, `pista ${i}: GR ${result.maxGrDb}`);
  }
});

test('El objetivo común baja cuando una pista no aguanta el nivel', () => {
  const fs = 8000;
  const duration = 2;
  const n = fs * duration;
  const spiky = new Float32Array(n);
  for (let i = 0; i < n; i++) spiky[i] = 0.01 * Math.sin((2 * Math.PI * 1000 * i) / fs);
  for (let t = 0; t < duration; t += 0.25) {
    const start = Math.floor(t * fs);
    for (let i = 0; i < Math.floor(0.05 * fs); i++) {
      const env = Math.exp(-i / (0.012 * fs));
      spiky[start + i] += 0.065 * env * Math.sin((2 * Math.PI * 60 * i) / fs);
    }
  }
  const rendered = dsp.masterSetToCommonTarget([
    { channels: sine(fs, 1000, 0.15, duration), plan: { limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 } } },
    { channels: [spiky, new Float32Array(spiky)], plan: { limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 } } },
  ], fs, {
    targets: [-9.5, -10, -10.5, -11, -11.5, -12, -12.5],
    maxGrDb: 6,
    toleranceLu: 0.2,
  });
  assert.ok(rendered.stableTargets[0] > rendered.stableTargets[1], `estables ${rendered.stableTargets}`);
  assert.ok(rendered.sharedTarget <= -11, `objetivo común ${rendered.sharedTarget}`);
  const lufs = rendered.results.map((result) => dsp.analyze(result.channels, fs));
  const levels = lufs.map((a) => a.lufs);
  assert.ok(Math.max(...levels) - Math.min(...levels) <= 0.3, `dispersión ${rendered.spread}`);
  for (const [i, result] of rendered.results.entries()) {
    assert.ok(lufs[i].truePeak <= -0.95, `pista ${i}: TP ${lufs[i].truePeak}`);
    assert.equal(lufs[i].clip.count, 0, `pista ${i}: clipping`);
    assert.ok(result.maxGrDb <= 6.01, `pista ${i}: GR ${result.maxGrDb}`);
  }
});

test('El pipeline del worker entrega el mismo master que la cadena clasica', () => {
  const fs = 22050;
  const demo = dsp.generateRapDemo({ sampleRate: fs, duration: 6, lowBoostDb: 4, seed: 91 });
  const analysis = dsp.analyze(demo.channels, fs);
  const targetBands = dsp.presetTargetBands('clara');
  const correction = dsp.suggestProfileCorrection(analysis.bands, targetBands, { fs });
  const plan = {
    hpf: { on: true, freq: 20 },
    lpf: { on: true, freq: 20000 },
    eq: { stages: [...correction.stages, ...dsp.harshnessStages(demo.channels, fs), ...dsp.presetCharacterStages('clara')] },
    stereo: { monoLows: true, crossover: 120 },
    kick: {
      on: true, centerHz: 45, q: 2, kickLo: 60, kickHi: 130,
      duckDb: dsp.PRESETS.clara.duckDb, releaseMs: 90, holdMs: 50,
    },
    glue: { on: true, threshold: -18, ...RAP.glue },
    sat: { on: true, ...RAP.sat },
    limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 },
    targetLufs: -9.5,
  };
  const preGlue = dsp.kickBassSeparate(
    dsp.monoLows(dsp.applyEqStage(demo.channels, fs, plan), fs, 120),
    fs,
    plan.kick,
  ).channels;
  plan.glue.threshold = Math.round(dsp.estimateGlueThreshold(preGlue, fs, {
    targetGr: GLUE_TARGET_GR, ratio: RAP.glue.ratio, attack: RAP.glue.attack, release: RAP.glue.release,
  }) * 10) / 10;
  const chain = dsp.applyMasterChain(demo.channels, fs, plan);
  const classic = dsp.masterSetToCommonTarget(
    [{ channels: chain.channels, plan, sampleRate: fs }],
    fs,
    { targets: [RAP.requestedLufs, ...RAP.fallbackTargets], maxGrDb: RAP.maxStableGrDb, toleranceLu: 0.2 },
  );
  const classicAnalysis = dsp.analyze(classic.results[0].channels, fs);

  const events = [];
  const result = runMasterPipeline({
    tracks: [{ name: 'demo', sampleRate: fs, channels: demo.channels, analysis }],
    targetBands,
    preset: 'clara',
    hasReference: false,
    rap: RAP,
  }, (event) => events.push(event));

  assert.equal(result.entries.length, 1);
  assert.equal(result.sharedTarget, classic.sharedTarget, `objetivo ${result.sharedTarget} vs ${classic.sharedTarget}`);
  const processed = result.entries[0].processed;
  assert.ok(Math.abs(processed.analysis.lufs - classicAnalysis.lufs) < 0.01,
    `LUFS ${processed.analysis.lufs} vs ${classicAnalysis.lufs}`);
  assert.ok(Math.abs(processed.analysis.truePeak - classicAnalysis.truePeak) < 0.01,
    `TP ${processed.analysis.truePeak} vs ${classicAnalysis.truePeak}`);
  let maxDiff = 0;
  for (let c = 0; c < processed.channels.length; c++) {
    for (let i = 0; i < processed.channels[c].length; i++) {
      maxDiff = Math.max(maxDiff, Math.abs(processed.channels[c][i] - classic.results[0].channels[c][i]));
    }
  }
  assert.ok(maxDiff < 1e-6, `audio distinto: ${maxDiff}`);
  assert.equal(processed.kick.applied, chain.kick.applied);
  assert.ok(Math.abs(processed.glue.maxGr - chain.glue.maxGr) < 0.01, `glue ${processed.glue.maxGr} vs ${chain.glue.maxGr}`);

  const steps = new Set(events.map((event) => event.step));
  for (const step of PIPELINE_STEPS) {
    // El analisis ya se hizo al cargar la pista; el pipeline de master solo
    // recorre la correccion y la cadena.
    if (step.id === 'analyze') continue;
    assert.ok(steps.has(step.id), `falta la etapa ${step.id}`);
  }
  const analyzeEvents = [];
  const measured = analyzeTrack(demo.channels, fs, (event) => analyzeEvents.push(event));
  assert.ok(analyzeEvents.some((event) => event.step === 'analyze' && event.phase === 'done'));
  assert.equal(measured.lufs, analysis.lufs);
  let last = -1;
  for (const event of events) {
    assert.ok(event.pct >= last, `progreso hacia atras: ${event.pct} tras ${last}`);
    last = event.pct;
    assert.ok(event.title && event.detail, 'evento sin texto');
  }
  assert.ok(events.length >= 12, `eventos ${events.length}`);
});
