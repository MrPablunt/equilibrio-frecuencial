import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AB_SECONDS, abMime, loudestWindow, captureAb } from '../js/app/abclip.js';
import { CLIP_BYTES, installAbFakes, uninstallAbFakes, decodeBase64 } from './ab-fakes.mjs';

const SR = 8000;

function signal(loudFrom, loudTo, value = 0.9) {
  const left = new Float32Array(SR * 8);
  const right = new Float32Array(SR * 8);
  left.fill(0.001);
  right.fill(0.001);
  left.fill(value, loudFrom, loudTo);
  right.fill(value, loudFrom, loudTo);
  return [left, right];
}

test('el fragmento del catálogo dura lo prometido', () => {
  assert.equal(AB_SECONDS, 10);
});

test('una pista mas corta que el fragmento empieza en cero', () => {
  assert.equal(loudestWindow([new Float32Array(SR * 4).fill(0.5)], SR, 10), 0);
  assert.equal(loudestWindow([], SR, 10), 0);
  assert.equal(loudestWindow([new Float32Array(SR * 30)], 0, 10), 0);
});

test('la ventana elegida es la mas llena de energia', () => {
  const start = loudestWindow(signal(44000, 60000), SR, 2);
  assert.equal(start, 5.5);
});

test('la ventana nunca arranca antes de la entrada', () => {
  // El golpe esta al principio: con 1.5 s de margen la mejor ventana sigue siendo ésa.
  const start = loudestWindow(signal(0, 8000), SR, 2);
  assert.equal(start, 1.5);
});

test('sin codificador no hay fragmento', () => {
  uninstallAbFakes();
  assert.equal(abMime(), '');
});

test('la captura devuelve los dos lados en base64 y cierra el contexto', async () => {
  const fakes = installAbFakes();
  try {
    assert.equal(abMime(), 'audio/webm;codecs=opus');
    const channels = signal(44000, 60000);
    const clip = await captureAb({
      original: channels,
      master: channels,
      sampleRate: SR,
      seconds: 2,
    });
    assert.equal(clip.mime, 'audio/webm');
    assert.equal(clip.seconds, 2);
    assert.equal(clip.start, 5.5);
    assert.deepEqual([...decodeBase64(clip.original)], [...CLIP_BYTES]);
    assert.deepEqual([...decodeBase64(clip.master)], [...CLIP_BYTES]);
    assert.deepEqual(clip.bytes, { original: CLIP_BYTES.length, master: CLIP_BYTES.length });
    assert.equal(fakes.recorders.length, 2);
    assert.equal(fakes.recorders[0].options.audioBitsPerSecond, 96000);
    assert.equal(fakes.started.every((duration) => duration === 2), true);
    assert.equal(fakes.contexts[0].closed, true);
  } finally {
    uninstallAbFakes();
  }
});

test('el fragmento se toma de la tasa de muestreo de la pista, no del navegador', async () => {
  const fakes = installAbFakes();
  try {
    const channels = signal(44000, 60000);
    await captureAb({ original: channels, master: channels, sampleRate: SR, seconds: 2 });
    const buffer = fakes.contexts[0].created[0];
    assert.equal(buffer.length, SR * 2);
    assert.equal(buffer.sampleRate, SR);
    // La muestra grabada es la que hay en 5.5 s de la pista original.
    assert.ok(Math.abs(buffer.getChannelData(0)[0] - 0.9) < 1e-6);
    assert.equal(buffer.getChannelData(0).every((value) => value > 0.5), true);
    assert.ok(Math.abs(buffer.getChannelData(1)[0] - 0.9) < 1e-6);
  } finally {
    uninstallAbFakes();
  }
});

test('sin audio, sin contexto o sin master no se intenta capturar', async () => {
  installAbFakes();
  try {
    const channels = signal(0, 8000);
    assert.equal(await captureAb({ original: channels, master: channels, sampleRate: 0, seconds: 2 }), null);
    assert.equal(await captureAb({ original: [], master: channels, sampleRate: SR, seconds: 2 }), null);
    assert.equal(await captureAb({ original: channels, master: null, sampleRate: SR, seconds: 2 }), null);
    assert.equal(await captureAb(), null);
  } finally {
    uninstallAbFakes();
  }
  const sinContexto = globalThis.window.AudioContext;
  delete globalThis.window.AudioContext;
  try {
    assert.equal(await captureAb({ original: signal(0, 8000), master: signal(0, 8000), sampleRate: SR, seconds: 2 }), null);
  } finally {
    globalThis.window.AudioContext = sinContexto;
    uninstallAbFakes();
  }
});
