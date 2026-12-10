import { state } from './state.js';
import { $, fmtHz } from './format.js';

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
    h: H - pad.top - pad.bottom - devH - 24,
  };

  const curves = [];
  if (state.track) curves.push({ name: 'Pista', color: '#5ad1e6', dash: [], bands: state.track.analysis.bands });
  if (state.targetBands) curves.push({ name: 'Objetivo', color: '#f0b35a', dash: [6, 4], bands: state.targetBands });
  if (state.processed) curves.push({ name: 'Master', color: '#7ee08a', dash: [], bands: state.processed.analysis.bands });

  g.font = '10px "Cascadia Mono", Consolas, monospace';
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

  const freqTicks = [20, 31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000, 20000];
  g.strokeStyle = '#1c2530';
  g.lineWidth = 1;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  for (const f of freqTicks) {
    const px = x(f);
    g.beginPath();
    g.moveTo(px, plot.y);
    g.lineTo(px, plot.y + plot.h);
    g.stroke();
    g.fillStyle = '#5d6b7c';
    g.fillText(fmtHz(f), px, plot.y + plot.h + 6);
  }
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  const step = 10;
  const start = Math.ceil(min / step) * step;
  for (let db = start; db <= max; db += step) {
    const py = y(db);
    g.strokeStyle = '#1c2530';
    g.beginPath();
    g.moveTo(plot.x, py);
    g.lineTo(plot.x + plot.w, py);
    g.stroke();
    g.fillStyle = '#5d6b7c';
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

  const devTop = plot.y + plot.h + 22;
  const devMid = devTop + devH / 2;
  g.strokeStyle = '#26313d';
  g.beginPath();
  g.moveTo(plot.x, devMid);
  g.lineTo(plot.x + plot.w, devMid);
  g.stroke();
  g.fillStyle = '#64748b';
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
      g.fillStyle = value > 0 ? 'rgba(255, 123, 114, 0.85)' : 'rgba(111, 182, 255, 0.85)';
      g.fillRect(px - barW / 2, value > 0 ? devMid - h : devMid, barW, h);
    });
  }
}
