// Informe de verificacion de la cadena: valores para el README, chasquidos y
// cruce externo con FFmpeg. Uso: node scripts/measure-report.mjs [grave clara brillo]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as dsp from '../js/dsp.js';
import { runMasterPipeline } from '../js/dsp/pipeline.js';
import { RAP } from '../js/app/state.js';
import { presetTargetBands } from '../js/dsp/presets.js';

const FFMPEG = 'C:/Users/pablu/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.2-full_build/bin/ffmpeg.exe';
const fs = 44100;
const presets = process.argv.slice(2).length ? process.argv.slice(2) : ['grave', 'clara', 'brillo'];
const TMP = mkdtempSync(join(tmpdir(), 'tbt-report-'));

function ffmpegMeasure(path) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  const text = `${r.stdout || ''}\n${r.stderr || ''}`;
  const num = (re) => { const m = text.match(re); return m ? Number(m[1]) : null; };
  return {
    lufs: num(/Integrated loudness:\s*[\r\n]*\s*I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/),
    truePeak: num(/True peak:\s*[\r\n]*\s*Peak:\s+(-?\d+(?:\.\d+)?)\s+dBFS/),
    lra: num(/Loudness range:\s*[\r\n]*\s*LRA:\s+(-?\d+(?:\.\d+)?)\s+LU/),
  };
}

const demo = dsp.generateRapDemo({ sampleRate: fs, duration: 12, lowBoostDb: 6, seed: 777 });
const analysis = dsp.analyze(demo.channels, fs);
const raw = dsp.detectClicks(demo.channels, fs);
const out = { base: { lufs: +analysis.lufs.toFixed(2), tp: +analysis.truePeak.toFixed(2), lra: +analysis.lra.toFixed(2), crest: +analysis.crest.toFixed(1), clicks: raw.count, spikes: raw.spikes, steps: raw.steps } };

for (const preset of presets) {
  const targetBands = presetTargetBands(preset);
  const t0 = performance.now();
  const result = runMasterPipeline({
    tracks: [{ name: 'demo', sampleRate: fs, channels: demo.channels, analysis }],
    targetBands,
    preset,
    rap: RAP,
    hasReference: false,
  });
  const ms = Math.round(performance.now() - t0);
  const p = result.entries[0].processed;
  const a = p.analysis;
  const clicks = dsp.detectClicks(p.channels, fs);
  const stages = {};
  for (const s of p.plan.eq.stages) stages[s.id] = s.gain;
  const wav = join(TMP, `${preset}.wav`);
  writeFileSync(wav, Buffer.from(dsp.encodeWav(p.channels, fs, { bitDepth: 24 })));
  const ff = spawnSync(FFMPEG, ['-version'], { encoding: 'utf8' }).status === 0 ? ffmpegMeasure(wav) : null;
  out[preset] = {
    ms,
    stages,
    devBefore: +p.correction.rmsBefore.toFixed(2),
    glue: { threshold: +p.plan.glue.threshold.toFixed(1), maxGr: +p.glue.maxGr.toFixed(1), activePct: Math.round(p.glue.activePct) },
    kick: { duck: +p.plan.kick.duckDb.toFixed(1), activePct: Math.round(p.kick.activePct), triggers: p.kick.triggerCount, maxDuck: +p.kick.maxDuck.toFixed(1) },
    limiter: { maxGr: +p.limiter.maxGrDb.toFixed(1), jumps: p.limiter.gainJumps, worstJump: +p.limiter.worstGainJump.toFixed(4) },
    lufs: +a.lufs.toFixed(2),
    tp: +a.truePeak.toFixed(2),
    lra: +a.lra.toFixed(2),
    ceilingSamples: a.clip.count,
    corrAfter: +p.correctionAfter.rmsBefore.toFixed(2),
    clicks: { count: clicks.count, spikes: clicks.spikes, steps: clicks.steps, worstDb: +clicks.worstDb.toFixed(2) },
    edge: { first: Math.abs(p.channels[0][0]), last: Math.abs(p.channels[0][p.channels[0].length - 1]) },
    ffmpeg: ff,
  };
}

rmSync(TMP, { recursive: true, force: true });
console.log(JSON.stringify(out, null, 1));
