// Decoracion del hero: trazas espectrales animadas y control de ambiente.
const TRACES = 42;
const POINTS = 161;

const AMBIENCE_ON = 'M9 5v14m6-14v14';
const AMBIENCE_OFF = 'm8 5 12 7-12 7V5Z';

function tracePath(depth) {
  const points = [];
  for (let i = 0; i < POINTS; i += 1) {
    const x = i / (POINTS - 1);
    const envelope = Math.sin(Math.PI * x) ** 1.55;
    const center = (x - 0.55) * 12;
    const crest = 0.48 + 0.52 * Math.cos(center + depth * 4);
    const signal = Math.sin(x * 18 + depth * 5) * 0.45
      + Math.sin(x * 39 - depth * 5) * 0.22
      + Math.sin(x * 69 + depth * 9) * 0.08;
    const y = 99 + depth * 178 - envelope * (33 + crest * 36 + signal * 66);
    const px = x * (460 + depth * 68) + (1 - depth) * 28;
    points.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)} ${y.toFixed(1)}`);
  }
  return points.join('');
}

function drawTraces() {
  const group = document.getElementById('spectralTraces');
  if (!group) return;
  const fragment = document.createDocumentFragment();
  for (let row = 0; row < TRACES; row += 1) {
    const depth = row / (TRACES - 1);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', tracePath(depth));
    path.setAttribute('stroke', 'url(#traceInk)');
    path.setAttribute('stroke-width', row % 7 === 0 ? '1.25' : '0.65');
    path.setAttribute('opacity', row % 7 === 0 ? '.92' : String(0.3 + (1 - row / (TRACES - 1)) * 0.42));
    fragment.appendChild(path);
  }
  group.appendChild(fragment);
}

function bindAmbience() {
  const button = document.getElementById('ambienceBtn');
  const hero = document.getElementById('intro');
  if (!button || !hero) return;
  const icon = document.getElementById('ambienceIcon');
  const apply = (on) => {
    hero.dataset.ambience = on ? 'on' : 'off';
    document.body.dataset.ambience = on ? 'on' : 'off';
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
    button.title = on ? 'Pausar animación ambiental' : 'Reanudar animación ambiental';
    icon?.setAttribute('d', on ? AMBIENCE_ON : AMBIENCE_OFF);
  };
  apply(true);
  button.addEventListener('click', () => apply(hero.dataset.ambience === 'off'));
}

export function initHero() {
  drawTraces();
  bindAmbience();
}
