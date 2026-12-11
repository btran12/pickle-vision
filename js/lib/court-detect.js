// Court line detection on a small frame (e.g. 320x180).
// Sobel edges -> longest horizontal/vertical runs -> the two strongest lines per axis
// -> intersection corners. Returns normalized corners (0..1) so they survive resizes.
//
// The frame dimensions are passed in explicitly; recovering them from the buffer length
// is only correct for square images and silently skews every lookup for real video.

import { clamp, sortCorners } from './geometry.js';

const EDGE_THRESHOLD = 40;
const CLUSTER_GAP = 2;
const MIN_CONFIDENCE = 0.3;

function grayscale(frame) {
  const { data, width: W, height: H } = frame;
  const gray = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }
  return gray;
}

function sobelEdges(gray, W, H, threshold) {
  const edges = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      const gx =
        -gray[p - W - 1] - 2 * gray[p - 1] - gray[p + W - 1] +
        gray[p - W + 1] + 2 * gray[p + 1] + gray[p + W + 1];
      const gy =
        -gray[p - W - 1] - 2 * gray[p - W] - gray[p - W + 1] +
        gray[p + W - 1] + 2 * gray[p + W] + gray[p + W + 1];
      edges[p] = ((Math.abs(gx) + Math.abs(gy)) >> 2) > threshold ? 1 : 0;
    }
  }
  return edges;
}

/**
 * Longest contiguous run of edge pixels along every row (horizontal) or column (vertical).
 * Returns lines that are at least `minLen` pixels long.
 */
function scanLines(edges, W, H, horizontal, minLen) {
  const lines = [];
  const outer = horizontal ? H : W;
  const inner = horizontal ? W : H;

  for (let o = 1; o < outer - 1; o++) {
    let run = 0;
    let runStart = 0;
    let best = 0;
    let bestStart = 0;

    for (let i = 0; i < inner; i++) {
      const on = horizontal ? edges[o * W + i] : edges[i * W + o];
      if (on) {
        if (run === 0) runStart = i;
        run++;
      } else {
        if (run > best) {
          best = run;
          bestStart = runStart;
        }
        run = 0;
      }
    }
    if (run > best) {
      best = run;
      bestStart = runStart;
    }

    if (best >= minLen) {
      lines.push({ pos: o, len: best, from: bestStart, to: bestStart + best });
    }
  }
  return lines;
}

/** Merges lines on adjacent scan positions, keeping the strongest of each group. */
function clusterLines(lines) {
  const sorted = lines.slice().sort((a, b) => a.pos - b.pos);
  const clusters = [];
  for (const line of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && line.pos - last.pos <= CLUSTER_GAP) {
      if (line.len > last.len) {
        last.len = line.len;
        last.pos = line.pos;
      }
    } else {
      clusters.push({ ...line });
    }
  }
  return clusters;
}

/**
 * Picks the two strongest lines that are far enough apart.
 * Scoring by `min(length) * separation` picks the outermost baselines of a court
 * (all court lines are similar in length, so a pure length sort would happily pair a
 * baseline with the kitchen line directly beside it).
 */
function pickPair(clusters, dimension, minSeparation) {
  let best = null;

  for (let i = 0; i < clusters.length; i++) {
    for (let j = i + 1; j < clusters.length; j++) {
      const a = clusters[i];
      const b = clusters[j];
      const separation = Math.abs(a.pos - b.pos);
      if (separation < dimension * minSeparation) continue;

      const score = Math.min(a.len, b.len) * separation;
      if (!best || score > best.score) best = { score, pair: [a, b] };
    }
  }

  return best ? best.pair.sort((a, b) => a.pos - b.pos) : null;
}

export function detectCourt(frame, options = {}) {
  const { data, width: W, height: H } = frame || {};
  if (!data || W < 40 || H < 40) return null;

  const threshold = options.edgeThreshold ?? EDGE_THRESHOLD;
  const edges = sobelEdges(grayscale(frame), W, H, threshold);

  const rows = clusterLines(scanLines(edges, W, H, true, Math.round(W * 0.28)));
  const cols = clusterLines(scanLines(edges, W, H, false, Math.round(H * 0.28)));

  const horizontal = pickPair(rows, H, 0.15);
  const vertical = pickPair(cols, W, 0.15);
  if (!horizontal || !vertical) return null;

  const [topLine, bottomLine] = horizontal;
  const [leftLine, rightLine] = vertical;

  const normalized = sortCorners([
    { x: leftLine.pos / W, y: topLine.pos / H },
    { x: rightLine.pos / W, y: topLine.pos / H },
    { x: rightLine.pos / W, y: bottomLine.pos / H },
    { x: leftLine.pos / W, y: bottomLine.pos / H },
  ]);

  const width = normalized[1].x - normalized[0].x;
  const height = normalized[2].y - normalized[1].y;
  if (width < 0.2 || height < 0.15) return null;

  const confidence = clamp(
    (topLine.len / W + bottomLine.len / W + leftLine.len / H + rightLine.len / H) / 4,
    0,
    1
  );
  if (confidence < MIN_CONFIDENCE) return null;

  return { corners: normalized, confidence };
}
