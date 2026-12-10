import * as dsp from '../dsp.js';
import { state } from './state.js';
import { $ } from './format.js';
import { setNotice, updateABButtons } from './ui.js';

export function ensureContext() {
  if (!state.ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) throw new Error('Web Audio no está disponible en este navegador');
    state.ctx = new Ctx();
  }
  return state.ctx;
}

function makeBuffer(channels, sampleRate) {
  const ctx = ensureContext();
  const buffer = ctx.createBuffer(channels.length, channels[0].length, sampleRate);
  for (let c = 0; c < channels.length; c++) buffer.copyToChannel(channels[c], c);
  return buffer;
}

export function stopPlayback(update = true) {
  if (state.source) {
    state.source.onended = null;
    try { state.source.stop(); } catch { /* ya terminó */ }
    state.source = null;
  }
  state.playing = null;
  if (update) updateABButtons();
}

export async function play(kind) {
  try {
    const ctx = ensureContext();
    await ctx.resume();
    stopPlayback(false);
    const data = kind === 'original' ? state.track : state.processed;
    if (!data) return;
    if (!data.buffer) data.buffer = makeBuffer(data.channels, data.sampleRate);
    const source = ctx.createBufferSource();
    source.buffer = data.buffer;
    const gain = ctx.createGain();
    let gainDb = 0;
    if (kind === 'original' && state.processed) {
      gainDb = state.processed.analysis.lufs - state.track.analysis.lufs;
      const maxDb = -0.1 - state.track.analysis.truePeak;
      if (gainDb > maxDb) gainDb = maxDb;
      $('abNote').textContent = `A/B compensado en volumen: el original suena ${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB para igualar al master.`;
    } else {
      $('abNote').textContent = 'Reproduciendo el master procesado.';
    }
    gain.gain.value = dsp.dbToGain(gainDb);
    source.connect(gain).connect(ctx.destination);
    source.onended = () => {
      if (state.source === source) {
        state.source = null;
        state.playing = null;
        $('abNote').textContent = 'Reproducción terminada.';
        updateABButtons();
      }
    };
    source.start();
    state.source = source;
    state.playing = kind;
    updateABButtons();
  } catch (error) {
    console.error(error);
    setNotice('No se pudo reproducir el audio en este navegador.', 'error');
  }
}
