import * as dsp from '../dsp.js';
import { state } from './state.js';

export const $ = (id) => document.getElementById(id);
export const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
export const clamp = dsp.clamp;
export const round1 = (v) => Math.round(v * 10) / 10;

export const presetName = (id = state.preset) => dsp.PRESETS[id]?.name ?? '—';

export const fmtNum = (v, digits = 1) => {
  if (v === Infinity) return '∞';
  if (v === -Infinity) return '-∞';
  if (!Number.isFinite(v)) return '—';
  return v.toFixed(digits);
};
export const fmtSigned = (v, digits = 1) => {
  if (!Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
};
export const fmtTime = (s) => {
  const t = Math.max(0, Number.isFinite(s) ? s : 0);
  const m = Math.floor(t / 60);
  const rest = (t - m * 60).toFixed(1).padStart(4, '0').replace('.', ',');
  return `${m}:${rest}`;
};
export const fmtHz = (v) => {
  if (v >= 1000) {
    const k = v / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(2).replace(/0$/, '')}k`;
  }
  return `${v}`;
};
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

export function baseName(name) {
  const cleaned = String(name || 'master')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\.[^.]+$/, '')
    .replace(/[^\w.-]+/g, '_')
    .slice(0, 80);
  return cleaned || 'master';
}
