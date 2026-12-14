import { test } from 'node:test';
import assert from 'node:assert/strict';

function makeNode(tag = 'div') {
  const node = {
    tag,
    id: '',
    className: '',
    hidden: false,
    disabled: false,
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

for (const id of ['catalogToggle', 'catalogNote', 'catalogHint', 'catalogTitle', 'catalogLead', 'catalogList', 'catalogEmpty', 'catalogCount']) {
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

let events = [];
catalog.initCatalog({ track: (kind, fields) => events.push([kind, fields]) });

test('en el equipo la seccion se presenta como catalogo local', () => {
  assert.equal(ids.get('catalogTitle').textContent, 'Catálogo de este equipo');
  assert.match(ids.get('catalogLead').textContent, /en este equipo/);
});

test('el boton de entrega se activa solo cuando hay master', () => {
  state.processed = null;
  catalog.syncCatalogUi();
  assert.equal(ids.get('catalogToggle').disabled, true);
  assert.equal(ids.get('catalogToggle').getAttribute('aria-pressed'), 'false');
  ready();
  assert.equal(ids.get('catalogToggle').disabled, false);
  assert.equal(ids.get('catalogToggle').textContent, 'Añadir al catálogo');
  assert.match(ids.get('catalogNote').textContent, /solo el título y las medidas/);
});

test('anadir mete la cancion en la lista y en el almacenamiento', async () => {
  mem.clear();
  ids.get('catalogList').replaceChildren();
  catalog.initCatalog({ track: (kind, fields) => events.push([kind, fields]) });
  ready();
  await ids.get('catalogToggle').click();
  const stored = catalog.localCatalog();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].title, 'Nocturno 808.wav');
  assert.equal(stored[0].tone, 'Grave');
  assert.equal(stored[0].stats.lufs, -9.6);
  assert.equal(stored[0].stats.true_peak, -1.05);
  assert.equal(ids.get('catalogList').children.length, 1);
  assert.equal(ids.get('catalogEmpty').hidden, true);
  assert.equal(ids.get('catalogCount').textContent, '1');
  assert.equal(ids.get('catalogToggle').getAttribute('aria-pressed'), 'true');
  assert.equal(ids.get('catalogToggle').textContent, 'En el catálogo · quitar');
  assert.deepEqual(events.map((row) => row[0]), ['catalog_add']);
});

test('quitar y volver a añadir no duplica la fila', async () => {
  ready();
  await ids.get('catalogToggle').click();
  assert.equal(catalog.localCatalog().length, 0);
  assert.equal(ids.get('catalogList').children.length, 0);
  assert.equal(ids.get('catalogEmpty').hidden, false);
  await ids.get('catalogToggle').click();
  assert.equal(catalog.localCatalog().length, 1);
  await ids.get('catalogToggle').click();
  assert.equal(catalog.localCatalog().length, 0);
  assert.deepEqual(events.map((row) => row[0]).slice(1), ['catalog_remove', 'catalog_add', 'catalog_remove']);
});

test('el boton ignora la pista cuando no tiene nombre util', async () => {
  mem.clear();
  state.track = { ...track, name: 'https://spam.mx' };
  catalog.syncCatalogUi();
  assert.equal(ids.get('catalogToggle').disabled, true);
  state.track = track;
});

test('en el sitio compartido el alta se envia con el contrato del servidor', async () => {
  mem.clear();
  ids.get('catalogList').replaceChildren();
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
            preset: sent.preset,
            tone: sent.tone,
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
  await ids.get('catalogToggle').click();
  const post = calls.find((call) => call.init?.method === 'POST');
  assert.ok(post, 'no se envi6 el alta');
  assert.equal(post.url, '/functions/v1/app/api/catalog');
  const body = JSON.parse(post.init.body);
  assert.match(body.visitor_id, /^.{8,64}$/);
  assert.equal(body.title, 'Nocturno 808.wav');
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
