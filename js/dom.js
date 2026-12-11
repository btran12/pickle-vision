// Single lookup point for every element the app touches.

export const el = {};

const IDS = [
  'videoEl',
  'overlayCanvas',
  'trailCanvas',
  'startScreen',
  'startError',
  'btnStart',
  'topHud',
  'ballDot',
  'floatStats',
  'fIn',
  'fOut',
  'verdictOverlay',
  'verdictBadge',
  'calibHint',
  'toolbar',
  'btnCalib',
  'btnFlip',
  'btnSettings',
  'btnClear',
  'sheet',
  'sheetBackdrop',
  'sIn',
  'sOut',
  'sTotal',
  'sPct',
  'togAutoCourt',
  'togLines',
  'togBall',
  'togPlayers',
  'togTrail',
  'sensitivity',
  'vSens',
  'motionThresh',
  'vMotion',
  'ballColorPicker',
  'calibSheetBtn',
  'btnResetCourt',
  'btnSheetClear',
  'logList',
];

export function cacheDom() {
  for (const id of IDS) {
    const node = document.getElementById(id);
    if (!node) console.warn(`PickleVision: missing element #${id}`);
    el[id] = node;
  }
}
