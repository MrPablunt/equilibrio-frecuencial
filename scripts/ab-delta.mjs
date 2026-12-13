// Mide cuanto cambia de verdad el master frente al original, con los dos
// igualados a la misma sonoridad (que es como suena el A/B de la app).
import { generateRapDemo } from '../js/dsp/demo.js';
import { analyze, applyEqStage, masterToTarget } from '../js/dsp/master.js';
import { PRESETS, presetCharacterStages, suggestProfileCorrection } from '../js/dsp/presets.js';
import { dbToGain, scaleChannels } from '../js/dsp/core.js';
import { estimateGlueThreshold, glueCompressor, kickBassSeparate, monoLows, saturate } from '../js/dsp/dynamics.js';
import { harshnessStages } from '../js/dsp/spectrum.js';
import { GLUE_TARGET_GR } from "../js/dsp/pipeline.js";
import { RAP } from '../js/app/state.js';

const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : NaN);

function chain(track, preset, targetBands) {
  const fs = track.sampleRate;
  const correction = suggestProfileCorrection(track.analysis.bands, targetBands, { fs });
  const stages = [...correction.stages, ...harshnessStages(track.channels, fs), ...presetCharacterStages(preset)];
  const plan = {
    hpf: { on: true, freq: 20 },
    lpf: { on: true, freq: 20000 },
    eq: { stages },
    stereo: { monoLows: true, crossover: RAP.crossover },
    kick: { on: true, ...RAP.kick, duckDb: PRESETS[preset].duckDb },
    glue: { on: true, threshold: -18, ...RAP.glue },
    sat: { on: true, ...RAP.sat },
    limiter: { ...RAP.limiter },
    targetLufs: RAP.requestedLufs,
  };
  let out = applyEqStage(track.channels, fs, plan);
  if (plan.stereo.monoLows && out.length > 1) out = monoLows(out, fs, plan.stereo.crossover);
  const kick = kickBassSeparate(out, fs, plan.kick);
  out = kick.channels;
  plan.glue.threshold = Math.round(estimateGlueThreshold(out, fs, {
    targetGr: GLUE_TARGET_GR, ratio: plan.glue.ratio, attack: plan.glue.attack, release: plan.glue.release,
  }) * 10) / 10;
  const glue = glueCompressor(out, fs, plan.glue);
  out = glue.channels;
  if (plan.glue.makeupDb) out = scaleChannels(out, dbToGain(plan.glue.makeupDb));
  if (plan.sat.on && plan.sat.mix > 0) out = saturate(out, plan.sat.drive, plan.sat.mix);
  const level = masterToTarget(out, fs, plan);
  return { level, kick, glue, correction, plan, stages };
}

// Diferencia entre dos senales despues de igualar sonoridad: cuanto de la energia
// total es material nuevo (cambio de timbre, distorsion, dinamica) y no nivel.
function differenceEnergy(a, b, gainDb) {
  const g = dbToGain(gainDb);
  const n = Math.min(a[0].length, b[0].length);
  let num = 0; let den = 0; let ref = 0;
  for (let c = 0; c < a.length; c++) {
    for (let i = 0; i < n; i++) {
      const x = a[c][i] * g;
      const y = b[c][i];
      num += (x - y) ** 2;
      den += y * y;
      ref += x * x;
    }
  }
  return { rmsDiffDb: 10 * Math.log10(Math.max(num, 1e-12) / Math.max(den, 1e-12)) / 2, energyPct: 100 * num / Math.max(num + den, 1e-12) };
}

function bandDeltas(before, after) {
  const rows = before.map((b, i) => ({ hz: b.center, d: after[i].db - b.db }));
  rows.sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
  const rms = Math.sqrt(rows.reduce((s, r) => s + r.d * r.d, 0) / rows.length);
  return { rms: Math.round(rms * 100) / 100, top: rows.slice(0, 6).map((r) => `${r.hz}Hz ${r.d >= 0 ? '+' : ''}${Math.round(r.d * 10) / 10}`) };
}

for (const preset of ['grave', 'clara', 'brillo']) {
  const demo = generateRapDemo({ sampleRate: 44100, duration: 12, lowBoostDb: 6, seed: 777 });
  const targetBands = PRESETS[preset] ? undefined : null;
  const { presetTargetBands } = await import('../js/dsp/presets.js');
  const tb = presetTargetBands(preset);
  const track = { channels: demo.channels, sampleRate: demo.sampleRate, analysis: analyze(demo.channels, demo.sampleRate) };
  const out = chain(track, preset, tb);
  const master = out.level.channels;
  const mAnaly = analyze(master, demo.sampleRate);
  const matchDb = mAnaly.lufs - track.analysis.lufs;
  const matchedOriginal = scaleChannels(track.channels, dbToGain(matchDb));
  const mMatched = analyze(matchedOriginal, demo.sampleRate);
  const diff = differenceEnergy(matchedOriginal, master, 0);
  const bands = bandDeltas(mMatched.bands, mAnaly.bands);
  console.log(`\n== ${preset} ==`);
  console.log('original ', { lufs: r1(track.analysis.lufs), dbtp: r1(track.analysis.truePeak), lra: r1(track.analysis.lra), crest: r1(track.analysis.crest), corr: r1(track.analysis.corr), sideLow: r1(track.analysis.sideLow) });
  console.log('master   ', { lufs: r1(mAnaly.lufs), dbtp: r1(mAnaly.truePeak), lra: r1(mAnaly.lra), crest: r1(mAnaly.crest), corr: r1(mAnaly.corr), sideLow: r1(mAnaly.sideLow), gr: r1(out.level.maxGrDb), pre: r1(out.level.preGainDb) });
  console.log('igualados a la misma sonoridad:', { gananciaOriginal: r1(matchDb), lufsOriginalIgualado: r1(mMatched.lufs), rmsEspectralAntes: r1(out.correction.rmsBefore), rmsEspectralDespues: r1(out.correction.rmsAfter), desviacionBandasRms: bands.rms, energiaDistintaPct: Math.round(diff.energyPct * 10) / 10, rmsDiferencia: r1(diff.rmsDiffDb) });
  console.log('bandas que mas se mueven (Hz dB):', bands.top.join(' · '));
  console.log('filtros:', out.stages.map((s) => `${s.id} ${s.gain > 0 ? '+' : ''}${s.gain}`).join(' · '), '| kick', out.kick.triggerCount, 'golpes', r1(out.kick.maxDuck), 'dB');
}
