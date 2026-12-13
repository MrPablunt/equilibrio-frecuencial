import { analyze, applyEqStage, masterSetToCommonTarget } from './master.js';
import { dbToGain, scaleChannels } from './core.js';
import { estimateGlueThreshold, glueCompressor, kickBassSeparate, monoLows, saturate } from './dynamics.js';
import { PRESETS, presetCharacterStages, suggestProfileCorrection } from './presets.js';
import { harshnessStages } from './spectrum.js';

// Etapas visibles del motor. El orden es el mismo que ejecuta el audio.
export const PIPELINE_STEPS = [
  { id: 'analyze', label: 'Análisis del audio' },
  { id: 'correction', label: 'Corrección por tercios' },
  { id: 'eq', label: 'EQ y color' },
  { id: 'mono', label: 'Graves en mono' },
  { id: 'kick', label: 'Separación kick / 808' },
  { id: 'glue', label: 'Compresor glue' },
  { id: 'sat', label: 'Saturación' },
  { id: 'level', label: 'Limitador y nivel LUFS' },
  { id: 'measure', label: 'Medición final' },
];

// Reduccion objetivo del glue (dB) para estimar su umbral. A 4,5 dB la pista gana
// densidad perceptible sin que la voz se pegue al fondo.
export const GLUE_TARGET_GR = 4.5;

const round1 = (v) => Math.round(v * 10) / 10;
const num = (v, digits = 1) => (Number.isFinite(v) ? v.toFixed(digits) : '—');

// El progreso se redondea para que la barra nunca retroceda por error de coma
// flotante.
function emitter(report) {
  return (event) => report({ ...event, pct: Math.round(event.pct * 100) / 100 });
}

function stageFocus(stage) {
  const freq = stage.freq ?? 1000;
  const width = stage.type === 'peaking' ? Math.max(freq * 0.9, 140) : freq * 1.8;
  return { min: Math.max(20, freq - width), max: Math.min(20000, freq + width) };
}

// La cadena se calcula una sola vez: el umbral del glue se estima sobre el
// mismo audio (EQ -> M/S -> kick) que despues entra al compresor, asi que el
// resultado es identico a calcularlo dos veces y el trabajo se reduce a la mitad.
function buildChain(track, plan, report, at) {
  const fs = track.sampleRate;
  const emit = emitter(report);

  emit({ step: 'eq', phase: 'start', pct: at(0.14), title: 'EQ y color', detail: 'Filtros de corrección', focus: null });
  let out = applyEqStage(track.channels, fs, plan);
  const stages = plan.eq.stages ?? [];
  stages.forEach((stage, i) => {
    emit({
      step: 'eq',
      phase: 'progress',
      pct: at(0.14 + 0.16 * ((i + 1) / Math.max(1, stages.length))),
      title: 'EQ y color',
      detail: `${stage.id} · ${num(stage.gain)} dB`,
      focus: stageFocus(stage),
    });
  });
  emit({ step: 'eq', phase: 'done', pct: at(0.30), title: 'EQ y color', detail: stages.length ? `${stages.length} filtros aplicados` : 'Sin corrección', focus: null });

  emit({ step: 'mono', phase: 'start', pct: at(0.32), title: 'Graves en mono', detail: `Cruce ${plan.stereo.crossover} Hz`, focus: { min: 20, max: plan.stereo.crossover * 1.6 } });
  if (plan.stereo.monoLows && out.length > 1) out = monoLows(out, fs, plan.stereo.crossover);
  emit({ step: 'mono', phase: 'done', pct: at(0.40), title: 'Graves en mono', detail: 'M/S con graves al centro', focus: null });

  emit({ step: 'kick', phase: 'start', pct: at(0.42), title: 'Separación kick / 808', detail: `Corte ${plan.kick.centerHz} Hz`, focus: { min: 30, max: 150 } });
  let kick = null;
  if (plan.kick.on) {
    kick = kickBassSeparate(out, fs, plan.kick);
    out = kick.channels;
  }
  emit({
    step: 'kick',
    phase: 'done',
    pct: at(0.54),
    title: 'Separación kick / 808',
    detail: kick?.applied ? `${kick.triggerCount} golpes · ${num(kick.maxDuck)} dB de corte` : 'Sin golpes claros',
    focus: { min: 30, max: 150 },
  });

  emit({ step: 'glue', phase: 'start', pct: at(0.56), title: 'Compresor glue', detail: 'Estimando el umbral', focus: null });
  plan.glue.threshold = round1(estimateGlueThreshold(out, fs, {
    targetGr: GLUE_TARGET_GR,
    ratio: plan.glue.ratio,
    attack: plan.glue.attack,
    release: plan.glue.release,
  }));
  const glue = glueCompressor(out, fs, plan.glue);
  out = glue.channels;
  if (plan.glue.makeupDb) out = scaleChannels(out, dbToGain(plan.glue.makeupDb));
  emit({ step: 'glue', phase: 'done', pct: at(0.74), title: 'Compresor glue', detail: `Umbral ${num(plan.glue.threshold)} dB · ${num(glue.maxGr)} dB GR`, focus: null });

  emit({ step: 'sat', phase: 'start', pct: at(0.76), title: 'Saturación', detail: `Paralela ${Math.round(plan.sat.mix * 100)}%`, focus: null });
  if (plan.sat.on && plan.sat.mix > 0) out = saturate(out, plan.sat.drive ?? 1.2, plan.sat.mix ?? 0.15);
  emit({ step: 'sat', phase: 'done', pct: at(0.94), title: 'Saturación', detail: `Drive ${num(plan.sat.drive ?? 1.2, 2)}`, focus: null });

  return { channels: out, kick, glue };
}

// El worker devuelve solo los datos; los canales intermedios se descartan
// para no arrastrar copias del audio por toda la memoria.
function withoutAudio(meta) {
  if (!meta) return meta;
  const { channels, ...rest } = meta;
  return rest;
}

export function analyzeTrack(channels, fs, report = () => {}) {
  const emit = emitter(report);
  emit({ step: 'analyze', phase: 'start', pct: 20, title: 'Midiendo el audio', detail: 'Espectro, sonoridad y picos', focus: null });
  const analysis = analyze(channels, fs);
  emit({
    step: 'analyze',
    phase: 'done',
    pct: 100,
    title: 'Midiendo el audio',
    detail: `${num(analysis.lufs)} LUFS · ${num(analysis.truePeak)} dBTP`,
    focus: null,
    data: { bands: analysis.bands, lufs: analysis.lufs, truePeak: analysis.truePeak },
  });
  return analysis;
}

export function runMasterPipeline(job, report = () => {}) {
  const { tracks, targetBands, preset, rap, hasReference } = job;
  const count = tracks.length;
  if (!count) throw new Error('Sin pistas para masterizar');
  const emit = emitter(report);

  const runs = [];
  const perTrack = 60 / count;

  for (let i = 0; i < count; i++) {
    const track = tracks[i];
    const fs = track.sampleRate;
    const base = 5 + i * perTrack;
    const at = (frac) => base + perTrack * frac;

    emit({ step: 'correction', phase: 'start', pct: at(0), title: 'Midiendo la desviación', detail: track.name, focus: null });
    const correction = suggestProfileCorrection(track.analysis.bands, targetBands, { fs });
    // Primero se doma la resonancia aguda medida en la pista y despues se anade el
    // caracter: abrir el techo sobre un pico de 5 kHz es lo que suena a filo.
    const tame = harshnessStages(track.channels, fs);
    const eqStages = hasReference
      ? [...correction.stages, ...tame]
      : [...correction.stages, ...tame, ...presetCharacterStages(preset)];
    emit({
      step: 'correction',
      phase: 'done',
      pct: at(0.12),
      title: 'Midiendo la desviación',
      detail: `${num(correction.rmsBefore)} dB RMS de desviación · ${eqStages.length} filtros`,
      focus: null,
    });

    const plan = {
      hpf: { on: true, freq: 20 },
      lpf: { on: true, freq: 20000 },
      eq: { stages: eqStages },
      stereo: { monoLows: true, crossover: rap.crossover },
      kick: { on: true, ...rap.kick, duckDb: PRESETS[preset].duckDb },
      glue: { on: true, threshold: -18, ...rap.glue },
      sat: { on: true, ...rap.sat },
      limiter: { ...rap.limiter },
      targetLufs: rap.requestedLufs,
    };

    const chain = buildChain(track, plan, report, at);
    runs.push({ track, fs, plan, chain, correction });
  }

  emit({
    step: 'level',
    phase: 'start',
    pct: 66,
    title: 'Limitador y nivel LUFS',
    detail: `Objetivo ${num(rap.requestedLufs)} LUFS · techo ${num(rap.ceilingDb)} dBTP`,
    focus: null,
  });

  let renders = 0;
  const leveled = masterSetToCommonTarget(
    runs.map((run) => ({ channels: run.chain.channels, plan: run.plan, sampleRate: run.fs })),
    runs[0].fs,
    {
      targets: [rap.requestedLufs, ...rap.fallbackTargets],
      maxGrDb: rap.maxStableGrDb,
      toleranceLu: 0.2,
      onProgress: (info) => {
        renders++;
        const pct = Math.min(89, 66 + (renders / Math.max(4, count * 3)) * 23);
        emit({
          step: 'level',
          phase: 'progress',
          pct,
          title: 'Limitador y nivel LUFS',
          detail: info.type === 'candidate'
            ? `Probando ${num(info.target)} LUFS en la pista ${info.index + 1}`
            : `${num(info.lufs)} LUFS · ${num(info.maxGrDb)} dB GR`,
          focus: null,
        });
      },
    },
  );

  emit({
    step: 'level',
    phase: 'done',
    pct: 90,
    title: 'Limitador y nivel LUFS',
    detail: `Nivel común ${num(leveled.sharedTarget)} LUFS · dispersión ${num(leveled.spread, 2)} LU`,
    focus: null,
  });

  const entries = runs.map((run, i) => {
    const result = leveled.results[i];
    const analysis = analyze(result.channels, run.fs);
    const correctionAfter = suggestProfileCorrection(analysis.bands, targetBands, { fs: run.fs });
    const plan = { ...run.plan, targetLufs: analysis.lufs };
    return {
      trackIndex: i,
      fs: run.fs,
      originalChannels: run.track.channels,
      processed: {
        channels: result.channels,
        sampleRate: run.fs,
        analysis,
        limiter: result,
        glue: withoutAudio(run.chain.glue),
        kick: withoutAudio(run.chain.kick),
        preset,
        plan,
        correction: run.correction,
        correctionAfter,
        requestedLufs: rap.requestedLufs,
        appliedLufs: analysis.lufs,
        adapted: Math.abs(analysis.lufs - rap.requestedLufs) > 0.1 || result.maxGrDb > rap.maxStableGrDb,
        buffer: null,
      },
    };
  });

  for (let i = 0; i < count; i++) {
    const entry = entries[i];
    emit({
      step: 'measure',
      phase: i === count - 1 ? 'done' : 'progress',
      pct: 90 + ((i + 1) / count) * 10,
      title: 'Midiendo el resultado',
      detail: `${num(entry.processed.analysis.lufs)} LUFS · ${num(entry.processed.analysis.truePeak)} dBTP`,
      focus: null,
    });
  }

  return {
    entries,
    sharedTarget: leveled.sharedTarget,
    spread: leveled.spread,
    matched: leveled.matched,
    iterations: leveled.iterations,
    stableTargets: leveled.stableTargets,
  };
}
