// Player detection with COCO-SSD.
//
// The model API is `detect(source, maxBoxes, minScore)`; `estimateObjects` does not exist on
// coco-ssd. Detection runs on the small detection canvas at a low rate and never blocks the
// render loop.

import { state } from './state.js';
import { frameToScreen } from './lib/geometry.js';
import { context, transform } from './viewport.js';

const MIN_SCORE = 0.45;
const INTERVAL_MS = 700;

let model = null;
let loading = false;
let inFlight = false;
let lastRun = 0;
let boxes = [];

export async function loadPlayerModel() {
  if (model || loading) return;
  if (!window.cocoSsd) {
    console.warn('PickleVision: COCO-SSD unavailable; player detection disabled');
    return;
  }
  loading = true;
  try {
    model = await window.cocoSsd.load();
  } catch (error) {
    console.warn('PickleVision: failed to load player model', error);
  } finally {
    loading = false;
  }
}

export function updatePlayers(source, tMs) {
  if (!model || inFlight) return;
  if (tMs - lastRun < INTERVAL_MS) return;
  lastRun = tMs;
  inFlight = true;

  model
    .detect(source, 10, MIN_SCORE)
    .then((predictions) => {
      boxes = predictions
        .filter((prediction) => prediction.class === 'person' && prediction.score >= MIN_SCORE)
        .map((prediction) => ({
          nx: prediction.bbox[0] / source.width,
          ny: prediction.bbox[1] / source.height,
          nw: prediction.bbox[2] / source.width,
          nh: prediction.bbox[3] / source.height,
          score: prediction.score,
        }));
    })
    .catch((error) => console.warn('PickleVision: player detection failed', error))
    .finally(() => {
      inFlight = false;
    });
}

export function drawPlayers() {
  if (!state.settings.players) return;

  const ctx = context();
  const t = transform();
  ctx.font = '600 12px "DM Mono", monospace';

  for (const box of boxes) {
    const origin = frameToScreen({ x: box.nx, y: box.ny }, t);
    const width = box.nw * t.drawW;
    const height = box.nh * t.drawH;
    const color = `rgba(53, 241, 200, ${Math.min(1, box.score * 1.4)})`;

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(origin.x, origin.y, width, height);
    ctx.fillStyle = color;
    ctx.fillText(`Player ${box.score.toFixed(2)}`, origin.x + 5, origin.y - 6);
  }
}
