// Verdicts, session stats, event log and the landing map.

import { el } from './dom.js';
import { state } from './state.js';
import { activeCourt } from './court.js';
import { fitPoints, lerpPoint, midpoint, pointInPolygon } from './lib/geometry.js';
import { videoAspect } from './viewport.js';

const MAX_LANDINGS = 60;
const MAX_LOG = 25;
const VERDICT_MS = 2200;
const KITCHEN_RATIO = 7 / 44;

let hideTimer = 0;
let minimapCtx = null;

export function judgeLanding(point, court) {
  if (!court) return;
  fireVerdict(pointInPolygon(point, court), point);
}

export function fireVerdict(inCourt, point) {
  if (inCourt) state.inCount++;
  else state.outCount++;

  state.landingPoints.push({ x: point.x, y: point.y, inc: inCourt });
  if (state.landingPoints.length > MAX_LANDINGS) state.landingPoints.shift();

  state.logEntries.unshift({ x: point.x, y: point.y, inc: inCourt, t: Date.now() });
  if (state.logEntries.length > MAX_LOG) state.logEntries.length = MAX_LOG;

  el.verdictBadge.textContent = inCourt ? 'IN' : 'OUT';
  el.verdictBadge.className = `verdict-badge ${inCourt ? 'in' : 'out'}`;
  el.verdictOverlay.classList.add('show');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => el.verdictOverlay.classList.remove('show'), VERDICT_MS);

  if (navigator.vibrate) navigator.vibrate(inCourt ? [50] : [80, 40, 80]);

  renderStats();
  renderLog();
  drawMiniMap();
  state.persist.stats();
}

export function renderStats() {
  const total = state.inCount + state.outCount;
  el.fIn.textContent = state.inCount;
  el.fOut.textContent = state.outCount;
  el.sIn.textContent = state.inCount;
  el.sOut.textContent = state.outCount;
  el.sTotal.textContent = total;
  el.sPct.textContent = total ? `${Math.round((state.inCount / total) * 100)}%` : '—';
}

export function renderLog() {
  el.logList.replaceChildren();

  for (const entry of state.logEntries) {
    const row = document.createElement('div');
    row.className = 'log-item';

    const dot = document.createElement('span');
    dot.className = `log-dot ${entry.inc ? 'in' : 'out'}`;

    const verdict = document.createElement('span');
    verdict.className = `log-verdict ${entry.inc ? 'in' : 'out'}`;
    verdict.textContent = entry.inc ? 'IN' : 'OUT';

    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = new Date(entry.t).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    row.append(dot, verdict, time);
    el.logList.appendChild(row);
  }
}

/**
 * Draws the court and every landing preserving the true court proportions.
 * Points are first projected into a common "aspect-correct" space, then uniformly fitted.
 */
export function drawMiniMap() {
  const canvas = el.trailCanvas;
  if (!canvas) return;

  const cssW = canvas.clientWidth || 335;
  const cssH = Math.round((cssW * 180) / 335);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelW = Math.max(1, Math.round(cssW * dpr));
  const pixelH = Math.max(1, Math.round(cssH * dpr));

  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }
  if (!minimapCtx) minimapCtx = canvas.getContext('2d');

  const ctx = minimapCtx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = '#0a0c0f';
  ctx.fillRect(0, 0, cssW, cssH);

  const aspect = videoAspect();
  const project = (point) => ({ x: point.x * aspect, y: point.y });
  const court = activeCourt();

  const frameCorners = [
    { x: 0, y: 0 },
    { x: aspect, y: 0 },
    { x: aspect, y: 1 },
    { x: 0, y: 1 },
  ];
  const base = court ? court.map(project) : frameCorners;
  const fit = fitPoints(base, cssW, cssH, 12);
  const map = (point) => {
    const projected = project(point);
    return { x: projected.x * fit.scale + fit.offsetX, y: projected.y * fit.scale + fit.offsetY };
  };

  if (court) {
    const mapped = court.map(map);

    ctx.beginPath();
    ctx.moveTo(mapped[0].x, mapped[0].y);
    for (let i = 1; i < mapped.length; i++) ctx.lineTo(mapped[i].x, mapped[i].y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(200, 241, 53, 0.08)';
    ctx.fill();
    ctx.strokeStyle = '#c8f135aa';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const [tl, tr, br, bl] = mapped;
    const netLeft = midpoint(tl, bl);
    const netRight = midpoint(tr, br);
    ctx.beginPath();
    ctx.moveTo(netLeft.x, netLeft.y);
    ctx.lineTo(netRight.x, netRight.y);
    ctx.strokeStyle = '#35f1c8aa';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.stroke();

    for (const ratio of [KITCHEN_RATIO, 1 - KITCHEN_RATIO]) {
      const a = lerpPoint(tl, bl, ratio);
      const b = lerpPoint(tr, br, ratio);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = 'rgba(200, 241, 53, 0.35)';
      ctx.lineWidth = 0.75;
      ctx.stroke();
    }
    ctx.setLineDash([]);

    for (const corner of mapped) {
      ctx.beginPath();
      ctx.arc(corner.x, corner.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#c8f135cc';
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = '#c8f13540';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(12, 12, cssW - 24, cssH - 24);
    ctx.setLineDash([]);
  }

  for (const landing of state.landingPoints) {
    const point = map(landing);
    ctx.beginPath();
    ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = landing.inc ? '#c8f135dd' : '#ff4d4ddd';
    ctx.fill();
    ctx.strokeStyle = landing.inc ? '#c8f135' : '#ff4d4d';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.fillStyle = '#c8f13588';
  ctx.font = '11px "DM Mono", monospace';
  ctx.fillText(`Landings: ${state.landingPoints.length}`, 12, cssH - 4);
}

export function resetScoring() {
  state.inCount = 0;
  state.outCount = 0;
  state.landingPoints.length = 0;
  state.logEntries.length = 0;
  clearTimeout(hideTimer);
  el.verdictOverlay.classList.remove('show');
  renderStats();
  renderLog();
  drawMiniMap();
  state.persist.stats();
}
