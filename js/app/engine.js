import { analyzeTrack, runMasterPipeline } from '../dsp/pipeline.js';
import { generateRapDemo } from '../dsp/demo.js';

// Cliente del motor en worker. La pagina principal solo recibe mensajes:
// el audio se procesa en segundo plano y la interfaz nunca se congela.
const jobs = new Map();
let worker = null;
let workerDown = false;
let readyPromise = null;
let resolveReady = null;
let rejectReady = null;
let nextId = 1;

function inlineWorkerSource() {
  const el = document.getElementById('tbt-worker-src');
  return el && el.textContent.trim() ? el.textContent : null;
}

function spawnWorker() {
  const source = inlineWorkerSource();
  if (source) {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const created = new Worker(url);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return created;
  }
  return new Worker(new URL('js/dsp/worker.js', document.baseURI), { type: 'module' });
}

function ensureWorker() {
  if (workerDown) return null;
  if (worker) return worker;
  readyPromise = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const created = spawnWorker();
  created.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type === 'ready') {
      resolveReady?.();
      return;
    }
    const { id, type, payload } = data;
    const job = jobs.get(id);
    if (!job) return;
    if (type === 'progress') {
      job.onProgress?.(payload);
      return;
    }
    jobs.delete(id);
    if (type === 'error') job.reject(new Error(payload?.message || 'Error del motor de audio'));
    else job.resolve(payload);
  });
  created.addEventListener('error', (event) => {
    event.preventDefault?.();
    workerDown = true;
    worker = null;
    const error = new Error(event.message || 'No se pudo iniciar el motor de audio');
    error.workerDown = true;
    rejectReady?.(error);
    for (const [id, job] of [...jobs.entries()]) {
      jobs.delete(id);
      job.reject(error);
    }
  });
  worker = created;
  return created;
}

async function postJob(type, payload, transfer, onProgress) {
  const active = ensureWorker();
  if (!active) {
    const error = new Error('Motor de audio no disponible');
    error.workerDown = true;
    throw error;
  }
  // Se espera a que el worker cargue antes de transferir el audio: si nunca
  // arranca, los buffers siguen intactos y el proceso puede seguir en la pagina.
  await readyPromise;
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const job = { id, resolve, reject, onProgress, started: false };
    jobs.set(id, job);
    try {
      active.postMessage({ id, type, payload }, transfer);
      job.started = true;
    } catch (error) {
      jobs.delete(id);
      reject(error);
    }
  });
}

// Si el navegador no puede crear el worker, el proceso corre en la pagina:
// mas lento, pero la app sigue funcionando.
function runLocal(type, payload, onProgress) {
  if (type === 'analyze') {
    const analysis = analyzeTrack(payload.channels, payload.sampleRate, onProgress);
    return { channels: payload.channels, analysis };
  }
  if (type === 'demo') {
    const demo = generateRapDemo(payload.options);
    const analysis = analyzeTrack(demo.channels, demo.sampleRate, onProgress);
    return { channels: demo.channels, analysis, sampleRate: demo.sampleRate };
  }
  return runMasterPipeline(payload, onProgress);
}

async function runJob(type, payload, transfer, onProgress) {
  if (workerDown) return runLocal(type, payload, onProgress);
  try {
    return await postJob(type, payload, transfer, onProgress);
  } catch (error) {
    if (error?.workerDown) return runLocal(type, payload, onProgress);
    throw error;
  }
}

export async function analyzeAudio(channels, sampleRate, onProgress) {
  const transfer = channels.map((ch) => ch.buffer);
  const result = await runJob('analyze', { channels, sampleRate }, transfer, onProgress);
  return { channels: result.channels, analysis: result.analysis };
}

export async function masterTracks(job, onProgress) {
  const transfer = [];
  for (const track of job.tracks) {
    for (const ch of track.channels) transfer.push(ch.buffer);
  }
  return runJob('master', job, transfer, onProgress);
}

// La demo se sintetiza en el worker: son miles de muestras por nota y en el
// hilo principal congelaba la pagina varios segundos.
export async function generateDemoAudio(options, onProgress) {
  const result = await runJob('demo', { options }, [], onProgress);
  return { channels: result.channels, analysis: result.analysis, sampleRate: result.sampleRate };
}
