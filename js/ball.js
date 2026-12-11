// Ball pipeline: detect -> track -> draw.

import { state } from './state.js';
import { findBall, findBallNear, prepareFrame } from './lib/ball-detect.js';
import { BallTracker } from './lib/ball-track.js';
import { frameToScreen, pointInPolygon } from './lib/geometry.js';
import { context, transform } from './viewport.js';

const tracker = new BallTracker();

export function resetBall() {
  tracker.resetAll();
}

/**
 * Runs one detection pass and feeds the tracker.
 * @returns {{ball: {x:number,y:number}|null, inCourt: boolean|null, landing: {x:number,y:number}|null}}
 */
export function processBall(frame, prevFrame, prevAt, tMs, court) {
  const settings = state.settings;
  const prepared = prepareFrame(frame);

  // A frame pair that is more than a moment apart is not a motion signal: the whole scene
  // differs, so every static bright object would look like a moving ball.
  if (tMs - prevAt > 200) prevFrame = null;

  const options = {
    // Higher sensitivity = a lower contrast floor = fainter balls are accepted.
    minContrast: 46 - settings.sensitivity * 0.3,
    motionThreshold: settings.motion,
    minPixels: 4,
  };

  const isInCourt = court ? (point) => pointInPolygon(point, court) : () => false;

  let detection = null;
  if (tracker.prev) {
    detection = findBallNear(prepared, prevFrame, tracker.prev, options);
  }
  if (!detection) {
    detection = findBall(prepared, prevFrame, options);
  }

  const { landing } = tracker.update(detection, tMs, isInCourt);
  const inCourt = detection && court ? pointInPolygon(detection, court) : null;

  return { ball: detection, inCourt, landing };
}

export function drawBall(ball, inCourt) {
  const ctx = context();
  const point = frameToScreen(ball, transform());
  const color = inCourt === null ? '#35f1c8' : inCourt ? '#c8f135' : '#ff4d4d';

  ctx.beginPath();
  ctx.arc(point.x, point.y, 26, 0, Math.PI * 2);
  ctx.strokeStyle = `${color}44`;
  ctx.lineWidth = 10;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(point.x, point.y, 14, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  ctx.strokeStyle = `${color}bb`;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(point.x - 44, point.y);
  ctx.lineTo(point.x + 44, point.y);
  ctx.moveTo(point.x, point.y - 44);
  ctx.lineTo(point.x, point.y + 44);
  ctx.stroke();
  ctx.setLineDash([]);
}

export function drawTrail() {
  const ctx = context();
  const t = transform();
  const trail = tracker.trail;

  for (let i = 1; i < trail.length; i++) {
    const alpha = i / trail.length;
    const from = frameToScreen(trail[i - 1], t);
    const to = frameToScreen(trail[i], t);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.strokeStyle = `rgba(200, 241, 53, ${alpha * 0.55})`;
    ctx.lineWidth = alpha * 4 + 1;
    ctx.stroke();
  }
}
