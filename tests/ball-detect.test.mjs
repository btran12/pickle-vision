import test from 'node:test';
import assert from 'node:assert/strict';

import { findBall, findBallNear, prepareFrame } from '../js/lib/ball-detect.js';

const WIDTH = 160;
const HEIGHT = 90;
const COURT = [30, 60, 120];
const BALL = [230, 245, 200];

// Deliberately NOT the configured ball colour: the detector scores brightness contrast,
// so it must work on a pale, washed-out ball as well as a saturated one.
const OPTIONS = { minContrast: 24, motionThreshold: 30, minPixels: 4 };

function frame() {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = COURT[0];
    data[i + 1] = COURT[1];
    data[i + 2] = COURT[2];
    data[i + 3] = 255;
  }
  return { data, width: WIDTH, height: HEIGHT };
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

test('findBall locates a small moving blob', () => {
  const current = frame();
  fillRect(current, 84, 40, 8, BALL);
  const previous = frame();

  const ball = findBall(prepareFrame(current), previous, OPTIONS);

  assert.ok(ball, 'blob should be detected');
  assert.ok(Math.abs(ball.x - 88 / WIDTH) < 0.05, `x was ${ball.x}`);
  assert.ok(Math.abs(ball.y - 44 / HEIGHT) < 0.06, `y was ${ball.y}`);
});

test('findBall ignores a static frame (motion gate)', () => {
  const current = frame();
  fillRect(current, 40, 30, 8, BALL);
  const prepared = prepareFrame(current);

  assert.equal(findBall(prepared, current, OPTIONS), null);
});

test('findBallNear still sees a ball that has stopped moving', () => {
  const current = frame();
  fillRect(current, 40, 30, 8, BALL);
  const prepared = prepareFrame(current);

  assert.equal(findBall(prepared, current, OPTIONS), null);
  const local = findBallNear(prepared, current, { x: 44 / WIDTH, y: 34 / HEIGHT }, OPTIONS);

  assert.ok(local, 'a landed ball must remain visible to confirm the landing');
  assert.ok(Math.abs(local.x - 44 / WIDTH) < 0.06);
  assert.ok(Math.abs(local.y - 34 / HEIGHT) < 0.06);
});

test('findBall rejects bright blue objects such as the court or a shirt', () => {
  const current = frame();
  fillRect(current, 60, 30, 10, [40, 120, 255]);
  const previous = frame();

  assert.equal(findBall(prepareFrame(current), previous, OPTIONS), null);
});

test('findBall does not confuse the court surface for a ball', () => {
  const current = frame();
  const previous = frame();

  assert.equal(findBall(prepareFrame(current), previous, OPTIONS), null);
});
