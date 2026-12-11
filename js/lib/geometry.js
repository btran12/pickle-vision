// Pure 2D helpers. No DOM access so these can be unit-tested in Node.

export function clamp(value, lo, hi) {
  return value < lo ? lo : value > hi ? hi : value;
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Standard ray-casting point-in-polygon test. */
export function pointInPolygon(point, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const crosses = yi > point.y !== yj > point.y;
    if (crosses && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Mapping for a video rendered with `object-fit: cover`.
 * Returns the scale applied to the source frame and its offset inside the destination box,
 * so frame-normalized points can be projected onto the visible viewport (and back).
 */
export function coverTransform(srcW, srcH, dstW, dstH) {
  if (!srcW || !srcH) {
    return { scale: 1, drawW: dstW, drawH: dstH, offsetX: 0, offsetY: 0 };
  }
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  return { scale, drawW, drawH, offsetX: (dstW - drawW) / 2, offsetY: (dstH - drawH) / 2 };
}

export function frameToScreen(point, transform) {
  return {
    x: transform.offsetX + point.x * transform.drawW,
    y: transform.offsetY + point.y * transform.drawH,
  };
}

export function screenToFrame(x, y, transform) {
  return {
    x: (x - transform.offsetX) / transform.drawW,
    y: (y - transform.offsetY) / transform.drawH,
  };
}

/** Orders four points as top-left, top-right, bottom-right, bottom-left. */
export function sortCorners(corners) {
  if (!Array.isArray(corners) || corners.length < 4) return [];
  const byX = corners.slice(0, 4).sort((a, b) => a.x - b.x);
  const left = byX.slice(0, 2).sort((a, b) => a.y - b.y);
  const right = byX.slice(2, 4).sort((a, b) => a.y - b.y);
  return [left[0], right[0], right[1], left[1]];
}

/** Uniform fit of a point cloud into a box, preserving aspect ratio. */
export function fitPoints(points, boxW, boxH, padding = 8) {
  const list = points.filter(Boolean);
  if (!list.length) return { scale: 1, offsetX: 0, offsetY: 0 };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of list) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const width = Math.max(maxX - minX, 1e-6);
  const height = Math.max(maxY - minY, 1e-6);
  const availW = Math.max(boxW - padding * 2, 1);
  const availH = Math.max(boxH - padding * 2, 1);
  const scale = Math.min(availW / width, availH / height);

  return {
    scale,
    offsetX: (boxW - width * scale) / 2 - minX * scale,
    offsetY: (boxH - height * scale) / 2 - minY * scale,
  };
}

export function lerpPoint(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
