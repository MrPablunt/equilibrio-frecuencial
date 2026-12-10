// Resumen de la base de datos de uso para mejorar la app.
// Uso: node scripts/usage-summary.mjs [archivo-export.json] [--out resumen.json]
import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';

const round = (value, decimals = 2) =>
  Number.isFinite(value) ? Number(value.toFixed(decimals)) : null;

function average(list) {
  const values = list.filter((value) => Number.isFinite(value));
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function countBy(list, pick) {
  const counts = new Map();
  for (const item of list) {
    const key = pick(item);
    if (key === null || key === undefined || key === '') continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Object.fromEntries([...counts.entries()].sort((a, b) => b[1] - a[1]));
}

export function summarize(events) {
  const list = Array.isArray(events) ? events : [];
  const masters = list.filter((event) => event.event === 'master_run');
  const errors = list.filter((event) => event.event === 'error');
  const exports = list.filter((event) => event.event === 'export');
  const stamps = list
    .map((event) => Date.parse(event.created_at))
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);

  const metric = (source, key) =>
    source.map((event) => Number(event?.data?.[key])).filter((value) => Number.isFinite(value));

  const days = {};
  for (const event of list) {
    const day = String(event.created_at ?? '').slice(0, 10);
    if (!day) continue;
    days[day] = (days[day] ?? 0) + 1;
  }

  return {
    generated_at: new Date().toISOString(),
    total_eventos: list.length,
    visitantes_unicos: new Set(list.map((event) => event.visitor_id)).size,
    ventana: {
      desde: stamps.length ? new Date(stamps[0]).toISOString() : null,
      hasta: stamps.length ? new Date(stamps[stamps.length - 1]).toISOString() : null,
    },
    por_evento: countBy(list, (event) => event.event),
    por_dia: Object.fromEntries(Object.entries(days).sort()),
    presets: countBy(masters, (event) => event.preset),
    fuentes: countBy(list, (event) => event.source),
    exportaciones: countBy(exports, (event) => event.export_kind),
    errores: countBy(errors, (event) => event.error_kind),
    navegadores: countBy(list, (event) => event.browser),
    sistemas: countBy(list, (event) => event.os),
    pistas: {
      medias: round(average(masters.map((event) => Number(event.tracks)))),
      maximo: masters.length ? Math.max(...masters.map((event) => Number(event.tracks) || 0)) : 0,
      con_lote: masters.filter((event) => Number(event.batch) > 1).length,
    },
    mastering: {
      ejecuciones: masters.length,
      lufs_entrada_medio: round(average(metric(masters, 'lufs_in'))),
      lufs_salida_medio: round(average(metric(masters, 'lufs_out'))),
      desviacion_antes_medio: round(average(metric(masters, 'deviation_before'))),
      desviacion_despues_medio: round(average(metric(masters, 'deviation_after'))),
      reduccion_peak_db_medio: round(average(metric(masters, 'max_gr_db'))),
      duck_kick_db_medio: round(average(metric(masters, 'kick_duck_db'))),
      glue_gr_db_medio: round(average(metric(masters, 'glue_gr_db'))),
      true_pico_db_medio: round(average(metric(masters, 'tp_out'))),
      lra_salida_medio: round(average(metric(masters, 'lra_out'))),
      duracion_ms_media: Math.round(average(metric(masters, 'duration_ms')) ?? 0),
      adapted_pct: masters.length
        ? round((masters.filter((event) => event?.data?.adapted === true).length / masters.length) * 100, 1)
        : null,
    },
  };
}

function format(summary) {
  const lines = [];
  lines.push(`Eventos: ${summary.total_eventos} | Visitantes unicos: ${summary.visitantes_unicos}`);
  lines.push(`Ventana: ${summary.ventana.desde ?? '-'} -> ${summary.ventana.hasta ?? '-'}`);
  lines.push(`Por evento: ${JSON.stringify(summary.por_evento)}`);
  lines.push(`Presets: ${JSON.stringify(summary.presets)}`);
  lines.push(`Exportaciones: ${JSON.stringify(summary.exportaciones)}`);
  lines.push(`Errores: ${JSON.stringify(summary.errores)}`);
  lines.push(`Navegadores: ${JSON.stringify(summary.navegadores)}`);
  lines.push(`Mastering: ${JSON.stringify(summary.mastering)}`);
  lines.push(`Pistas: ${JSON.stringify(summary.pistas)}`);
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  const out = outIndex >= 0 ? args[outIndex + 1] : null;
  const source = args.find((arg, index) => !arg.startsWith('--') && index !== outIndex + 1);
  if (!source) {
    console.error('Falta el archivo de exportacion. Uso: node scripts/usage-summary.mjs <export.json> [--out resumen.json]');
    process.exit(1);
  }
  const raw = await readFile(source, 'utf8');
  const parsed = JSON.parse(raw);
  const events = Array.isArray(parsed) ? parsed : parsed.events ?? [];
  const summary = summarize(events);
  const text = `${format(summary)}\n`;
  if (out) await writeFile(out, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  console.log(text);
  console.log(`Origen: ${basename(source)} (${events.length} eventos)`);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/usage-summary.mjs')) {
  await main();
}
