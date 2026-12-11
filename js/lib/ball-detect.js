// Ball candidate detection on a downscaled frame.
//
// Two passes:
//   findBall     - global scan: colour match + frame-to-frame motion. Used to acquire a track.
//   findBallNear - local window around the last position: colour match only. A ball that has
//                  landed stops moving, so motion gating would hide exactly the frame we need
//                  to confirm the landing.
//
// Candidates are binned into a coarse grid and the densest bin wins, so a single centroid is
// never averaged across two unrelated yellow objects.

const BIN = 16;

export function hexToRgb(hex) {
  const value = String(hex || '#d4e812').replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return {
    r: Number.isFinite(r) ? r : 0,
    g: Number.isFinite(g) ? g : 0,
    b: Number.isFinite(b) ? b : 0,
  };
}

function collect(frame, options) {
  const { data, width: W, height: H } = frame;
  const {
    target,
    maxColorDist,
    motionThreshold = 30,
    prevData = null,
    x0 = 0,
    x1 = W,
    y0 = 0,
    y1 = H,
    requireMotion = true,
    minBrightness = 70,
    step = 2,
  } = options;

  const maxD2 = maxColorDist * maxColorDist;
  const bins = new Map();

  for (let y = y0 + step; y < y1 - step; y += step) {
    for (let x = x0 + step; x < x1 - step; x += step) {
      const i = (y * W + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      const dr = r - target.r;
      const dg = g - target.g;
      const db = b - target.b;
      if (dr * dr + dg * dg + db * db > maxD2) continue;
      if ((r + g + b) / 3 < minBrightness) continue;

      if (requireMotion && prevData) {
        const delta =
          Math.abs(r - prevData[i]) +
          Math.abs(g - prevData[i + 1]) +
          Math.abs(b - prevData[i + 2]);
        if (delta < motionThreshold) continue;
      }

      const key = `${(x / BIN) | 0}:${(y / BIN) | 0}`;
      let bin = bins.get(key);
      if (!bin) {
        bin = { x: 0, y: 0, n: 0 };
        bins.set(key, bin);
      }
      bin.x += x;
      bin.y += y;
      bin.n++;
    }
  }

  return bins;
}

function densestBin(bins, minPixels) {
  let best = null;
  for (const bin of bins.values()) {
    if (bin.n >= minPixels && (!best || bin.n > best.n)) best = bin;
  }
  return best;
}

function toPoint(bin, frame) {
  return {
    x: bin.x / bin.n / frame.width,
    y: bin.y / bin.n / frame.height,
    count: bin.n,
  };
}

export function findBall(frame, prevFrame, options) {
  const prevData =
    prevFrame && prevFrame.data && prevFrame.data.length === frame.data.length
      ? prevFrame.data
      : null;

  const bins = collect(frame, { ...options, prevData, requireMotion: true });
  const bin = densestBin(bins, options.minPixels ?? 5);
  return bin ? toPoint(bin, frame) : null;
}

export function findBallNear(frame, prevFrame, center, options) {
  const prevData =
    prevFrame && prevFrame.data && prevFrame.data.length === frame.data.length
      ? prevFrame.data
      : null;
  const radius = options.searchRadius ?? 0.09;
  const rx = Math.max(6, Math.round(radius * frame.width));
  const ry = Math.max(6, Math.round(radius * frame.height));
  const cx = Math.round(center.x * frame.width);
  const cy = Math.round(center.y * frame.height);

  const bins = collect(frame, {
    ...options,
    prevData,
    requireMotion: false,
    maxColorDist: (options.maxColorDist ?? 120) * 0.75,
    x0: Math.max(0, cx - rx),
    x1: Math.min(frame.width, cx + rx),
    y0: Math.max(0, cy - ry),
    y1: Math.min(frame.height, cy + ry),
  });

  const bin = densestBin(bins, 3);
  return bin ? { ...toPoint(bin, frame), local: true } : null;
}
