// DOM wiring: start screen, toolbar, settings sheet, display toggles and calibration taps.

import { el } from './dom.js';
import { state } from './state.js';
import { startCamera, flipCamera } from './camera.js';
import { startPipeline, stopPipeline } from './app.js';
import {
  handleCalibrationTap,
  resetCalibration,
  resetAutoCourt,
  syncCalibrationUI,
  toggleCalibration,
} from './court.js';
import { resetBall } from './ball.js';
import { drawMiniMap, renderLog, renderStats, resetScoring } from './scoring.js';
import { resizeViewport } from './viewport.js';

const TOGGLES = [
  ['togAutoCourt', 'autoCourt'],
  ['togLines', 'lines'],
  ['togBall', 'ball'],
  ['togPlayers', 'players'],
  ['togTrail', 'trail'],
];

function openSheet() {
  el.sheet.classList.add('open');
  el.sheetBackdrop.classList.add('show');
  el.sheet.setAttribute('aria-hidden', 'false');
  drawMiniMap();
}

function closeSheet() {
  el.sheet.classList.remove('open');
  el.sheetBackdrop.classList.remove('show');
  el.sheet.setAttribute('aria-hidden', 'true');
}

function applySettingsToInputs() {
  el.togAutoCourt.checked = state.settings.autoCourt;
  el.togLines.checked = state.settings.lines;
  el.togBall.checked = state.settings.ball;
  el.togPlayers.checked = state.settings.players;
  el.togTrail.checked = state.settings.trail;

  el.sensitivity.value = String(state.settings.sensitivity);
  el.vSens.textContent = String(state.settings.sensitivity);
  el.motionThresh.value = String(state.settings.motion);
  el.vMotion.textContent = String(state.settings.motion);
  el.ballColorPicker.value = state.settings.ballColor;
}

function bindSettings() {
  for (const [id, key] of TOGGLES) {
    el[id].addEventListener('change', () => {
      state.settings[key] = el[id].checked;
      if (key === 'autoCourt') resetAutoCourt();
      state.persist.settings();
      drawMiniMap();
    });
  }

  el.sensitivity.addEventListener('input', () => {
    state.settings.sensitivity = Number(el.sensitivity.value);
    el.vSens.textContent = el.sensitivity.value;
  });
  el.sensitivity.addEventListener('change', () => state.persist.settings());

  el.motionThresh.addEventListener('input', () => {
    state.settings.motion = Number(el.motionThresh.value);
    el.vMotion.textContent = el.motionThresh.value;
  });
  el.motionThresh.addEventListener('change', () => state.persist.settings());

  el.ballColorPicker.addEventListener('input', () => {
    state.settings.ballColor = el.ballColorPicker.value;
  });
  el.ballColorPicker.addEventListener('change', () => state.persist.settings());
}

function bindSheet() {
  el.btnSettings.addEventListener('click', openSheet);
  el.sheetBackdrop.addEventListener('click', closeSheet);

  let touchStartY = 0;
  el.sheet.addEventListener(
    'touchstart',
    (event) => {
      touchStartY = event.touches[0].clientY;
    },
    { passive: true }
  );
  el.sheet.addEventListener(
    'touchend',
    (event) => {
      if (event.changedTouches[0].clientY - touchStartY > 80) closeSheet();
    },
    { passive: true }
  );
}

function clearAll() {
  resetScoring();
  resetBall();
}

function bindCalibration() {
  el.btnCalib.addEventListener('click', toggleCalibration);
  el.calibSheetBtn.addEventListener('click', () => {
    closeSheet();
    setTimeout(toggleCalibration, 300);
  });
  el.btnResetCourt.addEventListener('click', resetCalibration);

  el.overlayCanvas.addEventListener('click', (event) => {
    handleCalibrationTap(event.clientX, event.clientY);
  });
  el.overlayCanvas.addEventListener(
    'touchend',
    (event) => {
      if (!state.isCalibrating) return;
      event.preventDefault();
      const touch = event.changedTouches[0];
      handleCalibrationTap(touch.clientX, touch.clientY);
    },
    { passive: false }
  );
}

export function initUI() {
  applySettingsToInputs();
  bindSettings();
  bindSheet();
  bindCalibration();

  el.btnStart.addEventListener('click', startCamera);
  el.btnFlip.addEventListener('click', flipCamera);
  el.btnClear.addEventListener('click', clearAll);
  el.btnSheetClear.addEventListener('click', clearAll);

  window.addEventListener('resize', resizeViewport);
  window.addEventListener('orientationchange', () => setTimeout(resizeViewport, 300));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopPipeline();
    } else if (el.videoEl.srcObject) {
      startPipeline();
    }
  });

  syncCalibrationUI();
  renderStats();
  renderLog();
  drawMiniMap();
}
