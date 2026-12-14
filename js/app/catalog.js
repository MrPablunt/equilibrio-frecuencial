import { $, fmtNum } from './format.js';
import { state } from './state.js';

export const CATALOG_KEY = 'tbt.catalog.v1';
export const TITLE_MAX = 90;
const VISITOR_KEY = 'tbt.visitor.v1';
export const LOCAL_MAX = 60;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const TONE_NAMES = { grave: 'Grave', clara: 'Clara', brillo: 'Brillo' };
const SPAM = /(https?:[/][/]|www[.]|t[.]me[/]|t[.]ly[/]|discord[.](gg|me)[/]|mailto:|@[a-zA-Z0-9_-]+[.][a-zA-Z]{2,})/i;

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
    /* modo privado o cuota llena: el catalogo se queda en memoria */
  }
}

function endpoint() {
  const url = typeof window !== 'undefined' ? window.TBT_CATALOG_ENDPOINT : null;
  if (typeof url !== 'string' || !url) return null;
  const host = window.location?.hostname ?? '';
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') return null;
  return url;
}

// Mismo identificador anonimo que la bitacora de uso: asi «Borrar mis datos» también lo limpia.
function visitorId() {
  let id = readJson(VISITOR_KEY, null);
  if (typeof id !== 'string' || !id) {
    id = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `v${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    writeJson(VISITOR_KEY, id);
  }
  return id;
}

export function cleanTitle(value) {
  if (typeof value !== 'string') return '';
  const flat = value
    .replace(/[\s\u00a0\u2028\u2029]+/g, ' ')
    .trim()
    .slice(0, TITLE_MAX);
  return SPAM.test(flat) ? '' : flat;
}

export function fmtDate(iso, now = Date.now()) {
  const stamp = new Date(iso).getTime();
  if (Number.isNaN(stamp)) return '';
  const mins = Math.floor((now - stamp) / 60000);
  if (mins < 1) return 'ahora';
  if (mins < 60) return `hace ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  const date = new Date(stamp);
  return `${date.getUTCDate()} ${MESES[date.getUTCMonth()]}`;
}

// Sella una pista para saber si ya esta en el catalogo sin depender del id del servidor.
export function trackSignature(entry) {
  const title = cleanTitle(entry?.title).toLowerCase();
  const s = entry?.stats ?? {};
  return [title, fmtNum(s.lufs), fmtNum(s.true_peak), fmtNum(s.lra), s.channels ?? 0].join('|');
}

export function statsFor(track, processed, batch) {
  const raw = processed?.analysis ?? {};
  const stats = {
    lufs: raw.lufs,
    lufs_in: track?.analysis?.lufs,
    true_peak: raw.truePeak,
    lra: raw.lra,
    applied_lufs: processed?.appliedLufs,
    requested_lufs: processed?.requestedLufs,
    max_gr_db: processed?.limiter?.maxGrDb ?? 0,
    kick_duck_db: processed?.kick?.maxDuck ?? 0,
    glue_gr_db: processed?.glue?.maxGr ?? 0,
    sample_rate: track?.sampleRate,
    bit_depth: track?.bitDepth,
    channels: track?.channels?.length,
    duration_s: track?.duration,
    batch_size: batch?.entries?.length ?? 1,
    adapted: processed?.adapted === true,
    reference: !!state.reference,
  };
  const out = {};
  for (const [key, value] of Object.entries(stats)) {
    if (typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = Math.round(value * 100) / 100;
  }
  return out;
}

export function localCatalog() {
  const list = readJson(CATALOG_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function addLocal(entry) {
  const list = localCatalog().filter((row) => row.key !== entry.key);
  const next = [entry, ...list].slice(0, LOCAL_MAX);
  writeJson(CATALOG_KEY, next);
  return next;
}

export function removeLocal(key) {
  const next = localCatalog().filter((row) => row.key !== key);
  writeJson(CATALOG_KEY, next);
  return next;
}

let rows = [];
let busy = false;
let onEvent = () => {};

function isMine(key) {
  return rows.some((row) => row.key === key);
}

function currentEntry() {
  if (!state.track || !state.processed) return null;
  const title = cleanTitle(state.track.name);
  if (!title) return null;
  const stats = statsFor(state.track, state.processed, state.batch);
  return {
    key: trackSignature({ title, stats }),
    title,
    preset: state.preset ?? null,
    tone: state.reference ? 'Referencia' : (TONE_NAMES[state.preset] ?? '—'),
    stats,
  };
}

function message(text) {
  const node = $('catalogHint');
  if (node) node.textContent = text;
}

function rowNode(entry, opts = {}) {
  const card = document.createElement('div');
  card.className = 'catalog-row';
  const name = document.createElement('span');
  name.className = 'catalog-name';
  name.textContent = entry.title;
  const tone = document.createElement('span');
  tone.className = 'catalog-tone';
  tone.textContent = entry.tone || TONE_NAMES[entry.preset] || '';
  card.append(name, tone);
  const stats = document.createElement('span');
  stats.className = 'catalog-nums';
  const s = entry.stats ?? {};
  const cells = [
    [fmtNum(s.lufs), 'LUFS'],
    [fmtNum(s.true_peak), 'dBTP'],
    [fmtNum(s.lra), 'LU'],
    [fmtTimeShort(s.duration_s), 'min'],
  ];
  for (const [value, label] of cells) {
    const cell = document.createElement('b');
    cell.textContent = value;
    const small = document.createElement('small');
    small.textContent = label;
    const box = document.createElement('span');
    box.append(cell, small);
    stats.append(box);
  }
  card.append(stats);
  const when = document.createElement('span');
  when.className = 'catalog-when';
  when.textContent = opts.local ? 'en este equipo' : fmtDate(entry.created_at);
  card.append(when);
  if (opts.removable) {
    const off = document.createElement('button');
    off.type = 'button';
    off.className = 'link-btn catalog-remove';
    off.textContent = 'Quitar';
    off.addEventListener('click', () => takeOut(entry));
    card.append(off);
  }
  return card;
}

function fmtTimeShort(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return '—';
  return (seconds / 60).toFixed(1).replace('.', ',');
}

function paint() {
  const list = $('catalogList');
  const empty = $('catalogEmpty');
  const total = $('catalogCount');
  if (!list) return;
  const local = !endpoint();
  list.replaceChildren(...rows.map((entry) => rowNode(entry, {
    local,
    removable: local || entry.mine,
  })));
  if (empty) empty.hidden = rows.length > 0;
  if (total) total.textContent = rows.length ? `${rows.length}` : '';
}

async function load() {
  const url = endpoint();
  if (!url) {
    rows = localCatalog().map((entry) => ({ ...entry, mine: true }));
    paint();
    return;
  }
  try {
    const response = await fetch(`${url}?visitor_id=${encodeURIComponent(visitorId())}`);
    const data = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(data?.tracks)) throw new Error();
    rows = data.tracks.map((row) => ({
      key: trackSignature(row),
      id: row.id,
      title: row.title,
      preset: row.preset,
      tone: row.tone,
      stats: row.stats ?? {},
      created_at: row.created_at,
      mine: row.mine === true,
    }));
  } catch {
    rows = [];
    message('No se pudo cargar el catálogo.');
  }
  paint();
}

function mineRow(key) {
  return rows.find((row) => row.key === key);
}

async function put(entry) {
  const url = endpoint();
  if (!url) {
    addLocal({ ...entry, created_at: new Date().toISOString() });
    rows = localCatalog().map((row) => ({ ...row, mine: true }));
    paint();
    onEvent('catalog_add', { data: { local: 1 } });
    return true;
  }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        visitor_id: visitorId(),
        title: entry.title,
        preset: entry.preset,
        tone: entry.tone,
        stats: entry.stats,
      }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.track) {
      message(data?.error === 'too_fast' || data?.error === 'daily_limit'
        ? 'Ya añadiste pistas hace poco, espera un momento.'
        : 'No se pudo añadir al catálogo.');
      return false;
    }
    rows = [
      {
        key: trackSignature(data.track),
        id: data.track.id,
        title: data.track.title,
        preset: data.track.preset,
        tone: data.track.tone,
        stats: data.track.stats ?? {},
        created_at: data.track.created_at,
        mine: true,
      },
      ...rows.filter((row) => row.key !== trackSignature(data.track)),
    ];
    paint();
    onEvent('catalog_add', { data: { tracks: entry.stats.batch_size ?? 1 } });
    return true;
  } catch {
    message('No se pudo añadir: revisa tu conexión.');
    return false;
  }
}

async function takeOut(entry) {
  const url = endpoint();
  busy = true;
  try {
    if (!url) {
      removeLocal(entry.key);
      rows = localCatalog().map((row) => ({ ...row, mine: true }));
    } else {
      const row = mineRow(entry.key);
      if (row?.id) {
        await fetch(`${url}/delete`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ visitor_id: visitorId(), id: row.id }),
        }).catch(() => null);
      }
      rows = rows.filter((row) => row.key !== entry.key);
    }
    onEvent('catalog_remove', {});
    paint();
    syncToggle();
    message('Fuera del catálogo.');
  } finally {
    busy = false;
  }
}

function syncToggle() {
  const button = $('catalogToggle');
  if (!button) return;
  const entry = currentEntry();
  const enabled = !!entry && !state.busy && !busy;
  button.disabled = !enabled;
  const inside = !!entry && isMine(entry.key);
  button.setAttribute('aria-pressed', inside ? 'true' : 'false');
  button.classList.toggle('active', inside);
  button.textContent = inside ? 'En el catálogo · quitar' : 'Añadir al catálogo';
  const note = $('catalogNote');
  if (note) {
    note.textContent = entry && !inside
      ? 'Al entregar el master puedes dejar esta canción en el catálogo: solo el título y las medidas, nunca el audio.'
      : '';
  }
}

export function syncCatalogUi() {
  syncToggle();
}

async function toggle() {
  const entry = currentEntry();
  if (!entry || busy) return;
  busy = true;
  syncToggle();
  try {
    if (isMine(entry.key)) {
      await takeOut(entry);
      message('Quité esta canción del catálogo.');
    } else {
      const ok = await put(entry);
      if (ok) message('La canción ya está en el catálogo.');
    }
  } finally {
    busy = false;
    syncToggle();
  }
}

function labelSections() {
  const title = $('catalogTitle');
  const lead = $('catalogLead');
  const shared = !!endpoint();
  if (title) title.textContent = shared ? 'Canciones masterizadas aquí' : 'Catálogo de este equipo';
  if (lead) {
    lead.textContent = shared
      ? 'Lo que la gente deja en el catálogo al entregar su master: título y medidas reales.'
      : 'Las canciones que masterizaste en este equipo. Se guardan solo en tu navegador.';
  }
}

export function initCatalog(options = {}) {
  if (typeof options.track === 'function') onEvent = options.track;
  labelSections();
  $('catalogToggle')?.addEventListener('click', toggle);
  load();
  syncToggle();
}
