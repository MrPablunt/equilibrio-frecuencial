// Nivel real de un lote de tres pistas con la cadena en vigor.
import { generateRapDemo } from '../js/dsp/demo.js';
import { analyze } from '../js/dsp/master.js';
import { runMasterPipeline } from '../js/dsp/pipeline.js';
import { presetTargetBands } from '../js/dsp/presets.js';
import { RAP } from '../js/app/state.js';

const fs = 44100;
const tracks = [8, 7, 9].map((sec, i) => {
  const d = generateRapDemo({ sampleRate: fs, seconds: sec, seed: 40 + i });
  return { name: `demo-${sec}s`, sampleRate: fs, channels: d.channels, analysis: analyze(d.channels, fs) };
});
console.log('partida', tracks.map((t) => t.analysis.lufs.toFixed(1)).join(' / '), 'LUFS');
const out = runMasterPipeline({ tracks, targetBands: presetTargetBands('grave'), preset: 'grave', rap: { ...RAP }, hasReference: false }, () => {});
console.log('objetivo común', out.sharedTarget, '| dispersión', out.spread.toFixed(2), '| igualadas', out.matched, '| iter', out.iterations);
for (const e of out.entries) {
  const p = e.processed;
  console.log(' ', e.trackIndex, p.appliedLufs.toFixed(2), 'LUFS ·', p.analysis.truePeak.toFixed(2), 'dBTP · GR', p.limiter.maxGrDb.toFixed(1),
    '| techo', p.analysis.clip.count, '| duck', p.kick.maxDuck, '| saltos', p.limiter.gainJumps);
}

for (const cap of [6, 8]) {
  const o = runMasterPipeline({ tracks, targetBands: presetTargetBands('grave'), preset: 'grave', rap: { ...RAP, maxStableGrDb: cap }, hasReference: false }, () => {});
  console.log('tope GR', cap, '→ objetivo', o.sharedTarget, '| medido', o.entries.map((e) => e.processed.appliedLufs.toFixed(1)).join('/'),
    '| peor salto', Math.max(...o.entries.map((e) => e.processed.limiter.worstGainJump)).toFixed(4), '| saltos', o.entries.map((e) => e.processed.limiter.gainJumps).join('/'));
}
