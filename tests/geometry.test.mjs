import test from 'node:test';
import assert from 'node:assert/strict';

import {
  coverTransform,
  fitPoints,
  frameToScreen,
  pointInPolygon,
  screenToFrame,
  sortCorners,
} from '../js/lib/geometry.js';

const square = [
  { x: 0.25, y: 0.25 },
  { x: 0.75, y: 0.25 },
  { x: 0.75, y: 0.75 },
  { x: 0.25, y: 0.75 },
];

test('pointInPolygon detects inside and outside points', () => {
  assert.equal(pointInPolygon({ x: 0.5, y: 0.5 }, square), true);
  assert.equal(pointInPolygon({ x: 0.1, y: 0.5 }, square), false);
  assert.equal(pointInPolygon({ x: 0.5, y: 0.9 }, square), false);
});

test('pointInPolygon is false without a usable polygon', () => {
  assert.equal(pointInPolygon({ x: 0.5, y: 0.5 }, null), false);
  assert.equal(pointInPolygon({ x: 0.5, y: 0.5 }, []), false);
});

test('coverTransform crops a landscape frame into a portrait viewport', () => {
  const t = coverTransform(1920, 1080, 390, 844);

  assert.ok(Math.abs(t.scale - 844 / 1080) < 1e-9);
  assert.ok(Math.abs(t.drawW - 1500.4) < 0.1);
  assert.ok(t.offsetX < 0, 'landscape video is cropped horizontally');
  assert.equal(t.offsetY, 0);
});

test('frameToScreen puts the frame centre at the viewport centre', () => {
  const t = coverTransform(1920, 1080, 390, 844);
  const centre = frameToScreen({ x: 0.5, y: 0.5 }, t);

  assert.ok(Math.abs(centre.x - 195) < 1e-6);
  assert.ok(Math.abs(centre.y - 422) < 1e-6);
});

test('screenToFrame inverts frameToScreen', () => {
  const t = coverTransform(1280, 720, 800, 600);
  for (const point of [{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.5 }, { x: 0.9, y: 0.8 }]) {
    const screen = frameToScreen(point, t);
    const roundTrip = screenToFrame(screen.x, screen.y, t);
    assert.ok(Math.abs(roundTrip.x - point.x) < 1e-9);
    assert.ok(Math.abs(roundTrip.y - point.y) < 1e-9);
  }
});

test('sortCorners orders a shuffled quad as TL, TR, BR, BL', () => {
  const shuffled = [square[2], square[0], square[3], square[1]];
  assert.deepEqual(sortCorners(shuffled), square);
});

test('fitPoints preserves aspect ratio and centres the content', () => {
  const fit = fitPoints(
    [
      { x: 0, y: 0 },
      { x: 2, y: 1 },
    ],
    200,
    100,
    10
  );

  assert.ok(Math.abs(fit.scale - 80) < 1e-9);
  assert.ok(Math.abs(fit.offsetX - 20) < 1e-9);
  assert.ok(Math.abs(fit.offsetY - 10) < 1e-9);
});
