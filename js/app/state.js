export const APP_VERSION = '1.0.0';

export const RAP = {
  requestedLufs: -9.5,
  fallbackTargets: [-10, -10.5, -11, -11.5, -12, -12.5],
  maxStableGrDb: 8,
  ceilingDb: -1,
  crossover: 120,
  limiter: { ceilingDb: -1, lookaheadMs: 5, releaseMs: 80 },
  glue: { ratio: 3, attack: 0.03, release: 0.12, knee: 6, makeupDb: 0 },
  sat: { drive: 1.5, mix: 0.16 },
  kick: { centerHz: 45, q: 2, kickLo: 60, kickHi: 130, releaseMs: 90, holdMs: 50 },
};

export const STAGE_LABELS = {
  sub: ['Sub', 'Shelf 50 Hz'],
  kick: ['Kick', 'Campana 90 Hz'],
  mud: ['Barro', 'Campana 300 Hz'],
  presence: ['Presencia', 'Campana 3 kHz'],
  air: ['Aire', 'Shelf 10 kHz'],
  charLow: ['Cuerpo', 'Shelf 80 Hz'],
  charMid: ['Claridad', 'Campana 3 kHz'],
  charHigh: ['Brillo', 'Shelf 10 kHz'],
  harsh: ['Aspereza', 'Campana aguda'],
};

export const state = {
  ctx: null,
  tracks: [],
  track: null,
  reference: null,
  processed: null,
  batch: null,
  selected: 0,
  targetBands: null,
  targetSource: 'preset',
  preset: null,
  plan: null,
  source: null,
  gainNode: null,
  playhead: 0,
  startedAt: 0,
  playing: null,
  levelMatch: false,
  busy: false,
  runId: 0,
};
