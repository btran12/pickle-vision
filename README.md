# PickleVision

A real-time pickleball line judge that runs entirely in the browser. Point your phone's rear camera at the court, tap the four corners once, and PickleVision detects the ball, tracks its landing spot, and calls **IN** or **OUT** with a live scoreboard.

No build step, no server-side code, no data leaves the device.

## Features

### Camera & mobile-first UI
- Fullscreen rear-camera feed (`object-fit: cover`) with one-tap front/rear flip
- Annotations are projected through the same cover transform as the video, so overlays stay aligned with what you see even when the feed is cropped on a portrait screen
- Safe-area insets, haptic verdict feedback, touch-sized controls, installable as a web app

### Court detection & calibration
- **Auto detection** — perspective-aware: a Hough transform finds the two converging sidelines and the near baseline, and a court-surface colour probe locates the far edge (the far baseline is often hidden behind the net). Corners are the line intersections, locked in once two consecutive results agree.
- **Manual 4-corner calibration** — tap top-left → top-right → bottom-right → bottom-left; saved across reloads
- Overlay shows the court polygon, the **net line**, and both **kitchen lines** at their true position (7 ft of a 44 ft court), with labelled corners
- Calibration is stored normalized to the camera frame, so it survives orientation and window-size changes

### Ball tracking
- Works on a **pale, tiny ball** (5-10 px at 640 px wide): instead of matching a fixed RGB colour, it scores a multi-scale **difference-of-boxes** response, which fires on a small isolated bright spot and ignores large bright regions like a player's shirt
- Global pass requires frame-to-frame motion (so static court lines are ignored); a second pass searches a small window around the tracked position with colour only, because a landed ball stops moving
- Blobs are rejected unless they are small, roughly round and reasonably solid — this keeps white court lines and corner junctions out
- Trajectory-aware landing rule: 3+ fast frames, then a stop that holds for 120 ms, inside the court polygon, with a 1.2 s cooldown
- Glowing marker with crosshair, colour-coded IN/OUT, plus a motion trail

### Player detection
- COCO-SSD through TensorFlow.js, throttled to ~1.4 Hz on the detection canvas so it never blocks the render loop
- Confidence-labelled person boxes; degrades gracefully if the model cannot load

### Stats & history
- Live IN/OUT counters, session totals, % IN
- Landing map that preserves the real court proportions
- Timestamped event log of the last 25 calls
- Stats, landing map, settings and manual calibration persist via `localStorage`

### Offline & installable
- Web app manifest with PNG icons, standalone display
- Service worker: network-first for app files (updates apply on the next load), cache-first for the TensorFlow.js CDN assets and fonts

## Getting started

Camera access requires a secure context, so `file://` will not work.

```powershell
# any static file server works
npx serve .
# or
python -m http.server 8000
```

Open `http://localhost:8000` on your computer, or `http://<your-lan-ip>:8000` on your phone. Some mobile browsers only grant camera access on `localhost` or HTTPS — use a tunnel or an HTTPS host if the phone blocks it.

Tap **ACTIVATE CAMERA**, allow permission, then open **Settings → Start calibration** and tap the four corners on the live view.

## Controls

| Control | What it does |
| --- | --- |
| **Calibrate** | Start 4-corner calibration (tap the corners in order; the button again cancels) |
| **Flip cam** | Switch between rear and front camera |
| **Settings** | Stats, landing map, display toggles, tuning, calibration, event log |
| **Clear** | Reset stats, log, landing map and trail |

## Settings

**Display:** Auto Court Detection · Court Lines Overlay · Ball Marker · Player Detection · Motion Trail

**Tuning:** Detection Sensitivity (contrast floor) · Motion Threshold (frame-difference gate)

Turning **Auto Court Detection** off discards the auto-detected court (manual calibration is unaffected); turning it back on re-detects.

## How it works

```
video element ──(drawImage, 640px wide)──> detection canvas ──> getImageData
                                                                    │
             ┌──────────────────────────────────────────────────────┤
             ▼                          ▼                           ▼
   court detection (Hough)     player detection (COCO-SSD)   ball detection
   every 500 ms until locked   throttled to 700 ms           difference-of-boxes
                                                             + motion + shape
                                                                    │
                                                          trajectory tracker
                                                                    │
                                              landing → point-in-polygon → verdict
                                                                    │
                                                     stats · log · landing map
```

The overlay canvas is sized to the viewport (device pixel ratio aware) and drawn in CSS pixels. Normalized coordinates are mapped with `coverTransform(srcW, srcH, viewportW, viewportH)`, which is the same crop-and-scale the browser applies to the `<video>`.

Detection runs on a 640 px-wide copy of the frame: big enough that a distant ball still covers a handful of pixels, while the per-frame readback stays ~9× smaller than a 1080p `getImageData`.

Only manual calibration is persisted. An auto-detected court belongs to the current camera view, so it is re-detected on every load instead of going stale.

## Project structure

```
index.html               app shell and markup
styles/main.css          UI styling
manifest.webmanifest     PWA metadata
sw.js                    app-shell service worker
icons/                   PWA icons (192, 512)
js/
  main.js                bootstrap
  app.js                 render pipeline (single loop, generation-guarded)
  camera.js              getUserMedia, flip, error handling
  court.js               calibration, auto-detect orchestration, court drawing
  ball.js                detection pass, tracker wiring, ball/trail drawing
  players.js             COCO-SSD model and boxes
  scoring.js             verdicts, stats, log, landing map
  ui.js                  toolbar, sheet, settings bindings
  viewport.js            canvas sizing and frame ↔ screen transforms
  state.js               state + localStorage
  dom.js                 element lookup
  lib/                   pure, DOM-free logic (unit tested)
    geometry.js          point-in-polygon, cover transform, corner sorting
    court-detect.js      Hough lines + surface probe
    ball-detect.js       difference-of-boxes blob detection
    ball-track.js        landing state machine
tests/                   node:test suites for lib/
```

## Development

```powershell
npm test      # node --test, no dependencies
npm start     # python -m http.server 8000 (or use npx serve .)
```

The files in `js/lib/` avoid DOM access specifically so they can be exercised in Node: geometry mapping, court detection on synthetic frames, ball candidate detection, and the landing state machine all have tests.

`window.PickleVision` exposes `state`, `activeCourt`, `fireVerdict`, `startPipeline` and `stopPipeline` for console debugging and smoke tests.

When changing shell files, bump `CACHE_VERSION` in [sw.js](./sw.js) so installed clients refresh their precache.

## Browser support & limitations

- Requires `getUserMedia`: Chrome, Edge, Safari, Firefox. Best on a phone with a stable rear-camera view.
- Auto court detection needs the two sidelines, one baseline and the court surface to be visible. It handles perspective, but a court shot from an extreme angle, a heavily occluded court, or a surface that blends into the background will fall back to manual calibration — which is always more reliable.
- The far court edge is estimated from the surface boundary, so it can be a little generous (a few feet) when the surface extends past the far baseline.
- Judging uses 2D screen position only. Ball height is not modelled, so a bouncing ball is judged where it projects onto the court.
- Very small, fast balls can be missed between frames. 640 px detection width is a compromise between reach and frame rate; the engine keeps up at 30 fps on a current phone.
- The first second after starting can drop frames while the camera and the COCO-SSD model warm up.
- The COCO-SSD model load briefly blocks the main thread (~0.5-1 s) a couple of seconds after start; player boxes appear afterwards.

## Privacy

Video is processed locally and never uploaded. The only network requests are for the TensorFlow.js/COCO-SSD libraries and Google Fonts, both from their CDNs (and cached for offline use).
