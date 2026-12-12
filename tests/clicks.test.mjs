import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as dsp from '../js/dsp.js';

const FS = 44100;
const N = Math.floor(FS * 2);

function tone(amp, hz, length = N) {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / FS);
  return out;
}

// Energia relativa de una banda, con bins enteros para que la ventana no filtre.
function bandDb(channel, lo, hi, fftSize = 16384) {
  const bin = FS / fftSize;
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    re[i] = channel[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }
  dsp.fft(re, im);
  let band = 0;
  let total = 0;
  for (let k = 1; k < fftSize / 2; k++) {
    const hz = k * bin;
    const p = re[k] * re[k] + im[k] * im[k];
    if (hz >= lo && hz <= hi) band += p;
    total += p;
  }
  return 10 * Math.log10(Math.max(band, 1e-30) / Math.max(total, 1e-30));
}

test('detectClicks deja en paz un tono limpio', () => {
  const clean = [tone(0.1, 440), tone(0.1, 440)];
  assert.equal(dsp.detectClicks(clean, FS).count, 0);
});

test('detectClicks marca un impulso aislado como pico', () => {
  const hit = [tone(0.1, 440), tone(0.1, 440)];
  hit[0][44100] += 0.6;
  const res = dsp.detectClicks(hit, FS);
  assert.equal(res.spikes, 1);
  assert.deepEqual(res.positionsMs, [1000]);
});

test('detectClicks marca un cambio brusco de nivel como escalon', () => {
  const stepped = [tone(0.1, 440), tone(0.1, 440)];
  for (let i = 5000; i < N; i++) {
    stepped[0][i] *= 0.4;
    stepped[1][i] *= 0.4;
  }
  const res = dsp.detectClicks(stepped, FS);
  assert.equal(res.steps, 2);
  assert.equal(res.spikes, 0);
});

test('edgeFade cierra los extremos y deja intacto el centro', () => {
  const ch = [tone(0.4, 220)];
  const faded = dsp.edgeFade(ch, FS, 2, 8);
  assert.equal(faded[0][0], 0);
  assert.ok(Math.abs(faded[0][faded[0].length - 1]) < 1e-6);
  const mid = Math.floor(ch[0].length / 2);
  assert.ok(Math.abs(faded[0][mid] - ch[0][mid]) < 1e-6);
  assert.ok(Math.abs(faded[0][mid + 400] - ch[0][mid + 400]) < 1e-6);
});

test('el limitador baja la ganancia en rampa y respeta el techo', () => {
  const hit = [new Float32Array(N), new Float32Array(N)];
  for (let i = 20000; i < N; i++) {
    const v = 1.8 * Math.sin((2 * Math.PI * 80 * i) / FS);
    hit[0][i] = v;
    hit[1][i] = v;
  }
  const opts = { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 };
  const hard = dsp.lookaheadLimiter(hit, FS, { ...opts, attackMs: 0.05 });
  const smooth = dsp.lookaheadLimiter(hit, FS, opts);
  assert.ok(hard.worstGainJump > 0.1, 'el ataque duro sigue saltando');
  assert.ok(smooth.worstGainJump < 0.02, `salto maximo ${smooth.worstGainJump}`);
  assert.ok(smooth.worstGainJump < hard.worstGainJump / 8);
  assert.ok(dsp.samplePeakDb(smooth.channels) < -0.9);
});

test('la saturacion a 4x baja el aliasing de los transitorios brillantes', () => {
  const bin = FS / 16384;
  const hz = Math.round(12000 / bin) * bin;
  const sig = tone(0.9, hz);
  const flat = dsp.saturate([sig], 8, 1, { oversample: 1 })[0];
  const clean = dsp.saturate([sig], 8, 1)[0];
  const alias1 = bandDb(flat, 20, 5000);
  const alias4 = bandDb(clean, 20, 5000);
  assert.ok(alias1 < -15, 'la senal de prueba tiene que caer en la banda');
  assert.ok(alias4 < alias1 - 12, `1x ${alias1.toFixed(1)} dB vs 4x ${alias4.toFixed(1)} dB`);
});

test('el pre-enfriamiento quita el transitorio de arranque del filtro', () => {
  const dc = new Float32Array(Math.floor(FS * 0.2)).fill(0.6);
  const stages = dsp.highpass4(FS, 20);
  const cold = dsp.applyFilterStages([dc], stages, 0)[0];
  const warm = dsp.applyFilterStages([dc], stages, dsp.prerollSamples(FS))[0];
  assert.ok(dsp.maxSampleJump([cold]).worst > 0.001);
  assert.ok(dsp.maxSampleJump([warm]).worst < dsp.maxSampleJump([cold]).worst / 20);
});

test('la cadena completa no anade chasquidos y entrega bordes limpios', () => {
  const demo = dsp.generateRapDemo({ sampleRate: FS, duration: 12, lowBoostDb: 5 });
  const before = dsp.detectClicks(demo.channels, FS);
  const plan = {
    hpf: { on: true, freq: 20 },
    lpf: { on: true, freq: 20000 },
    eq: { stages: [{ id: 'sub', type: 'lowShelf', freq: 80, gain: 1.2, q: 1 }] },
    stereo: { monoLows: true, crossover: 120 },
    kick: { on: true, centerHz: 45, q: 2, kickLo: 60, kickHi: 130, releaseMs: 90, holdMs: 50, duckDb: 3.5 },
    glue: { on: true, ratio: 3, attack: 0.03, release: 0.12, knee: 6 },
    sat: { on: true, drive: 1.2, mix: 0.1 },
  };
  const chain = dsp.applyMasterChain(demo.channels, FS, plan);
  const master = dsp.masterToTarget(chain.channels, FS, {
    targetLufs: -11.4,
    limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 },
  });
  const after = dsp.detectClicks(master.channels, FS);
  assert.ok(after.steps <= before.steps, `escalones ${after.steps} vs ${before.steps}`);
  assert.ok(after.count <= before.count, `total ${after.count} vs ${before.count}`);
  assert.equal(master.channels[0][0], 0);
  assert.ok(Math.abs(master.channels[0][master.channels[0].length - 1]) < 1e-6);
  assert.ok(master.truePeakDb <= -1.3, `true peak ${master.truePeakDb}`);
  assert.ok(Math.abs(master.lufs + 11.4) < 0.3, `lufs ${master.lufs}`);
});
