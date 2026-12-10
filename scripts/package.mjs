import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildZip } from '../js/zip.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

async function walk(dir) {
  const entries = await readdir(join(root, dir), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const name = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(name));
    else files.push(name);
  }
  return files;
}

const names = [
  'index.html',
  'styles.css',
  'favicon.svg',
  'server.mjs',
  'iniciar.cmd',
  'package.json',
  'README.md',
  'LICENCIA.txt',
  'LEEME-COMPRADOR.txt',
  ...await walk('js'),
  ...await walk('tests'),
  ...await walk('fonts'),
];

const files = [];
for (const name of names.sort()) {
  const data = await readFile(join(root, name));
  files.push({ name: name.split(sep).join('/'), data: new Uint8Array(data) });
}

const dist = join(root, 'dist');
const zipName = `equilibrio-frecuencial-${pkg.version}.zip`;
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const blob = buildZip(files);
const buffer = Buffer.from(await blob.arrayBuffer());
await writeFile(join(dist, zipName), buffer);
const checksum = createHash('sha256').update(buffer).digest('hex');
await writeFile(join(dist, 'SHA256SUMS.txt'), `${checksum}  ${zipName}\n`);

console.log(`${zipName}: ${(buffer.byteLength / 1048576).toFixed(2)} MB, ${files.length} archivos`);
console.log(`SHA-256 ${checksum}`);
