import test from 'node:test';
import assert from 'node:assert/strict';

import { detectCourt } from '../js/lib/court-detect.js';

const W = 320;
const H = 180;

function blank() {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 20;
    data[i + 1] = 20;
    data[i + 2] = 20;
    data[i + 3] = 255;
  }
  return { data, width: W, height: H };
}

function strokeRect(image, left, top, right, bottom, thickness = 3) {
  const { data } = image;
  const paint = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    data[i] = 235;
    data[i + 1] = 235;
    data[i + 2] = 235;
    data[i + 3] = 255;
  };

  for (let t = 0; t < thickness; t++) {
    for (let x = left; x <= right; x++) {
      paint(x, top + t);
      paint(x, bottom - t);
    }
    for (let y = top; y <= bottom; y++) {
      paint(left + t, y);
      paint(right - t, y);
    }
  }
}

const near = (actual, expected) => Math.abs(actual - expected) < 0.035;

test('detectCourt finds the corners of a drawn court', () => {
  const image = blank();
  strokeRect(image, 20, 30, 300, 150);

  const result = detectCourt(image);
  assert.ok(result, 'court should be detected');

  const [tl, tr, br, bl] = result.corners;
  assert.ok(near(tl.x, 20 / W) && near(tl.y, 30 / H), `TL was ${JSON.stringify(tl)}`);
  assert.ok(near(tr.x, 300 / W) && near(tr.y, 30 / H), `TR was ${JSON.stringify(tr)}`);
  assert.ok(near(br.x, 300 / W) && near(br.y, 150 / H), `BR was ${JSON.stringify(br)}`);
  assert.ok(near(bl.x, 20 / W) && near(bl.y, 150 / H), `BL was ${JSON.stringify(bl)}`);
  assert.ok(result.confidence > 0.3);
});

test('detectCourt returns null on a featureless frame', () => {
  assert.equal(detectCourt(blank()), null);
});

test('detectCourt returns null for frames that are too small', () => {
  assert.equal(detectCourt({ data: new Uint8ClampedArray(4), width: 1, height: 1 }), null);
});
