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

// Diferencia de sonoridad real entre las dos versiones: es la ganancia que el oido
// registra como "masteriza", y por defecto se deja oir.
function loudnessGapDb() {
  if (!state.track || !state.processed) return 0;
  return state.processed.analysis.lufs - state.track.analysis.lufs;
}

function resumeTail(offset) {
  return offset > 0 ? ` Sigue en ${fmtTime(offset)}.` : '';
}

function writeNote(kind, offset, appliedDb = null) {
  const gap = loudnessGapDb();
  const gapTxt = `${gap >= 0 ? '+' : ''}${gap.toFixed(1)} dB`;
  if (!state.processed) {
    $('abNote').textContent = 'Reproduciendo la pista de partida.' + resumeTail(offset);
    return;
  }
  if (!state.levelMatch) {
    $('abNote').textContent = kind === 'original'
      ? `Original sin subir: el master suena ${gapTxt} por encima. «Igualar nivel» deja solo el color.`
      : `Master al nivel real que entrega (${gapTxt} sobre el original).` + resumeTail(offset);
    return;
  }
  // En modo igualado se cita la ganancia realmente aplicada: el techo de la pista
  // puede recortarla, y prometer mas de lo que suena confunde la comparacion.
  const applied = appliedDb ?? Math.max(0, Math.min(gap, -0.1 - (state.track?.analysis?.truePeak ?? 0)));
  const appliedTxt = `${applied >= 0 ? '+' : ''}${applied.toFixed(1)} dB`;
  $('abNote').textContent = kind === 'original'
    ? `Nivel igualado: el original suena ${appliedTxt} para comparar solo el timbre.` + resumeTail(offset)
    : 'Reproduciendo el master procesado, con el nivel igualado.' + resumeTail(offset);
}

export function refreshABNote() {
  writeNote(state.playing ?? 'processed', state.playhead);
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
    // Sin igualar, el original se reproduce tal cual: ahi esta la diferencia de
    // nivel que el master gana. Con «Igualar nivel» se compensa para oir el timbre.
    if (kind === 'original' && state.processed && state.levelMatch) {
      gainDb = loudnessGapDb();
      const maxDb = -0.1 - state.track.analysis.truePeak;
      if (gainDb > maxDb) gainDb = maxDb;
    }
    writeNote(kind, offset, kind === 'original' ? gainDb : null);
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
