import test from 'node:test';
import assert from 'node:assert/strict';

import { findBall, findBallNear, hexToRgb } from '../js/lib/ball-detect.js';

const WIDTH = 160;
const HEIGHT = 90;
const TARGET = hexToRgb('#d4e812');
const OPTIONS = { target: TARGET, maxColorDist: 110, motionThreshold: 30, minPixels: 5 };

function frame() {
  return { data: new Uint8ClampedArray(WIDTH * HEIGHT * 4), width: WIDTH, height: HEIGHT };
}

function fillRect(image, x0, y0, size, [r, g, b]) {
  for (let y = y0; y < y0 + size; y++) {
    for (let x = x0; x < x0 + size; x++) {
      const i = (y * WIDTH + x) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
      image.data[i + 3] = 255;
    }
  }
}

test('hexToRgb parses a colour and falls back on garbage', () => {
  assert.deepEqual(hexToRgb('#d4e812'), { r: 212, g: 232, b: 18 });
  assert.deepEqual(hexToRgb('nope'), { r: 0, g: 0, b: 0 });
});

test('findBall locates a moving blob of the configured colour', () => {
  const image = frame();
  fillRect(image, 118, 56, 8, [212, 232, 18]);

  const ball = findBall(image, frame(), OPTIONS);

  assert.ok(ball, 'blob should be detected');
  assert.ok(Math.abs(ball.x - 122 / WIDTH) < 0.04, `x was ${ball.x}`);
  assert.ok(Math.abs(ball.y - 60 / HEIGHT) < 0.05, `y was ${ball.y}`);
});

test('findBall picks the densest blob instead of averaging both', () => {
  const image = frame();
  fillRect(image, 118, 56, 8, [212, 232, 18]);
  fillRect(image, 200, 20, 6, [212, 232, 18]);

  const ball = findBall(image, frame(), OPTIONS);

  assert.ok(ball);
  assert.ok(ball.x < 0.85, 'should report the large blob, not the midpoint of both');
  assert.ok(Math.abs(ball.x - 122 / WIDTH) < 0.05);
});

test('findBall ignores a static frame (motion gate)', () => {
  const image = frame();
  fillRect(image, 40, 30, 8, [212, 232, 18]);

  assert.equal(findBall(image, image, OPTIONS), null);
});

test('findBallNear still sees a ball that has stopped moving', () => {
  const image = frame();
  fillRect(image, 40, 30, 8, [212, 232, 18]);

  assert.equal(findBall(image, image, OPTIONS), null);
  const local = findBallNear(image, image, { x: 44 / WIDTH, y: 34 / HEIGHT }, OPTIONS);

  assert.ok(local, 'a landed ball must remain visible to confirm the landing');
  assert.ok(Math.abs(local.x - 44 / WIDTH) < 0.05);
});
