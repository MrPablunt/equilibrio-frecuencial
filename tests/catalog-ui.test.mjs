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
  'catalogToggle', 'catalogNote', 'catalogHint', 'catalogTitle', 'catalogLead',
  'catalogList', 'catalogEmpty', 'catalogCount', 'catalogSearch',
  'catalogArtist', 'catalogSpotify', 'catalogYoutube',
  'catalogJoin', 'catalogJoinText', 'catalogJoinYes', 'catalogJoinNo',
  'catalogMember', 'catalogJoinAsk', 'catalogLeave',
]) {
  host(id);
}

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
  ids.get('catalogList').replaceChildren();
  fillArtist('', '', '');
  ids.get('catalogSearch').value = '';
  catalog.initCatalog({ track: (kind, fields) => events.push([kind, fields]) });
  ready();
}

let events = [];
resetUI();

test('en el equipo la seccion se presenta como red local', () => {
  assert.equal(ids.get('catalogTitle').textContent, 'Artistas de este equipo');
  assert.match(ids.get('catalogLead').textContent, /en este equipo/);
  assert.match(ids.get('catalogLead').textContent, /Spotify y YouTube/);
});

test('el boton de entrega se activa solo cuando hay master', () => {
  state.processed = null;
  catalog.syncCatalogUi();
  assert.equal(ids.get('catalogToggle').disabled, true);
  assert.equal(ids.get('catalogToggle').getAttribute('aria-pressed'), 'false');
  ready();
  assert.equal(ids.get('catalogToggle').disabled, false);
  assert.equal(ids.get('catalogToggle').textContent, 'Añadir a la red de artistas');
  assert.match(ids.get('catalogNote').textContent, /artista, el título y las medidas/);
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
  assert.equal(ids.get('catalogToggle').textContent, 'En la red · quitar');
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
    if (method === 'GET' && url.startsWith(NETWORK_URL)) {
      return { ok: true, status: 200, json: async () => ({ ok: true, state, decided_at: null, tracks: 0 }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, count: 0, tracks: [] }) };
  };
  return {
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
  assert.match(ids.get('catalogHint').textContent, /Ya estás en la red/);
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
