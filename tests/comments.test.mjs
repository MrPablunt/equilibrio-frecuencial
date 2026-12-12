import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanComment, isSpam, relativeTime, COMMENT_MAX, AUTHOR_MAX } from '../js/app/comments.js';

const LF = String.fromCharCode(10);
const TAB = String.fromCharCode(9);
const messy = '  Me' + LF + 'gusta' + TAB + 'el  master' + LF;

test('cleanComment aplana el texto y colapsa los espacios', () => {
  assert.equal(cleanComment(messy, 400), 'Me gusta el master');
});

test('cleanComment recorta al maximo sin dejar saltos', () => {
  const out = cleanComment('a'.repeat(COMMENT_MAX + 40) + LF, COMMENT_MAX);
  assert.equal(out.length, COMMENT_MAX);
  assert.equal(out.includes(LF), false);
});

test('cleanComment ignora lo que no es texto', () => {
  assert.equal(cleanComment(null, 400), '');
  assert.equal(cleanComment('   ', 400), '');
});

test('isSpam rechaza enlaces, correos y usuarios de redes', () => {
  assert.equal(isSpam('mira https://ejemplo.com'), true);
  assert.equal(isSpam('nombre@dominio.com'), true);
  assert.equal(isSpam('www.pagina.mx'), true);
  assert.equal(isSpam('t.me/miusuario'), true);
});

test('isSpam deja pasar un testimonio normal', () => {
  assert.equal(isSpam('El preset Grave le dio cuerpo al 808 sin ensuciar la voz.'), false);
  assert.equal(isSpam('Me ayudo mucho, 10/10'), false);
});

test('relativeTime usa unidades cortas', () => {
  const now = Date.parse('2026-12-12T12:00:00.000Z');
  assert.equal(relativeTime('2026-12-12T11:59:30.000Z', now), 'hace un momento');
  assert.equal(relativeTime('2026-12-12T11:57:00.000Z', now), 'hace 3 min');
  assert.equal(relativeTime('2026-12-12T09:00:00.000Z', now), 'hace 3 h');
  assert.equal(relativeTime('2026-12-09T12:00:00.000Z', now), 'hace 3 d');
  assert.equal(relativeTime('2026-12-05T12:00:00.000Z', now), '5 dic');
  assert.equal(relativeTime('sin-fecha', now), '');
});

test('Los limites del cliente coinciden con el servidor', () => {
  assert.equal(COMMENT_MAX, 400);
  assert.equal(AUTHOR_MAX, 24);
});
