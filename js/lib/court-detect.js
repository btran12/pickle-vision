// Perspective-aware court detection on a small frame (typically 640px wide).
//
// A court seen from behind a baseline is a trapezoid: the sidelines converge and the
// baselines stay roughly horizontal. So instead of scanning axis-aligned runs (which only
// works for an unrotated, head-on rectangle), we:
//
//   1. find line segments with a Hough transform,
//   2. take the strongest converging pair for the sidelines,
//   3. take the strongest horizontal line in the lower half as the near baseline,
//   4. find the far edge with a court-surface colour probe (the far baseline is often
//      occluded by the net), falling back to a net-based projective estimate.
//
// Corners are the intersections of those lines. Everything is returned normalized (0..1).

import { clamp, sortCorners } from './geometry.js';

const EDGE_FRACTION = 0.05;
const MIN_EDGE_GRADIENT = 60;
const RHO_STEP = 2;
const MIN_VOTES = 30;
const MAX_PEAKS = 80;
const HORIZONTAL_TOLERANCE = 8;
const SIDELINE_MIN_ANGLE = 20;
const SIDELINE_MAX_ANGLE = 80;

function grayscale(frame) {
  const { data, width: W, height: H } = frame;
  const gray = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }
  return gray;
}

function sobelEdges(gray, W, H) {
  const mag = new Uint16Array(W * H);
  const hist = new Uint32Array(512);

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      const gx =
        -gray[p - W - 1] - 2 * gray[p - 1] - gray[p + W - 1] +
        gray[p - W + 1] + 2 * gray[p + 1] + gray[p + W + 1];
      const gy =
        -gray[p - W - 1] - 2 * gray[p - W] - gray[p - W + 1] +
        gray[p + W - 1] + 2 * gray[p + W] + gray[p + W + 1];
      const m = Math.min(510, Math.abs(gx) + Math.abs(gy));
      mag[p] = m;
      hist[m >> 1]++;
    }
  }

  let accumulated = 0;
  let threshold = 510;
  const wanted = Math.round(W * H * EDGE_FRACTION);
  for (let i = 511; i >= 0; i--) {
    accumulated += hist[i];
    if (accumulated >= wanted) {
      threshold = Math.max(MIN_EDGE_GRADIENT, i * 2);
      break;
    }
  }

  const edges = new Uint8Array(W * H);
  for (let i = 0; i < mag.length; i++) edges[i] = mag[i] >= threshold ? 1 : 0;
  return edges;
}

/** Hough transform with greedy non-maximum suppression, returning the strongest lines. */
function houghPeaks(edges, W, H) {
  const thetaCount = 180;
  const rhoMax = Math.ceil((W + H) / RHO_STEP);
  const width = rhoMax * 2 + 1;
  const acc = new Uint16Array(thetaCount * width);
  const cosT = new Float32Array(thetaCount);
  const sinT = new Float32Array(thetaCount);

  for (let t = 0; t < thetaCount; t++) {
    const a = (t * Math.PI) / 180;
    cosT[t] = Math.cos(a);
    sinT[t] = Math.sin(a);
  }

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (!edges[y * W + x]) continue;
      for (let t = 0; t < thetaCount; t++) {
        const rho = Math.round((x * cosT[t] + y * sinT[t]) / RHO_STEP) + rhoMax;
        acc[t * width + rho]++;
      }
    }
  }

  const candidates = [];
  for (let t = 0; t < thetaCount; t++) {
    for (let r = 0; r < width; r++) {
      const votes = acc[t * width + r];
      if (votes >= MIN_VOTES) candidates.push({ t, r, votes });
    }
  }
  candidates.sort((a, b) => b.votes - a.votes);

  const accepted = [];
  for (const candidate of candidates) {
    if (accepted.length >= MAX_PEAKS) break;
    const clash = accepted.some(
      (peak) =>
        Math.min(Math.abs(peak.t - candidate.t), thetaCount - Math.abs(peak.t - candidate.t)) <= 2 &&
        Math.abs(peak.r - candidate.r) <= 5
    );
    if (!clash) accepted.push(candidate);
  }

  return accepted.map(({ t, r, votes }) => {
    const raw = (t + 90) % 180;
    return {
      theta: t,
      rho: (r - rhoMax) * RHO_STEP,
      votes,
      angle: raw > 90 ? raw - 180 : raw, // line direction in (-90, 90]
    };
  });
}

function lineComponents(line) {
  const a = (line.theta * Math.PI) / 180;
  return { a: Math.cos(a), b: Math.sin(a) };
}

function intersect(one, two) {
  const { a: a1, b: b1 } = lineComponents(one);
  const { a: a2, b: b2 } = lineComponents(two);
  const det = a1 * b2 - a2 * b1;
  if (Math.abs(det) < 1e-6) return null;
  return {
    x: (one.rho * b2 - two.rho * b1) / det,
    y: (a1 * two.rho - a2 * one.rho) / det,
  };
}

function xOnLine(line, y) {
  const { a, b } = lineComponents(line);
  if (Math.abs(a) < 1e-4) return null;
  return (line.rho - y * b) / a;
}

function hsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const v = max / 255;
  const s = max === 0 ? 0 : (max - min) / max;
  let h = 0;
  if (max !== min) {
    if (max === r) h = 60 * (((g - b) / (max - min)) % 6);
    else if (max === g) h = 60 * ((b - r) / (max - min) + 2);
    else h = 60 * ((r - g) / (max - min) + 4);
  }
  return { h: (h + 360) % 360, s, v };
}

/** Dominant saturated hue in the lower centre, i.e. the court surface. */
function courtHue(data, W, H) {
  const buckets = new Array(36).fill(0);
  for (let y = Math.round(H * 0.65); y < H; y += 3) {
    for (let x = Math.round(W * 0.35); x < W * 0.65; x += 3) {
      const i = (y * W + x) * 4;
      const { h, s, v } = hsv(data[i], data[i + 1], data[i + 2]);
      if (s > 0.4 && v > 0.4) buckets[Math.floor(h / 10) % 36]++;
    }
  }
  let best = 0;
  for (let i = 1; i < buckets.length; i++) if (buckets[i] > buckets[best]) best = i;
  return best * 10;
}

/**
 * Top row of the court surface. The far baseline is often hidden behind the net, but the
 * surface behind it is not, so we look for the longest vertical run of surface-coloured
 * rows in the centre band (allowing small gaps for the white lines).
 */
function surfaceTopRow(data, W, H, hue) {
  const x0 = Math.round(W * 0.3);
  const x1 = Math.round(W * 0.7);

  const isSurface = (i) => {
    const { h, s, v } = hsv(data[i], data[i + 1], data[i + 2]);
    const delta = Math.abs(h - hue);
    const distance = Math.min(delta, 360 - delta);
    return distance < 22 && s > 0.33 && v > 0.33;
  };

  const fraction = (y) => {
    let hits = 0;
    let total = 0;
    for (let x = x0; x < x1; x += 2) {
      total++;
      if (isSurface((y * W + x) * 4)) hits++;
    }
    return hits / total;
  };

  const step = Math.max(2, Math.round(H / 150));
  const rows = [];
  for (let y = 0; y < H; y += step) rows.push(fraction(y));

  const maxGap = Math.max(1, Math.round(8 / step));
  const minLength = Math.round((H * 0.25) / step);

  let best = null;
  let start = -1;
  let end = -1;
  let gap = 0;

  const flush = () => {
    if (start >= 0 && end - start + 1 >= minLength && (!best || end - start > best.end - best.start)) {
      best = { start, end };
    }
    start = -1;
    end = -1;
    gap = 0;
  };

  for (let i = 0; i < rows.length; i++) {
    if (rows[i] >= 0.5) {
      if (start < 0) start = i;
      end = i;
      gap = 0;
    } else if (start >= 0 && ++gap > maxGap) {
      flush();
    }
  }
  flush();

  // The surface must reach the bottom of the frame; a banner strip near the top does not.
  if (!best || best.end < Math.round((rows.length - 1) * 0.8)) return null;
  return best.start * step;
}

function pickSidelines(peaks, W, H, nearY) {
  const leftFamily = peaks.filter(
    (p) => p.angle <= -SIDELINE_MIN_ANGLE && p.angle >= -SIDELINE_MAX_ANGLE
  );
  const rightFamily = peaks.filter(
    (p) => p.angle >= SIDELINE_MIN_ANGLE && p.angle <= SIDELINE_MAX_ANGLE
  );

  let best = null;
  for (const left of leftFamily.slice(0, 4)) {
    for (const right of rightFamily.slice(0, 4)) {
      const vp = intersect(left, right);
      if (!vp) continue;
      if (vp.y >= nearY - H * 0.1) continue;
      if (Math.abs(vp.x - W / 2) > W * 1.5) continue;

      const leftX = xOnLine(left, nearY);
      const rightX = xOnLine(right, nearY);
      if (leftX === null || rightX === null || rightX - leftX < W * 0.3) continue;
      if (leftX < -W * 0.15 || rightX > W * 1.15) continue;

      const score = left.votes + right.votes;
      if (!best || score > best.score) best = { left, right, vp, score };
    }
  }
  return best;
}

function pickNearBaseline(horizontals, sidelines, W, H) {
  const ordered = horizontals
    .filter((p) => p.rho > H * 0.5 && p.rho < H * 0.99)
    .sort((a, b) => b.votes - a.votes);

  for (const line of ordered) {
    const leftX = xOnLine(sidelines.left, line.rho);
    const rightX = xOnLine(sidelines.right, line.rho);
    if (leftX === null || rightX === null) continue;
    if (rightX - leftX < W * 0.3) continue;
    if (leftX < -W * 0.15 || rightX > W * 1.15) continue;
    return { line, y: line.rho, leftX, rightX };
  }
  return null;
}

function estimateFarEdge(horizontal, nearY, horizonY, W, H, data, hue) {
  const colorTop = surfaceTopRow(data, W, H, hue);
  if (colorTop !== null && colorTop < nearY - H * 0.12 && colorTop > horizonY + 4) {
    return { y: colorTop, source: 'surface' };
  }

  // The strongest horizontal line inside the court is usually the net, which sits at half
  // the court length. Doubling it projectively gives the far baseline without needing the
  // focal length.
  const interior = horizontal
    .filter((p) => p.rho > horizonY + 6 && p.rho < nearY - H * 0.12)
    .sort((a, b) => b.votes - a.votes);

  for (const line of interior.slice(0, 3)) {
    const tHalf = (line.rho - nearY) / (horizonY - nearY);
    if (tHalf <= 0.08 || tHalf >= 0.95) continue;
    const tFull = (2 * tHalf) / (1 + tHalf);
    const y = nearY + tFull * (horizonY - nearY);
    if (y > horizonY + 4 && y < nearY - H * 0.15) return { y, source: 'net' };
  }

  return { y: nearY - (nearY - horizonY) * 0.62, source: 'estimate' };
}

export function detectCourt(frame, trace = null) {
  const { data, width: W, height: H } = frame || {};
  const mark = (stage) => {
    if (trace && !trace.stage) trace.stage = stage;
  };
  if (!data || W < 80 || H < 60) {
    mark('bad-frame');
    return null;
  }

  const edges = sobelEdges(grayscale(frame), W, H);
  const peaks = houghPeaks(edges, W, H);
  if (trace) trace.peaks = peaks.length;
  if (peaks.length < 4) {
    mark('few-peaks');
    return null;
  }

  const horizontals = peaks.filter((p) => Math.abs(p.angle) <= HORIZONTAL_TOLERANCE);
  if (trace) trace.horizontals = horizontals.length;

  for (const nearLine of horizontals
    .filter((p) => p.rho > H * 0.5 && p.rho < H * 0.99)
    .sort((a, b) => b.votes - a.votes)
    .slice(0, 3)) {
    if (trace) trace.nearLine = { y: nearLine.rho, votes: nearLine.votes };

    const sidelines = pickSidelines(peaks, W, H, nearLine.rho);
    if (!sidelines) {
      mark('no-sidelines');
      continue;
    }
    if (trace) {
      trace.sidelines = {
        leftVotes: sidelines.left.votes,
        rightVotes: sidelines.right.votes,
        vp: sidelines.vp,
      };
    }

    const near = pickNearBaseline([nearLine], sidelines, W, H);
    if (!near) {
      mark('no-near');
      continue;
    }

    const hue = courtHue(data, W, H);
    const far = estimateFarEdge(horizontals, near.y, sidelines.vp.y, W, H, data, hue);
    if (trace) {
      trace.hue = hue;
      trace.colorTop = surfaceTopRow(data, W, H, hue);
      trace.lowerHorizontals = horizontals
        .filter((p) => p.rho > H * 0.5)
        .sort((a, b) => b.votes - a.votes)
        .slice(0, 6)
        .map((p) => ({ y: p.rho, votes: p.votes }));
      trace.far = far;
    }

    const leftFar = xOnLine(sidelines.left, far.y);
    const rightFar = xOnLine(sidelines.right, far.y);
    if (leftFar === null || rightFar === null || rightFar - leftFar < W * 0.06) {
      mark('bad-far-span');
      continue;
    }

    const corners = sortCorners([
      { x: leftFar / W, y: far.y / H },
      { x: rightFar / W, y: far.y / H },
      { x: near.rightX / W, y: near.y / H },
      { x: near.leftX / W, y: near.y / H },
    ]);

    const farWidth = corners[1].x - corners[0].x;
    const nearWidth = corners[2].x - corners[3].x;
    const depth = corners[2].y - corners[1].y;
    if (trace) trace.widths = { farWidth, nearWidth, depth };
    if (nearWidth < 0.25 || farWidth < 0.05 || depth < 0.15) {
      mark('bad-quad');
      continue;
    }

    const confidence = clamp(
      (sidelines.left.votes + sidelines.right.votes + near.line.votes) / (0.5 * (W + H)),
      0,
      1
    );

    return {
      corners,
      confidence,
      meta: {
        nearY: near.y,
        farY: far.y,
        horizonY: sidelines.vp.y,
        farSource: far.source,
      },
    };
  }

  return null;
}
