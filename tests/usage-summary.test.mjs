import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../scripts/usage-summary.mjs';

const events = [
  {
    visitor_id: 'visitante-1',
    event: 'master_run',
    preset: 'equilibrio',
    source: 'preset',
    tracks: 1,
    batch: 1,
    browser: 'Chrome',
    os: 'Windows',
    created_at: '2026-12-09T10:00:00.000Z',
    data: {
      lufs_in: -20,
      lufs_out: -11.4,
      max_gr_db: 5.8,
      kick_duck_db: 2.5,
      duration_ms: 2100,
      adapted: true,
    },
  },
  {
    visitor_id: 'visitante-1',
    event: 'export',
    export_kind: 'wav24',
    created_at: '2026-12-09T10:00:05.000Z',
  },
  {
    visitor_id: 'visitante-2',
    event: 'master_run',
    preset: 'golpe',
    source: 'reference',
    tracks: 4,
    batch: 4,
    browser: 'Firefox',
    os: 'Linux',
    created_at: '2026-12-10T10:00:00.000Z',
    data: {
      lufs_in: -18,
      lufs_out: -12,
      max_gr_db: 4.2,
      kick_duck_db: 1,
      duration_ms: 4100,
      adapted: false,
    },
  },
  {
    visitor_id: 'visitante-2',
    event: 'error',
    error_kind: 'process',
    created_at: '2026-12-10T10:05:00.000Z',
  },
];

test('El resumen cuenta eventos, visitantes y desgloses', () => {
  const summary = summarize(events);
  assert.equal(summary.total_eventos, 4);
  assert.equal(summary.visitantes_unicos, 2);
  assert.equal(summary.por_evento.master_run, 2);
  assert.equal(summary.por_evento.error, 1);
  assert.equal(summary.errores.process, 1);
  assert.equal(summary.exportaciones.wav24, 1);
  assert.equal(summary.por_dia['2026-12-09'], 2);
  assert.equal(summary.por_dia['2026-12-10'], 2);
});

test('El resumen promedia las metricas de mastering', () => {
  const summary = summarize(events);
  assert.equal(summary.mastering.ejecuciones, 2);
  assert.equal(summary.mastering.lufs_entrada_medio, -19);
  assert.equal(summary.mastering.lufs_salida_medio, -11.7);
  assert.equal(summary.mastering.reduccion_peak_db_medio, 5);
  assert.equal(summary.mastering.duracion_ms_media, 3100);
  assert.equal(summary.mastering.adapted_pct, 50);
  assert.equal(summary.pistas.maximo, 4);
  assert.equal(summary.pistas.con_lote, 1);
});

test('El resumen tolera listas vacias y datos incompletos', () => {
  const summary = summarize([]);
  assert.equal(summary.total_eventos, 0);
  assert.equal(summary.visitantes_unicos, 0);
  assert.equal(summary.mastering.ejecuciones, 0);
  assert.equal(summary.mastering.lufs_entrada_medio, null);
  assert.equal(summary.ventana.desde, null);
});
