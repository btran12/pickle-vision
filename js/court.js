// Court geometry: calibration, auto detection and overlay drawing.

import { el } from './dom.js';
import { state } from './state.js';
import { detectCourt } from './lib/court-detect.js';
import { frameToScreen, lerpPoint, midpoint, screenToFrame } from './lib/geometry.js';
import { context, transform } from './viewport.js';

// A pickleball court is 44 ft long with 7 ft kitchens: 7/44 from each baseline.
const KITCHEN_RATIO = 7 / 44;

let lastAttempt = 0;
let attempts = 0;
let candidate = null;
let best = null;

export function activeCourt() {
  if (state.courtCorners.length === 4) return state.courtCorners;
  if (state.detectedCourt) return state.detectedCourt.corners;
  return null;
}

export function resetAutoCourt(persist = true) {
  state.detectedCourt = null;
  lastAttempt = 0;
  attempts = 0;
  candidate = null;
  best = null;
  if (persist) state.persist.court();
}

/** Runs heuristically at most every 400 ms, and only locks in once two results agree. */
export function updateAutoCourt(frame, tMs) {
  if (!state.settings.autoCourt) return;
  if (state.courtCorners.length === 4 || state.detectedCourt) return;
  if (tMs - lastAttempt < 400) return;
  lastAttempt = tMs;

  const result = detectCourt(frame);
  if (!result) {
    candidate = null;
    return;
  }

  if (!best || result.confidence > best.confidence) best = result;
  attempts++;

  const agrees =
    candidate &&
    candidate.corners.every(
      (corner, i) => Math.hypot(corner.x - result.corners[i].x, corner.y - result.corners[i].y) < 0.04
    );

  if (agrees || attempts >= 12) {
    state.detectedCourt = agrees ? result : best;
    candidate = null;
    attempts = 0;
    best = null;
    state.persist.court();
  } else {
    candidate = result;
  }
}

export function toggleCalibration() {
  if (state.isCalibrating) {
    state.isCalibrating = false;
  } else {
    state.isCalibrating = true;
    state.courtCorners = [];
    resetAutoCourt();
  }
  syncCalibrationUI();
}

export function resetCalibration() {
  state.isCalibrating = false;
  state.courtCorners = [];
  resetAutoCourt();
  syncCalibrationUI();
}

export function handleCalibrationTap(clientX, clientY) {
  if (!state.isCalibrating) return;

  const rect = el.overlayCanvas.getBoundingClientRect();
  const point = screenToFrame(clientX - rect.left, clientY - rect.top, transform());
  if (point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) return;

  state.courtCorners.push(point);

  if (state.courtCorners.length === 4) {
    state.isCalibrating = false;
    state.persist.court();
  }
  syncCalibrationUI();
}

export function syncCalibrationUI() {
  const count = state.courtCorners.length;
  el.btnCalib.classList.toggle('active', state.isCalibrating);
  el.overlayCanvas.classList.toggle('calibrating', state.isCalibrating);
  el.calibHint.classList.toggle('show', state.isCalibrating);

  if (state.isCalibrating) {
    el.calibHint.textContent = `TAP CORNER ${count + 1} / 4`;
    el.calibSheetBtn.textContent = 'CALIBRATING…';
  } else {
    el.calibSheetBtn.textContent = count === 4 ? 'CALIBRATED ✓' : 'START CALIBRATION';
  }
}

export function drawCourt(court) {
  const ctx = context();
  const t = transform();

  if (court && court.length === 4) {
    const screen = court.map((point) => frameToScreen(point, t));

    ctx.beginPath();
    ctx.moveTo(screen[0].x, screen[0].y);
    for (let i = 1; i < screen.length; i++) ctx.lineTo(screen[i].x, screen[i].y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(200, 241, 53, 0.05)';
    ctx.fill();
    ctx.strokeStyle = '#c8f135';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([]);
    ctx.stroke();

    const [tl, tr, br, bl] = screen;
    screen.forEach((corner, i) => {
      ctx.beginPath();
      ctx.arc(corner.x, corner.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#c8f135';
      ctx.fill();
      ctx.font = 'bold 12px "DM Mono", monospace';
      ctx.fillText(['TL', 'TR', 'BR', 'BL'][i], corner.x + 10, corner.y - 10);
    });

    const netLeft = midpoint(tl, bl);
    const netRight = midpoint(tr, br);
    ctx.beginPath();
    ctx.moveTo(netLeft.x, netLeft.y);
    ctx.lineTo(netRight.x, netRight.y);
    ctx.strokeStyle = 'rgba(53, 241, 200, 0.65)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 5]);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(200, 241, 53, 0.3)';
    ctx.lineWidth = 1.5;
    for (const ratio of [KITCHEN_RATIO, 1 - KITCHEN_RATIO]) {
      const a = lerpPoint(tl, bl, ratio);
      const b = lerpPoint(tr, br, ratio);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.setLineDash([5, 5]);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  if (state.isCalibrating) {
    for (const corner of state.courtCorners) {
      const point = frameToScreen(corner, t);
      ctx.beginPath();
      ctx.arc(point.x, point.y, 16, 0, Math.PI * 2);
      ctx.strokeStyle = '#35f1c8';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#35f1c8';
      ctx.fill();
    }
  }
}
