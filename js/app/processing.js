import * as dsp from '../dsp.js';
import { RAP, STAGE_LABELS, state } from './state.js';
import { fmtNum, fmtSigned, presetName, round1, tick } from './format.js';
import { renderResult, setNotice, setStage, showOnly, updatePresetButtons } from './ui.js';
import { drawSpectrum } from './spectrum.js';
import { stopPlayback } from './playback.js';
import { track } from './telemetry.js';

export async function choosePreset(id) {
  if (state.busy || !state.tracks.length || !dsp.PRESETS[id]) return;
  state.preset = id;
  state.targetSource = state.reference ? 'reference' : 'preset';
  updatePresetButtons();
  await processTracks();
}

function targetBandsForTrack() {
  if (state.reference) return state.reference.analysis.bands;
  return dsp.presetTargetBands(state.preset ?? dsp.DEFAULT_PRESET);
}

function glueChainInput(channels, fs, plan) {
  let out = dsp.applyEqStage(channels, fs, plan);
  if (plan.stereo?.monoLows && out.length > 1) {
    out = dsp.monoLows(out, fs, plan.stereo.crossover);
  }
  if (plan.kick?.on) {
    out = dsp.kickBassSeparate(out, fs, plan.kick).channels;
  }
  return out;
}

export function selectBatchEntry(index, rerender = true) {
  const entry = state.batch?.entries?.[index];
  if (!entry) return;
  if (rerender) stopPlayback();
  state.selected = index;
  state.track = entry.track;
  state.processed = entry.processed;
  state.plan = entry.processed.plan;
  if (!rerender) return;
  renderResult();
  requestAnimationFrame(drawSpectrum);
}

export async function processTracks() {
  if (!state.tracks.length || !state.preset) return;
  const runId = ++state.runId;
  const startedAt = performance.now();
  stopPlayback();
  state.processed = null;
  state.batch = null;
  state.busy = true;
  showOnly('busy');
  const tracks = state.tracks;
  const count = tracks.length;
  const character = state.reference ? 'referencia' : `preset ${presetName()}`;
  const targetBands = targetBandsForTrack();
  state.targetBands = targetBands;

  try {
    const runs = [];
    for (let i = 0; i < count; i++) {
      if (runId !== state.runId) return;
      const t = tracks[i];
      const pct = 8 + (i / count) * 55;
      setStage(
        count > 1 ? `Analizando ${i + 1} de ${count}` : 'Analizando la pista',
        pct,
        `${t.name} · ${(t.sampleRate / 1000).toFixed(1)} kHz · ${character}`,
      );
      await tick();
      if (runId !== state.runId) return;

      const fs = t.sampleRate;
      const correction = dsp.suggestProfileCorrection(t.analysis.bands, targetBands, { fs });
      const eqStages = state.reference
        ? correction.stages
        : [...correction.stages, ...dsp.presetCharacterStages(state.preset)];
      const plan = {
        hpf: { on: true, freq: 20 },
        lpf: { on: true, freq: 20000 },
        eq: { stages: eqStages },
        stereo: { monoLows: true, crossover: RAP.crossover },
        kick: { on: true, ...RAP.kick, duckDb: dsp.PRESETS[state.preset].duckDb },
        glue: { on: true, threshold: -18, ...RAP.glue },
        sat: { on: true, ...RAP.sat },
        limiter: { ...RAP.limiter },
        targetLufs: RAP.requestedLufs,
      };
      const preGlue = glueChainInput(t.channels, fs, plan);
      plan.glue.threshold = round1(dsp.estimateGlueThreshold(preGlue, fs, {
        targetGr: 2.5,
        ratio: plan.glue.ratio,
        attack: plan.glue.attack,
        release: plan.glue.release,
      }));

      setStage(
        count > 1 ? `Cadena ${i + 1} de ${count}` : 'Cadena: kick, estéreo, glue y color',
        pct + 4,
        eqStages.length
          ? eqStages.map((s) => `${STAGE_LABELS[s.id]?.[0] ?? s.type} ${fmtSigned(s.gain)} dB`).join(' · ')
          : 'El balance ya está dentro de la tolerancia',
      );
      await tick();
      if (runId !== state.runId) return;
      const chain = dsp.applyMasterChain(t.channels, fs, plan);
      runs.push({ track: t, fs, plan, chain, correction });
    }

    setStage(
      count > 1 ? 'Nivelando el lote' : 'Limitador y volumen',
      68,
      count > 1
        ? `${count} pistas al mismo LUFS · máximo ${fmtNum(RAP.maxStableGrDb)} dB de reducción`
        : `Objetivo ${fmtNum(RAP.requestedLufs)} LUFS · techo ${fmtNum(RAP.ceilingDb)} dBTP`,
    );
    await tick();
    if (runId !== state.runId) return;

    const leveled = dsp.masterSetToCommonTarget(
      runs.map((run) => ({ channels: run.chain.channels, plan: run.plan, sampleRate: run.fs })),
      runs[0].fs,
      {
        targets: [RAP.requestedLufs, ...RAP.fallbackTargets],
        maxGrDb: RAP.maxStableGrDb,
        toleranceLu: 0.2,
      },
    );
    if (runId !== state.runId) return;

    setStage(
      'Midiendo el resultado',
      90,
      count > 1 ? 'LUFS, true peak y desviación de cada pista' : 'LUFS, true peak y desviación frente al objetivo',
    );
    await tick();
    if (runId !== state.runId) return;

    const entries = runs.map((run, i) => {
      const result = leveled.results[i];
      const analysis = dsp.analyze(result.channels, run.fs);
      const correctionAfter = dsp.suggestProfileCorrection(analysis.bands, targetBands, { fs: run.fs });
      const plan = { ...run.plan, targetLufs: analysis.lufs };
      return {
        track: run.track,
        fs: run.fs,
        processed: {
          channels: result.channels,
          sampleRate: run.fs,
          analysis,
          limiter: result,
          glue: run.chain.glue,
          kick: run.chain.kick,
          preset: state.preset,
          plan,
          correction: run.correction,
          correctionAfter,
          requestedLufs: RAP.requestedLufs,
          appliedLufs: analysis.lufs,
          adapted: Math.abs(analysis.lufs - RAP.requestedLufs) > 0.1 || result.maxGrDb > RAP.maxStableGrDb,
          buffer: null,
        },
      };
    });

    const appliedLufs = Math.round(
      (entries.reduce((sum, entry) => sum + entry.processed.appliedLufs, 0) / entries.length) * 10,
    ) / 10;
    state.batch = {
      entries,
      sharedTarget: leveled.sharedTarget,
      appliedLufs,
      spread: leveled.spread,
      matched: leveled.matched,
      iterations: leveled.iterations,
      stableTargets: leveled.stableTargets,
      requestedLufs: RAP.requestedLufs,
    };
    state.selected = 0;
    selectBatchEntry(0, false);
    state.busy = false;
    showOnly('result');
    renderResult();
    requestAnimationFrame(drawSpectrum);
    const measured = entries.map((entry) => entry.processed);
    track('master_run', {
      preset: state.preset,
      source: state.reference ? 'reference' : 'preset',
      tracks: count,
      batch: count > 1,
      data: {
        lufs_in: state.track.analysis.lufs,
        lufs_out: state.batch.appliedLufs,
        tp_out: state.processed.analysis.truePeak,
        lra_out: state.processed.analysis.lra,
        max_gr_db: Math.max(...measured.map((p) => p.limiter?.maxGrDb ?? 0)),
        kick_duck_db: Math.max(...measured.map((p) => p.kick?.maxDuck ?? 0)),
        glue_gr_db: Math.max(...measured.map((p) => p.glue?.maxGr ?? 0)),
        adapted: measured.some((p) => p.adapted),
        deviation_before: state.processed.correction.rmsBefore,
        deviation_after: state.processed.correctionAfter.rmsBefore,
        shared_target: state.batch.sharedTarget,
        spread: state.batch.spread,
        duration_ms: Math.round(performance.now() - startedAt),
      },
    });
    setNotice('');
  } catch (error) {
    track('error', { error_kind: 'process' });
    console.error(error);
    state.busy = false;
    showOnly('drop');
    setNotice(`No se pudieron procesar las pistas: ${error.message}`, 'error');
  }
}
