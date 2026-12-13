// El canvas no hereda el CSS: la gráfica lee los tokens de la hoja para que los
// trazos cambien con la paleta en lugar de llevar colores propios.
let cache = null;

const TOKENS = {
  grid: '--chart-grid',
  axis: '--chart-axis',
  track: '--chart-track',
  target: '--chart-target',
  master: '--chart-master',
  devPos: '--chart-dev-pos',
  devNeg: '--chart-dev-neg',
  fill: '--chart-fill',
  focus: '--chart-focus',
  focusFill: '--chart-focus-fill',
  sweep: '--chart-sweep',
};

export function chartColors() {
  if (cache) return cache;
  const cs = getComputedStyle(document.documentElement);
  cache = Object.fromEntries(
    Object.entries(TOKENS).map(([name, varName]) => [name, cs.getPropertyValue(varName).trim() || 'currentColor']),
  );
  return cache;
}
