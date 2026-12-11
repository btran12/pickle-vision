// The single render pipeline.
//
// Every start bumps a generation number; the loop exits as soon as its generation is stale.
// That is what guarantees flipping the camera cannot leave a second loop running (each loop
// used to be started again from a loadedmetadata listener and never cancelled).
//
// Detection happens on a 640px-wide offscreen canvas so small, distant balls still have
// enough pixels to register, while the readback stays ~9x smaller than a 1080p frame.

import { el } from './dom.js';
import { state } from './state.js';
import * as viewport from './viewport.js';
import { activeCourt, drawCourt, updateAutoCourt } from './court.js';
import { drawBall, drawTrail, processBall } from './ball.js';
import { drawPlayers, loadPlayerModel, updatePlayers } from './players.js';
import { judgeLanding } from './scoring.js';

const DETECT_WIDTH = 640;

let generation = 0;
let detectCanvas = null;
let detectCtx = null;
let detectW = 0;
let detectH = 0;
let previousFrame = null;
let previousFrameAt = 0;

export function stopPipeline() {
  generation++;
}

export function startPipeline() {
  const current = ++generation;

  if (!detectCanvas) {
    detectCanvas = document.createElement('canvas');
    detectCtx = detectCanvas.getContext('2d', { willReadFrequently: true });
  }
  previousFrame = null;
  previousFrameAt = 0;

  // Loading COCO-SSD downloads and compiles a model on the main thread; doing it on the
  // first frame stalls ball tracking for about a second. Start it once the loop is warm.
  setTimeout(loadPlayerModel, 2500);
  requestAnimationFrame((tMs) => tick(tMs, current));
}

function ensureDetectSize(videoW, videoH) {
  const width = DETECT_WIDTH;
  const height = Math.max(120, Math.round((DETECT_WIDTH * videoH) / videoW));
  if (width === detectW && height === detectH) return;

  detectW = width;
  detectH = height;
  detectCanvas.width = width;
  detectCanvas.height = height;
  previousFrame = null;
  previousFrameAt = 0;
}

function tick(tMs, current) {
  if (current !== generation) return;

  const video = el.videoEl;
  if (!video.videoWidth) {
    requestAnimationFrame((t) => tick(t, current));
    return;
  }

  const videoW = video.videoWidth;
  const videoH = video.videoHeight;
  viewport.setVideoSize(videoW, videoH);
  ensureDetectSize(videoW, videoH);

  detectCtx.drawImage(video, 0, 0, detectW, detectH);
  const frame = detectCtx.getImageData(0, 0, detectW, detectH);

  viewport.beginFrame();

  updateAutoCourt(frame, tMs);
  const court = activeCourt();

  if (state.settings.players) updatePlayers(detectCanvas, tMs);
  if (state.settings.lines) drawCourt(court);
  drawPlayers();

  const result = processBall(frame, previousFrame, previousFrameAt, tMs, court);
  previousFrame = frame;
  previousFrameAt = tMs;

  if (result.ball) {
    if (state.settings.trail) drawTrail();
    if (state.settings.ball) drawBall(result.ball, result.inCourt);
  }
  el.ballDot.classList.toggle('active', !!result.ball);

  if (result.landing) judgeLanding(result.landing, court);

  requestAnimationFrame((t) => tick(t, current));
}
