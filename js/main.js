import { cacheDom, el } from './dom.js';
import { loadState, state } from './state.js';
import { initViewport, resizeViewport } from './viewport.js';
import { initUI } from './ui.js';
import { activeCourt } from './court.js';
import { fireVerdict } from './scoring.js';
import { startPipeline, stopPipeline } from './app.js';

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!/^https?:$/.test(location.protocol)) return;

  navigator.serviceWorker.register('./sw.js').catch((error) => {
    console.warn('PickleVision: service worker registration failed', error);
  });
}

cacheDom();
loadState();
initViewport();
initUI();
resizeViewport();
registerServiceWorker();

// Small debug surface: useful from the console and for smoke tests.
window.PickleVision = { state, el, activeCourt, fireVerdict, startPipeline, stopPipeline };
