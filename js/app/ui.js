import * as dsp from '../dsp.js';
import { RAP, STAGE_LABELS, state } from './state.js';
import { $, clamp, escapeHtml, fmtHz, fmtNum, fmtSigned, presetName } from './format.js';
import { drawSpectrum } from './spectrum.js';
import { stopLivePipeline } from './livescope.js';
import { syncCatalogUi } from './catalog.js';

let noticeTimer = null;
export function setNotice(message, kind = '') {
  const el = $('notice');
  clearTimeout(noticeTimer);
  if (!message) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.textContent = message;
  el.className = `notice ${kind}`.trim();
  el.hidden = false;
  if (kind !== 'error') {
    noticeTimer = setTimeout(() => setNotice(''), 6000);
  }
}

export function setStage(title, pct, detail = '') {
  $('processTitle').textContent = title;
  $('progressBar').style.width = `${clamp(pct, 0, 100)}%`;
  $('progressLabel').textContent = detail || '—';
}

export function showOnly(which) {
  $('trackDrop').hidden = which !== 'drop';
  $('presetStep').hidden = which !== 'preset';
  $('processing').hidden = which !== 'busy';
  $('result').hidden = which !== 'result';
  if (which !== 'busy') stopLivePipeline();
  updateSteps(which === 'drop' ? 1 : which === 'result' ? 3 : 2);
}

function updateSteps(current) {
  const steps = document.querySelectorAll('#steps .workflow-step');
  steps.forEach((step) => {
    const index = Number(step.dataset.step);
    if (index === current) {
      step.setAttribute('aria-current', 'step');
      step.removeAttribute('data-complete');
    } else {
      step.removeAttribute('aria-current');
      if (index < current) step.setAttribute('data-complete', 'true');
      else step.removeAttribute('data-complete');
    }
  });
}

export function updatePresetButtons() {
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    const active = btn.dataset.preset === state.preset;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

export function showPresetStep() {
  if (!state.tracks.length) return;
  const count = state.tracks.length;
  const totalDur = state.tracks.reduce((sum, t) => sum + (Number.isFinite(t.duration) ? t.duration : 0), 0);
  const mins = Math.floor(totalDur / 60);
  const secs = Math.round(totalDur % 60);
  const clock = `${mins}:${String(secs).padStart(2, '0')}`;
  if (count > 1) {
    const names = state.tracks.slice(0, 3).map((t) => t.name).join(' · ');
    $('presetTrack').textContent = `${count} canciones · ${clock}${count > 3 ? ` · ${names}…` : ` · ${names}`}${state.reference ? ` · referencia ${state.reference.name}` : ''}`;
    $('presetLead').textContent = state.reference
      ? `La referencia define el objetivo tonal de las ${count} pistas y todas quedan al mismo nivel.`
      : 'Cada pista se equilibra por separado y todas quedan al mismo nivel.';
  } else {
    const t = state.tracks[0];
    const ch = t.channels.length;
    const dur = Number.isFinite(t.duration) ? `${t.duration.toFixed(1)} s` : '';
    $('presetTrack').textContent = `${t.name} · ${ch} canal(es)${dur ? ` · ${dur}` : ''}${state.reference ? ` · referencia ${state.reference.name}` : ''}`;
    $('presetLead').textContent = state.reference
      ? 'La referencia define el objetivo tonal; el preset separa el kick del sub en el golpe.'
      : 'Los tres presets reservan el golpe del kick frente al bajo y buscan el nivel estable sin clipping.';
  }
  showOnly('preset');
  updatePresetButtons();
}

async function choosePreset(id) {
  if (state.busy || !state.tracks.length || !dsp.PRESETS[id]) return;
  state.preset = id;
  state.targetSource = state.reference ? 'reference' : 'preset';
  updatePresetButtons();
  await processTracks();
}

export function buildChecks(analysis, bitDepth) {
  const checks = [];
  const peak = analysis.samplePeak;
  if (analysis.clip.count > 0) {
    checks.push({ level: 'error', title: 'Clipping digital', detail: `${analysis.clip.count} muestras al techo en ${analysis.clip.runs} tramos` });
  } else {
    checks.push({ level: 'ok', title: 'Sin clipping digital', detail: `Pico de muestra ${fmtNum(peak)} dBFS` });
  }
  if (peak > -3) {
    checks.push({ level: 'warn', title: 'Headroom insuficiente', detail: `Pico ${fmtNum(peak)} dBFS; la fuente documenta -3 a -6 dBFS` });
  } else if (peak < -6.05) {
    checks.push({ level: 'warn', title: 'Entrada por debajo del rango', detail: `Pico ${fmtNum(peak)} dBFS; se recomienda -6/-3 dBFS` });
  } else {
    checks.push({ level: 'ok', title: 'Headroom en rango', detail: `Pico ${fmtNum(peak)} dBFS; documentado -3/-6 dBFS` });
  }
  if (bitDepth == null) {
    checks.push({ level: 'muted', title: 'Bit depth no disponible', detail: 'Contenedor comprimido; la fuente recomienda 24 bits' });
  } else if (bitDepth < 24) {
    checks.push({ level: 'warn', title: `${bitDepth} bits`, detail: 'La fuente recomienda 24 bits para el premaster' });
  } else {
    checks.push({ level: 'ok', title: bitDepth === 32 ? '32f' : `${bitDepth} bits`, detail: 'Cumple la recomendación de 24 bits o más' });
  }
  checks.push({
    level: analysis.dc < 0.001 ? 'ok' : 'warn',
    title: 'Offset DC',
    detail: `${analysis.dc.toExponential(2)} (umbral 0,001)`,
  });
  checks.push({
    level: analysis.corr > 0 ? 'ok' : 'warn',
    title: 'Compatibilidad mono',
    detail: `Correlación L/R ${analysis.corr.toFixed(2)}`,
  });
  if (analysis.sideLow !== -Infinity) {
    checks.push({
      level: analysis.sideLow > -12 ? 'warn' : 'ok',
      title: 'Graves en mono',
      detail: `Side <120 Hz: ${fmtNum(analysis.sideLow)} dB respecto al mid`,
    });
  }
  if (Number.isFinite(analysis.crest) && analysis.crest < 8) {
    checks.push({ level: 'muted', title: 'Crest bajo', detail: `${fmtNum(analysis.crest)} dB; la mezcla ya viene comprimida` });
  }
  return checks;
}

export function renderResult() {
  const p = state.processed;
  if (!p) return;
  const batch = state.batch;
  const inBatch = !!batch && batch.entries.length > 1;
  $('resultName').textContent = inBatch
    ? `${state.track.name} · ${state.selected + 1} de ${batch.entries.length}`
    : state.track.name;
  $('finalLufs').textContent = fmtNum(p.analysis.lufs);
  $('finalTp').textContent = fmtNum(p.analysis.truePeak);
  $('finalLra').textContent = fmtNum(p.analysis.lra);

  updatePresetButtons();
  const chip = $('targetChip');
  const character = state.reference ? 'Referencia' : presetName(p.preset);
  if (inBatch) {
    chip.textContent = `${character} · ${batch.entries.length} pistas · nivel común ${fmtNum(batch.appliedLufs)} LUFS`;
    chip.className = batch.matched ? 'chip ok' : 'chip warn';
  } else if (p.adapted) {
    chip.textContent = `${character} · ${fmtNum(p.appliedLufs)} LUFS · máximo estable bajo control de picos`;
    chip.className = 'chip warn';
  } else {
    chip.textContent = `${character} · ${fmtNum(p.requestedLufs)} LUFS alcanzado`;
    chip.className = 'chip ok';
  }

  const warnings = [];
  const checks = buildChecks(state.track.analysis, state.track.bitDepth);
  for (const c of checks.filter((x) => x.level === 'warn' || x.level === 'error')) {
    warnings.push({ level: c.level, text: `${c.title}: ${c.detail}` });
  }
  if (inBatch) {
    warnings.push({
      level: 'info',
      text: `Las ${batch.entries.length} pistas comparten el nivel medido ${fmtNum(batch.appliedLufs)} LUFS (dispersión ${fmtNum(batch.spread, 2)} LU). Cada una conserva su EQ, kick y dinámica.`,
    });
    if (!batch.matched) {
      warnings.push({ level: 'warn', text: `El lote no pudo igualarse dentro de 0,2 LU: la diferencia entre la pista más fuerte y la más suave es ${fmtNum(batch.spread, 2)} LU.` });
    }
    if (batch.sharedTarget < RAP.requestedLufs - 0.1) {
      warnings.push({ level: 'info', text: `Para que ninguna pista supere ${fmtNum(RAP.maxStableGrDb)} dB de reducción, el objetivo del lote se fijó en ${fmtNum(batch.sharedTarget)} LUFS; el medido es ${fmtNum(batch.appliedLufs)} LUFS.` });
    }
  } else if (p.adapted) {
    warnings.push({ level: 'info', text: `El material no permite ${fmtNum(p.requestedLufs)} LUFS sin exceder el techo de picos o limitar en exceso; el master quedó en ${fmtNum(p.appliedLufs)} LUFS con ${fmtNum(p.limiter.maxGrDb)} dB de reducción máxima.` });
  }
  if (p.correctionAfter.rmsBefore > 4) {
    warnings.push({ level: 'warn', text: `Quedan ${fmtNum(p.correctionAfter.rmsBefore)} dB RMS de desviación frente al objetivo: la mezcla probablemente necesita ajustes de origen (voces, 808 o balance de buses).` });
  }
  if (p.glue && p.glue.maxGr > 5) {
    warnings.push({ level: 'warn', text: `Glue con ${fmtNum(p.glue.maxGr)} dB de reducción; el rango documentado es 2–4 dB.` });
  }
  if (p.kick?.on && p.kick.applied && p.kick.maxDuck < 1) {
    warnings.push({ level: 'info', text: 'No se detectaron golpes claros de kick; la separación kick/808 no llegó a actuar.' });
  }
  if (p.analysis.clip.count > 0) {
    warnings.push({ level: 'error', text: `El master tiene ${p.analysis.clip.count} muestras al techo.` });
  }
  $('warnings').innerHTML = warnings.length
    ? warnings.map((w) => `<div class="warning ${w.level}">${escapeHtml(w.text)}</div>`).join('')
    : '<div class="warning ok">True peak y clipping bajo control.</div>';

  renderApplied();
  renderBatch();
  updateABButtons();
  syncCatalogUi();
  drawSpectrum();

  const corr = p.correction;
  const after = p.correctionAfter;
  $('spectrumCaption').textContent =
    `${character} · desviación final ${fmtNum(after.rmsBefore)} dB RMS (pista de partida ${fmtNum(corr.rmsBefore)}) · ` +
    (inBatch
      ? `lote ${batch.entries.length} pistas a ${fmtNum(batch.appliedLufs)} LUFS medidos, esta pista ${fmtNum(p.appliedLufs)} LUFS`
      : `solicitado ${fmtNum(p.requestedLufs)} LUFS, aplicado ${fmtNum(p.appliedLufs)} LUFS`) +
    (p.kick?.applied ? ` · kick/808 separado ${fmtNum(p.kick.maxDuck)} dB máx` : '') + '.';
}

export function renderBatch() {
  const batch = state.batch;
  const panel = $('batchPanel');
  const inBatch = !!batch && batch.entries.length > 1;
  panel.hidden = !inBatch;
  if (!inBatch) return;
  $('batchSummary').textContent =
    `${batch.entries.length} pistas · ${fmtNum(batch.appliedLufs)} LUFS medidos · dispersión ${fmtNum(batch.spread, 2)} LU`;
  $('batchNote').textContent = batch.matched
    ? `Todas las pistas quedan dentro de 0,2 LU. Toca una fila para escuchar su A/B y ver su informe; el ZIP incluye todas.`
    : `No se pudo cerrar la dispersión a 0,2 LU (quedó en ${fmtNum(batch.spread, 2)} LU). El ZIP incluye todas las pistas con su medición real.`;
  $('batchRows').innerHTML = batch.entries.map((entry, i) => {
    const a = entry.processed.analysis;
    const active = i === state.selected;
    return `<button type="button" class="batch-row${active ? ' active' : ''}" data-batch-index="${i}" aria-pressed="${active}">
      <span class="batch-name"><b>${escapeHtml(entry.track.name)}</b><small>${fmtNum(entry.processed.limiter.maxGrDb)} dB GR · ${fmtNum(a.lra)} LU rango</small></span>
      <span class="batch-stat"><b>${fmtNum(a.lufs)}</b><small>LUFS</small></span>
      <span class="batch-stat"><b>${fmtNum(a.truePeak)}</b><small>dBTP</small></span>
    </button>`;
  }).join('');
}

export function renderApplied() {
  const p = state.processed;
  const stages = p.plan?.eq?.stages ?? p.correction.stages;
  const list = [];
  if (stages.length) {
    for (const s of stages) {
      const [label, filter] = STAGE_LABELS[s.id] ?? (String(s.id).startsWith('harsh')
        ? ['Aspereza', 'Campana aguda']
        : [s.type, `${fmtHz(s.freq)}`]);
      const detail = String(s.id).startsWith('harsh') ? `${filter} · ${fmtHz(s.freq)} Q${s.q}` : filter;
      list.push(`<div class="applied-row"><span>${escapeHtml(label)}</span><span>${escapeHtml(detail)}</span><b>${fmtSigned(s.gain)} dB</b></div>`);
    }
  } else {
    list.push('<div class="applied-row"><span>Sin corrección</span><span>El balance ya está dentro de la tolerancia</span><b>0.0 dB</b></div>');
  }
  const kick = p.kick;
  if (kick?.applied) {
    list.push(`<div class="applied-row"><span>Kick / 808</span><span>Corte ${kick.centerHz} Hz Q${kick.q} · ${fmtNum(kick.activePct, 0)}% del tiempo</span><b>${fmtNum(kick.maxDuck)} dB</b></div>`);
  } else {
    list.push('<div class="applied-row"><span>Kick / 808</span><span>Sin golpes claros detectados</span><b>0.0 dB</b></div>');
  }
  list.push(`<div class="applied-row"><span>Glue</span><span>3:1 · ${fmtNum(p.glue?.maxGr ?? 0)} dB máx.</span><b>${fmtNum(p.glue?.activePct ?? 0, 0)}%</b></div>`);
  list.push(`<div class="applied-row"><span>Limitador</span><span>${fmtNum(p.limiter.maxGrDb)} dB máx. · ${p.limiter.iterations} pasada(s)</span><b>${fmtNum(p.limiter.avgGrDb)} dB</b></div>`);
  list.push(`<div class="applied-row"><span>Saturación</span><span>Paralela</span><b>${Math.round(RAP.sat.mix * 100)}%</b></div>`);
  $('appliedList').innerHTML = list.join('');

  const checks = buildChecks(state.track.analysis, state.track.bitDepth);
  $('checksList').innerHTML = checks.map((check) => `<div class="check ${check.level}">
    <span class="dot"></span>
    <span><strong>${escapeHtml(check.title)}</strong><small>${escapeHtml(check.detail)}</small></span>
  </div>`).join('');

  const rows = [
    ['Fuente del objetivo', state.reference ? `Referencia: ${state.reference.name}` : `Preset ${presetName(p.preset)} (preset de la app)`],
    ['Carácter', state.reference ? 'La referencia define la curva' : (dsp.PRESETS[p.preset]?.summary ?? '—')],
    ['Separación kick / 808', p.kick?.applied
      ? `${fmtNum(p.kick.maxDuck)} dB máx. · ${fmtNum(p.kick.activePct, 0)}% activo · disparos ${p.kick.triggerCount}`
      : 'No aplicada (sin golpes claros)'],
    ['Muestreo', `${(p.sampleRate / 1000).toFixed(1)} kHz · ${state.track.channels.length} canal(es)`],
    ['Ganancia previa al limitador', `${fmtSigned(p.limiter.preGainDb)} dB`],
    ['Objetivo solicitado / aplicado', `${fmtNum(p.requestedLufs)} / ${fmtNum(p.appliedLufs)} LUFS`],
    ['Techo de true peak', `${fmtNum(p.limiter.ceilingDb)} dBTP`],
    ['True peak medido', `${fmtNum(p.analysis.truePeak)} dBTP`],
    ['Clipping', `${p.analysis.clip.count} muestras`],
    ['Desviación frente al objetivo', `${fmtNum(p.correction.rmsBefore)} → ${fmtNum(p.correctionAfter.rmsBefore)} dB RMS (pista → master)`],
    ['Bit depth de entrada', state.track.bitDepth == null ? '—' : `${state.track.bitDepth} bits`],
  ];
  $('resultDetails').innerHTML = rows
    .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(String(v))}</td></tr>`)
    .join('');
}

export function updateABButtons() {
  const has = !!state.processed;
  $('playProcessed').disabled = !has;
  $('playOriginal').disabled = !state.track;
  $('stopBtn').disabled = !state.playing;
  const match = $('levelMatch');
  if (match) {
    match.disabled = !has;
    match.setAttribute('aria-pressed', String(state.levelMatch));
  }
  $('export24').disabled = !has;
  $('export16').disabled = !has;
  $('exportJson').disabled = !has;
  const batch = !!state.batch && state.batch.entries.length > 1;
  $('exportZip').disabled = !batch;
  $('exportBatchJson').disabled = !batch;
}
