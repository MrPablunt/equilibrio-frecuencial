import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildZip } from '../js/zip.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const JS_ROOT = join(root, 'js');
const PRODUCT = 'TBT-Mastering-Bot';
const VERSION = pkg.version;

const posix = (p) => p.split(sep).join('/');

async function collectJs(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await collectJs(full, out);
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

/* ---------- Empaquetador de modulos ES -> un unico script ---------- */

// Solo se conservan los modulos que el punto de entrada puede alcanzar.
function reachableModules(entryId, modules) {
  const seen = new Set();
  const stack = [entryId];
  const specRe = /^[ \t]*(?:import|export)[^\n]*?from\s*['"]([^'"]+)['"]/gm;
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id) || !modules.has(id)) continue;
    seen.add(id);
    specRe.lastIndex = 0;
    let match;
    while ((match = specRe.exec(modules.get(id)))) {
      const base = dirname(id) === '.' ? '' : `${dirname(id)}/`;
      const joined = posix(join(base, match[1]));
      const target = joined.startsWith('./') ? joined.slice(2) : joined;
      if (modules.has(target)) stack.push(target);
    }
  }
  return seen;
}

async function bundleJs(entryId, { prune = false } = {}) {
  const files = await collectJs(JS_ROOT);
  const modules = new Map();
  for (const file of files) {
    const id = posix(relative(JS_ROOT, file));
    const code = await readFile(file, 'utf8');
    modules.set(id, code);
  }

  if (prune) {
    const keep = reachableModules(entryId, modules);
    for (const id of [...modules.keys()]) {
      if (!keep.has(id)) modules.delete(id);
    }
  }

  const resolveFrom = (spec, fromId) => {
    const base = dirname(fromId) === '.' ? '' : `${dirname(fromId)}/`;
    const joined = posix(join(base, spec));
    const id = joined.startsWith('./') ? joined.slice(2) : joined;
    if (!modules.has(id)) throw new Error(`Modulo no encontrado: ${spec} (desde ${fromId})`);
    return id;
  };

  const parsed = new Map();
  for (const [id, code] of modules) {
    const names = [];
    const stars = [];
    let body = code;

    body = body.replace(/^import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm,
      (_, name, spec) => `const ${name} = __require(${JSON.stringify(resolveFrom(spec, id))});`);
    body = body.replace(/^import\s+\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm,
      (_, list, spec) => `const {${list.replace(/\s+as\s+/g, ': ')}} = __require(${JSON.stringify(resolveFrom(spec, id))});`);
    body = body.replace(/^import\s+['"]([^'"]+)['"];?[ \t]*$/gm,
      (_, spec) => `__require(${JSON.stringify(resolveFrom(spec, id))});`);
    body = body.replace(/^export\s+\*\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm,
      (_, spec) => {
        const target = resolveFrom(spec, id);
        stars.push(target);
        return `Object.assign(__exports, __require(${JSON.stringify(target)}));`;
      });
    body = body.replace(/^export\s+(async\s+function|function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm,
      (_, kind, name) => {
        names.push(name);
        return `${kind} ${name}`;
      });

    if (/^export\s/m.test(body)) {
      const leftover = body.match(/^export\s.*$/m);
      throw new Error(`Export sin transformar en ${id}: ${leftover[0]}`);
    }
    if (/^import\s/m.test(body)) {
      const leftover = body.match(/^import\s.*$/m);
      throw new Error(`Import sin transformar en ${id}: ${leftover[0]}`);
    }

    parsed.set(id, { body, names, stars });
  }

  const exported = (id, seen = new Set()) => {
    if (seen.has(id)) return new Set();
    seen.add(id);
    const mod = parsed.get(id);
    const out = new Set(mod.names);
    for (const star of mod.stars) {
      for (const name of exported(star, seen)) {
        if (out.has(name)) throw new Error(`Nombre exportado duplicado: ${name} (${id})`);
        out.add(name);
      }
    }
    return out;
  };
  for (const id of parsed.keys()) exported(id);

  const chunks = [];
  chunks.push('(function(){');
  chunks.push('"use strict";');
  chunks.push('var __mods = {};');
  chunks.push('var __cache = {};');
  chunks.push('function __require(id){');
  chunks.push('  if (__cache[id]) return __cache[id].exports;');
  chunks.push('  var mod = { exports: {} };');
  chunks.push('  __cache[id] = mod;');
  chunks.push('  __mods[id](mod.exports, __require);');
  chunks.push('  return mod.exports;');
  chunks.push('}');
  for (const [id, mod] of parsed) {
    const tail = mod.names.length
      ? `\n${mod.names.map((name) => `__exports.${name} = ${name};`).join('\n')}\n`
      : '\n';
    chunks.push(`__mods[${JSON.stringify(id)}] = function (__exports, __require) {${mod.body}${tail}};`);
  }
  chunks.push(`__require(${JSON.stringify(entryId)});`);
  chunks.push('})();');
  return chunks.join('\n');
}

/* ---------- Variantes de la pagina para el paquete vendido ---------- */

function stripPublicLinks(html) {
  let out = html;
  out = out.replace(/<a class="repo-card" href="https:\/\/github\.com\/MrPablunt\/[^"]*"[\s\S]*?<\/a>/,
    `<div class="repo-card">
            <span class="repo-label">Un solo archivo</span>
            <span class="repo-desc">Doble clic en TBT-Mastering-Bot.html: funciona sin internet y sin instalar nada.</span>
            <span class="repo-tag">Sin Node.js</span>
          </div>`);
  out = out.replace(/\s*<a href="https:\/\/github\.com\/MrPablunt\/[^"]*"[^>]*>Repositorio<\/a>\s*<span aria-hidden="true">·<\/span>/, '');
  // La copia vendida no enlaza al repositorio: se quitan todos los anclas al codigo publico.
  out = out.replace(/\s*<a [^>]*href="https:\/\/github\.com\/MrPablunt\/[^"]*"[^>]*>[\s\S]*?<\/a>/g, '');
  // La copia vendida no habla con ningun servidor: se quita el endpoint de datos de uso.
  out = out.replace(/\s*<script>window\.TBT_[A-Z_]+ENDPOINT[\s\S]*?<\/script>/, '');
  // El muro de comentarios tambien queda fuera: sin servidor no hay nada que listar.
  out = out.replace(/\s*<div class="support-comments"[\s\S]*?<\/div>\s*<\/section>/, '\n      </section>');
  // La pregunta de pertenecer a la red tampoco: la copia vendida no tiene red publica.
  out = out.replace(/\s*<div class="catalog-join"[\s\S]*?<div class="catalog-list"/, '\n        <div class="catalog-list"');
  // La portada social apunta al archivo que se entrega, no al dominio donde se aloja la app.
  out = out.replace(/content="https:\/\/[^"]*\/(brand\/og-image\.png)"/g, 'content="$1"');
  if (out.includes('TBT_USAGE_ENDPOINT') || out.includes('TBT_COMMENTS_ENDPOINT')
    || out.includes('TBT_CATALOG_ENDPOINT') || out.includes('TBT_NETWORK_ENDPOINT')
    || out.includes('/functions/v1/app') || out.includes('commentsBlock')
    || out.includes('catalogJoin') || /vercel\.app|qoder\.website/.test(out)) {
    throw new Error('El paquete comercial no puede incluir endpoints del sitio');
  }
  return out;
}

function inlineAssets(html, css, favicon, bundle, texts = {}, workerBundle = '', images = {}) {
  let out = html;
  out = out.replace('<link rel="stylesheet" href="styles.css">', `<style>\n${css}\n  </style>`);
  if (favicon) {
    out = out.replace('<link rel="icon" href="favicon.svg" type="image/svg+xml">',
      `<link rel="icon" href="data:image/svg+xml;base64,${favicon}" type="image/svg+xml">`);
  }
  for (const [name, uri] of Object.entries(images)) {
    out = out.split(`"${name}"`).join(`"${uri}"`);
    if (out.includes(`"${name}"`)) throw new Error(`Falta incrustar ${name} en la version de un archivo`);
  }
  const workerTag = workerBundle
    ? `<script type="text/plain" id="tbt-worker-src">\n${workerBundle.replace(/<\/script/gi, '<\\/script')}\n  </script>\n  `
    : '';
  out = out.replace('<script type="module" src="js/app.js"></script>',
    `${workerTag}<script>\n${bundle.replace(/<\/script/gi, '<\\/script')}\n  </script>`);
  for (const [name, body] of Object.entries(texts)) {
    const uri = `data:text/plain;charset=utf-8;base64,${Buffer.from(body, 'utf8').toString('base64')}`;
    out = out.split(`href="${name}"`).join(`href="${uri}"`);
  }
  return out;
}

/* ---------- Construccion ---------- */

const pkgDir = join(root, `dist/${PRODUCT}-${VERSION}`);
await rm(join(root, 'dist'), { recursive: true, force: true });
await mkdir(pkgDir, { recursive: true });

const html = await readFile(join(root, 'index.html'), 'utf8');
const cssRaw = await readFile(join(root, 'styles.css'), 'utf8');
const BRAND = join(root, 'brand');
const brandFiles = (await readdir(BRAND)).filter((name) => /\.(webp|png)$/.test(name));
const brandUris = {};
for (const name of brandFiles) {
  const data = await readFile(join(BRAND, name));
  const mime = name.endsWith('.png') ? 'image/png' : 'image/webp';
  brandUris[`brand/${name}`] = `data:${mime};base64,${data.toString('base64')}`;
}
// El logotipo oficial se queda en el paquete tal cual: solo se copian los bytes.
for (const needed of ['brand/the-blunt-tapes-logo.webp', 'brand/logo-lockup.webp', 'brand/logo-mark-square.webp', 'brand/favicon-64.webp']) {
  if (!brandUris[needed]) throw new Error(`Falta el activo de marca ${needed}`);
}

const fontFiles = (await readdir(join(root, 'fonts'))).filter((name) => name.endsWith('.woff2'));
let css = cssRaw;
for (const name of fontFiles) {
  const data = await readFile(join(root, 'fonts', name));
  const uri = `data:font/woff2;base64,${data.toString('base64')}`;
  css = css.split(`url('fonts/${name}')`).join(`url('${uri}')`);
}
if (/url\(['"]fonts\//.test(css)) throw new Error('Quedan fuentes sin incrustar en el CSS');

const bundle = await bundleJs('app.js');
const workerBundle = await bundleJs('dsp/worker.js', { prune: true });
// Lo que se quita del HTML son las asignaciones de rutas; el codigo inerte puede
// leer la variable, pero en la copia vendida nunca encuentra con que llenarla.
for (const [name, code] of [['app', bundle], ['worker', workerBundle]]) {
  if (code.includes('/functions/v1') || /window\.TBT_(USAGE|COMMENTS|CATALOG|NETWORK)_ENDPOINT\s*=[^=]/.test(code)) {
    throw new Error(`El bundle ${name} del paquete vendido incluye rutas de red`);
  }
}
const packagedHtml = stripPublicLinks(html);
// El motor en worker va incrustado tambien en la version con carpetas: asi el
// navegador lo puede crear incluso abriendo el archivo con doble clic.
const folderHtml = packagedHtml.replace('<script type="module" src="js/app.js"></script>',
  `<script type="text/plain" id="tbt-worker-src">\n${workerBundle.replace(/<\/script/gi, '<\\/script')}\n  </script>\n  <script type="module" src="js/app.js"></script>`);

await writeFile(join(pkgDir, 'index.html'), folderHtml, 'utf8');
await cp(join(root, 'styles.css'), join(pkgDir, 'styles.css'));
await cp(BRAND, join(pkgDir, 'brand'), { recursive: true });
await cp(join(root, 'js'), join(pkgDir, 'js'), { recursive: true });
await cp(join(root, 'fonts'), join(pkgDir, 'fonts'), { recursive: true });
await cp(join(root, 'server.mjs'), join(pkgDir, 'server.mjs'));
await writeFile(join(pkgDir, 'package.json'), `${JSON.stringify({
  name: 'tbt-mastering-bot',
  version: VERSION,
  private: true,
  type: 'module',
  description: 'Master automatico de rap en el navegador: analisis por tercios de octava, correccion, kick/808 y cadena EQ -> M/S -> glue -> saturacion -> limitador',
  scripts: { start: 'node server.mjs' },
  engines: { node: '>=20' },
}, null, 2)}\n`, 'utf8');
await cp(join(root, 'iniciar.cmd'), join(pkgDir, 'INICIAR-NODE.cmd'));
await cp(join(root, 'LICENCIA.txt'), join(pkgDir, 'LICENCIA.txt'));

await writeFile(join(pkgDir, 'INICIAR.cmd'),
  '@echo off\r\ncd /d "%~dp0"\r\nstart "" "%~dp0TBT-Mastering-Bot.html"\r\n', 'utf8');
await writeFile(join(pkgDir, 'INICIAR.command'),
  '#!/bin/bash\ncd "$(dirname "$0")"\nopen "TBT-Mastering-Bot.html"\n', 'utf8');
await writeFile(join(pkgDir, 'iniciar.sh'),
  '#!/bin/sh\ncd "$(dirname "$0")"\nif command -v xdg-open >/dev/null 2>&1; then xdg-open "TBT-Mastering-Bot.html"; else echo "Abre TBT-Mastering-Bot.html en el navegador."; fi\n',
  'utf8');

const readme = `TBT MASTERING BOT
Master automático de rap

QUÉ ES
Cargas una o varias canciones, pulsas MASTER, y la app analiza el
balance por tercios de octava, corrige, separa el kick del 808, aplica la cadena
de mastering y entrega los masters con A/B y descarga. Con varias pistas, todas
quedan al mismo nivel medido.

QUÉ INCLUYE
- TBT-Mastering-Bot.html: la app completa en un solo archivo. Doble clic y ya
  funciona: sin internet, sin instalar nada y sin Node.js.
- index.html, styles.css, js/, fonts/: el código fuente, por si prefieres
  servirlo o modificarlo.
- INICIAR.cmd (Windows), INICIAR.command (macOS), iniciar.sh (Linux): abren la
  app en tu navegador.
- INICIAR-NODE.cmd + server.mjs: la versión con servidor local (Node.js 20+).
- LICENCIA.txt: licencia de uso comercial.

REQUISITOS
Ninguno para la versión de un archivo. Chrome, Edge o Firefox actualizado. El
audio se procesa en tu equipo: no se sube a internet. Funciona sin conexión.

CÓMO ABRIRLA
Windows: doble clic en INICIAR.cmd (o en TBT-Mastering-Bot.html).
macOS: doble clic en TBT-Mastering-Bot.html.
Linux: doble clic en TBT-Mastering-Bot.html, o ./iniciar.sh.

USO
1. Arrastra una o varias pistas al panel, o pulsa "Elegir archivos".
2. Pulsa MASTER: la app corrige el balance, separa el kick del sub y nivela.
3. Escucha el A/B: el master suena al nivel real que entrega, así que se oye la
   diferencia. Si quieres comparar solo el color, pulsa "Igualar nivel" y el
   original sube a la misma sonoridad. Al cambiar de versión la reproducción
   sigue en el mismo punto. Descarga WAV 24 bits, WAV 16 bits o el informe JSON.
4. Con varias pistas, descarga el lote completo en ZIP con su informe.

FORMATOS
WAV, AIFF, FLAC, MP3 u OGG compatibles con el navegador.

REFERENCIA PROPIA
"Usar una referencia propia" carga una canción del género que define el
objetivo tonal. No es la pista que quieres masterizar.

LICENCIA
Uso comercial por el comprador. Prohibida la reventa o redistribución del
código. Lee LICENCIA.txt.

SOPORTE
Por el canal de compra de la plataforma donde adquiriste la licencia.
`;
await writeFile(join(pkgDir, 'LEEME-COMPRADOR.txt'), readme, 'utf8');

const licenseText = await readFile(join(pkgDir, 'LICENCIA.txt'), 'utf8');
// En un archivo que se abre desde el disco no hay nada que previsualizar: la portada
// social se quita en vez de arrastrar 147 KB de png dentro del html.
const singleHtml = packagedHtml.replace(/^[ \t]*<meta[^>]*\b(?:og|twitter):image"[^>]*>\r?\n/gim, '');
const singleFile = inlineAssets(singleHtml, css, '', bundle, {
  'LICENCIA.txt': licenseText,
  'LEEME-COMPRADOR.txt': readme,
}, workerBundle, brandUris);
await writeFile(join(pkgDir, `${PRODUCT}.html`), singleFile, 'utf8');
if (/["']brand\//.test(singleFile)) throw new Error('Quedan rutas de marca sin incrustar en la version de un archivo');

/* ---------- ZIP ---------- */

async function walk(dir, base = dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, base, out);
    else out.push(posix(relative(base, full)));
  }
  return out;
}

const names = await walk(pkgDir);
const files = [];
for (const name of names.sort()) {
  const data = await readFile(join(pkgDir, name));
  files.push({ name: `${PRODUCT}-${VERSION}/${name}`, data: new Uint8Array(data) });
}

const blob = buildZip(files);
const buffer = Buffer.from(await blob.arrayBuffer());
const zipName = `${PRODUCT}-${VERSION}.zip`;
await writeFile(join(root, 'dist', zipName), buffer);
const checksum = createHash('sha256').update(buffer).digest('hex');
await writeFile(join(root, 'dist', 'SHA256SUMS.txt'), `${checksum}  ${zipName}\n`, 'utf8');

console.log(`${zipName}: ${(buffer.byteLength / 1048576).toFixed(2)} MB, ${files.length} archivos`);
console.log(`${PRODUCT}.html: ${(Buffer.byteLength(singleFile) / 1024).toFixed(0)} KB (version de un archivo)`);
console.log(`bundle JS: ${(Buffer.byteLength(bundle) / 1024).toFixed(0)} KB, ${(bundle.match(/__mods\[/g) || []).length} modulos`);
console.log(`bundle worker: ${(Buffer.byteLength(workerBundle) / 1024).toFixed(0)} KB, ${(workerBundle.match(/__mods\[/g) || []).length} modulos`);
console.log(`SHA-256 ${checksum}`);
