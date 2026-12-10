import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { buildZip } from '../js/zip.js';

test('El ZIP del lote es válido y conserva nombres y contenido', async () => {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const uno = encoder.encode('master uno');
  const dos = new Uint8Array([0, 1, 2, 127, 128, 255]);
  const tres = encoder.encode('{"lote":true}');
  const blob = buildZip([
    { name: 'uno.txt', data: uno },
    { name: 'carpeta/dos.bin', data: dos },
    { name: 'canción.json', data: tres },
  ]);

  assert.equal(blob.type, 'application/zip');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint16(0 + 6, true) & 0x0800, 0x0800);
  const firstName = view.getUint16(26, true);
  const firstSize = view.getUint32(18, true);
  assert.equal(decoder.decode(bytes.subarray(30, 30 + firstName)), 'uno.txt');
  assert.equal(firstSize, uno.length);
  assert.deepEqual([...bytes.subarray(30 + firstName, 30 + firstName + firstSize)], [...uno]);
  if (typeof zlib.crc32 === 'function') {
    assert.equal(view.getUint32(14, true), zlib.crc32(uno));
  }

  const eocd = bytes.length - 22;
  assert.equal(view.getUint32(eocd, true), 0x06054b50);
  assert.equal(view.getUint16(eocd + 8, true), 3);
  assert.equal(view.getUint16(eocd + 10, true), 3);
  const centralOffset = view.getUint32(eocd + 16, true);
  assert.equal(view.getUint32(centralOffset, true), 0x02014b50);

  const names = [];
  let p = centralOffset;
  for (let i = 0; i < 3; i++) {
    assert.equal(view.getUint32(p, true), 0x02014b50);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    names.push(decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen)));
    p += 46 + nameLen + extraLen + commentLen;
  }
  assert.deepEqual(names, ['uno.txt', 'carpeta/dos.bin', 'canción.json']);
});
