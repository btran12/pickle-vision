// Camera lifecycle. Every (re)start replaces the stream and restarts the pipeline exactly once.

import { el } from './dom.js';
import { state } from './state.js';
import { startPipeline, stopPipeline } from './app.js';

let stream = null;

function stopStream() {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
  stream = null;
}

function describeError(error) {
  switch (error && error.name) {
    case 'NotAllowedError':
      return 'Camera access was blocked. Allow it in the browser settings and try again.';
    case 'NotFoundError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
      return 'The camera is already in use by another app.';
    case 'OverconstrainedError':
      return 'This camera does not support the requested resolution.';
    default:
      return `Camera error: ${(error && error.message) || 'unknown'}`;
  }
}

export async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    el.startError.textContent =
      'Camera access needs a secure page. Open this app over HTTPS or http://localhost.';
    return;
  }

  stopPipeline();
  stopStream();
  el.startError.textContent = '';

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: state.facingMode },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
      audio: false,
    });
  } catch (error) {
    el.startError.textContent = describeError(error);
    return;
  }

  const video = el.videoEl;
  video.srcObject = stream;

  try {
    await video.play();
  } catch (error) {
    el.startError.textContent = describeError(error);
    stopStream();
    return;
  }

  el.startScreen.classList.add('is-hidden');
  document.body.classList.add('is-live');

  // play() can resolve before metadata is decoded; checking readyState avoids the
  // "listener added after the event already fired" hang.
  if (video.readyState >= 1 && video.videoWidth) {
    startPipeline();
  } else {
    video.addEventListener('loadedmetadata', () => startPipeline(), { once: true });
  }
}

export async function flipCamera() {
  state.facingMode = state.facingMode === 'environment' ? 'user' : 'environment';
  await startCamera();
}

export function isCameraActive() {
  return !!stream;
}
