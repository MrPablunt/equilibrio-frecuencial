// Fragmento A/B del catalogo: diez segundos del original y del master, capturados en
// silencio con el codificador del navegador. Solo se sube si la persona acepto aparecer.
// Sin dependencias: playback.js y ui.js se referencian entre si y un ciclo romperia el bundle.

export const AB_SECONDS = 10;
const LEAD_IN = 1.5;
const BITRATE = 96000;
const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];

export function abMime() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const mime of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      /* sin codificador: el catalogo se queda con los datos, sin audio */
    }
  }
  return '';
}

function toBase64(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

// La ventana mas llena de energia: ahi es donde se oye el plano sonoro.
export function loudestWindow(channels, sampleRate, seconds = AB_SECONDS, lead = LEAD_IN) {
  const left = channels?.[0];
  if (!left || !sampleRate) return 0;
  const total = left.length / sampleRate;
  if (total <= seconds + 0.2) return 0;
  const windowSize = Math.floor(seconds * sampleRate);
  const hop = Math.max(1, Math.floor(sampleRate));
  const from = Math.min(Math.floor(lead * sampleRate), Math.max(0, left.length - windowSize));
  const until = left.length - windowSize;
  let bestStart = from;
  let best = -1;
  for (let start = from; start <= until; start += hop) {
    let sum = 0;
    for (let i = 0; i < windowSize; i += 16) sum += left[i + start] * left[i + start];
    const rms = sum / (windowSize / 16);
    if (rms > best) {
      best = rms;
      bestStart = start;
    }
  }
  return Math.round((bestStart / sampleRate) * 10) / 10;
}

function recordSide(ctx, channels, sampleRate, mime, start, seconds) {
  return new Promise((resolve, reject) => {
    const buffer = ctx.createBuffer(channels.length, Math.floor(seconds * sampleRate), sampleRate);
    const frames = buffer.length;
    for (let c = 0; c < channels.length; c++) {
      const target = buffer.getChannelData(c);
      const source = channels[c];
      for (let i = 0; i < frames; i++) target[i] = source[start * sampleRate + i] ?? 0;
    }
    const input = ctx.createBufferSource();
    input.buffer = buffer;
    const out = ctx.createMediaStreamDestination();
    input.connect(out);
    let recorder;
    try {
      recorder = new MediaRecorder(out.stream, { mimeType: mime, audioBitsPerSecond: BITRATE });
    } catch (error) {
      reject(error);
      return;
    }
    const parts = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      try {
        input.disconnect();
      } catch {
        /* ya desconectado */
      }
      resolve(new Blob(parts, { type: mime.split(';')[0] }));
    };
    const guard = setTimeout(() => {
      try {
        recorder.stop();
      } catch {
        settled = true;
        reject(new Error('capture_timeout'));
      }
    }, (seconds * 1000) + 4000);
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) parts.push(event.data);
    };
    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      reject(new Error('capture_failed'));
    };
    recorder.onstop = finish;
    input.onended = () => {
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        finish();
      }
    };
    recorder.start(200);
    input.start(ctx.currentTime + 0.08, 0, seconds);
  });
}

// Devuelve las dos pistas en base64, o null si este navegador no puede codificar.
export async function captureAb({ original, master, sampleRate, seconds = AB_SECONDS, onTick } = {}) {
  const mime = abMime();
  const Ctx = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
  if (!mime || !Ctx || !original?.length || !master?.length || !sampleRate) return null;
  let ctx = null;
  try {
    ctx = new Ctx({ sampleRate });
  } catch {
    try {
      ctx = new Ctx();
    } catch {
      return null;
    }
  }
  if (!ctx.createMediaStreamDestination) {
    await ctx.close().catch(() => {});
    return null;
  }
  try {
    await ctx.resume();
    const start = loudestWindow(original, sampleRate, seconds);
    const tick = typeof onTick === 'function' ? setInterval(() => onTick(seconds), 1000) : null;
    const [first, second] = await Promise.all([
      recordSide(ctx, original, sampleRate, mime, start, seconds),
      recordSide(ctx, master, sampleRate, mime, start, seconds),
    ]);
    if (tick) clearInterval(tick);
    const a = new Uint8Array(await first.arrayBuffer());
    const b = new Uint8Array(await second.arrayBuffer());
    if (!a.length || !b.length) return null;
    return {
      // El grabador quiere el códec; el servidor y el elemento de audio quieren el contenedor.
      mime: mime.split(';')[0],
      seconds,
      start,
      original: toBase64(a),
      master: toBase64(b),
      bytes: { original: a.length, master: b.length },
    };
  } catch {
    return null;
  } finally {
    await ctx.close().catch(() => {});
  }
}
