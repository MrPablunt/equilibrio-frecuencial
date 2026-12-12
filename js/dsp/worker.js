import { analyzeTrack, runMasterPipeline } from './pipeline.js';

// El motor de audio corre en un worker: la pagina principal nunca se bloquea
// mientras se analiza y se masteriza, y el usuario ve el progreso en vivo.
function post(message, transfer) {
  self.postMessage(message, transfer || []);
}

function report(id, event) {
  post({ id, type: 'progress', payload: event });
}

post({ id: 0, type: 'ready' });

self.addEventListener('message', (event) => {
  const { id, type, payload } = event.data || {};
  try {
    if (type === 'analyze') {
      const analysis = analyzeTrack(payload.channels, payload.sampleRate, (ev) => report(id, ev));
      const channels = payload.channels;
      post({ id, type: 'result', payload: { channels, analysis } }, channels.map((ch) => ch.buffer));
      return;
    }
    if (type === 'master') {
      const result = runMasterPipeline(payload, (ev) => report(id, ev));
      const transfer = [];
      for (const entry of result.entries) {
        for (const ch of entry.processed.channels) transfer.push(ch.buffer);
        for (const ch of entry.originalChannels) transfer.push(ch.buffer);
      }
      post({ id, type: 'result', payload: result }, transfer);
      return;
    }
    post({ id, type: 'error', payload: { message: `Mensaje desconocido: ${type}` } });
  } catch (error) {
    post({ id, type: 'error', payload: { message: error?.message || String(error) } });
  }
});
