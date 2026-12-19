// controller.js - decides what a touch MEANS while building the maze.
//
// The ways to use a tower:
//   Drag and drop   tray -> tile, tile -> tile, tile -> back to the tray
//   Tap a tower     on the map: shows its range. Tap an empty tile to hide it.
//
// The dragged tower is drawn exactly under the finger / mouse pointer.
// A press that moves less than CONFIG.dragThreshold pixels is a TAP, so a shaky
// finger never moves a tower by accident.
//
// While dragging we fill in `view.drag` and `view.previewRoutes`, which render.js draws.
// When something changed we call ui.refresh() to redraw.

import { CONFIG } from './config.js';
import { pixelToHex } from './hex.js';
import { sameTile } from './grid.js';
import { screenToMap } from './render.js';
import { attachGestures } from './input.js';
import {
  checkPlacement,
  previewRoutes,
  placeTower,
  moveTower,
  removeTower,
  hasTower,
} from './towers.js';

// The short message for a refused placement on `tile`, or null if there is nothing to say.
// It says WHY, for example "Can't build on lava".
function reasonText(reason, state, tile) {
  if (reason === 'blocked') return 'Path blocked';
  if (reason === 'castle') return "Can't build on the castle";
  if (reason === 'spawn') return "Can't build on a spawn point";
  if (reason === 'occupied') return 'There is already a tower here';
  if (reason === 'terrain') return "Can't build on " + state.map.tiles[tile.row][tile.col];
  return null;
}

// elements: { canvas, trayEl (one .tray-tower tile per tower), bottomBarEl }
// getState() = the current game state, getLayout() = the current map layout,
// view = the object render.js reads, ui = { refresh, showMessage, hideMessage }
export function createController({ canvas, trayEl, bottomBarEl, getState, getLayout, view, ui }) {
  // The press that is happening right now (null when nothing is pressed):
  //   { source: 'tray' | 'map', startX, startY, tile, fromTile, dragging }
  let gesture = null;

  // --- Helpers ----------------------------------------------------------------

  function tileAtCanvas(x, y) {
    const layout = getLayout();
    const p = screenToMap(x, y, layout);
    return pixelToHex(p.x, p.y, layout.size);
  }

  function toCanvas(info) {
    const box = canvas.getBoundingClientRect();
    return { x: info.x - box.left, y: info.y - box.top };
  }

  function isOver(element, info) {
    const box = element.getBoundingClientRect();
    return info.x >= box.left && info.x <= box.right && info.y >= box.top && info.y <= box.bottom;
  }

  function endDrag() {
    view.drag = null;
    view.previewRoutes = null;
    ui.hideMessage();
  }

  // --- Dragging ---------------------------------------------------------------

  // The finger moved (or lifted) during a drag: work out what is under the tower.
  function updateDrag(info, fromTile) {
    const state = getState();
    const finger = toCanvas(info);

    // The tower can be dropped back in the tray by letting go anywhere on the bottom bar.
    const overTray = isOver(bottomBarEl, info);
    // The tower is drawn under the finger, so the target is the tile under the finger.
    const target = overTray ? null : tileAtCanvas(finger.x, finger.y);
    const check = target ? checkPlacement(state, target, fromTile) : null;

    // Live route preview: as it would be if the tower landed here (or, if it
    // cannot land here, with the tower lifted off its old tile).
    const preview = previewRoutes(state, fromTile, check && check.ok ? target : null);

    view.drag = { fromTile, ghost: finger, target, check, overTray };
    view.previewRoutes = preview ? preview.routes : null;

    // Tell the player right away, while hovering, why a tile is refused.
    const text = check && !check.ok ? reasonText(check.reason, state, target) : null;
    if (text) ui.showMessage(text);
    else ui.hideMessage();
    ui.refresh();
  }

  // The finger lifted after a drag: do what the last position says.
  function finishDrag() {
    const state = getState();
    const drag = view.drag;
    endDrag();

    if (drag) {
      if (drag.overTray) {
        // Back to the tray (nothing to do if it came from the tray)
        if (drag.fromTile) removeTower(state, drag.fromTile);
      } else if (drag.target && drag.check && drag.check.ok) {
        if (!drag.fromTile) placeTower(state, drag.target);
        else if (!sameTile(drag.fromTile, drag.target)) moveTower(state, drag.fromTile, drag.target);
      }
      // else: refused or dropped outside the map: the tower stays where it was
    }
    view.selectedTower = null;
    ui.refresh();
  }

  // --- Taps -------------------------------------------------------------------

  function tapMap(tile) {
    const state = getState();
    if (tile && hasTower(state, tile)) {
      // Tapping the same tower again hides its range
      view.selectedTower = sameTile(view.selectedTower, tile) ? null : tile;
    } else {
      view.selectedTower = null;
    }
    ui.refresh();
  }

  // --- The press, from down to up ----------------------------------------------

  function onDown(source, info) {
    const state = getState();
    if (source === 'tray' && (state.stock <= 0 || state.phase !== 'build')) return; // nothing to drag
    // In the tray only a press ON a tower tile starts a drag, not the empty space between them
    if (source === 'tray' && !(info.target && info.target.closest('.tray-tower'))) return;
    const tile = source === 'map' ? tileAtCanvas(toCanvas(info).x, toCanvas(info).y) : null;
    gesture = {
      source,
      startX: info.x,
      startY: info.y,
      tile,
      // Only a tower on the map can be picked up from the map, and only in the build phase
      // (during a wave a tap still shows a tower's range)
      fromTile: source === 'map' && tile && state.phase === 'build' && hasTower(state, tile) ? tile : null,
      dragging: false,
    };
  }

  function onMove(info) {
    if (!gesture) return;
    if (getState().phase !== 'build') {
      // A wave started in the middle of a drag: drop it
      gesture = null;
      endDrag();
      ui.refresh();
      return;
    }
    if (!gesture.dragging) {
      const canDrag = gesture.source === 'tray' || gesture.fromTile !== null;
      const moved = Math.hypot(info.x - gesture.startX, info.y - gesture.startY);
      if (!canDrag || moved < CONFIG.dragThreshold) return; // still a tap
      gesture.dragging = true;
      view.selectedTower = null;
    }
    updateDrag(info, gesture.fromTile);
  }

  function onUp(info) {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    if (g.dragging) {
      updateDrag(info, g.fromTile);
      finishDrag();
    } else if (g.source === 'map') {
      tapMap(g.tile);
    }
    // A tap on the tray does nothing: towers are placed by dragging them onto the map.
  }

  function onCancel() {
    gesture = null;
    endDrag();
    ui.refresh();
  }

  attachGestures(canvas, {
    onDown: (info) => onDown('map', info),
    onMove,
    onUp,
    onCancel,
  });
  attachGestures(trayEl, {
    onDown: (info) => onDown('tray', info),
    onMove,
    onUp,
    onCancel,
  });

  return {
    // Forget everything (used when a new map starts)
    reset() {
      gesture = null;
      view.drag = null;
      view.previewRoutes = null;
      view.selectedTower = null;
    },
  };
}
