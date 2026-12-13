import { state } from './state.js';
import { $, fmtHz } from './format.js';
import { chartColors } from './theme.js';

export function drawSpectrum() {
  const canvas = $('spectrum');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 20) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = rect.width;
  const H = rect.height;
  g.clearRect(0, 0, W, H);

  const pad = { left: 42, right: 12, top: 12, bottom: 22 };
  const devH = 54;
  const plot = {
    x: pad.left,
    y: pad.top,
    w: W - pad.left - pad.right,
    h: H - pad.top - pad.bottom - devH - 36,
  };

  const curves = [];
  const ink = chartColors();
  if (state.track) curves.push({ name: 'Pista', color: ink.track, dash: [], bands: state.track.analysis.bands });
  if (state.targetBands) curves.push({ name: 'Objetivo', color: ink.target, dash: [6, 4], bands: state.targetBands });
  if (state.processed) curves.push({ name: 'Master', color: ink.master, dash: [], bands: state.processed.analysis.bands });

  g.font = '10px "IBM Plex Mono", monospace';
  if (!curves.length) return;

  const values = curves.flatMap((c) => c.bands.map((b) => b.db)).filter((v) => Number.isFinite(v) && v > -60);
  if (!values.length) return;
  let min = Math.min(...values) - 3;
  let max = Math.max(...values) + 3;
  if (max - min < 10) {
    const mid = (max + min) / 2;
    min = mid - 5;
    max = mid + 5;
  }

  const x = (f) => plot.x + (Math.log10(f / 20) / Math.log10(1000)) * plot.w;
  const y = (db) => plot.y + ((max - db) / (max - min)) * plot.h;

  const freqTicks = [20, 63, 250, 1000, 4000, 20000];
  g.strokeStyle = ink.grid;
  g.lineWidth = 1;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  for (const f of freqTicks) {
    const px = x(f);
    g.beginPath();
    g.moveTo(px, plot.y);
    g.lineTo(px, plot.y + plot.h);
    g.stroke();
    g.fillStyle = ink.axis;
    g.fillText(fmtHz(f), px, plot.y + plot.h + 6);
  }
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  const step = 10;
  const start = Math.ceil(min / step) * step;
  for (let db = start; db <= max; db += step) {
    const py = y(db);
    g.strokeStyle = ink.grid;
    g.beginPath();
    g.moveTo(plot.x, py);
    g.lineTo(plot.x + plot.w, py);
    g.stroke();
    g.fillStyle = ink.axis;
    g.fillText(`${db > 0 ? '+' : ''}${db}`, plot.x - 7, py);
  }

  g.save();
  g.beginPath();
  g.rect(plot.x, plot.y, plot.w, plot.h);
  g.clip();
  for (const curve of curves) {
    g.beginPath();
    g.strokeStyle = curve.color;
    g.lineWidth = curve.name === 'Master' ? 2.2 : 1.6;
    g.setLineDash(curve.dash);
    curve.bands.forEach((band, i) => {
      const px = x(band.center);
      const py = y(Math.max(min - 10, Math.min(max + 10, band.db)));
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    g.stroke();
    g.setLineDash([]);
  }
  g.restore();

  const devTop = plot.y + plot.h + 34;
  const devMid = devTop + devH / 2;
  g.strokeStyle = ink.grid;
  g.beginPath();
  g.moveTo(plot.x, devMid);
  g.lineTo(plot.x + plot.w, devMid);
  g.stroke();
  g.fillStyle = ink.axis;
  g.textAlign = 'left';
  g.textBaseline = 'bottom';
  g.fillText('Desviación frente al objetivo (dB)', plot.x, devTop - 4);
  const source = state.processed ?? state.track;
  if (state.targetBands && source) {
    const label = state.processed ? 'master' : 'pista';
    g.textAlign = 'right';
    g.fillText(label, plot.x + plot.w, devTop - 4);
    const barW = Math.max(3, plot.w / 46);
    source.analysis.bands.forEach((band, i) => {
      const t = state.targetBands[i]?.db;
      if (!Number.isFinite(t)) return;
      const value = band.db - t;
      if (Math.abs(value) < 0.05) return;
      const px = x(band.center);
      const h = Math.max(1, (Math.min(12, Math.abs(value)) / 12) * (devH / 2 - 4));
      g.fillStyle = value > 0 ? ink.devPos : ink.devNeg;
      g.fillRect(px - barW / 2, value > 0 ? devMid - h : devMid, barW, h);
    });
  }
}
