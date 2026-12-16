import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

function makeNode(tag = 'div') {
  return {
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
    scrollIntoView() {},
    focus() { this.focused = true; },
    classList: { toggle() {}, add() {}, remove() {} },
    click() { return this.listeners.click?.({ preventDefault() {} }); },
  };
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
  'catalogNudgeBody', 'catalogNudgeList', 'catalogNudgeLater', 'catalogNudgeFrom',
]) {
  host(id);
}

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

const catalog = await import('../js/app/catalog.js');
const { state } = await import('../js/app/state.js');

const CATALOG_URL = '/functions/v1/app/api/catalog';
const NETWORK_URL = '/functions/v1/app/api/network';

const track = {
  name: 'Nocturno 808.wav',
  sampleRate: 44100,
  bitDepth: 24,
  channels: [1, 2],
  duration: 201.5,
  analysis: { lufs: -18.9 },
};
const processed = {
  analysis: { lufs: -9.6, truePeak: -1.05, lra: 6.8 },
  appliedLufs: -9.6,
  requestedLufs: -9.5,
  adapted: false,
  limiter: { maxGrDb: 7.4 },
  kick: { maxDuck: 2.8 },
  glue: { maxGr: 3.4 },
};

function hostedHarness() {
  globalThis.window.location = { hostname: 'tbt-mastering.vercel.app' };
  globalThis.window.TBT_CATALOG_ENDPOINT = CATALOG_URL;
  globalThis.window.TBT_NETWORK_ENDPOINT = NETWORK_URL;
  globalThis.fetch = async (url, init) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : null;
    if (method === 'POST' && url === CATALOG_URL) {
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
    if (url.startsWith(NETWORK_URL)) {
      return { ok: true, status: 200, json: async () => ({ ok: true, state: 'in', decided_at: null, tracks: 0 }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, count: 0, tracks: [] }) };
  };
  return { settle: () => new Promise((resolve) => setTimeout(resolve, 0)) };
}

const srv = hostedHarness();
let events = [];

// Simula el final de un lote: el estado que processing.js deja al terminar el master.
function startBatch(names, opts = {}) {
  const tracks = names.map((name) => ({ ...track, name, analysis: { lufs: -18.5 } }));
  state.tracks = tracks;
  state.track = tracks[0];
  state.processed = opts.processed ?? processed;
  state.preset = 'clara';
  state.reference = null;
  state.busy = opts.busy === true;
  state.batch = {
    entries: tracks.map((item) => (opts.flat ? item : { track: item, fs: 44100, processed })),
    appliedLufs: -9.6,
  };
  catalog.syncCatalogUi();
  return tracks;
}

function fresh(names, opts = {}) {
  mem.clear();
  ids.get('catalogList').replaceChildren();
  ids.get('catalogDialog').open = false;
  for (const id of ['catalogArtist', 'catalogSpotify', 'catalogYoutube', 'catalogSearch']) ids.get(id).value = '';
  for (const id of ['catalogHint', 'catalogDialogHint']) {
    ids.get(id).textContent = '';
    ids.get(id).hidden = true;
  }
  events = [];
  catalog.initCatalog({ track: (kind, fields) => events.push([kind, fields]) });
  return startBatch(names, opts);
}

function fillArtist(artist, spotify, youtube) {
  ids.get('catalogArtist').value = artist;
  ids.get('catalogSpotify').value = spotify;
  ids.get('catalogYoutube').value = youtube;
}

function chips() {
  return ids.get('catalogNudgeList').children.map((chip) => chip.textContent);
}

function dismissals() {
  return JSON.parse(mem.get('tbt.catalog.nudge.v1') ?? '{"dismissals":0}').dismissals;
}

test('sin servidor no hay sugerencia: la copia vendida no tiene sala de escucha', async () => {
  globalThis.window.location = { hostname: '127.0.0.1' };
  globalThis.window.TBT_CATALOG_ENDPOINT = undefined;
  globalThis.window.TBT_NETWORK_ENDPOINT = undefined;
  fresh(['Nocturno 808.wav']);
  assert.equal(catalog.suggestAfterMaster(), false);
  assert.equal(ids.get('catalogDialog').open, false);
  assert.equal(ids.get('catalogNudgeBody').textContent, '');
  await ids.get('catalogOpen').click();
  assert.equal(ids.get('catalogDialog').open, true);
  assert.match(ids.get('catalogNudgeBody').textContent, /Guarda «Nocturno 808\.wav» en tu catálogo/);
  assert.match(ids.get('catalogNudgeBody').textContent, /nada de tu audio sale del navegador/);
  assert.ok(!ids.get('catalogNudgeBody').textContent.includes('sala de escucha'));
  assert.equal(ids.get('catalogNudgeFrom').textContent, 'The Blunt Tapes · Catálogo de este equipo');
  assert.deepEqual(chips(), ['Nocturno 808']);
  ids.get('catalogDialog').open = false;
  globalThis.window.location = { hostname: 'tbt-mastering.vercel.app' };
  globalThis.window.TBT_CATALOG_ENDPOINT = CATALOG_URL;
  globalThis.window.TBT_NETWORK_ENDPOINT = NETWORK_URL;
});

test('al terminar el master se abre la sugerencia con la lista recien masterizada', async () => {
  fresh(['Uno.wav', 'Dos.wav', 'Tres.wav', 'Cuatro.wav']);
  await srv.settle();
  assert.equal(catalog.suggestAfterMaster(), true);
  assert.equal(ids.get('catalogDialog').open, true);
  assert.match(ids.get('catalogNudgeBody').textContent, /Master terminado\. Agrega tu lista de 4 pistas/);
  assert.match(ids.get('catalogNudgeBody').textContent, /Spotify y YouTube/);
  assert.match(ids.get('catalogNudgeBody').textContent, /10 s del original y del master/);
  assert.equal(ids.get('catalogNudgeList').hidden, false);
  assert.equal(ids.get('catalogNudgeFrom').textContent, 'The Blunt Tapes · Sala de escucha');
  assert.deepEqual(chips(), ['Uno', 'Dos', 'Tres', '+1']);
  assert.equal(ids.get('catalogToggle').disabled, false);
  assert.equal(ids.get('catalogNudgeLater').listeners.click instanceof Function, true);
});

test('una sola pista se nombra en la sugerencia y acepta entradas sueltas', async () => {
  fresh(['Cierre.wav'], { flat: true });
  await srv.settle();
  assert.equal(catalog.suggestAfterMaster(), true);
  assert.match(ids.get('catalogNudgeBody').textContent, /Agrega «Cierre\.wav»/);
  assert.deepEqual(chips(), ['Cierre']);
});

test('no se ofrece lo que ya está publicado ni mientras el motor trabaja', async () => {
  fresh(['Uno.wav']);
  await srv.settle();
  fillArtist('Mr. Pablunt', 'https://open.spotify.com/artist/abc123', '');
  await ids.get('catalogToggle').click();
  await srv.settle();
  assert.equal(ids.get('catalogDialog').open, false);
  assert.equal(catalog.suggestAfterMaster(), false, 'la pista ya publicada no se vuelve a ofrecer');
  ids.get('catalogDialog').open = false;
  startBatch(['Otra pista.wav'], { busy: true });
  assert.equal(catalog.suggestAfterMaster(), false, 'con el motor ocupado no se interrumpe');
  startBatch(['Otra pista.wav']);
  assert.equal(catalog.suggestAfterMaster(), true, 'en cuanto hay master entregado, sí');
});

test('dos «Ahora no» callan la sugerencia y publicar la reactiva', async () => {
  fresh(['Uno.wav']);
  await srv.settle();
  await ids.get('catalogNudgeLater').click();
  assert.equal(ids.get('catalogDialog').open, false);
  assert.equal(dismissals(), 1);
  assert.match(ids.get('catalogHint').textContent, /«Añadir al catálogo» sigue disponible/);
  assert.equal(ids.get('catalogHint').hidden, false, 'el aviso se ve en la sección con la ventana cerrada');
  assert.equal(ids.get('catalogDialogHint').textContent, ids.get('catalogHint').textContent, 'la ventana abierta lee el mismo aviso');
  assert.equal(catalog.suggestAfterMaster(), true, 'aun con un rechazo se sigue ofreciendo');
  await ids.get('catalogNudgeLater').click();
  assert.equal(dismissals(), 2);
  assert.equal(catalog.suggestAfterMaster(), false, 'dos rechazos y la sugerencia se calla');
  fillArtist('Mr. Pablunt', '', 'https://youtube.com/@tbt');
  await ids.get('catalogOpen').click();
  await ids.get('catalogToggle').click();
  await srv.settle();
  assert.equal(dismissals(), 0, 'publicar vuelve a abrir la puerta');
  startBatch(['Dos.wav']);
  assert.equal(catalog.suggestAfterMaster(), true, 'con el contador limpio se ofrece la siguiente pista');
});

test('la sugerencia se cuenta en la bitácora y no publica nada por si sola', async () => {
  const posted = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (init?.method === 'POST') posted.push(url);
    return real(url, init);
  };
  fresh(['Uno.wav']);
  await srv.settle();
  assert.equal(catalog.suggestAfterMaster(), true);
  assert.deepEqual(events.map((row) => row[0]), ['catalog_nudge']);
  assert.equal(events[0][1].data.tracks, 1);
  await ids.get('catalogNudgeLater').click();
  assert.deepEqual(events.map((row) => row[0]), ['catalog_nudge', 'catalog_nudge_later']);
  assert.equal(events[1][1].data.dismissals, 1);
  assert.deepEqual(posted, [], 'la sugerencia solo muestra: no escribe en el servidor');
  globalThis.fetch = real;
});

test('processing.js dispara la sugerencia al entregar el master', async () => {
  const source = await readFile(new URL('../js/app/processing.js', import.meta.url), 'utf8');
  assert.match(source, /import \{ suggestAfterMaster \} from '\.\/catalog\.js';/);
  const hook = source.slice(source.indexOf("setNotice('');"));
  assert.match(hook, /if \(runId === state\.runId\) suggestAfterMaster\(\);/);
});

test('cada nudo que escribe el catálogo existe en el HTML', async () => {
  const source = await readFile(new URL('../js/app/catalog.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const used = [...new Set([...source.matchAll(/\$\('([A-Za-z0-9_]+)'\)/g)].map((match) => match[1]))];
  const missing = used.filter((id) => !html.includes(`id="${id}"`));
  assert.ok(used.length >= 20, 'el catálogo escribe en más de veinte nudos');
  assert.deepEqual(missing, [], `nudos sin elemento: ${missing.join(', ')}`);
});
