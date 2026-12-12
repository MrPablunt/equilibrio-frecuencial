// Lectura y escritura WAV PCM 16/24/32f sin dependencias.

export function encodeWav(channels, sampleRate, { bitDepth = 24, dither = false } = {}) {
  const numChannels = channels.length;
  const frames = Math.min(...channels.map((c) => c.length));
  const isFloat = bitDepth === 32;
  const bytesPerSample = isFloat ? 4 : bitDepth === 16 ? 2 : 3;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = frames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, isFloat ? 3 : 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  const rnd = () => Math.random();
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      let x = channels[c][i];
      if (!Number.isFinite(x)) x = 0;
      if (isFloat) {
        view.setFloat32(offset, x, true);
        offset += 4;
      } else if (bitDepth === 16) {
        let s = x * 32767;
        if (dither) s += rnd() + rnd() - 1;
        s = Math.round(s);
        s = Math.max(-32768, Math.min(32767, s));
        view.setInt16(offset, s, true);
        offset += 2;
      } else {
        let s = x * 8388607;
        if (dither) s += rnd() + rnd() - 1;
        s = Math.round(s);
        s = Math.max(-8388608, Math.min(8388607, s));
        const v = s < 0 ? s + 0x1000000 : s;
        view.setUint8(offset, v & 0xff);
        view.setUint8(offset + 1, (v >> 8) & 0xff);
        view.setUint8(offset + 2, (v >> 16) & 0xff);
        offset += 3;
      }
    }
  }
  return buffer;
}

// Cabecera WAV sin decodificar las muestras: leer el formato de un archivo
// largo no debe costar segundos en el hilo principal.
export function parseWavInfo(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const { fmt, dataSize } = scanWavHeader(view);
  if (!fmt) throw new Error('WAV sin fmt/data');
  const { format, channels: numChannels, sampleRate, bits } = fmt;
  const bytesPerSample = bits / 8;
  const frames = Math.floor(dataSize / (bytesPerSample * numChannels));
  return { sampleRate, channels: numChannels, bitDepth: bits, format, duration: frames / sampleRate };
}

function scanWavHeader(view) {
  const tag = (offset) => String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('No es un WAV RIFF');
  let offset = 12;
  let fmt = null;
  let dataOffset = -1;
  let dataSize = 0;
  while (offset + 8 <= view.byteLength) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === 'fmt ') {
      fmt = {
        format: view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true),
      };
    } else if (id === 'data') {
      dataOffset = body;
      dataSize = Math.min(size, view.byteLength - body);
    }
    offset = body + size + (size & 1);
  }
  if (!fmt || dataOffset < 0) throw new Error('WAV sin fmt/data');
  return { fmt, dataOffset, dataSize };
}

export function parseWav(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const { fmt, dataOffset, dataSize } = scanWavHeader(view);
  const { format, channels: numChannels, sampleRate, bits } = fmt;
  const bytesPerSample = bits / 8;
  const frames = Math.floor(dataSize / (bytesPerSample * numChannels));
  const channels = Array.from({ length: numChannels }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const p = dataOffset + (i * numChannels + c) * bytesPerSample;
      let v;
      if (format === 3) {
        v = bits === 64 ? view.getFloat64(p, true) : view.getFloat32(p, true);
      } else if (bits === 16) {
        v = view.getInt16(p, true) / 32768;
      } else if (bits === 24) {
        let s = view.getUint8(p) | (view.getUint8(p + 1) << 8) | (view.getUint8(p + 2) << 16);
        if (s & 0x800000) s |= 0xff000000;
        v = s / 8388608;
      } else if (bits === 32) {
        v = view.getInt32(p, true) / 2147483648;
      } else {
        throw new Error(`WAV ${bits} bits no soportado`);
      }
      channels[c][i] = v;
    }
  }
  return { sampleRate, channels, bitDepth: bits, format, duration: frames / sampleRate };
}
