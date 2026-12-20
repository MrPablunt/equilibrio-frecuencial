import { MASTER } from '../dsp/plane.js';
import { $, fmtNum } from './format.js';
import { state } from './state.js';
import { AB_SECONDS, captureAb } from './abclip.js';

export const CATALOG_KEY = 'tbt.catalog.v1';
const PROFILE_KEY = 'tbt.artist.profile.v1';
const MEMBER_KEY = 'tbt.network.membership.v1';
const NUDGE_KEY = 'tbt.catalog.nudge.v1';
// Dos «Ahora no» seguidos y la sugerencia se calla: un master por tanda no puede ser un regaño.
const NUDGE_QUIET = 2;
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

// La red vive junto al catalogo: sin ruta de red no hay nada que aceptar (copia vendida).
function networkEndpoint() {
  if (!endpoint()) return null;
  const url = typeof window !== 'undefined' ? window.TBT_NETWORK_ENDPOINT : null;
  return typeof url === 'string' && url ? url : null;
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
// 'in' = acepta aparecer; 'out' = se nego; 'none' = todavia no responde.
// Sin servidor no hay red publica, asi que la copia vendida nunca pregunta.
let membership = 'in';
let asking = false;
let pending = null;

const JOIN_TEXT = 'La sala de escucha es pública: la ve cualquiera que entre a la app, en cualquier país. '
  + 'Ahí quedan tu nombre de artista, el título de la canción, el plano MASTER, las medidas del master, tus enlaces '
  + 'de Spotify y YouTube, y un fragmento de ' + AB_SECONDS + ' segundos del original y del master para que la '
  + 'gente escuche el antes y el después. La canción completa nunca sale de tu equipo. '
  + 'Puedes salirte cuando quieras y se borra lo tuyo. ¿Quieres pertenecer?';

async function postJson(url, payload) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

function rememberMembership(state) {
  writeJson(MEMBER_KEY, { state, decided_at: new Date().toISOString() });
}

function recallMembership() {
  const raw = readJson(MEMBER_KEY, null);
  const state = raw?.state;
  return state === 'in' || state === 'out' ? state : 'none';
}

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
    preset: MASTER.id,
    tone: state.reference ? 'Referencia' : MASTER.name,
    links: profile.links,
    stats,
  };
}

// El aviso tiene dos casas: con la ventana abierta se lee dentro de ella (la grabación del
// A/B tarda segundos y el usuario está mirando ahí) y con la ventana cerrada, en la sección.
function message(text) {
  for (const id of ['catalogHint', 'catalogDialogHint']) {
    const node = $(id);
    if (!node) continue;
    node.textContent = text;
    node.hidden = !text;
  }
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

/* ---------- Reproductor A/B del catalogo ---------- */

// Los tres caracteres se quitaron del motor; siguen aquí para leer las fichas
// publicadas antes del cambio.
const LEGACY_TONES = ['Grave', 'Clara', 'Brillo'];

// El plano es la firma del master: en la sala de escucha se lee sin tener que adivinar.
// Las fichas viejas se marcan «· antigua» porque el selector de presets ya no existe.
function toneLabel(entry) {
  const name = entry.tone || TONE_NAMES[entry.preset] || '';
  if (!name) return '';
  return LEGACY_TONES.includes(name) ? `${name} · antigua` : name;
}

function mediaUrl(id, side) {
  const url = endpoint();
  if (!url || !id) return '';
  return `${url}/media?id=${encodeURIComponent(id)}&side=${encodeURIComponent(side)}`;
}

function hasAb(entry) {
  return !!entry?.ab?.original?.mime && !!entry?.ab?.master?.mime && !!entry.id;
}

function fmtClock(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

// Una sola cancion suena a la vez: la sala de escucha no es un coro.
let ab = null;

function stopAb() {
  if (!ab) return;
  for (const node of Object.values(ab.audio)) {
    try {
      node.pause();
      node.removeAttribute('src');
      node.load();
    } catch {
      /* el navegador ya lo solto */
    }
  }
  ab.ui.play.textContent = 'Escuchar A/B';
  ab.ui.play.setAttribute('aria-pressed', 'false');
  ab.ui.fill.style.width = '0%';
  ab = null;
}

function abBlock(entry) {
  const box = document.createElement('div');
  box.className = 'catalog-ab';
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'control catalog-ab-play';
  play.textContent = 'Escuchar A/B';
  const group = document.createElement('span');
  group.className = 'catalog-ab-side';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Cambiar entre original y master');
  const buttons = {};
  for (const side of ['original', 'master']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'catalog-ab-btn';
    button.textContent = side === 'original' ? 'Original' : 'Master';
    button.disabled = true;
    button.setAttribute('aria-pressed', side === 'master' ? 'true' : 'false');
    group.append(button);
    buttons[side] = button;
  }
  const bar = document.createElement('span');
  bar.className = 'catalog-ab-bar';
  const fill = document.createElement('i');
  bar.append(fill);
  const time = document.createElement('span');
  time.className = 'catalog-ab-time';
  time.textContent = '—';

  const ui = { play, buttons, fill, time };
  const audio = {};
  let side = 'master';
  let total = 0;

  const mark = () => {
    for (const key of Object.keys(buttons)) {
      buttons[key].setAttribute('aria-pressed', key === side ? 'true' : 'false');
    }
  };

  const track = () => {
    const node = audio[side];
    if (!node) return;
    const at = node.currentTime || 0;
    if (total) fill.style.width = `${Math.min(100, (at / total) * 100).toFixed(1)}%`;
    time.textContent = `${fmtClock(at)} / ${fmtClock(total)}`;
    if (!node.paused && node.ended) {
      play.textContent = 'Volver a escuchar';
      play.setAttribute('aria-pressed', 'false');
    }
  };

  const ready = () => new Promise((resolve, reject) => {
    const node = audio[side];
    if (!node) {
      reject(new Error('sin audio'));
      return;
    }
    if (Number.isFinite(node.duration) && node.duration > 0) {
      resolve();
      return;
    }
    let timer = null;
    const done = (fn) => {
      clearTimeout(timer);
      node.removeEventListener('loadedmetadata', onMeta);
      fn();
    };
    const onMeta = () => done(resolve);
    const onFail = () => done(() => reject(new Error('no cargo')));
    node.addEventListener('loadedmetadata', onMeta);
    node.addEventListener('error', onFail, { once: true });
    // Un fragmento que no llega a cargar no puede dejar el boton en «Preparando» para siempre.
    timer = setTimeout(onFail, 20000);
  });

  const switchTo = (next) => {
    if (next === side || !audio[next]) return;
    const before = audio[side];
    const at = before ? before.currentTime : 0;
    const wasPlaying = !!before && !before.paused;
    if (before) before.pause();
    side = next;
    mark();
    const node = audio[next];
    if (node) {
      try {
        node.currentTime = at;
      } catch {
        /* todavia sin metadatos: arranca desde el principio */
      }
      if (wasPlaying) node.play().catch(() => {});
    }
    track();
  };

  play.addEventListener('click', async () => {
    if (ab && ab.key === entry.key) {
      const node = audio[side];
      if (node && !node.paused) {
        node.pause();
        play.textContent = 'Seguir escuchando';
        play.setAttribute('aria-pressed', 'false');
        return;
      }
      if (node) {
        node.play().catch(() => {});
        play.textContent = 'Pausar';
        play.setAttribute('aria-pressed', 'true');
      }
      return;
    }
    stopAb();
    play.textContent = 'Preparando…';
    for (const key of ['original', 'master']) {
      const node = new Audio(mediaUrl(entry.id, key));
      node.preload = 'auto';
      node.addEventListener('timeupdate', track);
      node.addEventListener('ended', () => {
        play.textContent = 'Volver a escuchar';
        play.setAttribute('aria-pressed', 'false');
      });
      audio[key] = node;
    }
    ab = { key: entry.key, audio, ui };
    try {
      await ready();
    } catch {
      stopAb();
      play.textContent = 'No se pudo cargar';
      time.textContent = '—';
      return;
    }
    total = audio[side]?.duration || entry.ab?.seconds || 0;
    for (const button of Object.values(buttons)) button.disabled = false;
    mark();
    track();
    play.textContent = 'Pausar';
    play.setAttribute('aria-pressed', 'true');
    audio[side]?.play().catch(() => {
      play.textContent = 'Toca para escuchar';
    });
  });

  buttons.original.addEventListener('click', () => switchTo('original'));
  buttons.master.addEventListener('click', () => switchTo('master'));

  box.append(play, group, bar, time);
  return box;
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
  tone.textContent = toneLabel(entry);
  card.append(tone);
  if (!opts.local && hasAb(entry)) card.append(abBlock(entry));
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
  stopAb();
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
      empty.textContent = 'Aún no hay canciones: la tuya puede abrir la sala.';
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
    ab: row.ab && typeof row.ab === 'object' && !Array.isArray(row.ab) ? row.ab : null,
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

// El estado de la membresía lo manda el servidor: el navegador solo lo refleja.
function paintMembership() {
  const card = $('catalogJoin');
  const bar = $('catalogMember');
  const shared = !!networkEndpoint();
  const showCard = shared && asking;
  if (card) card.hidden = !showCard;
  if (showCard) {
    const text = $('catalogJoinText');
    if (text) {
      text.textContent = pending
        ? `Para publicar «${pending.title}» primero tienes que decir si quieres aparecer. ${JOIN_TEXT}`
        : JOIN_TEXT;
    }
    $('catalogJoinYes')?.focus?.();
    $('catalogJoin')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }
  if (bar) {
    bar.hidden = !shared || showCard;
    const ask = $('catalogJoinAsk');
    if (ask) ask.hidden = membership !== 'out';
    const off = $('catalogLeave');
    if (off) off.hidden = membership !== 'in';
  }
}

function askJoin() {
  if (!networkEndpoint()) return;
  asking = true;
  paintMembership();
}

async function syncMembership() {
  const url = networkEndpoint();
  if (!url) {
    membership = 'in';
    asking = false;
    paintMembership();
    return;
  }
  const cached = recallMembership();
  if (cached !== 'none') membership = cached;
  try {
    const response = await fetch(`${url}?visitor_id=${encodeURIComponent(visitorId())}`);
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.ok !== true) throw new Error();
    if (data.state === 'in' || data.state === 'out' || data.state === 'none') membership = data.state;
  } catch {
    /* sin respuesta manda lo que recuerda el equipo; el servidor sigue filtrando */
  }
  asking = membership === 'none';
  paintMembership();
}

async function acceptJoin() {
  if (busy) return;
  const url = networkEndpoint();
  const source = pending ? 'deliver' : 'section';
  busy = true;
  try {
    if (url) {
      const sent = await postJson(`${url}/join`, { visitor_id: visitorId(), source }).catch(() => null);
      if (!sent?.ok) {
        message('No se pudo confirmar tu pertenencia: revisa tu conexión.');
        return;
      }
    }
    membership = 'in';
    asking = false;
    rememberMembership('in');
    onEvent('network_join', { data: { source, tracks: pending ? 1 : 0 } });
    const entry = pending;
    pending = null;
    paintMembership();
    if (entry) {
      await publish(entry);
    } else {
      message('Ya estás en la sala de escucha.');
    }
  } finally {
    busy = false;
    syncToggle();
  }
}

async function declineJoin() {
  const url = networkEndpoint();
  pending = null;
  asking = false;
  membership = 'out';
  rememberMembership('out');
  if (url) await postJson(`${url}/leave`, { visitor_id: visitorId() }).catch(() => null);
  paintMembership();
  message('Sin tu aceptación no publicamos nada: tu master se entrega igual.');
  syncToggle();
}

async function leaveNetwork() {
  if (busy) return;
  const url = networkEndpoint();
  busy = true;
  try {
    let gone = rows.filter((row) => row.mine).length;
    if (url) {
      const sent = await postJson(`${url}/leave`, { visitor_id: visitorId() }).catch(() => null);
      if (!sent?.ok) {
        message('No se pudo salir de la red: revisa tu conexión.');
        return;
      }
      if (typeof sent.data?.tracks_deleted === 'number') gone = sent.data.tracks_deleted;
    }
    membership = 'out';
    asking = false;
    pending = null;
    rememberMembership('out');
    rows = rows.filter((row) => !row.mine);
    onEvent('network_leave', { data: { tracks: gone } });
    paint();
    paintMembership();
    message(gone
      ? `Saliste de la red: se borraron ${gone} ${gone === 1 ? 'canción' : 'canciones'} tuyas.`
      : 'Saliste de la red: no apareces en la lista.');
  } finally {
    busy = false;
    syncToggle();
  }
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
    return entry;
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
      if (code === 'consent_required' || response.status === 403) {
        membership = 'none';
        pending = entry;
        asking = true;
        paintMembership();
        return false;
      }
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
    return added;
  } catch {
    message('No se pudo añadir: revisa tu conexión.');
    return false;
  }
}

async function uploadMedia(id, clip) {
  const url = endpoint();
  if (!url || !id || !clip) return 0;
  let sent = 0;
  for (const side of ['original', 'master']) {
    const response = await fetch(`${url}/media`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        visitor_id: visitorId(),
        id,
        side,
        mime: clip.mime,
        seconds: clip.seconds,
        data: clip[side],
      }),
    }).catch(() => null);
    if (response?.ok) sent += 1;
  }
  return sent;
}

// Primero se captura el fragmento (10 s en silencio), despues se publica la fila y al
// final se pegan los dos lados. Si algo del audio falla, la ficha sale igual con datos.
async function publish(entry) {
  const url = endpoint();
  let clip = null;
  if (url && state.track?.channels?.length && state.processed?.channels?.length) {
    let ticks = 0;
    message(`Grabando el fragmento A/B de ${AB_SECONDS} s: no hace ruido y no mueve la reproducción.`);
    clip = await captureAb({
      original: state.track.channels,
      master: state.processed.channels,
      sampleRate: state.track.sampleRate,
      seconds: AB_SECONDS,
      onTick: () => {
        ticks += 1;
        message(`Grabando el fragmento A/B: ${Math.min(ticks, AB_SECONDS)}/${AB_SECONDS} s.`);
      },
    });
  }
  const added = await put(entry);
  if (!added) return null;
  if (clip && added.id) {
    message('Subiendo el fragmento A/B…');
    const sent = await uploadMedia(added.id, clip);
    if (sent === 2) {
      added.ab = {
        seconds: clip.seconds,
        original: { mime: clip.mime, bytes: clip.bytes.original },
        master: { mime: clip.mime, bytes: clip.bytes.master },
      };
      paint();
      onEvent('catalog_media', {
        data: {
          seconds: clip.seconds,
          bytes: clip.bytes.original + clip.bytes.master,
        },
      });
    }
  }
  return added;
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

function dismissals() {
  const raw = readJson(NUDGE_KEY, null);
  const value = Number(raw?.dismissals);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function writeDismissals(value) {
  writeJson(NUDGE_KEY, { dismissals: value, at: new Date().toISOString() });
}

// Nombres sin extension: en la ficha del catalogo se leen como canciones, no como archivos.
function chipLabel(title) {
  return title.replace(/\.(wav|aiff?|flac|mp3|m4a|ogg)$/i, '');
}

function batchTitles() {
  const entries = state.batch?.entries?.length ? state.batch.entries : (state.track ? [state.track] : []);
  const out = [];
  for (const item of entries) {
    const title = cleanTitle(item?.track?.name ?? item?.name);
    if (title && !out.includes(title)) out.push(title);
  }
  return out;
}

function paintNudge(titles) {
  const body = $('catalogNudgeBody');
  if (body) {
    const which = titles.length > 1 ? `tu lista de ${titles.length} pistas` : `«${titles[0] ?? 'tu master'}»`;
    body.textContent = endpoint()
      ? 'Master terminado. Agrega ' + which + ' a la sala de escucha de The Blunt Tapes con tu nombre de artista, '
        + 'el plano y tus enlaces de Spotify y YouTube: cada ficha lleva ' + AB_SECONDS
        + ' s del original y del master para que se escuche el antes y el después, y la canción completa nunca sale de tu equipo.'
      : 'Master terminado. Guarda ' + which + ' en tu catálogo con tu nombre de artista y tus enlaces de Spotify '
        + 'y YouTube. La lista se queda en este equipo: nada de tu audio sale del navegador.';
  }
  const list = $('catalogNudgeList');
  if (!list) return;
  const shown = titles.slice(0, 3).map((title) => {
    const chip = document.createElement('span');
    chip.className = 'nudge-chip';
    chip.textContent = chipLabel(title);
    return chip;
  });
  if (titles.length > shown.length) {
    const more = document.createElement('span');
    more.className = 'nudge-chip nudge-more';
    more.textContent = `+${titles.length - shown.length}`;
    shown.push(more);
  }
  list.replaceChildren(...shown);
  list.hidden = !shown.length;
}

function openDialog() {
  const node = $('catalogDialog');
  if (!node) return;
  message('');
  paintNudge(batchTitles());
  node.showModal?.();
  syncToggle();
  if (!fieldValue('catalogArtist')) $('catalogArtist')?.focus?.();
}

// La ventana sale sola al entregar el master, pero no insiste: dos «Ahora no» la callan
// y volver a publicar le quita el castigo.
export function suggestAfterMaster() {
  if (!endpoint() || state.busy || !state.processed) return false;
  const entry = currentEntry();
  if (!entry || isMine(entry.key)) return false;
  if (dismissals() >= NUDGE_QUIET) return false;
  openDialog();
  onEvent('catalog_nudge', { data: { tracks: batchTitles().length } });
  return true;
}

function closeDialog() {
  const node = $('catalogDialog');
  if (!node) return;
  node.close?.();
}

function syncToggle() {
  const entry = currentEntry();
  const ready = !!entry && !state.busy && !busy;
  const open = $('catalogOpen');
  if (open) open.disabled = !ready;
  const button = $('catalogToggle');
  if (!button) return;
  const enabled = ready && !formBroken();
  button.disabled = !enabled;
  const inside = !!entry && isMine(entry.key);
  button.setAttribute('aria-pressed', inside ? 'true' : 'false');
  button.classList.toggle('active', inside);
  button.textContent = inside ? 'En la sala · quitar' : 'Publicar con A/B en la sala';
  const note = $('catalogNote');
  if (!note) return;
  const needsConsent = !!networkEndpoint() && membership !== 'in';
  note.textContent = formBroken()
    ? 'El enlace debe empezar por https://open.spotify.com o https://youtube.com / https://youtu.be.'
    : asking
      ? 'Tienes que decir si quieres aparecer: la pregunta está en la sección «Sala de escucha», más abajo.'
      : entry && !inside && needsConsent
        ? 'La sala es pública y global: al publicar te preguntará si quieres pertenecer.'
        : entry && !inside
          ? `Se publican el plano, las medidas y un fragmento de ${AB_SECONDS} s del original y del master. La canción completa no sale de tu equipo.`
          : '';
}

export function syncCatalogUi() {
  syncToggle();
}

async function toggle() {
  const entry = currentEntry();
  if (!entry || busy || formBroken()) return;
  if (isMine(entry.key)) {
    busy = true;
    syncToggle();
    try {
      await takeOut(entry);
      message('Quité esta canción de la sala de escucha.');
      closeDialog();
    } finally {
      busy = false;
      syncToggle();
    }
    return;
  }
  if (networkEndpoint() && membership !== 'in') {
    pending = entry;
    // La pregunta de pertenencia vive en la seccion: se cierra la ventana para que se vea.
    closeDialog();
    askJoin();
    syncToggle();
    return;
  }
  busy = true;
  syncToggle();
  try {
    const added = await publish(entry);
    if (added) {
      rememberProfile(formProfile());
      writeDismissals(0);
      message(added.ab
        ? `${entry.title} en la sala de escucha con su A/B de ${added.ab.seconds} s.`
        : `${entry.title} ya está en la lista con sus medidas.`);
      closeDialog();
    }
  } finally {
    busy = false;
    syncToggle();
  }
}

function later() {
  writeDismissals(dismissals() + 1);
  closeDialog();
  onEvent('catalog_nudge_later', { data: { dismissals: dismissals() } });
  message('Sin problema: «Añadir al catálogo» sigue disponible en el panel del master.');
}

function labelSections() {
  const title = $('catalogTitle');
  const lead = $('catalogLead');
  const shared = !!endpoint();
  if (title) title.textContent = shared ? 'Escucha el antes y el después' : 'Masterizados en este equipo';
  const from = $('catalogNudgeFrom');
  if (from) from.textContent = shared ? 'The Blunt Tapes · Sala de escucha' : 'The Blunt Tapes · Catálogo de este equipo';
  if (lead) {
    lead.textContent = shared
      ? `Canciones que la gente deja aquí: cada una trae su fragmento A/B de ${AB_SECONDS} s, el plano que se usó y las medidas reales. Solo aparece quien lo aceptó.`
      : 'Las canciones que masterizaste en este equipo, con su plano y sus medidas. Nada sale de tu navegador.';
  }
}

export function initCatalog(options = {}) {
  if (typeof options.track === 'function') onEvent = options.track;
  labelSections();
  prefillProfile();
  $('catalogOpen')?.addEventListener('click', openDialog);
  $('catalogDialogClose')?.addEventListener('click', closeDialog);
  $('catalogNudgeLater')?.addEventListener('click', later);
  $('catalogToggle')?.addEventListener('click', toggle);
  $('catalogJoinYes')?.addEventListener('click', acceptJoin);
  $('catalogJoinNo')?.addEventListener('click', declineJoin);
  $('catalogJoinAsk')?.addEventListener('click', acceptJoin);
  $('catalogLeave')?.addEventListener('click', leaveNetwork);
  const search = $('catalogSearch');
  if (search) {
    search.addEventListener('input', () => {
      query = (typeof search.value === 'string' ? search.value : '').trim().toLowerCase();
      paint();
    });
  }
  load();
  syncMembership();
  syncToggle();
}
