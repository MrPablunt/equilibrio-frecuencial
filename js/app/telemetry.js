import { buildZip } from '../zip.js';
import { APP_VERSION } from './state.js';
import { $ } from './format.js';
import { downloadBlob } from './files.js';
import { setNotice } from './ui.js';

const CONSENT_KEY = 'tbt.usage.consent.v1';
const LOG_KEY = 'tbt.usage.log.v1';
const VISITOR_KEY = 'tbt.visitor.v1';
// La cache de membresia vive en catalog.js: se repite la clave, no se importa el modulo,
// para no atar los dos en el bundle de un solo archivo.
const MEMBER_KEY = 'tbt.network.membership.v1';
const MAX_LOG = 400;
const MAX_QUEUE = 100;
const BATCH_LIMIT = 20;
const FLUSH_DELAY = 12000;

const CSV_COLUMNS = [
  'event', 'created_at', 'app_version', 'preset', 'source', 'tracks', 'batch',
  'export_kind', 'error_kind', 'browser', 'os', 'lang',
  'lufs_in', 'lufs_out', 'tp_out', 'lra_out', 'max_gr_db', 'kick_duck_db',
  'glue_gr_db', 'adapted', 'deviation_before', 'deviation_after', 'duration_ms',
];

let pending = [];
let flushTimer = null;

function store() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readJson(key, fallback) {
  const target = store();
  if (!target) return fallback;
  try {
    const raw = target.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  const target = store();
  if (!target) return;
  try {
    target.setItem(key, JSON.stringify(value));
  } catch {
    /* modo privado o cuota llena: la bitacora se queda en memoria */
  }
}

function collectorEndpoint() {
  const url = typeof window !== 'undefined' ? window.TBT_USAGE_ENDPOINT : null;
  if (typeof url !== 'string' || !url) return null;
  const host = window.location?.hostname ?? '';
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') return null;
  return url;
}

export function visitorId() {
  let id = readJson(VISITOR_KEY, null);
  if (typeof id !== 'string' || !id) {
    id = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `v${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    writeJson(VISITOR_KEY, id);
  }
  return id;
}

export function consentGranted() {
  return readJson(CONSENT_KEY, false) === true;
}

function setConsent(granted) {
  writeJson(CONSENT_KEY, granted === true);
  if (granted) track('consent_granted');
  renderStatus();
}

function detectBrowser() {
  const ua = navigator.userAgent || '';
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\//.test(ua)) return 'Opera';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'otro';
}

function detectOs() {
  const ua = navigator.userAgent || '';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'otro';
}

function buildRecord(kind, fields = {}) {
  return {
    event: kind,
    app_version: APP_VERSION,
    preset: fields.preset ?? null,
    source: fields.source ?? null,
    tracks: Number.isInteger(fields.tracks) ? fields.tracks : null,
    batch: typeof fields.batch === 'boolean' ? fields.batch : null,
    export_kind: fields.export_kind ?? null,
    error_kind: fields.error_kind ?? null,
    browser: detectBrowser(),
    os: detectOs(),
    lang: (navigator.language || '').slice(0, 16),
    created_at: new Date().toISOString(),
    data: fields.data ?? {},
  };
}

export function localLog() {
  const log = readJson(LOG_KEY, []);
  return Array.isArray(log) ? log : [];
}

function appendLocal(record) {
  const log = localLog();
  log.push(record);
  writeJson(LOG_KEY, log.slice(-MAX_LOG));
}

export function track(kind, fields = {}) {
  try {
    const record = buildRecord(kind, fields);
    appendLocal(record);
    if (!consentGranted()) return;
    pending.push(record);
    if (pending.length >= BATCH_LIMIT) flush();
    else scheduleFlush();
  } catch {
    /* la telemetría nunca debe romper la app */
  }
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flush();
  }, FLUSH_DELAY);
}

async function flush() {
  const url = collectorEndpoint();
  if (!url || !pending.length || !consentGranted()) return;
  const batch = pending.splice(0, BATCH_LIMIT);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visitor_id: visitorId(), events: batch }),
      keepalive: true,
    });
    if (!response.ok) pending = batch.concat(pending).slice(-MAX_QUEUE);
  } catch {
    pending = batch.concat(pending).slice(-MAX_QUEUE);
  }
}

function flushWithBeacon() {
  const url = collectorEndpoint();
  if (!url || !pending.length || !consentGranted()) return;
  const body = JSON.stringify({ visitor_id: visitorId(), events: pending.splice(0, MAX_QUEUE) });
  try {
    navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }));
  } catch {
    /* sin beacon: los eventos quedan en la cola local */
  }
}

function csvValue(value) {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(rows) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const row of rows) {
    const data = row.data ?? {};
    const flat = { ...row, ...data };
    lines.push(CSV_COLUMNS.map((column) => csvValue(flat[column])).join(','));
  }
  return lines.join('\n');
}

export function exportMyData() {
  const log = localLog();
  const payload = {
    app: 'TBT Mastering Bot',
    version: APP_VERSION,
    generatedAt: new Date().toISOString(),
    visitor_id: visitorId(),
    shared: consentGranted(),
    events: log,
  };
  const files = [
    { name: 'mis-datos-de-uso.json', data: new TextEncoder().encode(JSON.stringify(payload, null, 2)) },
    { name: 'mis-datos-de-uso.csv', data: new TextEncoder().encode(toCsv(log)) },
  ];
  const filename = downloadBlob(buildZip(files), 'mis-datos-de-uso.zip');
  setNotice(`Descargado ${filename} (${log.length} eventos locales).`);
}

export async function deleteMyData() {
  const url = collectorEndpoint();
  const previous = visitorId();
  writeJson(LOG_KEY, []);
  pending = [];
  if (url) {
    try {
      await fetch(`${url}/delete`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ visitor_id: previous }),
      });
    } catch {
      /* la copia local ya se borro; el envio se limpia en el servidor */
    }
  }
  writeJson(VISITOR_KEY, null);
  writeJson(CONSENT_KEY, false);
  writeJson(MEMBER_KEY, null);
  renderStatus();
  setNotice('Se borraron tus datos locales y los enviados al sitio.');
}

function renderStatus() {
  const status = $('usageStatus');
  const toggle = $('usageToggle');
  const lead = $('usageLead');
  const endpoint = collectorEndpoint();
  const shared = consentGranted();
  if (status) {
    status.textContent = !endpoint
      ? 'Registro local en este equipo. Esta copia no envía nada a internet.'
      : shared
        ? 'Compartiendo estadísticas anónimas con el sitio para mejorar la app.'
        : 'Registro local en este equipo. No se envía nada al sitio.';
  }
  if (toggle) {
    toggle.hidden = !endpoint;
    toggle.textContent = shared ? 'Dejar de compartir' : 'Compartir datos de uso';
    toggle.setAttribute('aria-pressed', shared ? 'true' : 'false');
  }
  if (lead) {
    const base = 'Guarda en este equipo una bitácora de uso: preset, LUFS medidos, exportaciones y errores. Nunca el audio, ni los nombres de archivo, ni datos personales.';
    lead.textContent = !endpoint
      ? `${base} Nada sale de tu navegador.`
      : shared
        ? `${base} Ahora se envían al sitio para ayudar a mejorarla.`
        : `${base} No se envía nada al sitio hasta que lo compartas.`;
  }
}

export function initTelemetry() {
  renderStatus();
  const toggle = $('usageToggle');
  if (toggle) toggle.addEventListener('click', () => setConsent(!consentGranted()));
  const exportBtn = $('usageExport');
  if (exportBtn) exportBtn.addEventListener('click', exportMyData);
  const deleteBtn = $('usageDelete');
  if (deleteBtn) deleteBtn.addEventListener('click', deleteMyData);
  window.addEventListener('pagehide', flushWithBeacon);
  window.addEventListener('error', () => track('error', { error_kind: 'runtime' }));
  track('app_open');
  scheduleFlush();
}
