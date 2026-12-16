import * as dsp from '../dsp.js';
import { RAP, state } from './state.js';
import { fmtNum, presetName } from './format.js';
import { renderResult, setNotice, setStage, showOnly, updatePresetButtons } from './ui.js';
import { drawSpectrum } from './spectrum.js';
import { resetLivePipeline, setLiveSpectrum, updateLivePipeline } from './livescope.js';
import { masterTracks } from './engine.js';
import { stopPlayback } from './playback.js';
import { track } from './telemetry.js';
import { suggestAfterMaster } from './catalog.js';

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
  resetLivePipeline(true);
  const tracks = state.tracks;
  const count = tracks.length;
  const character = state.reference ? 'referencia' : `preset ${presetName()}`;
  const targetBands = targetBandsForTrack();
  state.targetBands = targetBands;
  setLiveSpectrum(tracks[0]?.analysis?.bands ?? null, targetBands);

  try {
    const result = await masterTracks(
      {
        tracks: tracks.map((t) => ({
          name: t.name,
          sampleRate: t.sampleRate,
          channels: t.channels,
          analysis: t.analysis,
        })),
        targetBands,
        preset: state.preset,
        hasReference: !!state.reference,
        rap: RAP,
      },
      (event) => {
        if (runId !== state.runId) return;
        setStage(event.title, event.pct, event.detail);
        updateLivePipeline(event);
      },
    );
    if (runId !== state.runId) return;

    const entries = result.entries.map((entry, i) => {
      tracks[i].channels = entry.originalChannels;
      return { track: tracks[i], fs: entry.fs, processed: entry.processed };
    });

    const appliedLufs = Math.round(
      (entries.reduce((sum, entry) => sum + entry.processed.appliedLufs, 0) / entries.length) * 10,
    ) / 10;
    state.batch = {
      entries,
      sharedTarget: result.sharedTarget,
      appliedLufs,
      spread: result.spread,
      matched: result.matched,
      iterations: result.iterations,
      stableTargets: result.stableTargets,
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
        character,
        duration_ms: Math.round(performance.now() - startedAt),
      },
    });
    setNotice('');
    // La tanda que el usuario abandonó con otra corrida no merece su ventana de sugerencia.
    if (runId === state.runId) suggestAfterMaster();
  } catch (error) {
    track('error', { error_kind: 'process' });
    console.error(error);
    state.busy = false;
    showOnly('drop');
    setNotice(`No se pudieron procesar las pistas: ${error.message}`, 'error');
  }
}
