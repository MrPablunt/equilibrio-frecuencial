import * as dsp from '../dsp.js';
import { state } from './state.js';
import { $, tick } from './format.js';
import { setNotice, setStage, showOnly, showPresetStep, updatePresetButtons } from './ui.js';
import { ensureContext, stopPlayback } from './playback.js';
import { processTracks } from './processing.js';
import { track } from './telemetry.js';

async function readAudioFile(file) {
  const arrayBuffer = await file.arrayBuffer();
  let bitDepth = null;
  if (/\.wav$/i.test(file.name) || file.type === 'audio/wav') {
    try { bitDepth = dsp.parseWav(arrayBuffer).bitDepth; } catch { /* header no estándar */ }
  }
  const ctx = ensureContext();
  const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
  const channelCount = Math.min(2, decoded.numberOfChannels);
  const channels = [];
  for (let c = 0; c < channelCount; c++) {
    channels.push(new Float32Array(decoded.getChannelData(c)));
  }
  return {
    name: file.name,
    channels,
    sampleRate: decoded.sampleRate,
    bitDepth,
    duration: decoded.duration,
    analysis: dsp.analyze(channels, decoded.sampleRate),
    buffer: decoded.numberOfChannels <= 2 ? decoded : null,
    multichannel: decoded.numberOfChannels > 2,
  };
}

export async function loadTrackFiles(fileList) {
  const files = [...(fileList ?? [])].filter(Boolean);
  if (!files.length || state.busy) return;
  showOnly('busy');
  setNotice('');
  const tracks = [];
  const failed = [];
  let multichannel = 0;
  for (let i = 0; i < files.length; i++) {
    setStage(
      files.length > 1 ? `Leyendo ${i + 1} de ${files.length}` : 'Leyendo el archivo',
      4 + (i / files.length) * 40,
      files[i].name,
    );
    await tick();
    try {
      const data = await readAudioFile(files[i]);
      if (data.multichannel) multichannel++;
      tracks.push(data);
    } catch (error) {
      console.error(error);
      failed.push(files[i].name);
    }
  }
  if (!tracks.length) {
    showOnly('drop');
    track('error', { error_kind: 'load' });
    setNotice('No se pudo leer ninguna pista. Prueba WAV, AIFF, FLAC, MP3 u OGG compatibles con el navegador.', 'error');
    return;
  }
  state.tracks = tracks;
  state.selected = 0;
  state.track = tracks[0];
  state.preset = null;
  state.processed = null;
  state.batch = null;
  state.targetBands = null;
  const notes = [];
  if (tracks.length > 1) notes.push(`${tracks.length} pistas cargadas; todas quedarán al mismo nivel.`);
  if (failed.length) notes.push(`No se pudieron leer ${failed.length}: ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? '…' : ''}.`);
  if (multichannel) notes.push('Los archivos con más de dos canales se reducen a los dos primeros.');
  setNotice(notes.join(' '));
  track('files_loaded', { tracks: tracks.length, batch: tracks.length > 1 });
  stopPlayback();
  showPresetStep();
}

export async function loadReferenceFile(file) {
  if (!file || state.busy) return;
  setNotice('');
  showOnly('busy');
  setStage('Leyendo la referencia', 4, file.name);
  try {
    const data = await readAudioFile(file);
    state.reference = data;
    $('refInfo').textContent = `Referencia: ${data.name}`;
    $('clearRef').hidden = false;
    state.targetSource = 'reference';
    track('reference_used', {
      data: {
        sample_rate: data.sampleRate,
        channels: data.channels.length,
        duration: Math.round((data.duration ?? 0) * 10) / 10,
      },
    });
    if (state.track && state.preset) await processTracks();
    else if (state.track) { stopPlayback(); showPresetStep(); }
    else showOnly('drop');
  } catch (error) {
    console.error(error);
    state.reference = null;
    track('error', { error_kind: 'reference' });
    $('refInfo').textContent = '';
    $('clearRef').hidden = true;
    if (state.track && state.preset) await processTracks();
    else if (state.track) { stopPlayback(); showPresetStep(); }
    else showOnly('drop');
    setNotice(`No se pudo leer la referencia ${file.name}.`, 'error');
  }
}

export async function loadDemo() {
  if (state.busy) return;
  setNotice('');
  showOnly('busy');
  setStage('Generando demo de rap', 6, '808, kick, snare, hats y capa media sintéticos');
  await tick();
  try {
    const sampleRate = 44100;
    const gen = dsp.generateRapDemo({ sampleRate, duration: 12, lowBoostDb: 6, seed: 777 });
    state.reference = null;
    state.targetSource = 'preset';
    state.preset = null;
    $('refInfo').textContent = '';
    $('clearRef').hidden = true;
    const demo = {
      name: 'Demo rap sintética',
      channels: gen.channels,
      sampleRate,
      bitDepth: 32,
      duration: gen.channels[0].length / sampleRate,
      analysis: dsp.analyze(gen.channels, sampleRate),
      buffer: null,
    };
    state.tracks = [demo];
    state.track = demo;
    state.selected = 0;
    state.batch = null;
    state.processed = null;
    stopPlayback();
    showPresetStep();
    track('demo_run', { tracks: 1, batch: false });
    setNotice('Demo lista: elige Grave, Clara o Brillo y la app masteriza.');
  } catch (error) {
    console.error(error);
    track('error', { error_kind: 'demo' });
    showOnly('drop');
    setNotice(`No se pudo generar la demo: ${error.message}`, 'error');
  }
}

export function resetApp() {
  if (state.busy) return;
  stopPlayback();
  state.runId++;
  state.tracks = [];
  state.track = null;
  state.reference = null;
  state.processed = null;
  state.batch = null;
  state.selected = 0;
  state.targetBands = null;
  state.targetSource = 'preset';
  state.preset = null;
  state.plan = null;
  $('trackFile').value = '';
  $('refFile').value = '';
  $('refInfo').textContent = '';
  $('clearRef').hidden = true;
  setNotice('');
  updatePresetButtons();
  showOnly('drop');
}
