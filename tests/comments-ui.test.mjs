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
    __parent: null,
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return this.attrs[name] ?? null; },
    append(...kids) { for (const kid of kids) kid.__parent = this; this.children.push(...kids); },
    prepend(...kids) { for (const kid of kids) kid.__parent = this; this.children.unshift(...kids); },
    replaceChildren(...kids) { for (const kid of kids) kid.__parent = this; this.children = [...kids]; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    removeEventListener(type) { delete this.listeners[type]; },
    focus() { this.focused = true; },
    closest(selector) {
      const name = selector.startsWith('.') ? selector.slice(1) : selector;
      let current = this;
      while (current) {
        if (current.className === name || current.tag === name) return current;
        current = current.__parent;
      }
      return null;
    },
    remove() {
      const parent = this.__parent;
      if (parent) parent.children = parent.children.filter((child) => child !== this);
    },
    classList: { toggle() {}, add() {}, remove() {} },
    click() { return this.listeners.click?.({ preventDefault() {} }); },
  };
  return node;
}

const ids = new Map();
for (const id of [
  'commentsBlock', 'commentForm', 'commentAuthor', 'commentBody', 'commentSend',
  'commentChars', 'commentMsg', 'commentList', 'commentEmpty', 'commentTotal',
]) {
  const node = makeNode(id);
  node.id = id;
  ids.set(id, node);
}
const list = ids.get('commentList');
const msg = ids.get('commentMsg');

globalThis.document = {
  getElementById: (id) => ids.get(id) ?? null,
  createElement: (tag) => makeNode(tag),
};
globalThis.window = {
  location: { hostname: 'tbt-mastering.vercel.app' },
  TBT_COMMENTS_ENDPOINT: '/functions/v1/app/api/comments',
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
};

const OWN = { id: 'aaaaaaaa-0000-7000-8000-000000000001', author: 'Kit', body: 'El preset Grave le dio cuerpo al 808.', created_at: '2026-12-14T10:00:00.000Z', mine: true, can_edit: true };
const MODERATED = { id: 'aaaaaaaa-0000-7000-8000-000000000002', author: 'Ana', body: 'La voz quedo adelante sin picar.', created_at: '2026-12-13T09:00:00.000Z', mine: false, can_edit: true };
const LOCKED = { id: 'aaaaaaaa-0000-7000-8000-000000000003', author: 'Sol', body: 'Bajo y voz en su sitio.', created_at: '2026-12-12T09:00:00.000Z', mine: false, can_edit: false };

let sent = [];
let answer = { ok: true, status: 200, body: {} };

globalThis.fetch = async (url, init) => {
  if (init) {
    sent.push({ url, init });
    return { ok: answer.ok, status: answer.status, json: async () => answer.body };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, comments: [OWN, MODERATED, LOCKED] }) };
};

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function walk(node) {
  return node.children.flatMap((kid) => [kid, ...walk(kid)]);
}

function labels(node) {
  return walk(node).filter((kid) => kid.tag === 'button').map((kid) => kid.textContent);
}

function pick(node, tag, label) {
  return walk(node).find((kid) => kid.tag === tag && (label === undefined || kid.textContent === label)) ?? null;
}

const comments = await import('../js/app/comments.js');
comments.initComments();
await flush();

test('el muro pinta Editar solo donde el servidor lo autoriza', () => {
  assert.equal(list.children.length, 3);
  assert.deepEqual(labels(list.children[0]), ['Editar', 'Quitar']);
  assert.deepEqual(labels(list.children[1]), ['Editar']);
  assert.deepEqual(labels(list.children[2]), []);
});

test('Editar abre el cuadro con el texto y Cancelar lo cierra', () => {
  const card = list.children[1];
  assert.equal(pick(card, 'p').textContent, 'La voz quedo adelante sin picar.');
  pick(card, 'button', 'Editar').click();
  const field = pick(card, 'textarea');
  assert.ok(field, 'el cuadro de edicion debe existir');
  assert.equal(field.value, 'La voz quedo adelante sin picar.');
  assert.equal(field.maxLength, 400);
  assert.equal(field.focused, true);
  assert.equal(pick(card, 'p'), null);
  pick(card, 'button', 'Cancelar').click();
  assert.equal(pick(card, 'p').textContent, 'La voz quedo adelante sin picar.');
  assert.equal(pick(card, 'textarea'), null);
});

test('Guardar manda el contrato de edicion y pinta lo que devuelve el servidor', async () => {
  sent = [];
  answer = { ok: true, status: 200, body: { ok: true, id: MODERATED.id, body: 'La voz quedo adelante, limpia.' } };
  const card = list.children[1];
  pick(card, 'button', 'Editar').click();
  pick(card, 'textarea').value = '  La voz   quedo\nadelante, limpia.  ';
  pick(card, 'button', 'Guardar').click();
  await flush();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, '/functions/v1/app/api/comments/edit');
  assert.equal(sent[0].init.method, 'POST');
  const payload = JSON.parse(sent[0].init.body);
  assert.equal(payload.id, MODERATED.id);
  assert.equal(typeof payload.visitor_id, 'string');
  assert.equal(payload.body, 'La voz quedo adelante, limpia.');
  assert.equal(pick(card, 'p').textContent, 'La voz quedo adelante, limpia.');
  assert.equal(pick(card, 'textarea'), null);
  assert.equal(msg.textContent, 'Comentario actualizado.');
});

test('un texto corto o con enlace no sale del navegador', async () => {
  sent = [];
  const card = list.children[1];
  pick(card, 'button', 'Editar').click();
  const field = pick(card, 'textarea');
  field.value = 'abc';
  pick(card, 'button', 'Guardar').click();
  await flush();
  assert.equal(sent.length, 0);
  assert.equal(msg.textContent, 'Escribe al menos 4 caracteres.');
  assert.ok(pick(card, 'textarea'), 'el cuadro debe seguir abierto');
  field.value = 'mira https://ejemplo.com';
  pick(card, 'button', 'Guardar').click();
  await flush();
  assert.equal(sent.length, 0);
  assert.equal(msg.textContent, 'Sin enlaces: cuenta nada mas como te fue.');
  pick(card, 'button', 'Cancelar').click();
});

test('si el servidor rechaza, el cuadro queda abierto con lo escrito', async () => {
  sent = [];
  answer = { ok: false, status: 404, body: { ok: false, error: 'not_found' } };
  const card = list.children[0];
  pick(card, 'button', 'Editar').click();
  pick(card, 'textarea').value = 'texto corregido';
  pick(card, 'button', 'Guardar').click();
  await flush();
  assert.equal(sent.length, 1);
  assert.equal(msg.textContent, 'No se pudo actualizar. Intenta de nuevo.');
  assert.equal(pick(card, 'textarea').value, 'texto corregido');
  assert.equal(pick(card, 'button', 'Guardar').disabled, false);
  assert.equal(OWN.body, 'El preset Grave le dio cuerpo al 808.');
});
