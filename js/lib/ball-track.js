// Frame-to-frame ball tracking and landing detection, in normalized (0..1) coordinates.
// Pure state machine with no DOM access so the landing rules can be unit-tested.
//
// A landing is "the ball was moving and then stopped (or vanished) inside the court".
// Requiring fast frames *before* slow ones is what stops a stray static blob from scoring.

import { distance } from './geometry.js';

export const TRACKER_DEFAULTS = {
  fastSpeed: 0.02, // normalized units per frame
  stopSpeed: 0.006,
  minStopMs: 120, // a stop must hold for this long; duplicated frames at a higher loop rate must not count
  maxJump: 0.35, // larger jumps are a different object, not this ball
  lostFrames: 6,
  minFastFrames: 3,
  minStopFrames: 2,
  cooldownMs: 1200,
  lostWindowMs: 500,
  trailLength: 24,
};

export class BallTracker {
  constructor(options = {}) {
    this.opts = { ...TRACKER_DEFAULTS, ...options };
    this.lastLandingAt = -Infinity;
    this.trail = [];
    this.reset();
  }

  /** Clears the current track but keeps the landing cooldown. */
  reset() {
    this.prev = null;
    this.lastSeenAt = 0;
    this.missing = 0;
    this.fastFrames = 0;
    this.stopFrames = 0;
    this.stopSince = 0;
  }

  /** Clears everything, including cooldown and trail. */
  resetAll() {
    this.reset();
    this.lastLandingAt = -Infinity;
    this.trail.length = 0;
  }

  get tracked() {
    return !!this.prev;
  }

  _pushTrail(point, tMs) {
    this.trail.push({ x: point.x, y: point.y, t: tMs });
    if (this.trail.length > this.opts.trailLength) this.trail.shift();
  }

  _fire(point, tMs) {
    this.lastLandingAt = tMs;
    this.fastFrames = 0;
    this.stopFrames = 0;
    this.stopSince = 0;
    return { x: point.x, y: point.y };
  }

  /**
   * @param {{x:number,y:number}|null} detection next position, or null when nothing was found
   * @param {number} tMs
   * @param {(point:{x:number,y:number}) => boolean} isInCourt
   * @returns {{landing: {x:number,y:number}|null}}
   */
  update(detection, tMs, isInCourt = () => false) {
    const o = this.opts;

    if (!detection) {
      this.missing++;
      if (this.missing >= o.lostFrames) {
        const last = this.prev;
        const canLand =
          !!last &&
          this.fastFrames >= o.minFastFrames &&
          tMs - this.lastSeenAt <= o.lostWindowMs &&
          tMs - this.lastLandingAt > o.cooldownMs &&
          isInCourt(last);

        this.prev = null;
        this.fastFrames = 0;
        this.stopFrames = 0;
        this.stopSince = 0;
        this.missing = 0;

        if (canLand) return { landing: this._fire(last, tMs) };
      }
      return { landing: null };
    }

    this.missing = 0;
    this.lastSeenAt = tMs;
    const point = { x: detection.x, y: detection.y };

    if (!this.prev) {
      this.prev = point;
      this._pushTrail(point, tMs);
      return { landing: null };
    }

    const speed = distance(point, this.prev);
    if (speed > o.maxJump) {
      this.prev = point;
      this.fastFrames = 0;
      this.stopFrames = 0;
      this.stopSince = 0;
      this._pushTrail(point, tMs);
      return { landing: null };
    }

    if (speed >= o.fastSpeed) {
      this.fastFrames++;
      this.stopFrames = 0;
      this.stopSince = 0;
    } else if (speed <= o.stopSpeed) {
      this.stopFrames++;
      if (!this.stopSince) this.stopSince = tMs;
    } else {
      this.stopFrames = 0;
      this.stopSince = 0;
    }

    let landing = null;
    const cooledDown = tMs - this.lastLandingAt > o.cooldownMs;
    const stoppedLongEnough =
      this.stopFrames >= o.minStopFrames &&
      this.stopSince > 0 &&
      tMs - this.stopSince >= o.minStopMs;

    if (
      this.fastFrames >= o.minFastFrames &&
      stoppedLongEnough &&
      cooledDown &&
      isInCourt(point)
    ) {
      landing = this._fire(point, tMs);
    }

    this.prev = point;
    this._pushTrail(point, tMs);
    return { landing };
  }
}
