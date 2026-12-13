import test from 'node:test';
import assert from 'node:assert/strict';
import { clampOffset, play, stopPlayback } from '../js/app/playback.js';
import { fmtTime } from '../js/app/format.js';
import { state } from '../js/app/state.js';

class FakeParam {
  constructor() { this.value = 1; }
  setValueAtTime(v) { this.value = v; }
  linearRampToValueAtTime(v) { this.value = v; }
  cancelScheduledValues() {}
}

class FakeCtx {
  constructor() {
    this.currentTime = 0;
    this.destination = { connect() {} };
    this.sources = [];
  }
  resume() { return Promise.resolve(); }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      duration: length / sampleRate,
      copyToChannel: (src, i) => data[i].set(src),
    };
  }
  createBufferSource() {
    const self = {
      buffer: null,
      onended: null,
      starts: [],
      stops: [],
      connect() { return self; },
      disconnect() {},
      start(when, offset) { self.starts.push([when, offset]); },
      stop(when) { self.stops.push(when); },
    };
    this.sources.push(self);
    return self;
  }
  createGain() {
    return { gain: new FakeParam(), connect() { return this; }, disconnect() {} };
  }
}

function setup() {
  const els = new Map();
  globalThis.document = {
    getElementById(id) {
      if (!els.has(id)) {
        els.set(id, {
          id,
          textContent: '',
          hidden: false,
          disabled: false,
          attrs: {},
          setAttribute(k, v) { this.attrs[k] = v; },
          getAttribute(k) { return this.attrs[k]; },
        });
      }
      return els.get(id);
    },
    querySelectorAll: () => [],
  };
  const ctx = new FakeCtx();
  globalThis.window = { AudioContext: function () { return ctx; } };
  state.ctx = ctx;
  const n = 48000 * 30;
  state.track = { channels: [new Float32Array(n)], sampleRate: 48000, analysis: { lufs: -14, truePeak: -3 } };
  state.processed = { channels: [new Float32Array(n)], sampleRate: 48000, analysis: { lufs: -11.4 } };
  state.source = null;
  state.gainNode = null;
  state.playing = null;
  state.levelMatch = false;
  state.playhead = 0;
  state.startedAt = 0;
  return ctx;
}

test('clampOffset descarta posiciones invalidas o fuera de la pista', () => {
  assert.equal(clampOffset(12.34, 90), 12.34);
  assert.equal(clampOffset(0, 90), 0);
  assert.equal(clampOffset(-4, 90), 0);
  assert.equal(clampOffset(Number.NaN, 90), 0);
  assert.equal(clampOffset(89.99, 90), 0);
  assert.equal(clampOffset(5, 0), 0);
});

test('fmtTime formatea minutos con decimal en coma', () => {
  assert.equal(fmtTime(0), '0:00,0');
  assert.equal(fmtTime(12.34), '0:12,3');
  assert.equal(fmtTime(75), '1:15,0');
  assert.equal(fmtTime(-3), '0:00,0');
});

test('el A/B arranca en el punto en que estaba la otra version', async () => {
  const ctx = setup();
  await play('processed');
  assert.deepEqual(ctx.sources[0].starts, [[0, 0]]);
  assert.equal(state.gainNode.gain.value, 1, 'el master se oye a su nivel real');
  ctx.currentTime = 12.5;
  await play('original');
  assert.deepEqual(ctx.sources[1].starts, [[12.5, 12.5]]);
  assert.equal(state.playhead, 12.5);
  assert.equal(state.gainNode.gain.value, 1, 'sin igualar, el original no se sube');
  assert.match(document.getElementById('abNote').textContent, /\+2\.6 dB/);
  ctx.currentTime = 20;
  await play('processed');
  assert.deepEqual(ctx.sources[2].starts, [[20, 20]], 'el master retoma donde iba el original');
  assert.match(document.getElementById('abNote').textContent, /Sigue en 0:20,0/);
  ctx.currentTime = 31;
  await play('original');
  assert.deepEqual(ctx.sources[3].starts, [[31, 0]], 'pasado el final se vuelve al principio');
});

test('«Igualar nivel» sube el original hasta la sonoridad del master', async () => {
  const ctx = setup();
  state.levelMatch = true;
  await play('processed');
  ctx.currentTime = 3;
  await play('original');
  const expected = Math.pow(10, 2.6 / 20);
  assert.ok(Math.abs(state.gainNode.gain.value - expected) < 1e-6,
    `ganancia ${state.gainNode.gain.value} vs ${expected}`);
  const note = document.getElementById('abNote').textContent;
  assert.match(note, /Nivel igualado/);
  assert.match(note, /Sigue en 0:03,0/);
});

test('la compensacion de nivel no pasa del techo de la pista', async () => {
  setup();
  state.track.analysis.truePeak = -1;
  state.levelMatch = true;
  await play('processed');
  await play('original');
  const capped = Math.pow(10, 0.9 / 20);
  assert.ok(Math.abs(state.gainNode.gain.value - capped) < 1e-6,
    `ganancia ${state.gainNode.gain.value} vs techo ${capped}`);
  const note = document.getElementById('abNote').textContent;
  assert.match(note, /\+0\.9 dB/, 'el aviso cita la ganancia aplicada, no la teorica');
  assert.doesNotMatch(note, /\+2\.6 dB/);
});

test('parar reinicia el punto y repetir la version no corta el audio', async () => {
  const ctx = setup();
  await play('processed');
  ctx.currentTime = 8;
  await play('original');
  stopPlayback();
  assert.equal(state.playhead, 0);
  assert.equal(state.playing, null);
  assert.equal(ctx.sources[1].stops.length, 1, 'la fuente saliente se suelta en rampa');
  await play('original');
  assert.equal(ctx.sources.length, 3);
  assert.deepEqual(ctx.sources[2].starts, [[8, 0]]);
  await play('original');
  assert.equal(ctx.sources.length, 3, 'repetir la misma version no reinicia la escucha');
});
