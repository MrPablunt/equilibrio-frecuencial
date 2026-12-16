import { test } from 'node:test';
import assert from 'node:assert/strict';
import { application, OWNER_ID } from '../../site/functions/routes.mjs';
import { BackendError, fakeDb, makeCaller } from './backend-fakes.mjs';

const db = fakeDb(['site_comments']);
const handler = application({ db, BackendError });
const call = makeCaller(handler, 'https://tbtmasteringbot.example/functions/v1/app');

const OWNER = { id: OWNER_ID };
const MINE = 'visitante-anonimo-1';
const OTHER = 'visitante-anonimo-2';
const MINE_ID = '01a27399-0000-7000-8000-000000000101';
const OTHER_ID = '01a27399-0000-7000-8000-000000000102';

db.tables.site_comments.push(
  { id: MINE_ID, visitor_id: MINE, author: 'Kit', body: 'El preset Grave le dio cuerpo al 808.', created_at: '2026-12-14T10:00:00.000Z' },
  { id: OTHER_ID, visitor_id: OTHER, author: 'Ana', body: 'La voz quedo adelante sin picar.', created_at: '2026-12-13T09:00:00.000Z' },
);

const rowOf = (id) => db.tables.site_comments.find((comment) => comment.id === id);
const edit = (body, user) => call('/api/comments/edit', { method: 'POST', body, user });

test('el dueño edita un comentario ajeno y solo cambia el texto', async () => {
  const res = await edit({ id: OTHER_ID, body: 'La voz quedo adelante sin picar.' }, OWNER);
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.id, OTHER_ID);
  const row = rowOf(OTHER_ID);
  assert.equal(row.visitor_id, OTHER);
  assert.equal(row.author, 'Ana');
  assert.equal(row.created_at, '2026-12-13T09:00:00.000Z');
});

test('el autor edita el suyo sin sesion de dueño', async () => {
  const res = await edit({ visitor_id: MINE, id: MINE_ID, body: 'El preset Grave le saco el 808.' });
  assert.equal(res.status, 200);
  assert.equal(rowOf(MINE_ID).body, 'El preset Grave le saco el 808.');
});

test('un visitante no toca el comentario de otra persona', async () => {
  const before = db.writes;
  const res = await edit({ visitor_id: MINE, id: OTHER_ID, body: 'texto ajeno' });
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'not_found');
  assert.equal(rowOf(OTHER_ID).body, 'La voz quedo adelante sin picar.');
  assert.equal(db.writes, before);
});

test('la ruta nueva responde igual que una inexistente sin id valido', async () => {
  assert.equal((await edit({ id: 'no-es-un-uuid', body: 'cambio' }, OWNER)).body.error, 'invalid_input');
  assert.equal((await edit({ body: 'cambio' }, OWNER)).body.error, 'invalid_input');
  assert.equal((await edit({ id: OTHER_ID }, OWNER)).body.error, 'invalid_comment');
  const gone = '01a27399-0000-7000-8000-000000000999';
  assert.equal((await edit({ id: gone, body: 'cambio' }, OWNER)).status, 404);
});

test('el texto editado pasa las mismas reglas que al publicar', async () => {
  assert.equal((await edit({ id: OTHER_ID, body: 'abc' }, OWNER)).body.error, 'invalid_comment');
  assert.equal((await edit({ id: OTHER_ID, body: '   ' }, OWNER)).body.error, 'invalid_comment');
  assert.equal((await edit({ id: OTHER_ID, body: 'mira https://ejemplo.com' }, OWNER)).body.error, 'invalid_comment');
  assert.equal(rowOf(OTHER_ID).body, 'La voz quedo adelante sin picar.');
  const flat = await edit({ id: OTHER_ID, body: '  Maestro\nlimpio   y  claro  ' }, OWNER);
  assert.equal(flat.body.body, 'Maestro limpio y claro');
  const long = await edit({ id: OTHER_ID, body: 'a'.repeat(600) }, OWNER);
  assert.equal(long.body.body.length, 400);
});

test('el texto se aplana antes de guardarse', async () => {
  await edit({ id: OTHER_ID, body: 'una' + String.fromCharCode(10) + 'linea' }, OWNER);
  assert.equal(rowOf(OTHER_ID).body.includes(String.fromCharCode(10)), false);
});

test('la lista dice quien puede editar cada comentario', async () => {
  const owner = await call(`/api/comments?visitor_id=${MINE}`, { user: OWNER });
  assert.equal(owner.status, 200);
  assert.equal(owner.body.comments.every((comment) => comment.can_edit), true);
  const mine = owner.body.comments.find((comment) => comment.id === MINE_ID);
  assert.equal(mine.mine, true);
  const visitor = await call(`/api/comments?visitor_id=${MINE}`);
  const byMine = visitor.body.comments.find((comment) => comment.id === MINE_ID);
  const byOther = visitor.body.comments.find((comment) => comment.id === OTHER_ID);
  assert.equal(byMine.can_edit, true);
  assert.equal(byOther.can_edit, false);
  assert.equal(byOther.mine, false);
  const anonimo = await call('/api/comments');
  assert.equal(anonimo.body.comments.every((comment) => comment.can_edit === false), true);
  assert.equal(anonimo.body.comments.every((comment) => 'visitor_id' in comment === false), true);
});
