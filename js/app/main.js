import { state } from './state.js';
import { $ } from './format.js';
import { choosePreset, processTracks, selectBatchEntry } from './processing.js';
import { loadDemo, loadReferenceFile, loadTrackFiles, resetApp } from './media.js';
import { play, stopPlayback } from './playback.js';
import { exportWav } from './files.js';
import { exportBatchJson, exportBatchZip, exportReport } from './report.js';
import { showPresetStep } from './ui.js';
import { drawSpectrum } from './spectrum.js';
import { initHero } from './hero.js';
import { initTelemetry } from './telemetry.js';
import { initComments } from './comments.js';

function setupDrop() {
  const drop = $('trackDrop');
  const input = $('trackFile');
  drop.addEventListener('click', () => input.click());
  drop.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      input.click();
    }
  });
  ['dragenter', 'dragover'].forEach((type) => {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((type) => {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.remove('dragover');
    });
  });
  drop.addEventListener('drop', (event) => {
    const files = event.dataTransfer?.files;
    if (files?.length) loadTrackFiles(files);
  });
  input.addEventListener('change', () => {
    if (input.files?.length) loadTrackFiles(input.files);
    input.value = '';
  });
}

function bind() {
  initHero();
  initTelemetry();
  initComments();
  setupDrop();
  $('demoBtn').addEventListener('click', loadDemo);
  $('resetBtn').addEventListener('click', resetApp);
  $('playProcessed').addEventListener('click', () => play('processed'));
  $('playOriginal').addEventListener('click', () => play('original'));
  $('stopBtn').addEventListener('click', () => {
    stopPlayback();
    $('abNote').textContent = 'Reproducción detenida.';
  });
  $('export24').addEventListener('click', () => exportWav(24));
  $('export16').addEventListener('click', () => exportWav(16));
  $('exportJson').addEventListener('click', exportReport);
  $('exportZip').addEventListener('click', exportBatchZip);
  $('exportBatchJson').addEventListener('click', exportBatchJson);
  $('batchRows').addEventListener('click', (event) => {
    const row = event.target.closest('[data-batch-index]');
    if (row) selectBatchEntry(Number(row.dataset.batchIndex));
  });

  const refInput = $('refFile');
  $('refBtn').addEventListener('click', () => {
    if (!state.busy) refInput.click();
  });
  refInput.addEventListener('change', () => {
    if (refInput.files?.[0]) loadReferenceFile(refInput.files[0]);
    refInput.value = '';
  });
  $('clearRef').addEventListener('click', async () => {
    if (state.busy) return;
    state.reference = null;
    state.targetSource = 'preset';
    $('refInfo').textContent = '';
    $('clearRef').hidden = true;
    if (state.track && state.preset) await processTracks();
    else if (state.track) { stopPlayback(); showPresetStep(); }
  });

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => choosePreset(btn.dataset.preset));
  });
  $('presetResetBtn').addEventListener('click', resetApp);

  $('methodBtn').addEventListener('click', () => {
    $('view-home').hidden = true;
    $('view-method').hidden = false;
    $('methodBtn').setAttribute('aria-expanded', 'true');
    window.scrollTo(0, 0);
  });
  $('backBtn').addEventListener('click', () => {
    $('view-method').hidden = true;
    $('view-home').hidden = false;
    $('methodBtn').setAttribute('aria-expanded', 'false');
    window.scrollTo(0, 0);
  });

  window.addEventListener('resize', () => {
    if (state.processed) drawSpectrum();
  });
}

bind();
