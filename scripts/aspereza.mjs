// Aspereza medida como la mide un ingeniero: cuanto aire anade cada preset por
// encima de la fuente y cuanto de ese aire son puntazos sueltos (eses, plats).
// Todo en dB relativos, asi que el nivel de masterizacion no contamina la metrica.
import * as dsp from '../js/dsp.js';
const { generateRapDemo, analyze, detectClicks, filterChannel, highpass, lowpass, dbToGain, gainToDb, percentile } = dsp;
const { runMasterPipeline } = await import('../js/dsp/pipeline.js');
const { RAP } = await import('../js/app/state.js');
const { presetTargetBands } = await import('../js/dsp/presets.js');

const fs = 44100;
const band = (ch, lo, hi) => filterChannel(filterChannel(ch, highpass(fs, lo)), lowpass(fs, hi));

// Envolvente por bloques de 5 ms en dB: de ahi salen el nivel medio y los puntazos.
function envDb(ch, ms = 5) {
  const w = Math.max(1, Math.round((ms / 1000) * fs));
  const out = [];
  for (let i = 0; i + w < ch.length; i += w) {
    let p = 0;
    for (let j = i; j < i + w; j++) {
      const a = Math.abs(ch[j]);
      if (a > p) p = a;
    }
    if (p > 1e-6) out.push(gainToDb(p));
  }
  out.sort((a, b) => a - b);
  return out;
}

function harsh(channels) {
  const hi = channels.map((c) => band(c, 5200, 13000));
  const mid = channels.map((c) => band(c, 1500, 4000));
  const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
  const hiRms = rms(Array.from(hi[0]).concat(Array.from(hi[1] ?? [])));
  const midRms = rms(Array.from(mid[0]).concat(Array.from(mid[1] ?? [])));
  const e = envDb(hi[0]);
  const spikes = detectClicks(hi, fs, { sensitivity: 8 });
  return {
    air: gainToDb(hiRms) - gainToDb(midRms),
    spikesDb: percentile(e, 0.95) - percentile(e, 0.5),
    count: spikes.count,
    worst: spikes.worstDb,
  };
}

const demo = generateRapDemo({ sampleRate: fs, duration: 12, lowBoostDb: 6, seed: 777 });

// Campana aguda inyectada cada 0,5 s (resonancia de 6,3 kHz con decaimiento): es el
// caso que la regla 3 tiene que cazar. Sin ella, la demo suena a ruido estable y el
// detector no debe apuntar ningún filtro.
function withRing(channels, f = 6300) {
  const n = channels[0].length;
  const out = channels.map((c) => Float32Array.from(c));
  for (let t = 0; t * 0.5 < n / fs; t++) {
    const s0 = Math.round(t * 0.5 * fs);
    for (let i = s0; i < Math.min(s0 + fs * 0.2, n); i++) {
      const env = Math.exp(-((i - s0) / fs) * 28);
      const v = 0.05 * env * Math.sin((2 * Math.PI * f * (i - s0)) / fs);
      for (const ch of out) ch[i] += v;
    }
  }
  return out;
}
const ring = withRing(demo.channels);

function master(channels, preset) {
  const track = { name: 'a.wav', sampleRate: fs, channels, analysis: analyze(channels, fs) };
  const r = runMasterPipeline({ tracks: [track], targetBands: presetTargetBands(preset), preset, rap: { ...RAP }, hasReference: false }, () => {});
  return r.entries[0].processed;
}

const rows = [['original', demo.channels, null, dsp.harshnessStages(demo.channels, fs).length],
  ['original+ring', ring, null, dsp.harshnessStages(ring, fs).length]];
for (const preset of ['grave', 'clara', 'brillo']) {
  const p = master(demo.channels, preset);
  rows.push([preset, p.channels, p, dsp.harshnessStages(demo.channels, fs).length]);
  const q = master(ring, preset);
  rows.push([`${preset}+ring`, q.channels, q, dsp.harshnessStages(ring, fs).length]);
}
console.log('version         etapas  aire-HF/mid  puntazos(p95-p50)  picosHF   peor    LUFS   dBTP');
for (const [name, ch, p, etapas] of rows) {
  const m = harsh(ch);
  console.log(
    name.padEnd(15),
    String(etapas).padStart(6),
    m.air.toFixed(2).padStart(12),
    m.spikesDb.toFixed(2).padStart(17),
    String(m.count).padStart(9),
    m.worst.toFixed(2).padStart(7),
    (p ? p.analysis.lufs.toFixed(2) : '   —').padStart(7),
    (p ? p.analysis.truePeak.toFixed(2) : '  —').padStart(7),
  );
}

// Prueba aislada del doma-resonancias: las mismas etapas que apunta el detector,
// aplicadas y sin aplicar sobre el material con la campana inyectada.
const tame = dsp.harshnessStages(ring, fs);
const tamed = dsp.applyEqStage(ring, fs, { eq: { stages: tame } });
const a = harsh(ring);
const b = harsh(tamed);
console.log('\ndoma de la campana de 6,3 kHz (sin masterizar):');
console.log('  etapas', tame.map((s) => `${s.id} ${s.freq} Hz Q${s.q} ${s.gain} dB`).join(' · ') || 'ninguna');
console.log(`  aire-HF/mid ${a.air.toFixed(2)} → ${b.air.toFixed(2)} | puntazos ${a.spikesDb.toFixed(2)} → ${b.spikesDb.toFixed(2)} | picos ${a.count} → ${b.count} | peor ${a.worst.toFixed(2)} → ${b.worst.toFixed(2)} dBFS`);
