// Fachada del motor DSP. Cada modulo cubre una responsabilidad unica:
// primitivas, espectro, presets, sonoridad, dinamica, cadena, WAV y demos.
export * from './dsp/core.js';
export * from './dsp/spectrum.js';
export * from './dsp/presets.js';
export * from './dsp/loudness.js';
export * from './dsp/dynamics.js';
export * from './dsp/clicks.js';
export * from './dsp/master.js';
export * from './dsp/wav.js';
export * from './dsp/demo.js';
