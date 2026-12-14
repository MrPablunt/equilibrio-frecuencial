import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const mem = new Map();
globalThis.window = {
  location: { hostname: 'localhost' },
  localStorage: {
    getItem: (key) => (mem.has(key) ? mem.get(key) : null),
    setItem: (key, value) => { mem.set(key, String(value)); },
    removeItem: (key) => { mem.delete(key); },
  },
};

const {
  CATALOG_KEY, LOCAL_MAX, TITLE_MAX, ARTIST_MAX, LINK_MAX, LINK_KEYS, LINK_HOSTS, linkKind,
  cleanTitle, cleanArtist, cleanLink, cleanLinks, fmtDate, trackSignature, statsFor,
  localCatalog, addLocal, removeLocal,
} = await import('../js/app/catalog.js');
const { state } = await import('../js/app/state.js');
const { AB_SECONDS } = await import('../js/app/abclip.js');

const LF = String.fromCharCode(10);

test('cleanTitle aplana el nombre y quita espacios sobrantes', () => {
  assert.equal(cleanTitle('  808' + LF + 'caido   ' + String.fromCharCode(9) + 'mix '), '808 caido mix');
});

test('cleanTitle respeta el limite del servidor', () => {
  assert.equal(TITLE_MAX, 90);
  assert.equal(cleanTitle('c'.repeat(140)).length, 90);
  assert.equal(cleanTitle(null), '');
  assert.equal(cleanTitle('   '), '');
});

test('cleanTitle rechaza lo que huele a publicidad', () => {
  assert.equal(cleanTitle('mi mix https://soundcloud.com/x'), '');
  assert.equal(cleanTitle('escríbeme a t.me/usuario'), '');
  assert.equal(cleanTitle('www.tbtmaster.com'), '');
});

test('trackSignature sella el master sin depender del id', () => {
  const a = trackSignature({ title: 'Nocturno 2', stats: { lufs: -9.5, true_peak: -1.02, lra: 7.1, channels: 2 } });
  const b = trackSignature({ title: '  NOCTURNO  2 ', stats: { lufs: -9.5, true_peak: -1.02, lra: 7.1, channels: 2 } });
  assert.equal(a, b);
  const c = trackSignature({ title: 'Nocturno 2', stats: { lufs: -11.2, true_peak: -1.02, lra: 7.1, channels: 2 } });
  assert.notEqual(a, c);
});

test('statsFor solo guarda las medidas conocidas y redondeadas', () => {
  state.reference = null;
  const track = {
    name: 'demo.wav',
    sampleRate: 44100,
    bitDepth: 24,
    channels: [1, 2],
    duration: 213.456,
    analysis: { lufs: -19.837 },
  };
  const processed = {
    analysis: { lufs: -9.54, truePeak: -1.023, lra: 7.06 },
    appliedLufs: -9.5,
    requestedLufs: -9.5,
    adapted: false,
    limiter: { maxGrDb: 6.18 },
    kick: { maxDuck: 2.41 },
    glue: { maxGr: 3.02 },
  };
  const stats = statsFor(track, processed, { entries: [1, 2] });
  assert.deepEqual(stats, {
    lufs: -9.54,
    lufs_in: -19.84,
    true_peak: -1.02,
    lra: 7.06,
    applied_lufs: -9.5,
    requested_lufs: -9.5,
    max_gr_db: 6.18,
    kick_duck_db: 2.41,
    glue_gr_db: 3.02,
    sample_rate: 44100,
    bit_depth: 24,
    channels: 2,
    duration_s: 213.46,
    batch_size: 2,
    adapted: false,
    reference: false,
  });
});

test('statsFor ignora lo que no es un numero finito', () => {
  state.reference = true;
  const stats = statsFor(
    { sampleRate: 48000, channels: [1], duration: Infinity, analysis: {} },
    { analysis: { lufs: NaN, truePeak: -0.9 }, limiter: {}, kick: null, glue: null },
    null,
  );
  assert.equal(stats.true_peak, -0.9);
  assert.equal('lufs' in stats, false);
  assert.equal('duration_s' in stats, false);
  assert.equal(stats.reference, true);
  state.reference = null;
});

test('el catalogo local guarda, evita duplicados y deja quitar', () => {
  mem.clear();
  assert.deepEqual(localCatalog(), []);
  const entry = { key: 'a|1', title: 'Tha Blunt', tone: 'Grave', stats: { lufs: -9.4 } };
  addLocal({ ...entry, created_at: '2026-12-14T00:00:00.000Z' });
  addLocal({ ...entry, created_at: '2026-12-14T00:05:00.000Z' });
  addLocal({ key: 'b|2', title: 'Otra', tone: 'Clara', stats: { lufs: -11 }, created_at: '2026-12-14T00:06:00.000Z' });
  const list = localCatalog();
  assert.equal(list.length, 2);
  assert.equal(list[0].key, 'b|2');
  assert.equal(JSON.parse(mem.get(CATALOG_KEY)).length, 2);
  removeLocal('b|2');
  assert.deepEqual(localCatalog().map((row) => row.key), ['a|1']);
});

test('el catalogo local no pasa del maximo', () => {
  mem.clear();
  for (let i = 0; i < LOCAL_MAX + 12; i++) {
    addLocal({ key: `k${i}`, title: `Pista ${i}`, stats: {}, created_at: '2026-12-14T00:00:00.000Z' });
  }
  assert.equal(localCatalog().length, LOCAL_MAX);
  assert.equal(localCatalog()[0].key, `k${LOCAL_MAX + 11}`);
});

test('fmtDate usa unidades cortas', () => {
  const now = Date.parse('2026-12-14T12:00:00.000Z');
  assert.equal(fmtDate('2026-12-14T11:59:30.000Z', now), 'ahora');
  assert.equal(fmtDate('2026-12-14T11:40:00.000Z', now), 'hace 20 min');
  assert.equal(fmtDate('2026-12-14T09:00:00.000Z', now), 'hace 3 h');
  assert.equal(fmtDate('2026-12-09T12:00:00.000Z', now), '9 dic');
  assert.equal(fmtDate('sin-fecha', now), '');
});

const serverSrc = await readFile(new URL('../../site/functions/routes.mjs', import.meta.url), 'utf8');
const telemetrySrc = await readFile(new URL('../js/app/telemetry.js', import.meta.url), 'utf8');

test('borrar mis datos tambien olvida la decision de pertenecer', () => {
  assert.match(telemetrySrc, /const MEMBER_KEY = 'tbt\.network\.membership\.v1'/);
  const block = telemetrySrc.match(/export async function deleteMyData\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(block, /writeJson\(MEMBER_KEY, null\)/);
});

test('el cliente manda exactamente lo que el servidor acepta', () => {
  assert.equal(TITLE_MAX, Number(serverSrc.match(/const TRACK_TITLE_MAX = (\d+)/)[1]));
  const block = serverSrc.match(/const TRACK_STAT_KEYS = new Set\(\[([\s\S]*?)\]\);/)[1];
  const serverKeys = [...block.matchAll(/'([a-z_]+)'/g)].map((found) => found[1]).sort();
  state.reference = false;
  const clientKeys = Object.keys(statsFor(
    { sampleRate: 44100, bitDepth: 24, channels: [1, 2], duration: 180, analysis: { lufs: -20 } },
    { analysis: { lufs: -9.5, truePeak: -1, lra: 7 }, appliedLufs: -9.5, requestedLufs: -9.5, limiter: { maxGrDb: 6 }, kick: { maxDuck: 2 }, glue: { maxGr: 3 } },
    { entries: [1] },
  )).sort();
  assert.deepEqual(clientKeys, serverKeys);
});

test('los eventos del catalogo estan registrados en el servidor', () => {
  const kinds = serverSrc.match(/const EVENT_KINDS = new Set\(\[([\s\S]*?)\]\);/)[1];
  assert.match(kinds, /'catalog_add'/);
  assert.match(kinds, /'catalog_remove'/);
  assert.match(kinds, /'catalog_media'/);
  assert.match(kinds, /'network_join'/);
  assert.match(kinds, /'network_leave'/);
});

test('el fragmento A/B cabe en lo que el servidor admite', async () => {
  const clientSrc = await readFile(new URL('../js/app/abclip.js', import.meta.url), 'utf8');
  assert.ok(AB_SECONDS <= Number(serverSrc.match(/const AB_SECONDS_MAX = (\d+)/)[1]));
  assert.match(clientSrc, /const MIME_CANDIDATES = \[([\s\S]*?)\];/);
  const serverMimes = serverSrc.match(/const AB_MIMES = new Set\(\[([^\]]*)\]\);/)[1];
  const containers = [...serverMimes.matchAll(/'audio\/([a-z0-9]+)'/g)].map((found) => found[1]);
  for (const candidate of [...clientSrc.match(/const MIME_CANDIDATES = \[([\s\S]*?)\];/)[1].matchAll(/'audio\/([a-z0-9]+)/g)]) {
    assert.equal(containers.includes(candidate[1]), true, candidate[1]);
  }
  const bitrate = Number(clientSrc.match(/const BITRATE = (\d+)/)[1]);
  const worstBytes = Math.ceil((bitrate / 8) * AB_SECONDS);
  const maxBytes = Number(serverSrc.match(/const AB_MAX_BYTES = (\d+) \* 1024/)[1]) * 1024;
  assert.ok(worstBytes < maxBytes, `10 s a ${bitrate} bps no caben en ${maxBytes} bytes`);
});

test('el servidor exige pertenecer antes de publicar en la red', () => {
  assert.match(serverSrc, /const MEMBER_SOURCES = new Set\(\[([^\]]*)\]\);/);
  const sources = serverSrc.match(/const MEMBER_SOURCES = new Set\(\[([^\]]*)\]\);/)[1];
  assert.deepEqual([...sources.matchAll(/'([a-z_]+)'/g)].map((found) => found[1]).sort(), ['deliver', 'section']);
  assert.match(serverSrc, /if \(!member \|\| member\.state !== 'in'\) fail\('consent_required', 403\)/);
  assert.match(serverSrc, /path === '\/api\/network' && request\.method === 'GET'/);
  assert.match(serverSrc, /path === '\/api\/network\/join' && request\.method === 'POST'/);
  assert.match(serverSrc, /path === '\/api\/network\/leave' && request\.method === 'POST'/);
});

test('salir de la red y borrar mis datos purgan la membresia', () => {
  assert.match(serverSrc, /db\.from\('site_members'\)\.delete\(\)\.eq\('visitor_id', body\.visitor_id\)/);
  assert.match(serverSrc, /members_deleted: members\?\.length \?\? 0/);
  assert.match(serverSrc, /await setMember\(body\.visitor_id, 'out', 'section'\)/);
  assert.match(serverSrc, /ok: true, state: 'out', tracks_deleted/);
});

test('cleanArtist aplana el nombre y respeta el limite del servidor', () => {
  assert.equal(ARTIST_MAX, Number(serverSrc.match(/const TRACK_ARTIST_MAX = (\d+)/)[1]));
  assert.equal(cleanArtist('  Tha   Blunt\nTapes '), 'Tha Blunt Tapes');
  assert.equal(cleanArtist('p'.repeat(140)).length, ARTIST_MAX);
  assert.equal(cleanArtist('escríbeme a t.me/usuario'), '');
  assert.equal(cleanArtist(null), '');
});

test('cleanLink solo deja https de Spotify y YouTube', () => {
  assert.equal(LINK_MAX, Number(serverSrc.match(/const TRACK_URL_MAX = (\d+)/)[1]));
  assert.deepEqual(LINK_KEYS, ['spotify', 'youtube']);
  const serverBlock = serverSrc.match(/const LINK_HOSTS = \{([\s\S]*?)\n\};/)[1];
  for (const kind of LINK_KEYS) {
    const line = serverBlock.match(new RegExp(`${kind}: new Set\\(\\[([^\\]]*)\\]`))[1];
    const serverHosts = [...line.matchAll(/'([^']+)'/g)].map((found) => found[1]);
    assert.deepEqual([...LINK_HOSTS[kind]].sort(), serverHosts.sort(), kind);
  }
  assert.equal(cleanLink('spotify', ' https://open.spotify.com/intl-es/artist/abc?si=7 '), 'https://open.spotify.com/intl-es/artist/abc?si=7');
  assert.equal(cleanLink('spotify', 'http://open.spotify.com/track/abc'), '');
  assert.equal(cleanLink('spotify', 'spotify:track:abc'), '');
  assert.equal(cleanLink('spotify', 'https://open.spotify.com@evil.me/artist'), '');
  assert.equal(cleanLink('spotify', 'https://open.spotify.com:8443/track/abc'), '');
  assert.equal(cleanLink('spotify', 'javascript:alert(1)'), '');
  assert.equal(cleanLink('youtube', 'https://youtu.be/abcdEF12'), 'https://youtu.be/abcdEF12');
  assert.equal(cleanLink('youtube', 'https://music.youtube.com/watch?v=abc'), 'https://music.youtube.com/watch?v=abc');
  assert.equal(cleanLink('youtube', 'https://soundcloud.com/pablunt'), '');
  assert.equal(cleanLink('spotify', 'https://youtube.com/watch?v=abc'), '');
  assert.equal(cleanLink('youtube', 'x'.repeat(300)), '');
});

test('cleanLinks guarda solo los enlaces validos', () => {
  assert.deepEqual(cleanLinks({ spotify: 'https://open.spotify.com/artist/a', youtube: 'mal' }), { spotify: 'https://open.spotify.com/artist/a' });
  assert.equal(cleanLinks({}), null);
  assert.equal(cleanLinks(null), null);
  assert.equal(cleanLinks(['https://open.spotify.com/artist/a']), null);
  assert.deepEqual(cleanLinks({ spotify: 'https://open.spotify.com/artist/a', tiktok: 'https://tiktok.com/@a' }), { spotify: 'https://open.spotify.com/artist/a' });
  assert.deepEqual(cleanLinks({ spotify: 'https://youtu.be/abc', youtube: '' }), { youtube: 'https://youtu.be/abc' });
  assert.equal(linkKind('https://open.spotify.com/track/a'), 'spotify');
  assert.equal(linkKind('https://drive.google.com/x'), null);
});

test('el servidor valida artista y enlaces antes de insertar', () => {
  assert.match(serverSrc, /fail\('invalid_artist', 400\)/);
  assert.match(serverSrc, /fail\('invalid_link', 400\)/);
  assert.match(serverSrc, /\.select\('id,title,artist,preset,tone,links,stats,ab,created_at,visitor_id'\)/);
  assert.match(serverSrc, /const row = \{[\s\S]*?artist,[\s\S]*?links,[\s\S]*?stats,/);
  assert.match(serverSrc, /function linkKind\(value\)/);
});

