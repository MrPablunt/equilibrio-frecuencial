import { applyFilterStages, clamp, dbToGain, edgeFade, highpass4, highShelf, lowShelf, lowpass4, peaking, scaleChannels } from './core.js';
import { glueCompressor, kickBassSeparate, lookaheadLimiter, monoLows, prerollSamples, saturate, sideLowLevelDb } from './dynamics.js';
import { channelCorrelation, clippingStats, dcOffsetAbs, integratedLoudness, loudnessRange, samplePeakDb, truePeakEstimate } from './loudness.js';
import { thirdOctave } from './spectrum.js';

export function applyEqStage(channels, fs, plan) {
  const stages = [];
  if (plan.hpf?.on) stages.push(...highpass4(fs, clamp(plan.hpf.freq, 10, 100)));
  if (plan.lpf?.on) stages.push(...lowpass4(fs, clamp(plan.lpf.freq, 8000, fs / 2 - 100)));
  if (plan.eq?.low?.on && Math.abs(plan.eq.low.gain) > 0.01) {
    stages.push(lowShelf(fs, clamp(plan.eq.low.freq, 40, 400), plan.eq.low.gain, 1));
  }
  if (plan.eq?.mid?.on && Math.abs(plan.eq.mid.gain) > 0.01) {
    stages.push(
      peaking(fs, clamp(plan.eq.mid.freq, 200, 6000), plan.eq.mid.gain, clamp(plan.eq.mid.q, 0.3, 3)),
    );
  }
  if (plan.eq?.high?.on && Math.abs(plan.eq.high.gain) > 0.01) {
    stages.push(highShelf(fs, clamp(plan.eq.high.freq, 4000, 16000), plan.eq.high.gain, 1));
  }
  if (Array.isArray(plan.eq?.stages)) {
    for (const stage of plan.eq.stages) {
      const gain = Number(stage?.gain);
      if (!Number.isFinite(gain) || Math.abs(gain) < 0.01) continue;
      const q = clamp(stage.q ?? 1, 0.3, 2);
      if (stage.type === 'lowShelf') stages.push(lowShelf(fs, clamp(stage.freq, 30, 500), gain, q));
      else if (stage.type === 'highShelf') stages.push(highShelf(fs, clamp(stage.freq, 4000, 16000), gain, q));
      else stages.push(peaking(fs, clamp(stage.freq, 100, 8000), gain, q));
    }
  }
  return stages.length ? applyFilterStages(channels, stages, prerollSamples(fs)) : channels.map((ch) => new Float32Array(ch));
}

export function applyMasterChain(channels, fs, plan) {
  let out = applyEqStage(channels, fs, plan);
  if (plan.stereo?.monoLows && out.length > 1) {
    out = monoLows(out, fs, plan.stereo.crossover ?? 120);
  }
  let kick = null;
  if (plan.kick?.on) {
    kick = kickBassSeparate(out, fs, plan.kick);
    out = kick.channels;
  }
  let glue = null;
  if (plan.glue?.on) {
    glue = glueCompressor(out, fs, plan.glue);
    out = glue.channels;
    if (plan.glue.makeupDb) out = scaleChannels(out, dbToGain(plan.glue.makeupDb));
  }
  if (plan.sat?.on && plan.sat.mix > 0) {
    out = saturate(out, plan.sat.drive ?? 1.2, plan.sat.mix ?? 0.15);
  }
  return { channels: out, kick, glue };
}

export function masterToTarget(channels, fs, plan, onIteration) {
  const target = Number.isFinite(plan.targetLufs) ? plan.targetLufs : null;
  const ceilingDb = clamp(plan.limiter?.ceilingDb ?? -1, -6, -0.1);
  const lookaheadMs = clamp(plan.limiter?.lookaheadMs ?? 5, 1, 20);
  const releaseMs = clamp(plan.limiter?.releaseMs ?? 80, 20, 500);
  const startLufs = integratedLoudness(channels, fs);
  let gainDb = target !== null && Number.isFinite(startLufs) ? target - startLufs : 0;
  let result = null;
  let prevLufs = startLufs;
  for (let iter = 0; iter < 3; iter++) {
    const scaled = scaleChannels(channels, dbToGain(gainDb));
    const lim = lookaheadLimiter(scaled, fs, {
      ceilingDb: ceilingDb - 0.5,
      lookaheadMs,
      releaseMs,
    });
    let final = lim.channels;
    // Margen de 0,4 dB: el estimador propio de 4x puede quedarse corto frente a
    // medidores externos en material muy limitado; entregamos por debajo del techo.
    const guardDb = ceilingDb - 0.4;
    let tp = truePeakEstimate(final);
    if (tp > guardDb + 0.001) {
      final = scaleChannels(final, dbToGain(guardDb - tp));
    }
    // Los extremos se cierran en rampa: la pista suele acabar a mitad de onda y eso
    // es un chasquido al reproducir o al hacer loop. Se mide despues del desvanecido.
    final = edgeFade(final, fs);
    tp = truePeakEstimate(final);
    const lufs = integratedLoudness(final, fs);
    result = {
      channels: final,
      preGainDb: gainDb,
      lufs,
      truePeakDb: tp,
      ceilingDb,
      maxGrDb: lim.maxGr,
      avgGrDb: lim.avgGr,
      gainJumps: lim.gainJumps,
      worstGainJump: lim.worstGainJump,
      iterations: iter + 1,
      achievable: true,
    };
    onIteration?.({ iteration: iter + 1, lufs, truePeakDb: tp, maxGrDb: lim.maxGr, gainDb });
    if (target === null || !Number.isFinite(lufs)) break;
    const err = target - lufs;
    if (Math.abs(err) <= 0.2) break;
    if (iter > 0 && Math.abs(lufs - prevLufs) < 0.03 && Math.abs(err) > 0.3) {
      result.achievable = false;
      break;
    }
    prevLufs = lufs;
    gainDb = clamp(gainDb + err * 0.85, -30, 30);
  }
  if (target !== null && Number.isFinite(result.lufs) && Math.abs(target - result.lufs) > 0.3) {
    result.achievable = false;
  }
  return result;
}

/**
 * Nivela un conjunto de pistas al mismo LUFS integrado.
 * Cada pista conserva su propia EQ, kick y glue; solo comparten el nivel final.
 * El objetivo común es el más restrictivo que todas pueden alcanzar con el
 * límite de reducción del limitador; si el guardián de true peak deja corta a
 * una pista, el objetivo baja y se repite hasta que la dispersión entra en
 * tolerancia.
 */
export function masterSetToCommonTarget(renders, fs, {
  targets = [-9.5, -10, -10.5, -11, -11.5, -12, -12.5],
  maxGrDb = 6,
  toleranceLu = 0.2,
  maxIterations = 5,
  onProgress = null,
} = {}) {
  if (!renders?.length) throw new Error('Sin pistas para nivelar');
  const ordered = [...targets].sort((a, b) => b - a);
  const cache = renders.map(() => new Map());
  const renderAt = (index, target) => {
    if (!cache[index].has(target)) {
      const renderFs = renders[index].sampleRate ?? fs;
      cache[index].set(target, masterToTarget(renders[index].channels, renderFs, {
        ...renders[index].plan,
        targetLufs: target,
      }, (info) => onProgress?.({ type: 'iteration', index, target, ...info })));
    }
    const result = cache[index].get(target);
    onProgress?.({ type: 'render', index, target, lufs: result.lufs, maxGrDb: result.maxGrDb });
    return result;
  };

  const stableTargets = renders.map((render, index) => {
    let target = ordered[ordered.length - 1];
    for (const candidate of ordered) {
      target = candidate;
      onProgress?.({ type: 'candidate', index, target: candidate });
      if (renderAt(index, candidate).maxGrDb <= maxGrDb) break;
    }
    return target;
  });

  let sharedTarget = Math.min(...stableTargets);
  let results = [];
  let spread = Infinity;
  let matched = false;
  let iterations = 0;
  for (let iter = 0; iter < maxIterations; iter++) {
    results = renders.map((render, index) => renderAt(index, sharedTarget));
    const lufs = results.map((result) => result.lufs);
    const nextSpread = Math.max(...lufs) - Math.min(...lufs);
    matched = nextSpread <= toleranceLu;
    iterations = iter + 1;
    const improved = !Number.isFinite(spread) || spread - nextSpread >= 0.02;
    spread = nextSpread;
    // Si bajar el objetivo ya no reduce la dispersión de forma apreciable,
    // seguir bajando solo sacrificaría nivel sin igualar mejor.
    if (matched || !improved) break;
    const next = (Math.round(Math.min(...lufs) * 10) - 1) / 10;
    if (!(next < sharedTarget - 1e-9)) break;
    sharedTarget = Math.max(ordered[ordered.length - 1], next);
  }

  return { sharedTarget, results, stableTargets, spread, matched, iterations };
}

export function analyze(channels, fs) {
  const n = Math.min(...channels.map((c) => c.length));
  if (!n) throw new Error('Audio vacio');
  const bands = thirdOctave(channels, fs);
  const lufs = integratedLoudness(channels, fs);
  const lra = loudnessRange(channels, fs);
  const truePeak = truePeakEstimate(channels);
  const samplePeak = samplePeakDb(channels);
  const corr = channelCorrelation(channels);
  const sideLow = channels.length > 1 ? sideLowLevelDb(channels, fs) : -Infinity;
  const dc = Math.max(...channels.map(dcOffsetAbs));
  const clip = clippingStats(channels);
  const crest = Number.isFinite(lufs) ? samplePeak - lufs : Infinity;
  return {
    bands,
    lufs,
    lra,
    truePeak,
    samplePeak,
    corr,
    sideLow,
    dc,
    clip,
    crest,
    duration: n / fs,
  };
}
