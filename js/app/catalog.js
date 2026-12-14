import { $, fmtNum } from './format.js';
import { state } from './state.js';

export const CATALOG_KEY = 'tbt.catalog.v1';
const PROFILE_KEY = 'tbt.artist.profile.v1';
export const TITLE_MAX = 90;
export const ARTIST_MAX = 60;
export const LINK_MAX = 200;
export const LINK_KEYS = ['spotify', 'youtube'];
const VISITOR_KEY = 'tbt.visitor.v1';
export const LOCAL_MAX = 60;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const TONE_NAMES = { grave: 'Grave', clara: 'Clara', brillo: 'Brillo' };
const LINK_NAMES = { spotify: 'Spotify', youtube: 'YouTube' };
export const LINK_HOSTS = {
  spotify: ['open.spotify.com', 'music.spotify.com'],
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'],
};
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

export function cleanArtist(value) {
  if (typeof value !== 'string') return '';
  const flat = value
    .replace(/[\s\u00a0\u2028\u2029]+/g, ' ')
    .trim()
    .slice(0, ARTIST_MAX);
  return SPAM.test(flat) ? '' : flat;
}

// Un enlace de artista solo sirve si es https y apunta a Spotify o a YouTube.
export function cleanLink(kind, value) {
  if (typeof value !== 'string') return '';
  const raw = value.trim().slice(0, LINK_MAX);
  if (!raw || /\s/.test(raw)) return '';
  let url = null;
  try {
    url = new URL(raw);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:') return '';
  if (!(LINK_HOSTS[kind] ?? []).includes(url.hostname)) return '';
  if (url.username || url.password || url.port) return '';
  const clean = `https://${url.hostname}${url.pathname}${url.search}`;
  return clean.length <= LINK_MAX ? clean : '';
}

export function linkKind(value) {
  for (const kind of LINK_KEYS) {
    if (cleanLink(kind, value)) return kind;
  }
  return null;
}

// El enlace se guarda segun su dominio, no segun el cuadro donde lo pegaron.
export function cleanLinks(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  for (const key of LINK_KEYS) {
    const value = raw[key];
    if (value == null || value === '') continue;
    const kind = linkKind(value);
    if (!kind || out[kind]) continue;
    out[kind] = cleanLink(kind, value);
  }
  return Object.keys(out).length ? out : null;
}

// Enlace escrito a medias: hay texto pero ningun dominio de la lista blanca lo reconoce.
export function brokenLink(value) {
  if (value == null || value === '') return false;
  return !linkKind(value);
}

function fieldValue(id) {
  const node = $(id);
  return node && typeof node.value === 'string' ? node.value : '';
}

export function formProfile() {
  const links = {};
  for (const key of LINK_KEYS) {
    const raw = fieldValue(key === 'spotify' ? 'catalogSpotify' : 'catalogYoutube');
    const kind = linkKind(raw);
    if (kind && !links[kind]) links[kind] = cleanLink(kind, raw);
  }
  return {
    artist: cleanArtist(fieldValue('catalogArtist')),
    links: Object.keys(links).length ? links : null,
  };
}

export function savedProfile() {
  const raw = readJson(PROFILE_KEY, null);
  if (!raw || typeof raw !== 'object') return { artist: '', links: null };
  return { artist: cleanArtist(raw.artist), links: cleanLinks(raw.links) };
}

function rememberProfile(profile) {
  writeJson(PROFILE_KEY, { artist: profile.artist, links: profile.links });
}

function prefillProfile() {
  const saved = savedProfile();
  const artist = $('catalogArtist');
  if (artist && !fieldValue('catalogArtist')) artist.value = saved.artist;
  for (const kind of LINK_KEYS) {
    const id = kind === 'spotify' ? 'catalogSpotify' : 'catalogYoutube';
    const node = $(id);
    if (node && !fieldValue(id) && saved.links?.[kind]) node.value = saved.links[kind];
  }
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
let query = '';
let onEvent = () => {};

function isMine(key) {
  return rows.some((row) => row.key === key);
}

function currentEntry() {
  if (!state.track || !state.processed) return null;
  const title = cleanTitle(state.track.name);
  if (!title) return null;
  const stats = statsFor(state.track, state.processed, state.batch);
  const profile = formProfile();
  return {
    key: trackSignature({ title, stats }),
    title,
    artist: profile.artist || null,
    preset: state.preset ?? null,
    tone: state.reference ? 'Referencia' : (TONE_NAMES[state.preset] ?? '—'),
    links: profile.links,
    stats,
  };
}

function message(text) {
  const node = $('catalogHint');
  if (node) node.textContent = text;
}

function fmtTimeShort(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return '—';
  return (seconds / 60).toFixed(1).replace('.', ',');
}

function linkNode(kind, href) {
  const anchor = document.createElement('a');
  anchor.className = `catalog-link catalog-link-${kind}`;
  anchor.href = href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer nofollow';
  anchor.textContent = LINK_NAMES[kind];
  return anchor;
}

function rowNode(entry, opts = {}) {
  const card = document.createElement('div');
  card.className = 'catalog-row';
  const name = document.createElement('span');
  name.className = 'catalog-name';
  name.textContent = entry.title;
  card.append(name);
  if (entry.artist) {
    const artist = document.createElement('span');
    artist.className = 'catalog-artist';
    artist.textContent = entry.artist;
    card.append(artist);
  }
  const tone = document.createElement('span');
  tone.className = 'catalog-tone';
  tone.textContent = entry.tone || TONE_NAMES[entry.preset] || '';
  card.append(tone);
  const links = document.createElement('span');
  links.className = 'catalog-links';
  for (const kind of LINK_KEYS) {
    const href = cleanLink(kind, entry.links?.[kind]);
    if (href) links.append(linkNode(kind, href));
  }
  if (links.children && links.children.length) card.append(links);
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

function visibleRows() {
  if (!query) return rows;
  return rows.filter((entry) => `${entry.artist ?? ''} ${entry.title}`.toLowerCase().includes(query));
}

function paint() {
  const list = $('catalogList');
  const empty = $('catalogEmpty');
  const total = $('catalogCount');
  if (!list) return;
  const local = !endpoint();
  const shown = visibleRows();
  list.replaceChildren(...shown.map((entry) => rowNode(entry, {
    local,
    removable: local || entry.mine,
  })));
  if (empty) {
    empty.hidden = shown.length > 0;
    if (query && rows.length && !shown.length) {
      empty.textContent = `Ninguna canción coincide con «${query}».`;
    } else if (query) {
      empty.textContent = 'Escribe un artista o una canción para filtrar la red.';
    } else if (local) {
      empty.textContent = 'Aún no hay canciones en este equipo: la tuya puede abrir la lista.';
    } else {
      empty.textContent = 'Aún no hay canciones: la tuya puede abrir el catálogo.';
    }
  }
  if (total) total.textContent = shown.length ? `${shown.length}` : '';
}

function rowFromServer(row) {
  return {
    key: trackSignature(row),
    id: row.id,
    title: row.title,
    artist: cleanArtist(row.artist) || null,
    preset: row.preset,
    tone: row.tone,
    links: cleanLinks(row.links),
    stats: row.stats ?? {},
    created_at: row.created_at,
    mine: row.mine === true,
  };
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
    rows = data.tracks.map(rowFromServer);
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
    onEvent('catalog_add', { data: { local: 1, linked: entry.links ? LINK_KEYS.filter((k) => entry.links[k]).length : 0 } });
    return true;
  }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        visitor_id: visitorId(),
        title: entry.title,
        artist: entry.artist,
        preset: entry.preset,
        tone: entry.tone,
        links: entry.links,
        stats: entry.stats,
      }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.track) {
      const code = data?.error;
      message(code === 'invalid_link'
        ? 'Ese enlace no vale: solo Spotify (open.spotify.com) o YouTube (youtube.com, youtu.be).'
        : code === 'invalid_artist'
          ? 'El nombre del artista no puede llevar enlaces ni correos.'
          : code === 'too_fast' || code === 'daily_limit'
            ? 'Ya añadiste pistas hace poco, espera un momento.'
            : 'No se pudo añadir al catálogo.');
      return false;
    }
    const added = rowFromServer({ ...data.track, mine: true });
    rows = [added, ...rows.filter((row) => row.key !== added.key)];
    paint();
    onEvent('catalog_add', {
      data: {
        tracks: entry.stats.batch_size ?? 1,
        linked: entry.links ? LINK_KEYS.filter((kind) => entry.links[kind]).length : 0,
      },
    });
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

function formBroken() {
  return brokenLink(fieldValue('catalogSpotify')) || brokenLink(fieldValue('catalogYoutube'));
}

function syncToggle() {
  const button = $('catalogToggle');
  if (!button) return;
  const entry = currentEntry();
  const enabled = !!entry && !state.busy && !busy && !formBroken();
  button.disabled = !enabled;
  const inside = !!entry && isMine(entry.key);
  button.setAttribute('aria-pressed', inside ? 'true' : 'false');
  button.classList.toggle('active', inside);
  button.textContent = inside ? 'En la red · quitar' : 'Añadir a la red de artistas';
  const note = $('catalogNote');
  if (note) {
    note.textContent = formBroken()
      ? 'El enlace debe empezar por https://open.spotify.com o https://youtube.com / https://youtu.be.'
      : entry && !inside
        ? 'Se publica tu artista, el título y las medidas reales, con tus enlaces de Spotify y YouTube si los pones. Nunca el audio.'
        : '';
  }
}

export function syncCatalogUi() {
  syncToggle();
}

async function toggle() {
  const entry = currentEntry();
  if (!entry || busy || formBroken()) return;
  busy = true;
  syncToggle();
  try {
    if (isMine(entry.key)) {
      await takeOut(entry);
      message('Quité esta canción de la red.');
    } else {
      const ok = await put(entry);
      if (ok) {
        rememberProfile(formProfile());
        message(entry.artist
          ? `${entry.title} ya está en la red como ${entry.artist}.`
          : 'La canción ya está en el catálogo.');
      }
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
  if (title) title.textContent = shared ? 'Red de artistas masterizados aquí' : 'Artistas de este equipo';
  if (lead) {
    lead.textContent = shared
      ? 'Canciones que la gente deja al entregar su master, con su artista y sus enlaces de Spotify y YouTube.'
      : 'Las canciones que masterizaste en este equipo, con tu artista y tus enlaces de Spotify y YouTube. No salen de tu navegador.';
  }
}

export function initCatalog(options = {}) {
  if (typeof options.track === 'function') onEvent = options.track;
  labelSections();
  prefillProfile();
  $('catalogToggle')?.addEventListener('click', toggle);
  const search = $('catalogSearch');
  if (search) {
    search.addEventListener('input', () => {
      query = (typeof search.value === 'string' ? search.value : '').trim().toLowerCase();
      paint();
    });
  }
  load();
  syncToggle();
}
