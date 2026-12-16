import { test } from 'node:test';
import assert from 'node:assert/strict';

function makeNode(tag = 'div') {
  const node = {
    tag,
    id: '',
    className: '',
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    children: [],
    attrs: {},
    listeners: {},
    style: {},
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return this.attrs[name] ?? null; },
    append(...kids) { this.children.push(...kids); },
    prepend(...kids) { this.children.unshift(...kids); },
    replaceChildren(...kids) { this.children = [...kids]; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    removeEventListener(type) { delete this.listeners[type]; },
    closest() { return null; },
    remove() {
      const parent = node.__parent;
      if (parent) parent.children = parent.children.filter((child) => child !== node);
    },
    classList: {
      toggle() {},
      add() {},
      remove() {},
    },
    click() { return this.listeners.click?.({ preventDefault() {} }); },
  };
  return node;
}

const ids = new Map();
function host(id) {
  const node = makeNode(id);
  node.id = id;
  ids.set(id, node);
  return node;
}

for (const id of [
  'catalogToggle', 'catalogNote', 'catalogHint', 'catalogDialogHint', 'catalogTitle', 'catalogLead',
  'catalogList', 'catalogEmpty', 'catalogCount', 'catalogSearch',
  'catalogArtist', 'catalogSpotify', 'catalogYoutube',
  'catalogJoin', 'catalogJoinText', 'catalogJoinYes', 'catalogJoinNo',
  'catalogMember', 'catalogJoinAsk', 'catalogLeave',
  'catalogDialog', 'catalogDialogClose', 'catalogOpen',
]) {
  host(id);
}

// El dialog nativo no existe en este DOM falso: se le dan solo los dos metodos que usa catalog.js.
const dialogNode = ids.get('catalogDialog');
dialogNode.open = false;
dialogNode.showModal = function showModal() { this.open = true; };
dialogNode.close = function close() { this.open = false; };

const mem = new Map();
globalThis.document = {
  getElementById: (id) => ids.get(id) ?? null,
  createElement: (tag) => makeNode(tag),
  querySelectorAll: () => [],
};
globalThis.window = {
  location: { hostname: '127.0.0.1' },
  localStorage: {
    getItem: (key) => (mem.has(key) ? mem.get(key) : null),
    setItem: (key, value) => { mem.set(key, String(value)); },
    removeItem: (key) => { mem.delete(key); },
  },
};

const { CLIP_BYTES, installAbFakes, uninstallAbFakes } = await import('./ab-fakes.mjs');
const catalog = await import('../js/app/catalog.js');
const { state } = await import('../js/app/state.js');

const track = {
  name: 'Nocturno 808.wav',
  sampleRate: 44100,
  bitDepth: 24,
  channels: [1, 2],
  duration: 201.5,
  analysis: { lufs: -18.9 },
};
const processed = {
  preset: 'grave',
  analysis: { lufs: -9.6, truePeak: -1.05, lra: 6.8 },
  appliedLufs: -9.6,
  requestedLufs: -9.5,
  adapted: false,
  limiter: { maxGrDb: 7.4 },
  kick: { maxDuck: 2.8 },
  glue: { maxGr: 3.4 },
};

function ready() {
  state.tracks = [track];
  state.track = track;
  state.processed = processed;
  state.preset = 'grave';
  state.batch = { entries: [track] };
  state.reference = null;
  state.busy = false;
  catalog.syncCatalogUi();
}

function fillArtist(artist, spotify, youtube) {
  ids.get('catalogArtist').value = artist;
  ids.get('catalogSpotify').value = spotify;
  ids.get('catalogYoutube').value = youtube;
}

function resetUI() {
  mem.clear();
  events = [];
  ids.get('catalogList').replaceChildren();
  fillArtist('', '', '');
  ids.get('catalogSearch').value = '';
  dialogNode.open = false;
  catalog.initCatalog({ track: (kind, fields) => events.push([kind, fields]) });
  ready();
}

let events = [];
resetUI();

test('en el equipo la seccion se presenta como lista local', () => {
  assert.equal(ids.get('catalogTitle').textContent, 'Masterizados en este equipo');
  assert.match(ids.get('catalogLead').textContent, /preset y sus medidas/);
  assert.match(ids.get('catalogLead').textContent, /Nada sale de tu navegador/);
});

test('el boton de entrega se activa solo cuando hay master', () => {
  state.processed = null;
  catalog.syncCatalogUi();
  assert.equal(ids.get('catalogToggle').disabled, true);
  assert.equal(ids.get('catalogToggle').getAttribute('aria-pressed'), 'false');
  ready();
  assert.equal(ids.get('catalogToggle').disabled, false);
  assert.equal(ids.get('catalogToggle').textContent, 'Publicar con A/B en la sala');
  assert.match(ids.get('catalogNote').textContent, /fragmento de 10 s del original y del master/);
  assert.match(ids.get('catalogNote').textContent, /La canción completa no sale de tu equipo/);
});

test('el boton de añadir abre la ventana emergente y se cierra con Cerrar', async () => {
  resetUI();
  assert.equal(ids.get('catalogOpen').disabled, false);
  await ids.get('catalogOpen').click();
  assert.equal(dialogNode.open, true);
  await ids.get('catalogDialogClose').click();
  assert.equal(dialogNode.open, false);
  state.processed = null;
  catalog.syncCatalogUi();
  assert.equal(ids.get('catalogOpen').disabled, true);
  ready();
});

test('la ventana emergente se cierra cuando la cancion entra en la sala', async () => {
  resetUI();
  fillArtist('Mr. Pablunt', '', '');
  await ids.get('catalogOpen').click();
  assert.equal(dialogNode.open, true);
  await ids.get('catalogToggle').click();
  assert.equal(dialogNode.open, false);
  assert.equal(catalog.localCatalog().length, 1);
});

test('anadir mete la cancion en la lista y en el almacenamiento', async () => {
  resetUI();
  fillArtist('Mr. Pablunt', 'https://open.spotify.com/intl-es/artist/abc123?si=9', 'https://youtu.be/abcdEF12');
  await ids.get('catalogToggle').click();
  const stored = catalog.localCatalog();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].title, 'Nocturno 808.wav');
  assert.equal(stored[0].artist, 'Mr. Pablunt');
  assert.deepEqual(stored[0].links, {
    spotify: 'https://open.spotify.com/intl-es/artist/abc123?si=9',
    youtube: 'https://youtu.be/abcdEF12',
  });
  assert.equal(stored[0].tone, 'Grave');
  assert.equal(stored[0].stats.lufs, -9.6);
  assert.equal(ids.get('catalogList').children.length, 1);
  assert.equal(ids.get('catalogEmpty').hidden, true);
  assert.equal(ids.get('catalogCount').textContent, '1');
  assert.equal(ids.get('catalogToggle').getAttribute('aria-pressed'), 'true');
  assert.equal(ids.get('catalogToggle').textContent, 'En la sala · quitar');
  assert.deepEqual(events.map((row) => row[0]), ['catalog_add']);
  assert.equal(events[0][1].data.linked, 2);
});

test('la fila pinta el artista y sus dos enlaces', () => {
  const row = ids.get('catalogList').children[0];
  const artist = row.children.find((child) => child.className === 'catalog-artist');
  assert.equal(artist.textContent, 'Mr. Pablunt');
  const links = row.children.find((child) => child.className === 'catalog-links');
  assert.equal(links.children.length, 2);
  const [spotify, youtube] = links.children;
  assert.equal(spotify.href, 'https://open.spotify.com/intl-es/artist/abc123?si=9');
  assert.equal(spotify.target, '_blank');
  assert.equal(spotify.rel, 'noopener noreferrer nofollow');
  assert.equal(spotify.textContent, 'Spotify');
  assert.equal(youtube.textContent, 'YouTube');
});

test('el perfil escrito se recuerda para la siguiente pista', () => {
  const saved = catalog.savedProfile();
  assert.equal(saved.artist, 'Mr. Pablunt');
  assert.equal(saved.links.youtube, 'https://youtu.be/abcdEF12');
  fillArtist('', '', '');
  catalog.initCatalog({ track: () => {} });
  assert.equal(ids.get('catalogArtist').value, 'Mr. Pablunt');
  assert.equal(ids.get('catalogYoutube').value, 'https://youtu.be/abcdEF12');
});

test('un enlace que no es de Spotify o YouTube bloquea el boton', () => {
  resetUI();
  fillArtist('', 'https://soundcloud.com/pablunt/cumbia', '');
  catalog.syncCatalogUi();
  assert.equal(ids.get('catalogToggle').disabled, true);
  assert.match(ids.get('catalogNote').textContent, /open\.spotify\.com/);
  fillArtist('', 'https://open.spotify.com/track/4ZtFBzq', '');
  catalog.syncCatalogUi();
  assert.equal(ids.get('catalogToggle').disabled, false);
  fillArtist('', 'https://youtube.com/watch?v=abc', 'https://open.spotify.com/track/4ZtFBzq');
  catalog.syncCatalogUi();
  assert.equal(ids.get('catalogToggle').disabled, false);
  assert.deepEqual(catalog.formProfile().links, {
    youtube: 'https://youtube.com/watch?v=abc',
    spotify: 'https://open.spotify.com/track/4ZtFBzq',
  });
});

test('la busqueda filtra la lista sin tocar el almacen', async () => {
  resetUI();
  fillArtist('Tha Blunt Tapes', '', '');
  await ids.get('catalogToggle').click();
  const second = { ...track, name: 'Segunda toma.wav', analysis: { lufs: -17.2 } };
  state.tracks = [second];
  state.track = second;
  state.processed = { ...processed, analysis: { lufs: -11.3, truePeak: -1.4, lra: 5.9 } };
  catalog.syncCatalogUi();
  fillArtist('Otro Rapero', '', '');
  await ids.get('catalogToggle').click();
  assert.equal(catalog.localCatalog().length, 2);
  assert.equal(ids.get('catalogList').children.length, 2);
  ids.get('catalogSearch').value = 'blunt';
  ids.get('catalogSearch').listeners.input();
  assert.equal(ids.get('catalogList').children.length, 1);
  assert.equal(ids.get('catalogCount').textContent, '1');
  ids.get('catalogSearch').value = 'nadie';
  ids.get('catalogSearch').listeners.input();
  assert.equal(ids.get('catalogList').children.length, 0);
  assert.equal(ids.get('catalogEmpty').hidden, false);
  assert.match(ids.get('catalogEmpty').textContent, /coincide con «nadie»/);
  assert.equal(catalog.localCatalog().length, 2);
  ids.get('catalogSearch').value = '';
  ids.get('catalogSearch').listeners.input();
  assert.equal(ids.get('catalogList').children.length, 2);
  state.tracks = [track];
  state.track = track;
  state.processed = processed;
});

test('quitar y volver a añadir no duplica la fila', async () => {
  resetUI();
  await ids.get('catalogToggle').click();
  assert.equal(catalog.localCatalog().length, 1);
  await ids.get('catalogToggle').click();
  assert.equal(catalog.localCatalog().length, 0);
  assert.equal(ids.get('catalogList').children.length, 0);
  assert.equal(ids.get('catalogEmpty').hidden, false);
  await ids.get('catalogToggle').click();
  assert.equal(catalog.localCatalog().length, 1);
  assert.deepEqual(events.map((row) => row[0]).slice(-3), ['catalog_add', 'catalog_remove', 'catalog_add']);
});

test('el boton ignora la pista cuando no tiene nombre util', () => {
  mem.clear();
  fillArtist('', '', '');
  state.track = { ...track, name: 'https://spam.mx' };
  catalog.syncCatalogUi();
  assert.equal(ids.get('catalogToggle').disabled, true);
  state.track = track;
});

test('en el sitio compartido el alta se envia con el contrato del servidor', async () => {
  mem.clear();
  ids.get('catalogList').replaceChildren();
  fillArtist('', '', '');
  const calls = [];
  globalThis.window.location = { hostname: 'tbt-mastering-bot.vercel.app' };
  globalThis.window.TBT_CATALOG_ENDPOINT = '/functions/v1/app/api/catalog';
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (init?.method === 'POST') {
      const sent = JSON.parse(init.body);
      return {
        ok: true,
        status: 201,
        json: async () => ({
          ok: true,
          track: {
            id: '01a27399-0000-7000-8000-000000000000',
            title: sent.title,
            artist: sent.artist,
            preset: sent.preset,
            tone: sent.tone,
            links: sent.links,
            stats: sent.stats,
            created_at: new Date().toISOString(),
            mine: true,
          },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, count: 0, tracks: [] }) };
  };
  catalog.initCatalog({ track: () => {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  ready();
  fillArtist('Mr. Pablunt', 'https://open.spotify.com/intl-es/artist/abc123', 'https://music.youtube.com/channel/UC123');
  await ids.get('catalogToggle').click();
  const post = calls.find((call) => call.init?.method === 'POST');
  assert.ok(post, 'no se envi6 el alta');
  assert.equal(post.url, '/functions/v1/app/api/catalog');
  const body = JSON.parse(post.init.body);
  assert.match(body.visitor_id, /^.{8,64}$/);
  assert.equal(body.title, 'Nocturno 808.wav');
  assert.equal(body.artist, 'Mr. Pablunt');
  assert.deepEqual(body.links, {
    spotify: 'https://open.spotify.com/intl-es/artist/abc123',
    youtube: 'https://music.youtube.com/channel/UC123',
  });
  assert.equal(body.preset, 'grave');
  assert.equal(body.tone, 'Grave');
  assert.deepEqual(Object.keys(body.stats).sort(), [
    'adapted', 'applied_lufs', 'batch_size', 'bit_depth', 'channels', 'duration_s',
    'glue_gr_db', 'kick_duck_db', 'lra', 'lufs', 'lufs_in', 'max_gr_db',
    'reference', 'requested_lufs', 'sample_rate', 'true_peak',
  ]);
  assert.equal(ids.get('catalogList').children.length, 1);
  globalThis.window.TBT_CATALOG_ENDPOINT = undefined;
  globalThis.window.location = { hostname: '127.0.0.1' };
});

/* ---------- Membresia: nadie aparece sin haberlo aceptado ---------- */

const NETWORK_URL = '/functions/v1/app/api/network';
const CATALOG_URL = '/functions/v1/app/api/catalog';

function sharedHarness(opts = {}) {
  const calls = [];
  const media = [];
  const tracks = opts.tracks ?? [];
  let state = opts.membership ?? 'none';
  let rejectAdds = opts.rejectAdds === true;
  let tracksDeleted = 0;
  globalThis.window.location = { hostname: 'tbt-mastering-bot.vercel.app' };
  globalThis.window.TBT_CATALOG_ENDPOINT = CATALOG_URL;
  globalThis.window.TBT_NETWORK_ENDPOINT = NETWORK_URL;
  globalThis.fetch = async (url, init) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });
    if (method === 'POST' && url === `${NETWORK_URL}/join`) {
      state = 'in';
      return { ok: true, status: 200, json: async () => ({ ok: true, state: 'in', decided_at: new Date().toISOString() }) };
    }
    if (method === 'POST' && url === `${NETWORK_URL}/leave`) {
      state = 'out';
      return { ok: true, status: 200, json: async () => ({ ok: true, state: 'out', tracks_deleted: tracksDeleted }) };
    }
    if (method === 'POST' && url === CATALOG_URL) {
      if (state !== 'in' || rejectAdds) {
        return { ok: false, status: 403, json: async () => ({ ok: false, error: 'consent_required' }) };
      }
      return {
        ok: true,
        status: 201,
        json: async () => ({
          ok: true,
          track: {
            id: '01a27399-0000-7000-8000-000000000000',
            title: body.title,
            artist: body.artist,
            preset: body.preset,
            tone: body.tone,
            links: body.links,
            stats: body.stats,
            created_at: new Date().toISOString(),
            mine: true,
          },
        }),
      };
    }
    if (method === 'POST' && url === `${CATALOG_URL}/media`) {
      media.push(body);
      if (opts.rejectMedia) return { ok: false, status: 400, json: async () => ({ ok: false, error: 'invalid_clip' }) };
      return { ok: true, status: 200, json: async () => ({ ok: true, side: body.side }) };
    }
    if (method === 'GET' && url.startsWith(NETWORK_URL)) {
      return { ok: true, status: 200, json: async () => ({ ok: true, state, decided_at: null, tracks: 0 }) };
    }
    if (method === 'GET' && url.startsWith(CATALOG_URL)) {
      return { ok: true, status: 200, json: async () => ({ ok: true, count: tracks.length, tracks }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, count: 0, tracks: [] }) };
  };
  return {
    media: () => media,
    calls,
    settle: () => new Promise((resolve) => setTimeout(resolve, 0)),
    memberState: () => state,
    posted: () => calls.filter((call) => call.method === 'POST').map((call) => call.url),
    stopRejecting: () => { rejectAdds = false; },
    deletedTracks: (count) => { tracksDeleted = count; },
  };
}

function startShared(opts) {
  mem.clear();
  ids.get('catalogList').replaceChildren();
  fillArtist('', '', '');
  ids.get('catalogSearch').value = '';
  ids.get('catalogSearch').listeners.input();
  events = [];
  const srv = sharedHarness(opts);
  catalog.initCatalog({ track: (kind, fields) => events.push([kind, fields]) });
  return srv;
}

function backToLocal() {
  globalThis.window.TBT_CATALOG_ENDPOINT = undefined;
  globalThis.window.TBT_NETWORK_ENDPOINT = undefined;
  globalThis.window.location = { hostname: '127.0.0.1' };
}

test('quien no ha decidido recibe la pregunta y no se envia nada', async () => {
  const srv = startShared({ membership: 'none' });
  await srv.settle();
  assert.equal(ids.get('catalogJoin').hidden, false, 'la pregunta debe verse');
  assert.match(ids.get('catalogJoinText').textContent, /¿Quieres pertenecer\?/);
  assert.equal(ids.get('catalogMember').hidden, true);
  ready();
  fillArtist('Mr. Pablunt', 'https://open.spotify.com/artist/abc', '');
  await ids.get('catalogToggle').click();
  await srv.settle();
  assert.deepEqual(srv.posted(), []);
  assert.equal(catalog.localCatalog().length, 0);
  assert.equal(ids.get('catalogJoin').hidden, false);
  assert.match(ids.get('catalogJoinText').textContent, /Nocturno 808\.wav/);
  assert.match(ids.get('catalogNote').textContent, /más abajo/);
});

test('aceptar une a la red y publica la cancion pendiente en el mismo click', async () => {
  const srv = startShared({ membership: 'none' });
  await srv.settle();
  ready();
  fillArtist('Mr. Pablunt', 'https://open.spotify.com/artist/abc', '');
  await ids.get('catalogToggle').click();
  await ids.get('catalogJoinYes').click();
  await srv.settle();
  assert.equal(srv.memberState(), 'in');
  assert.deepEqual(srv.posted(), [`${NETWORK_URL}/join`, CATALOG_URL]);
  assert.equal(srv.calls.find((call) => call.url.endsWith('/join')).body.source, 'deliver');
  assert.equal(ids.get('catalogJoin').hidden, true);
  assert.equal(ids.get('catalogLeave').hidden, false);
  assert.equal(ids.get('catalogJoinAsk').hidden, true);
  assert.equal(ids.get('catalogList').children.length, 1);
  assert.deepEqual(events.map((row) => row[0]), ['network_join', 'catalog_add']);
  assert.equal(events[0][1].data.source, 'deliver');
});

test('negarse se recuerda, no publica y deja la puerta abierta', async () => {
  const srv = startShared({ membership: 'none' });
  await srv.settle();
  ready();
  await ids.get('catalogToggle').click();
  await ids.get('catalogJoinNo').click();
  await srv.settle();
  assert.deepEqual(srv.posted(), [`${NETWORK_URL}/leave`]);
  assert.equal(srv.memberState(), 'out');
  assert.equal(ids.get('catalogJoin').hidden, true);
  assert.equal(ids.get('catalogMember').hidden, false);
  assert.equal(ids.get('catalogJoinAsk').hidden, false);
  assert.equal(ids.get('catalogLeave').hidden, true);
  assert.match(ids.get('catalogHint').textContent, /no publicamos nada/);
  assert.equal(JSON.parse(mem.get('tbt.network.membership.v1')).state, 'out');
  assert.deepEqual(events.map((row) => row[0]), []);
});

test('un miembro que se nego puede unirse desde la seccion sin volver a preguntar', async () => {
  const srv = startShared({ membership: 'out' });
  await srv.settle();
  assert.equal(ids.get('catalogJoin').hidden, true);
  assert.equal(ids.get('catalogMember').hidden, false);
  assert.equal(ids.get('catalogJoinAsk').hidden, false);
  await ids.get('catalogJoinAsk').click();
  await srv.settle();
  assert.deepEqual(srv.posted(), [`${NETWORK_URL}/join`]);
  assert.equal(srv.calls.find((call) => call.url.endsWith('/join')).body.source, 'section');
  assert.equal(ids.get('catalogLeave').hidden, false);
  assert.match(ids.get('catalogHint').textContent, /Ya estás en la sala/);
  assert.deepEqual(events.map((row) => row[0]), ['network_join']);
});

test('salir de la red borra las canciones propias de la lista', async () => {
  const srv = startShared({ membership: 'in' });
  await srv.settle();
  ready();
  await ids.get('catalogToggle').click();
  await srv.settle();
  assert.equal(ids.get('catalogList').children.length, 1);
  srv.deletedTracks(1);
  await ids.get('catalogLeave').click();
  await srv.settle();
  assert.deepEqual(srv.posted(), [CATALOG_URL, `${NETWORK_URL}/leave`]);
  assert.equal(ids.get('catalogList').children.length, 0);
  assert.equal(ids.get('catalogLeave').hidden, true);
  assert.equal(ids.get('catalogJoinAsk').hidden, false);
  assert.match(ids.get('catalogHint').textContent, /se borraron 1 canción/);
  assert.deepEqual(events.map((row) => row[0]), ['catalog_add', 'network_leave']);
  assert.equal(events[1][1].data.tracks, 1);
});

test('un rechazo del servidor reabre la pregunta y aceptar publica despues', async () => {
  const srv = startShared({ membership: 'in', rejectAdds: true });
  await srv.settle();
  ready();
  await ids.get('catalogToggle').click();
  await srv.settle();
  assert.deepEqual(srv.posted(), [CATALOG_URL]);
  assert.equal(ids.get('catalogJoin').hidden, false);
  srv.stopRejecting();
  await ids.get('catalogToggle').click();
  await ids.get('catalogJoinYes').click();
  await srv.settle();
  assert.deepEqual(srv.posted(), [CATALOG_URL, `${NETWORK_URL}/join`, CATALOG_URL]);
  assert.equal(ids.get('catalogJoin').hidden, true);
  assert.equal(ids.get('catalogList').children.length, 1);
});

test('la copia local no pregunta: no hay red publica que aceptar', async () => {
  backToLocal();
  resetUI();
  assert.equal(ids.get('catalogJoin').hidden, true);
  assert.equal(ids.get('catalogMember').hidden, true);
  await ids.get('catalogToggle').click();
  assert.equal(catalog.localCatalog().length, 1);
  assert.equal(ids.get('catalogList').children.length, 1);
});

/* ---------- Sala de escucha: el fragmento A/B ---------- */

const AB_TRACK_ID = '01a27399-0000-7000-8000-000000000000';
const AB_META = {
  seconds: 10,
  original: { mime: 'audio/webm', bytes: 41000 },
  master: { mime: 'audio/webm', bytes: 43800 },
};

class FakeAudio {
  constructor(src) {
    this.src = src;
    this.preload = '';
    this.currentTime = 0;
    this.duration = 0;
    this.paused = true;
    this.ended = false;
    this.plays = 0;
    this.loads = 0;
    this.listeners = {};
    FakeAudio.instances.push(this);
  }

  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }

  removeEventListener(type, fn) {
    this.listeners[type] = (this.listeners[type] ?? []).filter((found) => found !== fn);
  }

  emit(type) {
    for (const fn of this.listeners[type] ?? []) fn();
  }

  play() {
    this.plays += 1;
    this.paused = false;
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  load() {
    this.loads += 1;
  }

  removeAttribute(name) {
    if (name === 'src') this.src = '';
  }
}

FakeAudio.instances = [];
globalThis.Audio = FakeAudio;

function serverRow(over = {}) {
  return {
    id: AB_TRACK_ID,
    title: 'Nocturno 808.wav',
    artist: 'Mr. Pablunt',
    preset: 'grave',
    tone: 'Grave',
    links: { spotify: 'https://open.spotify.com/track/4ZtFBzq' },
    stats: { lufs: -9.6, true_peak: -1.05, lra: 6.8, duration_s: 201.5 },
    ab: AB_META,
    created_at: new Date().toISOString(),
    mine: true,
    ...over,
  };
}

function findChild(node, className) {
  return node.children.find((child) => child.className === className);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clipFixtures() {
  const channels = [new Float32Array(8000).fill(0.9), new Float32Array(8000).fill(0.9)];
  const clipTrack = { ...track, sampleRate: 8000, channels };
  state.tracks = [clipTrack];
  state.track = clipTrack;
  state.processed = { ...processed, channels };
}

function restoreFixtures() {
  state.tracks = [track];
  state.track = track;
  state.processed = processed;
}

test('la ficha publicada trae el preset y su reproductor A/B', async () => {
  FakeAudio.instances = [];
  const srv = startShared({
    membership: 'in',
    tracks: [serverRow(), serverRow({ id: '01a27399-0000-7000-8000-000000000002', ab: null })],
  });
  await srv.settle();
  const list = ids.get('catalogList');
  assert.equal(list.children.length, 2);
  const first = list.children[0];
  assert.equal(findChild(first, 'catalog-tone').textContent, 'Preset Grave');
  const box = findChild(first, 'catalog-ab');
  assert.ok(box, 'la ficha con fragmento debe traer reproductor');
  assert.equal(findChild(box, 'control catalog-ab-play').textContent, 'Escuchar A/B');
  const sides = findChild(box, 'catalog-ab-side');
  assert.deepEqual(sides.children.map((button) => button.textContent), ['Original', 'Master']);
  assert.equal(sides.children.every((button) => button.disabled), true);
  assert.equal(findChild(box, 'catalog-ab-time').textContent, '—');
  // Sin fragmento se ve la ficha, no un reproductor vacio.
  assert.equal(findChild(list.children[1], 'catalog-ab'), undefined);
  backToLocal();
});

test('reproducir prepara los dos lados y cambiar conserva el punto', async () => {
  FakeAudio.instances = [];
  const srv = startShared({ membership: 'in', tracks: [serverRow()] });
  await srv.settle();
  const box = findChild(ids.get('catalogList').children[0], 'catalog-ab');
  const play = findChild(box, 'control catalog-ab-play');
  const sides = findChild(box, 'catalog-ab-side');
  play.click();
  assert.equal(play.textContent, 'Preparando…');
  assert.equal(FakeAudio.instances.length, 2);
  assert.equal(FakeAudio.instances[0].src, `${CATALOG_URL}/media?id=${AB_TRACK_ID}&side=original`);
  assert.equal(FakeAudio.instances[1].src, `${CATALOG_URL}/media?id=${AB_TRACK_ID}&side=master`);
  // Sin metadatos todavia no se reproduce ni se activan los botones.
  assert.equal(sides.children.every((button) => button.disabled), true);
  FakeAudio.instances[1].duration = 10;
  FakeAudio.instances[1].emit('loadedmetadata');
  await srv.settle();
  assert.equal(play.textContent, 'Pausar');
  assert.equal(play.getAttribute('aria-pressed'), 'true');
  assert.equal(sides.children.every((button) => button.disabled), false);
  assert.equal(sides.children[1].getAttribute('aria-pressed'), 'true');
  assert.equal(findChild(box, 'catalog-ab-time').textContent, '0:00 / 0:10');
  // El master va en 6.4 s: al pasar al original no se recarga ni se pierde el punto.
  FakeAudio.instances[1].currentTime = 6.4;
  sides.children[0].click();
  assert.equal(FakeAudio.instances.length, 2);
  assert.equal(FakeAudio.instances[0].currentTime, 6.4);
  assert.equal(FakeAudio.instances[0].paused, false);
  assert.equal(FakeAudio.instances[1].paused, true);
  assert.equal(sides.children[0].getAttribute('aria-pressed'), 'true');
  assert.equal(findChild(box, 'catalog-ab-time').textContent, '0:06 / 0:10');
  assert.equal(findChild(box, 'catalog-ab-bar').children[0].style.width, '64.0%');
  sides.children[1].click();
  assert.equal(FakeAudio.instances[1].currentTime, 6.4);
  // Repintar la lista suelta el audio: nada sigue sonando escondido.
  ids.get('catalogSearch').value = '';
  ids.get('catalogSearch').listeners.input();
  await srv.settle();
  assert.equal(FakeAudio.instances[0].paused, true);
  assert.equal(FakeAudio.instances[0].loads, 1);
  assert.equal(FakeAudio.instances[1].loads, 1);
  const again = findChild(ids.get('catalogList').children[0], 'catalog-ab');
  assert.equal(again.children[0].textContent, 'Escuchar A/B');
  // Si el navegador no puede cargar el fragmento, el boton lo dice en vez de quedarse esperando.
  again.children[0].click();
  FakeAudio.instances[3].emit('error');
  await srv.settle();
  assert.equal(again.children[0].textContent, 'No se pudo cargar');
  assert.equal(findChild(again, 'catalog-ab-time').textContent, '—');
  backToLocal();
});

test('la copia local no ofrece reproductor: nunca subio un fragmento', async () => {
  backToLocal();
  mem.clear();
  mem.set('tbt.catalog.v1', JSON.stringify([
    { key: 'a|1', title: 'Nocturno 808.wav', tone: 'Grave', stats: { lufs: -9.6 }, ab: AB_META, created_at: new Date().toISOString() },
  ]));
  catalog.initCatalog({ track: () => {} });
  await wait(5);
  const row = ids.get('catalogList').children[0];
  assert.equal(findChild(row, 'catalog-tone').textContent, 'Preset Grave');
  assert.equal(findChild(row, 'catalog-ab'), undefined);
});

test('publicar captura, sube los dos lados y deja la ficha escuchable', async () => {
  installAbFakes();
  const srv = startShared({ membership: 'in', tracks: [] });
  await srv.settle();
  clipFixtures();
  fillArtist('Mr. Pablunt', 'https://open.spotify.com/track/4ZtFBzq', '');
  catalog.syncCatalogUi();
  await ids.get('catalogToggle').click();
  await wait(80);
  assert.deepEqual(srv.posted(), [CATALOG_URL, `${CATALOG_URL}/media`, `${CATALOG_URL}/media`]);
  assert.deepEqual(srv.media().map((body) => body.side), ['original', 'master']);
  assert.equal(srv.media()[0].id, AB_TRACK_ID);
  assert.equal(srv.media()[0].mime, 'audio/webm');
  assert.equal(srv.media()[0].seconds, 10);
  assert.equal(Buffer.from(srv.media()[0].data, 'base64').length, CLIP_BYTES.length);
  assert.deepEqual(events.map((row) => row[0]), ['catalog_add', 'catalog_media']);
  assert.equal(events[1][1].data.seconds, 10);
  assert.equal(events[1][1].data.bytes, CLIP_BYTES.length * 2);
  assert.ok(findChild(ids.get('catalogList').children[0], 'catalog-ab'), 'la ficha recien publicada ya se puede escuchar');
  restoreFixtures();
  uninstallAbFakes();
  backToLocal();
});

test('si el fragmento no sube, la ficha sale con las medidas', async () => {
  installAbFakes();
  const srv = startShared({ membership: 'in', tracks: [], rejectMedia: true });
  await srv.settle();
  clipFixtures();
  fillArtist('', '', '');
  catalog.syncCatalogUi();
  await ids.get('catalogToggle').click();
  await wait(80);
  assert.equal(srv.media().length, 2);
  assert.deepEqual(events.map((row) => row[0]), ['catalog_add']);
  assert.match(ids.get('catalogHint').textContent, /ya está en la lista con sus medidas/);
  assert.equal(findChild(ids.get('catalogList').children[0], 'catalog-ab'), undefined);
  restoreFixtures();
  uninstallAbFakes();
  backToLocal();
});
