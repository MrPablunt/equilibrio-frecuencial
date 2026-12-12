import { PIPELINE_STEPS } from '../dsp/pipeline.js';
import { $ } from './format.js';

// Panel en vivo: el espectro real de la pista, el objetivo y la zona de
// frecuencia que el motor esta trabajando en este instante.
let measured = null;
let target = null;
let focus = null;
let focusLabel = '';
let phase = 0;
let raf = 0;
let activeStep = null;

const FREQ_MIN = 20;
const FREQ_MAX = 20000;
const DB_MIN = -60;
const DB_MAX = 0;

function xOf(freq, left, width) {
  return left + (Math.log10(Math.max(freq, FREQ_MIN) / FREQ_MIN) / Math.log10(FREQ_MAX / FREQ_MIN)) * width;
}

function freqOf(x, left, width) {
  const ratio = (x - left) / Math.max(width, 1);
  return FREQ_MIN * Math.pow(FREQ_MAX / FREQ_MIN, ratio);
}

function draw() {
  const panel = $('processing');
  if (panel?.hidden) {
    raf = 0;
    return;
  }
  const canvas = $('liveScope');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 20) {
    raf = requestAnimationFrame(draw);
    return;
  }
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = rect.width;
  const H = rect.height;
  g.clearRect(0, 0, W, H);

  const pad = { left: 34, right: 10, top: 14, bottom: 18 };
  const plot = { x: pad.left, y: pad.top, w: W - pad.left - pad.right, h: H - pad.top - pad.bottom };
  const y = (db) => plot.y + ((DB_MAX - Math.max(DB_MIN, Math.min(DB_MAX, db))) / (DB_MAX - DB_MIN)) * plot.h;

  g.font = '10px "IBM Plex Mono", monospace';
  g.textBaseline = 'middle';
  g.textAlign = 'right';
  for (const db of [0, -20, -40, -60]) {
    const py = y(db);
    g.strokeStyle = 'rgba(27, 41, 66, .9)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(plot.x, py);
    g.lineTo(plot.x + plot.w, py);
    g.stroke();
    g.fillStyle = '#6d7f9c';
    g.fillText(`${db}`, plot.x - 6, py);
  }
  g.textAlign = 'center';
  g.textBaseline = 'top';
  for (const f of [20, 100, 1000, 10000, 20000]) {
    const px = xOf(f, plot.x, plot.w);
    g.strokeStyle = 'rgba(27, 41, 66, .75)';
    g.beginPath();
    g.moveTo(px, plot.y);
    g.lineTo(px, plot.y + plot.h);
    g.stroke();
    g.fillStyle = '#6d7f9c';
    g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, px, plot.y + plot.h + 4);
  }

  const curve = (bands, stroke, dash, fill) => {
    if (!bands?.length) return;
    g.save();
    g.beginPath();
    g.rect(plot.x, plot.y, plot.w, plot.h);
    g.clip();
    if (fill) {
      g.beginPath();
      g.moveTo(xOf(bands[0].center, plot.x, plot.w), plot.y + plot.h);
      for (const band of bands) g.lineTo(xOf(band.center, plot.x, plot.w), y(band.db));
      g.lineTo(xOf(bands[bands.length - 1].center, plot.x, plot.w), plot.y + plot.h);
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    }
    g.beginPath();
    bands.forEach((band, i) => {
      const px = xOf(band.center, plot.x, plot.w);
      const py = y(band.db);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    g.strokeStyle = stroke;
    g.lineWidth = 1.8;
    g.setLineDash(dash);
    g.stroke();
    g.setLineDash([]);
    g.restore();
  };

  curve(measured, 'rgba(47, 143, 255, .95)', [], 'rgba(47, 143, 255, .16)');
  curve(target, 'rgba(240, 180, 110, .95)', [6, 4], null);

  // Zona de frecuencia en trabajo: barrido suave sobre la banda activa.
  const sweep = (phase % 1);
  if (focus) {
    const fx = xOf(focus.min, plot.x, plot.w);
    const fx2 = xOf(focus.max, plot.x, plot.w);
    const band = g.createLinearGradient(fx, 0, fx2, 0);
    band.addColorStop(0, 'rgba(47, 143, 255, 0)');
    band.addColorStop(0.5, 'rgba(47, 143, 255, .22)');
    band.addColorStop(1, 'rgba(47, 143, 255, 0)');
    g.fillStyle = band;
    g.fillRect(fx, plot.y, Math.max(2, fx2 - fx), plot.h);
    g.strokeStyle = 'rgba(47, 143, 255, .55)';
    g.setLineDash([3, 3]);
    g.beginPath();
    g.moveTo(fx, plot.y);
    g.lineTo(fx, plot.y + plot.h);
    g.moveTo(fx2, plot.y);
    g.lineTo(fx2, plot.y + plot.h);
    g.stroke();
    g.setLineDash([]);
    const cx = fx + (fx2 - fx) * sweep;
    g.strokeStyle = 'rgba(160, 205, 255, .8)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(cx, plot.y);
    g.lineTo(cx, plot.y + plot.h);
    g.stroke();
    if (focusLabel) {
      g.font = '10px "IBM Plex Mono", monospace';
      g.textAlign = 'left';
      g.textBaseline = 'top';
      g.fillStyle = '#a9c8f5';
      const labelX = Math.min(Math.max(fx, plot.x), plot.x + plot.w - 80);
      g.fillText(focusLabel, labelX, plot.y - 12);
    }
  } else if (!measured) {
    // Sin espectro todavia: barrido de espera sobre el eje.
    const cx = plot.x + plot.w * sweep;
    const grad = g.createLinearGradient(cx - 60, 0, cx + 60, 0);
    grad.addColorStop(0, 'rgba(47, 143, 255, 0)');
    grad.addColorStop(0.5, 'rgba(47, 143, 255, .18)');
    grad.addColorStop(1, 'rgba(47, 143, 255, 0)');
    g.fillStyle = grad;
    g.fillRect(cx - 60, plot.y, 120, plot.h);
  }

  raf = requestAnimationFrame(draw);
}

function stepElement(id) {
  return document.querySelector(`#liveSteps [data-step="${id}"]`);
}

function markStep(id, status) {
  const el = stepElement(id);
  if (el) el.dataset.state = status;
}

export function resetLivePipeline(analyzed = false) {
  measured = null;
  focus = null;
  focusLabel = '';
  activeStep = analyzed ? 'analyze' : null;
  const list = $('liveSteps');
  if (list) {
    list.innerHTML = PIPELINE_STEPS.map((step) => `<li class="live-step" data-step="${step.id}" data-state="pending">
      <span class="live-mark" aria-hidden="true"></span>
      <span class="live-name">${step.label}</span>
      <span class="live-detail"></span>
    </li>`).join('');
  }
  if (analyzed) {
    markStep('analyze', 'done');
    const el = stepElement('analyze');
    const detail = el?.querySelector('.live-detail');
    if (detail) detail.textContent = 'Espectro medido';
  }
  const panel = $('processing');
  if (panel) panel.dataset.live = 'on';
  if (!raf) raf = requestAnimationFrame(draw);
}

export function stopLivePipeline() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

export function setLiveSpectrum(bands, targetBands) {
  measured = bands ?? null;
  if (targetBands) target = targetBands;
  if (!raf) raf = requestAnimationFrame(draw);
}

export function updateLivePipeline(event) {
  if (!event) return;
  if (event.data?.bands) {
    measured = event.data.bands;
  }
  if (event.step && event.step !== activeStep) {
    if (activeStep) markStep(activeStep, 'done');
    activeStep = event.step;
    markStep(activeStep, 'active');
  }
  if (event.step) {
    const el = stepElement(event.step);
    if (el) {
      const detail = el.querySelector('.live-detail');
      if (detail && event.detail) detail.textContent = event.detail;
    }
    if (event.phase === 'done') markStep(event.step, 'done');
  }
  if (event.focus !== undefined) {
    focus = event.focus;
    focusLabel = event.step ? focusText(event.step, event.detail) : '';
  }
  if (!raf) raf = requestAnimationFrame(draw);
}

function focusText(step, detail) {
  if (step === 'eq' && detail) return detail;
  if (step === 'kick') return 'kick · sub';
  if (step === 'mono') return 'graves';
  return '';
}

export function liveScopeFrequencyAt(clientX) {
  const canvas = $('liveScope');
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const pad = { left: 34, right: 10 };
  const plotW = rect.width - pad.left - pad.right;
  return freqOf(clientX - rect.left, pad.left, plotW);
}
