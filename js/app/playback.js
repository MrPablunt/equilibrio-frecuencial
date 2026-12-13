import * as dsp from '../dsp.js';
import { state } from './state.js';
import { $, fmtTime } from './format.js';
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

const FADE_S = 0.012;

// El punto de reanudacion se hereda entre las dos versiones: si el master es unas
// muestras mas corto, el offset valido se pierde y conviene volver al principio.
export function clampOffset(offset, duration) {
  if (!Number.isFinite(offset) || offset <= 0) return 0;
  if (!Number.isFinite(duration) || duration - offset < 0.02) return 0;
  return offset;
}

// Parar una fuente a mitad de onda deja un escalon: es el chasquido al cambiar de A
// a B. Se baja el volumen en 12 ms y la fuente se suelta despues.
function releaseSource(source, gainNode) {
  if (!source) return;
  source.onended = null;
  const ctx = state.ctx;
  if (gainNode && ctx) {
    const now = ctx.currentTime;
    try {
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setValueAtTime(gainNode.gain.value, now);
      gainNode.gain.linearRampToValueAtTime(0, now + FADE_S);
      source.stop(now + FADE_S + 0.002);
    } catch {
      try { source.stop(); } catch { /* ya termino */ }
    }
  } else {
    try { source.stop(); } catch { /* ya termino */ }
  }
  setTimeout(() => {
    try { source.disconnect(); } catch { /* ya suelto */ }
    try { gainNode?.disconnect(); } catch { /* ya suelto */ }
  }, 160);
}

function releaseCurrent() {
  if (state.source) {
    releaseSource(state.source, state.gainNode);
    state.source = null;
  }
  state.gainNode = null;
  state.playing = null;
}

// Parar si vuelve al principio; cambiar de A a B no pasa por aqui y conserva el punto.
export function stopPlayback(update = true) {
  releaseCurrent();
  state.playhead = 0;
  state.startedAt = 0;
  if (update) updateABButtons();
}

function currentPosition() {
  if (!state.playing || !state.source || !state.ctx) return state.playhead;
  return state.ctx.currentTime - state.startedAt;
}

export async function play(kind) {
  try {
    if (state.playing === kind) return;
    const ctx = ensureContext();
    await ctx.resume();
    const resumeFrom = currentPosition();
    releaseCurrent();
    const data = kind === 'original' ? state.track : state.processed;
    if (!data) return;
    if (!data.buffer) data.buffer = makeBuffer(data.channels, data.sampleRate);
    const offset = clampOffset(resumeFrom, data.buffer.duration);
    const source = ctx.createBufferSource();
    source.buffer = data.buffer;
    const gain = ctx.createGain();
    let gainDb = 0;
    if (kind === 'original' && state.processed) {
      gainDb = state.processed.analysis.lufs - state.track.analysis.lufs;
      const maxDb = -0.1 - state.track.analysis.truePeak;
      if (gainDb > maxDb) gainDb = maxDb;
      $('abNote').textContent = `A/B compensado en volumen: el original suena ${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB para igualar al master.`
        + (offset > 0 ? ` Sigue en ${fmtTime(offset)}.` : '');
    } else {
      $('abNote').textContent = offset > 0
        ? `Reproduciendo el master desde ${fmtTime(offset)}, por el mismo punto.`
        : 'Reproduciendo el master procesado.';
    }
    // Entrar ya con el nivel completo también corta: se sube en la misma rampa.
    const now = ctx.currentTime;
    const target = dsp.dbToGain(gainDb);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(target, now + FADE_S);
    source.connect(gain).connect(ctx.destination);
    source.onended = () => {
      if (state.source === source) {
        state.source = null;
        state.gainNode = null;
        state.playing = null;
        state.playhead = 0;
        state.startedAt = 0;
        $('abNote').textContent = 'Reproducción terminada.';
        updateABButtons();
      }
    };
    source.start(now, offset);
    state.source = source;
    state.gainNode = gain;
    state.startedAt = now - offset;
    state.playhead = offset;
    state.playing = kind;
    updateABButtons();
  } catch (error) {
    console.error(error);
    setNotice('No se pudo reproducir el audio en este navegador.', 'error');
  }
}
