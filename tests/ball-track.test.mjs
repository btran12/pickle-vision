import test from 'node:test';
import assert from 'node:assert/strict';

import { BallTracker } from '../js/lib/ball-track.js';

const COURT = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.1 },
  { x: 0.9, y: 0.9 },
  { x: 0.1, y: 0.9 },
];

const inside = () => true;
const outside = () => false;
const FRAME_MS = 33;

function run(detections, { isInCourt = inside, tracker = new BallTracker(), start = 0 } = {}) {
  const landings = [];
  let t = start;
  for (const detection of detections) {
    const { landing } = tracker.update(detection, t, isInCourt);
    if (landing) landings.push(landing);
    t += FRAME_MS;
  }
  return { landings, tracker, t };
}

const fastMoves = Array.from({ length: 5 }, (_, i) => ({ x: 0.2 + i * 0.05, y: 0.5 }));
const stopped = Array.from({ length: 6 }, () => ({ x: 0.4, y: 0.5 }));

test('a ball that moves then stops produces exactly one landing', () => {
  const { landings } = run([...fastMoves, ...stopped]);
  assert.equal(landings.length, 1);
});

test('a stationary blob never scores', () => {
  const still = Array.from({ length: 15 }, () => ({ x: 0.4, y: 0.5 }));
  const { landings } = run(still);
  assert.equal(landings.length, 0);
});

test('landings outside the court are ignored', () => {
  const { landings } = run([...fastMoves, ...stopped], { isInCourt: outside });
  assert.equal(landings.length, 0);
});

test('a ball lost after moving fast lands at its last position', () => {
  const lost = Array.from({ length: 6 }, () => null);
  const { landings } = run([...fastMoves, ...lost]);

  assert.equal(landings.length, 1);
  assert.ok(Math.abs(landings[0].x - 0.4) < 1e-9);
});

test('a teleport resets the track instead of scoring', () => {
  const jump = [{ x: 0.95, y: 0.95 }, { x: 0.95, y: 0.95 }];
  const { landings } = run([...fastMoves, ...jump]);
  assert.equal(landings.length, 0);
});

test('the cooldown prevents a second landing for the same rally', () => {
  const second = [
    ...fastMoves,
    ...stopped,
    ...fastMoves.map((p) => ({ x: p.x - 0.02, y: p.y })),
    ...stopped,
  ];
  const { landings } = run(second);
  assert.equal(landings.length, 1);
});

test('resetAll clears the cooldown', () => {
  const { tracker, t } = run([...fastMoves, ...stopped]);

  tracker.resetAll();
  const { landing } = tracker.update({ x: 0.5, y: 0.5 }, t, inside);
  assert.equal(landing, null);

  const afterReset = run([...fastMoves, ...stopped], { tracker, start: t });
  assert.equal(afterReset.landings.length, 1);
});

test('duplicated frames from a faster loop rate do not look like a stop', () => {
  // 60 Hz render loop sampling a 30 fps camera: every position is seen twice, 16 ms apart.
  const detections = [];
  for (let i = 0; i < 10; i++) {
    detections.push({ x: 0.2 + i * 0.05, y: 0.5 }, { x: 0.2 + i * 0.05, y: 0.5 });
  }

  const tracker = new BallTracker();
  const landings = [];
  detections.forEach((detection, i) => {
    const { landing } = tracker.update(detection, i * 16, inside);
    if (landing) landings.push(landing);
  });

  assert.equal(landings.length, 0);
});

test('the trail is capped and normalized', () => {
  const tracker = new BallTracker({ trailLength: 5 });
  run(Array.from({ length: 12 }, (_, i) => ({ x: i * 0.01, y: 0.5 })), { tracker });
  assert.equal(tracker.trail.length, 5);
});
