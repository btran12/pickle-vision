// Application state plus localStorage persistence.

import { clamp } from './lib/geometry.js';

const KEYS = {
  settings: 'picklevision.settings.v1',
  court: 'picklevision.court.v1',
  stats: 'picklevision.stats.v1',
};

export const DEFAULT_SETTINGS = {
  autoCourt: true,
  lines: true,
  ball: true,
  players: true,
  trail: true,
  sensitivity: 65,
  motion: 30,
  ballColor: '#d4e812',
};

export const state = {
  facingMode: 'environment',
  courtCorners: [],
  detectedCourt: null,
  isCalibrating: false,
  inCount: 0,
  outCount: 0,
  landingPoints: [],
  logEntries: [],
  settings: { ...DEFAULT_SETTINGS },
  persist: {
    settings: persistSettings,
    court: persistCourt,
    stats: persistStats,
  },
};

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage can be unavailable (private mode, quota); persistence is best-effort
  }
}

function isPoint(value) {
  return !!value && Number.isFinite(value.x) && Number.isFinite(value.y);
}

export function persistSettings() {
  write(KEYS.settings, state.settings);
}

export function persistCourt() {
  // Only manual calibration is persisted. An auto-detected court belongs to the current
  // camera view, so it is kept in memory for the session and re-detected on reload.
  write(KEYS.court, { corners: state.courtCorners });
}

export function persistStats() {
  write(KEYS.stats, {
    inCount: state.inCount,
    outCount: state.outCount,
    landingPoints: state.landingPoints,
  });
}

export function loadState() {
  const settings = read(KEYS.settings);
  if (settings) {
    const merged = { ...DEFAULT_SETTINGS, ...settings };
    merged.sensitivity = clamp(Number(merged.sensitivity) || DEFAULT_SETTINGS.sensitivity, 10, 100);
    merged.motion = clamp(Number(merged.motion) || DEFAULT_SETTINGS.motion, 5, 80);
    if (typeof merged.ballColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(merged.ballColor)) {
      merged.ballColor = DEFAULT_SETTINGS.ballColor;
    }
    for (const key of ['autoCourt', 'lines', 'ball', 'players', 'trail']) {
      merged[key] = !!merged[key];
    }
    state.settings = merged;
  }

  const court = read(KEYS.court);
  if (court && Array.isArray(court.corners) && court.corners.length === 4) {
    const valid = court.corners.every(
      (p) => isPoint(p) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
    );
    if (valid) state.courtCorners = court.corners;
  }

  const stats = read(KEYS.stats);
  if (stats) {
    state.inCount = Math.max(0, Number(stats.inCount) || 0);
    state.outCount = Math.max(0, Number(stats.outCount) || 0);
    if (Array.isArray(stats.landingPoints)) {
      state.landingPoints = stats.landingPoints
        .filter((p) => isPoint(p) && typeof p.inc === 'boolean')
        .slice(-60);
    }
  }
}
