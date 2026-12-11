// Small bright-blob detection on a downscaled frame.
//
// A pickleball in real footage is tiny: often 5-10 px even at 640px wide, and its colour is
// washed out by the court and the lighting (a broadcast ball reads as a pale green-white
// dot, not a saturated yellow). Keying on a fixed RGB colour therefore misses it.
//
// Instead we score the *shape of the light*: a difference of box filters (small box minus
// large box) responds to a small isolated bright spot and ignores large bright regions such
// as a player's shirt. Court lines respond as well, but they are static — the global pass
// requires frame-to-frame motion, while the local pass only looks around the tracked ball.
//
// Candidates are binned into a coarse grid; the densest 3x3 neighbourhood is selected so a
// small blob that straddles a bin edge is still counted as one cluster.

const BIN = 16;
// Two scales so both a distant 6px ball and a close-up 30px ball produce a strong response.
const SCALES = [
  [1, 5],
  [2, 9],
];

const scratch = {
  width: 0,
  height: 0,
  luma: null,
  integral: null,
};

function ensureScratch(W, H) {
  if (scratch.width === W && scratch.height === H) return scratch;
  scratch.width = W;
  scratch.height = H;
  scratch.luma = new Uint8Array(W * H);
  scratch.integral = new Int32Array((W + 1) * (H + 1));
  return scratch;
}

/** Luma + summed-area table, computed once per frame and shared by both passes. */
export function prepareFrame(frame) {
  const { data, width: W, height: H } = frame;
  const buffers = ensureScratch(W, H);
  const { luma, integral } = buffers;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    luma[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }

  const stride = W + 1;
  for (let y = 0; y < H; y++) {
    let rowSum = 0;
    for (let x = 0; x < W; x++) {
      rowSum += luma[y * W + x];
      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + rowSum;
    }
  }

  return { data, width: W, height: H, luma, integral, stride };
}

function boxMean(prepared, x, y, radius) {
  const { width: W, height: H, integral, stride } = prepared;
  const x0 = Math.max(0, x - radius);
  const y0 = Math.max(0, y - radius);
  const x1 = Math.min(W - 1, x + radius);
  const y1 = Math.min(H - 1, y + radius);
  const sum =
    integral[(y1 + 1) * stride + (x1 + 1)] -
    integral[y0 * stride + (x1 + 1)] -
    integral[(y1 + 1) * stride + x0] +
    integral[y0 * stride + x0];
  return sum / ((x1 - x0 + 1) * (y1 - y0 + 1));
}

function response(prepared, x, y) {
  let best = 0;
  for (const [small, large] of SCALES) {
    const value = boxMean(prepared, x, y, small) - boxMean(prepared, x, y, large);
    if (value > best) best = value;
  }
  return best;
}

function isCandidate(prepared, x, y, minLuma, minContrast) {
  const { data, width: W, luma } = prepared;
  const p = y * W + x;
  if (luma[p] < minLuma) return 0;

  const i = p * 4;
  const r = data[i];
  const g = data[i + 1];
  const b = data[i + 2];
  // The court is usually blue; a ball never is.
  if (b > Math.max(r, g) + 25) return 0;

  const contrast = response(prepared, x, y);
  return contrast >= minContrast ? contrast : 0;
}

function scan(prepared, options) {
  const {
    minContrast,
    minLuma,
    motionThreshold = 30,
    prevData = null,
    step = 2,
    x0 = 0,
    x1 = prepared.width,
    y0 = 0,
    y1 = prepared.height,
    requireMotion = true,
  } = options;

  const { width: W, data } = prepared;
  const bins = new Map();

  for (let y = Math.max(4, y0); y < Math.min(prepared.height - 4, y1); y += step) {
    for (let x = Math.max(4, x0); x < Math.min(W - 4, x1); x += step) {
      const contrast = isCandidate(prepared, x, y, minLuma, minContrast);
      if (!contrast) continue;

      if (requireMotion && prevData) {
        const i = (y * W + x) * 4;
        const delta =
          Math.abs(data[i] - prevData[i]) +
          Math.abs(data[i + 1] - prevData[i + 1]) +
          Math.abs(data[i + 2] - prevData[i + 2]);
        if (delta < motionThreshold) continue;
      }

      const key = `${(x / BIN) | 0}:${(y / BIN) | 0}`;
      let bin = bins.get(key);
      if (!bin) {
        bin = { bx: (x / BIN) | 0, by: (y / BIN) | 0, n: 0, score: 0 };
        bins.set(key, bin);
      }
      bin.n++;
      bin.score += contrast;
    }
  }

  return bins;
}

function bestNeighbourhood(bins, minCount) {
  let best = null;
  for (const bin of bins.values()) {
    let count = 0;
    let score = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const neighbour = bins.get(`${bin.bx + dx}:${bin.by + dy}`);
        if (neighbour) {
          count += neighbour.n;
          score += neighbour.score;
        }
      }
    }
    if (count < minCount) continue;
    if (!best || score > best.score) best = { bx: bin.bx, by: bin.by, count, score };
  }
  return best;
}

const ACCUMULATOR_SIZE = BIN * 3 * BIN * 3;
const picked = {
  xs: new Float32Array(ACCUMULATOR_SIZE),
  ys: new Float32Array(ACCUMULATOR_SIZE),
  cs: new Float32Array(ACCUMULATOR_SIZE),
};

/** Refines the winning neighbourhood with a contrast-weighted centroid. */
function refine(prepared, area, options) {
  const { minContrast, minLuma, motionThreshold = 30, prevData = null, requireMotion } = options;
  const { width: W, data } = prepared;

  const x0 = Math.max(0, (area.bx - 1) * BIN);
  const x1 = Math.min(W - 1, (area.bx + 2) * BIN);
  const y0 = Math.max(0, (area.by - 1) * BIN);
  const y1 = Math.min(prepared.height - 1, (area.by + 2) * BIN);

  const { xs, ys, cs } = picked;
  let count = 0;
  let peak = 0;
  let peakContrast = -1;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const contrast = isCandidate(prepared, x, y, minLuma, minContrast);
      if (!contrast) continue;

      if (requireMotion && prevData) {
        const i = (y * W + x) * 4;
        const delta =
          Math.abs(data[i] - prevData[i]) +
          Math.abs(data[i + 1] - prevData[i + 1]) +
          Math.abs(data[i + 2] - prevData[i + 2]);
        if (delta < motionThreshold) continue;
      }

      if (count < ACCUMULATOR_SIZE) {
        xs[count] = x;
        ys[count] = y;
        cs[count] = contrast;
        if (contrast > peakContrast) {
          peakContrast = contrast;
          peak = count;
        }
        count++;
      }
    }
  }

  if (!count) return null;

  // A nearby court line also responds to the filter. Keep only pixels close to the strongest
  // response so the ball is measured on its own, not merged with a line through the window.
  const radius = BIN * 1.6;
  const radiusSq = radius * radius;
  const centreX = xs[peak];
  const centreY = ys[peak];

  let sumX = 0;
  let sumY = 0;
  let sumW = 0;
  let hits = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < count; i++) {
    const dx = xs[i] - centreX;
    const dy = ys[i] - centreY;
    if (dx * dx + dy * dy > radiusSq) continue;

    sumX += xs[i] * cs[i];
    sumY += ys[i] * cs[i];
    sumW += cs[i];
    hits++;
    if (xs[i] < minX) minX = xs[i];
    if (xs[i] > maxX) maxX = xs[i];
    if (ys[i] < minY) minY = ys[i];
    if (ys[i] > maxY) maxY = ys[i];
  }

  if (!hits || !sumW) return null;

  // A ball is a small, roughly round blob; reject anything elongated, hollow or huge.
  const spanX = maxX - minX + 1;
  const spanY = maxY - minY + 1;
  const longest = Math.max(spanX, spanY);
  const shortest = Math.min(spanX, spanY);
  const fill = hits / (spanX * spanY);

  if (longest > prepared.width * 0.12) return null;
  if (shortest / longest < 0.4) return null;
  if (fill < 0.15) return null;

  return {
    x: sumX / sumW / prepared.width,
    y: sumY / sumW / prepared.height,
    count: hits,
  };
}

export function findBall(prepared, prevFrame, options) {
  const prevData =
    prevFrame && prevFrame.data && prevFrame.data.length === prepared.data.length
      ? prevFrame.data
      : null;

  // Without a previous frame there is no motion cue, and every static bright line in the
  // scene would look like a candidate. Wait for the next frame instead.
  if (!prevData) return null;

  const params = {
    ...options,
    prevData,
    requireMotion: true,
    minLuma: options.minLuma ?? 105,
  };

  const bins = scan(prepared, params);
  const area = bestNeighbourhood(bins, options.minPixels ?? 4);
  if (!area) return null;

  const point = refine(prepared, area, params);
  return point ? { ...point, local: false } : null;
}

export function findBallNear(prepared, prevFrame, center, options) {
  const prevData =
    prevFrame && prevFrame.data && prevFrame.data.length === prepared.data.length
      ? prevFrame.data
      : null;

  const radius = options.searchRadius ?? 0.08;
  const cx = Math.round(center.x * prepared.width);
  const cy = Math.round(center.y * prepared.height);
  const rx = Math.max(10, Math.round(radius * prepared.width));
  const ry = Math.max(10, Math.round(radius * prepared.height));

  // Colour-only match: a landed ball stops moving, so motion gating would hide the exact
  // frame that confirms the landing.
  const params = {
    ...options,
    prevData,
    requireMotion: false,
    step: 1,
    x0: cx - rx,
    x1: cx + rx,
    y0: cy - ry,
    y1: cy + ry,
    minLuma: options.minLuma ?? 105,
  };

  const bins = scan(prepared, params);
  const area = bestNeighbourhood(bins, 3);
  if (!area) return null;

  const point = refine(prepared, area, params);
  return point ? { ...point, local: true } : null;
}
