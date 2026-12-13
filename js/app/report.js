import * as dsp from '../dsp.js';
import { buildZip } from '../zip.js';
import { APP_VERSION, RAP, state } from './state.js';
import { baseName, presetName } from './format.js';
import { buildChecks, setNotice } from './ui.js';
import { downloadBlob } from './files.js';
import { track } from './telemetry.js';

const APP_INFO = {
  app: 'TBT Mastering Bot',
  engine: 'Motor DSP propio: FFT radix-2, Welch, tercios de octava, LUFS BS.1770-4, LRA EBU Tech 3342, control de resonancia aguda y true peak por interpolación sinc 4× con kernel de 32 taps.',
};

function profileInfo(p) {
  return {
    type: state.reference ? 'reference' : 'preset',
    preset: state.reference ? null : p.preset,
    name: state.reference ? 'Referencia propia' : `Preset ${presetName(p.preset)}`,
    summary: state.reference ? 'La referencia define la curva objetivo' : dsp.PRESETS[p.preset]?.summary,
    targetBands: state.reference ? state.reference.name : `Preset ${presetName(p.preset)} (preset de la app)`,
    requestedLufs: p.requestedLufs,
    appliedLufs: p.appliedLufs,
    adapted: p.adapted,
  };
}

function entryReport(entry, index) {
  const p = entry.processed;
  const t = entry.track;
  return {
    index: index + 1,
    name: t.name,
    sampleRate: t.sampleRate,
    bitDepth: t.bitDepth,
    channels: t.channels.length,
    duration: t.duration,
    plan: p.plan,
    correction: p.correction,
    before: t.analysis,
    after: p.analysis,
    limiter: {
      preGainDb: p.limiter.preGainDb,
      lufs: p.limiter.lufs,
      truePeakDb: p.limiter.truePeakDb,
      ceilingDb: p.limiter.ceilingDb,
      maxGrDb: p.limiter.maxGrDb,
      avgGrDb: p.limiter.avgGrDb,
      iterations: p.limiter.iterations,
      achievable: p.limiter.achievable,
    },
    kick: p.kick ? {
      applied: p.kick.applied,
      centerHz: p.kick.centerHz,
      q: p.kick.q,
      kickBand: p.kick.kickBand,
      maxDuck: p.kick.maxDuck,
      activePct: p.kick.activePct,
      triggerCount: p.kick.triggerCount,
      duckDbSetting: p.kick.duckDbSetting,
    } : null,
    glue: p.glue ? { maxGr: p.glue.maxGr, avgGr: p.glue.avgGr, activePct: p.glue.activePct } : null,
  };
}

function batchReport() {
  const batch = state.batch;
  const first = batch.entries[0].processed;
  return {
    app: APP_INFO.app,
    version: APP_VERSION,
    generatedAt: new Date().toISOString(),
    engine: APP_INFO.engine,
    mode: 'batch',
    common: {
      tracks: batch.entries.length,
      requestedLufs: batch.requestedLufs,
      targetLufs: batch.sharedTarget,
      appliedLufs: batch.appliedLufs,
      spreadLu: batch.spread,
      matched: batch.matched,
      maxLimiterGrDb: RAP.maxStableGrDb,
      stableTargets: batch.stableTargets,
      rule: 'Todas las pistas comparten el LUFS integrado más alto que ninguna alcanza con más reducción del limitador que el máximo declarado; cada pista conserva su EQ, kick y dinámica.',
    },
    profile: {
      ...profileInfo(first),
      requestedLufs: batch.sharedTarget,
      appliedLufs: batch.appliedLufs,
      adapted: true,
    },
    reference: state.reference ? {
      name: state.reference.name,
      sampleRate: state.reference.sampleRate,
      duration: state.reference.duration,
    } : null,
    tracks: batch.entries.map(entryReport),
  };
}

export function exportBatchJson() {
  if (!state.batch || state.batch.entries.length < 2) return;
  const json = JSON.stringify(batchReport(), null, 2);
  const filename = downloadBlob(
    new Blob([json], { type: 'application/json' }),
    `tbt-lote-${state.batch.entries.length}-pistas.json`,
  );
  setNotice(`Descargado ${filename}.`);
  track('export', { export_kind: 'batch_json', tracks: state.batch.entries.length, batch: true });
}

export function exportBatchZip() {
  const batch = state.batch;
  if (!batch || batch.entries.length < 2 || state.busy) return;
  try {
    const files = [];
    let megabytes = 0;
    batch.entries.forEach((entry, i) => {
      const wav = dsp.encodeWav(entry.processed.channels, entry.processed.sampleRate, { bitDepth: 24, dither: false });
      megabytes += wav.byteLength / 1048576;
      files.push({
        name: `${String(i + 1).padStart(2, '0')}-${baseName(entry.track.name)}-master-24bit.wav`,
        data: new Uint8Array(wav),
      });
    });
    files.push({
      name: 'lote-informe.json',
      data: new TextEncoder().encode(JSON.stringify(batchReport(), null, 2)),
    });
    const blob = buildZip(files);
    const filename = downloadBlob(blob, `tbt-lote-${batch.entries.length}-pistas.zip`);
    setNotice(`Descargado ${filename} (${megabytes.toFixed(1)} MB de audio + informe).`);
    track('export', { export_kind: 'zip', tracks: batch.entries.length, batch: true });
  } catch (error) {
    console.error(error);
    track('error', { error_kind: 'export_zip' });
    setNotice(`No se pudo generar el ZIP: ${error.message}`, 'error');
  }
}

export function exportReport() {
  const p = state.processed;
  if (!p) return;
  const report = {
    app: APP_INFO.app,
    version: APP_VERSION,
    generatedAt: new Date().toISOString(),
    engine: APP_INFO.engine,
    batch: state.batch && state.batch.entries.length > 1 ? {
      position: state.selected + 1,
      tracks: state.batch.entries.length,
      targetLufs: state.batch.sharedTarget,
      appliedLufs: state.batch.appliedLufs,
      spreadLu: state.batch.spread,
      matched: state.batch.matched,
    } : null,
    profile: {
      type: state.reference ? 'reference' : 'preset',
      preset: state.reference ? null : p.preset,
      name: state.reference ? 'Referencia propia' : `Preset ${presetName(p.preset)}`,
      summary: state.reference ? 'La referencia define la curva objetivo' : dsp.PRESETS[p.preset]?.summary,
      targetBands: state.reference ? state.reference.name : `Preset ${presetName(p.preset)} (preset de la app)`,
      requestedLufs: p.requestedLufs,
      appliedLufs: p.appliedLufs,
      adapted: p.adapted,
    },
    track: {
      name: state.track.name,
      sampleRate: state.track.sampleRate,
      bitDepth: state.track.bitDepth,
      channels: state.track.channels.length,
      duration: state.track.duration,
    },
    reference: state.reference ? {
      name: state.reference.name,
      sampleRate: state.reference.sampleRate,
      duration: state.reference.duration,
    } : null,
    plan: p.plan,
    correction: p.correction,
    before: state.track.analysis,
    after: p.analysis,
    limiter: {
      preGainDb: p.limiter.preGainDb,
      lufs: p.limiter.lufs,
      truePeakDb: p.limiter.truePeakDb,
      ceilingDb: p.limiter.ceilingDb,
      maxGrDb: p.limiter.maxGrDb,
      avgGrDb: p.limiter.avgGrDb,
      iterations: p.limiter.iterations,
      achievable: p.limiter.achievable,
    },
    kick: p.kick ? {
      applied: p.kick.applied,
      centerHz: p.kick.centerHz,
      q: p.kick.q,
      kickBand: p.kick.kickBand,
      maxDuck: p.kick.maxDuck,
      activePct: p.kick.activePct,
      triggerCount: p.kick.triggerCount,
      duckDbSetting: p.kick.duckDbSetting,
    } : null,
    glue: p.glue ? { maxGr: p.glue.maxGr, avgGr: p.glue.avgGr, activePct: p.glue.activePct } : null,
    checks: buildChecks(state.track.analysis, state.track.bitDepth),
  };
  if (report.batch) {
    report.profile.requestedLufs = report.batch.targetLufs;
    report.profile.appliedLufs = report.batch.appliedLufs;
    report.profile.adapted = true;
  }
  const filename = downloadBlob(
    new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    `${baseName(state.track.name)}-informe.json`,
  );
  setNotice(`Descargado ${filename}.`);
  track('export', { export_kind: 'json' });
}
