import test from 'node:test';
import assert from 'node:assert/strict';

import { detectCourt } from '../js/lib/court-detect.js';

const W = 320;
const H = 180;

// A perspective view: the far baseline is short, the near baseline is wide, and the
// sidelines converge upwards. This is the shape a real camera sees — an axis-aligned
// rectangle would be the wrong fixture.
const NEAR_LEFT = { x: 20, y: 160 };
const NEAR_RIGHT = { x: 300, y: 160 };
const FAR_RIGHT = { x: 220, y: 60 };
const FAR_LEFT = { x: 100, y: 60 };

function scene() {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 28;
    data[i + 1] = 30;
    data[i + 2] = 34;
    data[i + 3] = 255;
  }

  const paint = (x, y, rgb) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (Math.round(y) * W + Math.round(x)) * 4;
    data[i] = rgb[0];
    data[i + 1] = rgb[1];
    data[i + 2] = rgb[2];
    data[i + 3] = 255;
  };

  const COURT = [38, 92, 168];
  for (let y = FAR_LEFT.y; y <= NEAR_LEFT.y; y++) {
    const t = (y - FAR_LEFT.y) / (NEAR_LEFT.y - FAR_LEFT.y);
    const left = FAR_LEFT.x + (NEAR_LEFT.x - FAR_LEFT.x) * t;
    const right = FAR_RIGHT.x + (NEAR_RIGHT.x - FAR_RIGHT.x) * t;
    for (let x = left; x <= right; x++) paint(x, y, COURT);
  }

  const WHITE = [238, 238, 238];
  const line = (a, b) => {
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const rgb = t === 0 ? WHITE : WHITE;
      for (let d = -1; d <= 1; d++) {
        paint(a.x + (b.x - a.x) * t + d, a.y + (b.y - a.y) * t, rgb);
      }
    }
  };

  line(NEAR_LEFT, NEAR_RIGHT);
  line(FAR_LEFT, FAR_RIGHT);
  line(NEAR_LEFT, FAR_LEFT);
  line(NEAR_RIGHT, FAR_RIGHT);

  return { data, width: W, height: H };
}

const near = (actual, expected) => Math.abs(actual - expected) < 0.05;

test('detectCourt follows a perspective trapezoid', () => {
  const result = detectCourt(scene());
  assert.ok(result, 'court should be detected');

  const [tl, tr, br, bl] = result.corners;
  assert.ok(near(tl.x, FAR_LEFT.x / W) && near(tl.y, FAR_LEFT.y / H), `TL was ${JSON.stringify(tl)}`);
  assert.ok(near(tr.x, FAR_RIGHT.x / W) && near(tr.y, FAR_RIGHT.y / H), `TR was ${JSON.stringify(tr)}`);
  assert.ok(near(br.x, NEAR_RIGHT.x / W) && near(br.y, NEAR_RIGHT.y / H), `BR was ${JSON.stringify(br)}`);
  assert.ok(near(bl.x, NEAR_LEFT.x / W) && near(bl.y, NEAR_LEFT.y / H), `BL was ${JSON.stringify(bl)}`);
  assert.equal(result.meta.farSource, 'surface');
});

test('detectCourt returns null on a featureless frame', () => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 20;
    data[i + 1] = 20;
    data[i + 2] = 20;
    data[i + 3] = 255;
  }
  assert.equal(detectCourt({ data, width: W, height: H }), null);
});

test('detectCourt returns null for frames that are too small', () => {
  assert.equal(detectCourt({ data: new Uint8ClampedArray(4), width: 1, height: 1 }), null);
});
