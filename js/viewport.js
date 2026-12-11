// Overlay canvas sizing and the frame <-> screen mapping.
//
// The video element uses object-fit: cover, so the visible image is a cropped, scaled
// version of the camera frame. Drawing in CSS pixels through this transform keeps every
// overlay (court, ball, players, trail) aligned with what the user actually sees.

import { el } from './dom.js';
import { coverTransform } from './lib/geometry.js';

let ctx = null;
let cssWidth = 0;
let cssHeight = 0;
let dpr = 1;
let videoWidth = 0;
let videoHeight = 0;
let current = { scale: 1, drawW: 0, drawH: 0, offsetX: 0, offsetY: 0 };

function recompute() {
  current = coverTransform(
    videoWidth || cssWidth,
    videoHeight || cssHeight,
    cssWidth,
    cssHeight
  );
}

export function initViewport() {
  ctx = el.overlayCanvas.getContext('2d');
  resizeViewport();
}

export function resizeViewport() {
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  cssWidth = window.innerWidth;
  cssHeight = window.innerHeight;

  const canvas = el.overlayCanvas;
  canvas.width = Math.max(1, Math.round(cssWidth * dpr));
  canvas.height = Math.max(1, Math.round(cssHeight * dpr));

  recompute();
}

export function setVideoSize(width, height) {
  if (width === videoWidth && height === videoHeight) return;
  videoWidth = width;
  videoHeight = height;
  recompute();
}

export function transform() {
  return current;
}

export function context() {
  return ctx;
}

export function videoAspect() {
  return videoWidth && videoHeight ? videoWidth / videoHeight : 16 / 9;
}

export function beginFrame() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
}
