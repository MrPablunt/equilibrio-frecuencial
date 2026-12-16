import { $ } from './format.js';
import { track, visitorId } from './telemetry.js';

export const COMMENT_MIN = 4;
export const COMMENT_MAX = 400;
export const AUTHOR_MAX = 24;

function endpoint() {
  const url = typeof window !== 'undefined' ? window.TBT_COMMENTS_ENDPOINT : null;
  if (typeof url !== 'string' || !url) return null;
  const host = window.location?.hostname ?? '';
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') return null;
  return url;
}

const SPAM = /(https?:[/][/]|www[.]|t[.]me[/]|t[.]ly[/]|discord[.](gg|me)[/]|mailto:|@[a-zA-Z0-9_-]+[.][a-zA-Z]{2,})/i;

// Espejo del filtro del servidor: aqui solo se avisa antes de enviar.
export function isSpam(text) {
  return typeof text === 'string' && SPAM.test(text);
}

export function cleanComment(value, max) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\s\u00a0\u2028\u2029]+/g, ' ')
    .trim()
    .slice(0, max);
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function relativeTime(iso, now = Date.now()) {
  const stamp = new Date(iso).getTime();
  if (Number.isNaN(stamp)) return '';
  const mins = Math.floor((now - stamp) / 60000);
  if (mins < 1) return 'hace un momento';
  if (mins < 60) return `hace ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `hace ${days} d`;
  const date = new Date(stamp);
  return `${date.getUTCDate()} ${MESES[date.getUTCMonth()]}`;
}

function message(text, kind) {
  const node = $('commentMsg');
  if (!node) return;
  node.textContent = text;
  node.classList.toggle('bad', kind === 'bad');
  node.classList.toggle('good', kind === 'good');
}

function editRow(comment, body, close) {
  const field = document.createElement('textarea');
  field.className = 'comment-input comment-edit';
  field.rows = 2;
  field.maxLength = COMMENT_MAX;
  field.setAttribute('aria-label', 'Editar el comentario');
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'control comment-save';
  save.textContent = 'Guardar';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'link-btn';
  cancel.textContent = 'Cancelar';
  const foot = document.createElement('div');
  foot.className = 'comment-edit-actions';
  foot.append(cancel, save);
  const row = document.createElement('div');
  row.className = 'comment-edit-row';
  row.append(field, foot);
  save.addEventListener('click', () => saveEdit(comment, field, body, close, save));
  cancel.addEventListener('click', close);
  return { row, field, save };
}

async function saveEdit(comment, field, bodyNode, done, button) {
  const url = endpoint();
  if (!url || button.disabled) return;
  const text = cleanComment(field.value, COMMENT_MAX);
  if (text.length < COMMENT_MIN) {
    message(`Escribe al menos ${COMMENT_MIN} caracteres.`, 'bad');
    return;
  }
  if (isSpam(text)) {
    message('Sin enlaces: cuenta nada mas como te fue.', 'bad');
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch(`${url}/edit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visitor_id: visitorId(), id: comment.id, body: text }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok) throw new Error();
    comment.body = data.body;
    bodyNode.textContent = data.body;
    done();
    message('Comentario actualizado.', 'good');
  } catch {
    button.disabled = false;
    message('No se pudo actualizar. Intenta de nuevo.', 'bad');
  }
}

function commentNode(comment) {
  const li = document.createElement('li');
  li.className = 'comment';
  const head = document.createElement('div');
  head.className = 'comment-head';
  const author = document.createElement('span');
  author.className = 'comment-author';
  author.textContent = comment.author || 'Anonimo';
  const when = document.createElement('span');
  when.className = 'comment-when';
  when.textContent = relativeTime(comment.created_at);
  head.append(author, when);
  const body = document.createElement('p');
  body.className = 'comment-body';
  body.textContent = comment.body;
  const actions = document.createElement('div');
  actions.className = 'comment-actions';
  const showText = () => li.replaceChildren(head, body, actions);
  li.append(head, body);
  if (comment.can_edit) {
    const editor = editRow(comment, body, showText);
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'link-btn';
    edit.textContent = 'Editar';
    edit.addEventListener('click', () => {
      editor.field.value = comment.body;
      editor.save.disabled = false;
      li.replaceChildren(head, editor.row);
      editor.field.focus?.();
    });
    actions.append(edit);
  }
  if (comment.mine) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'link-btn comment-remove';
    remove.textContent = 'Quitar';
    remove.addEventListener('click', () => removeComment(comment.id, remove));
    actions.append(remove);
  }
  if (actions.children.length) li.append(actions);
  return li;
}

async function removeComment(id, button) {
  const url = endpoint();
  if (!url || button.disabled) return;
  button.disabled = true;
  try {
    const response = await fetch(`${url}/delete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visitor_id: visitorId(), id }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok) throw new Error();
    button.closest('.comment')?.remove();
    message('Comentario quitado.', 'good');
  } catch {
    button.disabled = false;
    message('No se pudo quitar. Intenta de nuevo.', 'bad');
  }
  paintEmpty();
}

function paintEmpty() {
  const list = $('commentList');
  const empty = $('commentEmpty');
  if (!list || !empty) return;
  empty.hidden = list.children.length > 0;
  const total = $('commentTotal');
  if (total) total.textContent = list.children.length ? `${list.children.length}` : '';
}

async function loadComments() {
  const url = endpoint();
  const list = $('commentList');
  if (!url || !list) return;
  try {
    const response = await fetch(`${url}?visitor_id=${encodeURIComponent(visitorId())}`);
    const data = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(data?.comments)) throw new Error();
    list.replaceChildren(...data.comments.map(commentNode));
    message('');
  } catch {
    message('No se pudieron cargar los comentarios.', 'bad');
  }
  paintEmpty();
}

function updateCounter() {
  const body = $('commentBody');
  const counter = $('commentChars');
  if (!body || !counter) return;
  counter.textContent = `${body.value.length}/${COMMENT_MAX}`;
  counter.classList.toggle('bad', cleanComment(body.value, COMMENT_MAX).length < COMMENT_MIN);
}

async function submit(event) {
  event.preventDefault();
  const url = endpoint();
  const button = $('commentSend');
  const bodyInput = $('commentBody');
  const authorInput = $('commentAuthor');
  if (!url || !bodyInput || !button || button.disabled) return;
  const text = cleanComment(bodyInput.value, COMMENT_MAX);
  if (text.length < COMMENT_MIN) {
    message(`Escribe al menos ${COMMENT_MIN} caracteres.`, 'bad');
    return;
  }
  if (isSpam(text) || isSpam(authorInput?.value ?? '')) {
    message('Sin enlaces: cuenta nada mas como te fue.', 'bad');
    return;
  }
  const author = cleanComment(authorInput?.value ?? '', AUTHOR_MAX);
  button.disabled = true;
  message('Enviando…');
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visitor_id: visitorId(), author: author || null, body: text }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.comment) {
      message(data?.error === 'too_fast' || data?.error === 'daily_limit'
        ? 'Ya publicaste hace poco, espera un minuto.'
        : 'No se pudo publicar. Intenta de nuevo.', 'bad');
      button.disabled = false;
      return;
    }
    $('commentList')?.prepend(commentNode(data.comment));
    bodyInput.value = '';
    updateCounter();
    paintEmpty();
    message('Gracias: tu comentario ya esta en el muro.', 'good');
    track('comment_post', { data: { with_author: author ? 1 : 0, length: text.length } });
  } catch {
    message('No se pudo publicar. Revisa tu conexion.', 'bad');
  }
  button.disabled = false;
}

export function initComments() {
  const block = $('commentsBlock');
  if (!block) return;
  if (!endpoint()) {
    block.hidden = true;
    return;
  }
  block.hidden = false;
  const bodyInput = $('commentBody');
  const counter = $('commentChars');
  if (bodyInput && counter) bodyInput.addEventListener('input', updateCounter);
  $('commentForm')?.addEventListener('submit', submit);
  updateCounter();
  loadComments();
}
