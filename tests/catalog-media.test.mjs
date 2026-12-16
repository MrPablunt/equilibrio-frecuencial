import { test } from 'node:test';
import assert from 'node:assert/strict';
import { application } from '../../site/functions/routes.mjs';
import { BackendError, fakeDb, makeCaller } from './backend-fakes.mjs';

const db = fakeDb(['site_members', 'site_tracks']);
const handler = application({ db, BackendError });
const VISITOR = 'visitante-anonimo-1';
const OTHER = 'visitante-anonimo-2';
const TRACK_ID = '01a27399-0000-7000-8000-000000000000';
const BASE = 'https://tbtmasteringbot.example/functions/v1/app';
const call = makeCaller(handler, BASE);

function joinMember(visitor) {
  db.tables.site_members.push({
    id: `m-${visitor}`,
    visitor_id: visitor,
    state: 'in',
    source: 'deliver',
    decided_at: new Date().toISOString(),
  });
}

function addTrack(visitor, id) {
  db.tables.site_tracks.push({
    id,
    visitor_id: visitor,
    title: 'Nocturno 808.wav',
    artist: 'Mr. Pablunt',
    preset: 'grave',
    tone: 'Grave',
    links: null,
    stats: { lufs: -9.6 },
    ab: null,
    original_clip: null,
    master_clip: null,
    created_at: new Date().toISOString(),
  });
}

const WAV = Buffer.from('webm-falso-de-prueba');
const CLIP = WAV.toString('base64');

// Una sola fila comparte todas las pruebas: cambia el estado, no la pista.
addTrack(VISITOR, TRACK_ID);

test('sin consentimiento el fragmento no se acepta', async () => {
  const res = await call('/api/catalog/media', {
    method: 'POST',
    body: { visitor_id: VISITOR, id: TRACK_ID, side: 'original', mime: 'audio/webm', seconds: 10, data: CLIP },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error, 'consent_required');
});

test('un miembro sube los dos lados y la ficha los describe', async () => {
  joinMember(VISITOR);
  for (const side of ['original', 'master']) {
    const res = await call('/api/catalog/media', {
      method: 'POST',
      body: { visitor_id: VISITOR, id: TRACK_ID, side, mime: 'audio/webm;codecs=opus', seconds: 10, data: CLIP },
    });
    assert.equal(res.status, 200, side);
    assert.equal(res.body.ok, true);
  }
  const row = db.tables.site_tracks.find((track) => track.id === TRACK_ID);
  assert.deepEqual(row.ab, {
    seconds: 10,
    original: { mime: 'audio/webm', bytes: WAV.length },
    master: { mime: 'audio/webm', bytes: WAV.length },
  });
  assert.equal(Buffer.from(row.original_clip, 'base64').equals(WAV), true);
  assert.equal(Buffer.from(row.master_clip, 'base64').equals(WAV), true);
});

test('el lado y el tipo de audio se validan antes de guardar', async () => {
  const bad = (over) => call('/api/catalog/media', {
    method: 'POST',
    body: { visitor_id: VISITOR, id: TRACK_ID, side: 'original', mime: 'audio/webm', seconds: 10, data: CLIP, ...over },
  });
  assert.equal((await bad({ side: 'karaoke' })).body.error, 'invalid_input');
  assert.equal((await bad({ side: null })).body.error, 'invalid_input');
  assert.equal((await bad({ mime: 'audio/wav' })).body.error, 'invalid_media_type');
  assert.equal((await bad({ mime: 'video/webm' })).body.error, 'invalid_media_type');
  assert.equal((await bad({ seconds: 0 })).body.error, 'invalid_input');
  assert.equal((await bad({ seconds: 31 })).body.error, 'invalid_input');
  assert.equal((await bad({ id: 'no-es-un-uuid' })).body.error, 'invalid_input');
  assert.equal((await bad({ visitor_id: 'x' })).body.error, 'invalid_input');
  assert.equal(db.tables.site_tracks.find((track) => track.id === TRACK_ID).master_clip, CLIP);
});

test('el fragmento se rechaza si no es base64 o pasa del techo', async () => {
  const bad = (data) => call('/api/catalog/media', {
    method: 'POST',
    body: { visitor_id: VISITOR, id: TRACK_ID, side: 'original', mime: 'audio/webm', seconds: 10, data },
  });
  assert.equal((await bad('!!!!no-base64!!!!')).body.error, 'invalid_clip');
  assert.equal((await bad('aGV')).body.error, 'invalid_clip');
  assert.equal((await bad('')).body.error, 'invalid_clip');
  assert.equal((await bad('A'.repeat(546140))).body.error, 'invalid_clip');
  assert.equal((await bad('A'.repeat(600 * 1024))).body.error, 'payload_too_large');
  assert.equal(db.tables.site_tracks.find((track) => track.id === TRACK_ID).original_clip, CLIP);
});

test('nadie pega un fragmento en la pista de otra persona', async () => {
  joinMember(OTHER);
  const res = await call('/api/catalog/media', {
    method: 'POST',
    body: {
      visitor_id: OTHER,
      id: TRACK_ID,
      side: 'master',
      mime: 'audio/webm',
      seconds: 10,
      data: Buffer.from('fragmento-ajeno').toString('base64'),
    },
  });
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'not_found');
  assert.equal(db.tables.site_tracks.find((track) => track.id === TRACK_ID).master_clip, CLIP);
});

test('escuchar el fragmento es publico y devuelve el binario con su contenedor', async () => {
  const res = await call(`/api/catalog/media?id=${TRACK_ID}&side=original`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'audio/webm');
  assert.equal(res.headers.get('content-length'), String(WAV.length));
  assert.equal(res.headers.get('cache-control'), 'public, max-age=86400, immutable');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(Buffer.from(Buffer.from(res.body)).equals(WAV), true);
});

test('un lado sin audio o una pista sin fragmento dan 404', async () => {
  assert.equal((await call(`/api/catalog/media?id=${TRACK_ID}&side=lado-falso`)).status, 400);
  assert.equal((await call(`/api/catalog/media?id=${TRACK_ID}&side=karaoke`)).status, 400);
  assert.equal((await call(`/api/catalog/media?id=01a27399-0000-7000-8000-000000000999&side=original`)).status, 404);
  const empty = '01a27399-0000-7000-8000-000000000111';
  addTrack(VISITOR, empty);
  assert.equal((await call(`/api/catalog/media?id=${empty}&side=master`)).status, 404);
});

test('la lista publica trae el fragmento para armar el reproductor', async () => {
  const res = await call('/api/catalog');
  assert.equal(res.status, 200);
  const row = res.body.tracks.find((track) => track.id === TRACK_ID);
  assert.equal(row.ab.seconds, 10);
  assert.equal(row.ab.master.mime, 'audio/webm');
  assert.equal('original_clip' in row, false);
  assert.equal('visitor_id' in row, false);
});
