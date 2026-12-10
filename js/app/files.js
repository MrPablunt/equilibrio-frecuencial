import * as dsp from '../dsp.js';
import { state } from './state.js';
import { baseName } from './format.js';
import { setNotice } from './ui.js';
import { track } from './telemetry.js';

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return filename;
}

export function exportWav(bitDepth) {
  const p = state.processed;
  if (!p) return;
  const buffer = dsp.encodeWav(p.channels, p.sampleRate, { bitDepth, dither: bitDepth === 16 });
  const filename = downloadBlob(
    new Blob([buffer], { type: 'audio/wav' }),
    `${baseName(state.track.name)}-master-${bitDepth}bit.wav`,
  );
  setNotice(`Descargado ${filename} (${(buffer.byteLength / 1048576).toFixed(1)} MB).`);
  track('export', { export_kind: `wav${bitDepth}` });
}
