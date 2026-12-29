// controller.js - decides what a touch MEANS while building the maze.
//
// The ways to use a tower:
//   Drag and drop   tray -> tile, tile -> tile, tile -> back to the tray
//   Drag the map    (not a tower) scrolls a tall map up and down; so does the mouse wheel.
//   Tap a tower     on the map: shows its range. Tap an empty tile to hide it.
//   Tap a tile      without a tower: says what that kind of tile does (grass, rock, water, lava ...).
//
// The dragged tower is drawn exactly under the finger / mouse pointer.
// A press that moves less than CONFIG.dragThreshold pixels is a TAP, so a shaky
// finger never moves a tower by accident.
//
// While dragging we fill in `view.drag` and `view.previewRoutes`, which render.js draws.
// When something changed we call ui.refresh() to redraw.

import { CONFIG } from './config.js';
import { pixelToHex } from './hex.js';
import { sameTile, tileKind } from './grid.js';
import { screenToMap, isInView } from './render.js';
import { attachGestures } from './input.js';
import {
  checkPlacement,
  previewRoutes,
  placeTower,
  moveTower,
  removeTower,
  hasTower,
  towerTypeAt,
  levelAt,
  upgradedLevel,
} from './towers.js';
import { typeOf } from './towertypes.js';

// The short message for a refused placement on `tile`, or null if there is nothing to say.
// It says WHY, for example "Can't build on lava".
function reasonText(reason, state, tile) {
  if (reason === 'blocked') return 'Path blocked';
  if (reason === 'gold') return 'Not enough gold';
  if (reason === 'castle') return "Can't build on the castle";
  if (reason === 'spawn') return "Can't build on a spawn point";
  if (reason === 'occupied') return 'There is already a tower here';
  if (reason === 'needwater') return 'A Water tower must be built on a water tile';
  if (reason === 'maxlevel') return 'Already level ' + CONFIG.tower.maxLevel;
  if (reason === 'terrain') {
    const type = state.map.tiles[tile.row][tile.col];
    if (type === 'burnt') return "Can't build on burnt ground";
    if (type === 'speed') return "Can't build on a speed tile";
    if (type === 'checkpoint') return "Can't build on a checkpoint";
    return "Can't build on " + type;
  }
  return null;
}

// elements: { canvas, trayEl (one .tray-tower tile per tower), bottomBarEl }
// getState() = the current game state, getLayout() = the current map layout,
// view = the object render.js reads, ui = { refresh, showMessage(text, good), hideMessage,
// scrollBy(pixels), skipReveal() -> true if a new map was still appearing }
export function createController({ canvas, trayEl, bottomBarEl, getState, getLayout, view, ui }) {
  // The press that is happening right now (null when nothing is pressed):
  //   { source: 'tray' | 'map', startX, startY, tile, fromTile, type, dragging }
  //   type = the type id of the tower being dragged (from the tray tile pressed, or the map tile)
  let gesture = null;

  let lastDragInfo = null; // where the dragging finger is, for scrolling at the edges

  // --- Helpers ----------------------------------------------------------------

  function tileAtCanvas(x, y) {
    const layout = getLayout();
    if (!isInView(y, layout)) return null; // the hidden part of a tall map cannot be touched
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
  function updateDrag(info, fromTile, type) {
    lastDragInfo = info;
    const state = getState();
    const finger = toCanvas(info);

    // The tower can be dropped back in the tray by letting go anywhere on the bottom bar.
    // Except an upgraded tower: the tray does not remember levels, so it would lose them.
    const aboveTray = isOver(bottomBarEl, info);
    const trayRefused = aboveTray && fromTile !== null && levelAt(state, fromTile) > 1;
    const overTray = aboveTray && !trayRefused;
    // The tower is drawn under the finger, so the target is the tile under the finger.
    const target = aboveTray ? null : tileAtCanvas(finger.x, finger.y);
    const check = target ? checkPlacement(state, target, fromTile, type) : null;

    // Live route preview: as it would be if the tower landed here (or, if it
    // cannot land here, with the tower lifted off its old tile).
    const preview = previewRoutes(state, fromTile, check && check.ok ? target : null, type);

    view.drag = { fromTile, type, ghost: finger, target, check, overTray };
    view.previewRoutes = preview ? preview.routes : null;

    // Tell the player right away, while hovering, why a tile is refused, or that this drop
    // is an upgrade (shown in green).
    const text = check && !check.ok ? reasonText(check.reason, state, target) : null;
    if (text) ui.showMessage(text);
    else if (overTray && fromTile && state.gold !== null) ui.showMessage('Sell for ' + typeOf(type).cost + ' gold', true);
    else if (check && check.upgrade) ui.showMessage('Upgrade to level ' + upgradedLevel(state, target, fromTile), true);
    else if (trayRefused) ui.showMessage(state.gold !== null ? "Upgraded towers can't be sold" : "Upgraded towers can't go back in the tray");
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
        if (!drag.fromTile) placeTower(state, drag.target, drag.type);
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
    view.infoType = null;
    const shownBefore = view.infoTile;
    view.infoTile = null;
    if (tile && hasTower(state, tile)) {
      // Tapping the same tower again hides its range
      view.selectedTower = sameTile(view.selectedTower, tile) ? null : tile;
    } else {
      // Tapping a tile without a tower tells what that kind of tile does (tapping it again hides
      // the text). A tap outside the map just clears everything.
      view.selectedTower = null;
      if (tile && tileKind(state.map, tile.col, tile.row) && !sameTile(shownBefore, tile)) view.infoTile = tile;
    }
    ui.refresh();
  }

  // --- The press, from down to up ----------------------------------------------

  function onDown(source, info) {
    // A press while a new map is appearing only skips to the end of it
    if (ui.skipReveal()) return;
    const state = getState();
    if (source === 'tray' && state.phase !== 'build') return;
    // In the tray only a press ON a tower tile starts a drag, not the empty space between them.
    // The tile says which type of tower it is (data-type).
    const trayTile = source === 'tray' && info.target ? info.target.closest('.tray-tower') : null;
    if (source === 'tray' && !trayTile) return;
    const tile = source === 'map' ? tileAtCanvas(toCanvas(info).x, toCanvas(info).y) : null;
    gesture = {
      source,
      startX: info.x,
      startY: info.y,
      lastY: info.y,
      panning: false, // true while the finger is scrolling the map
      tile,
      // Only a tower on the map can be picked up from the map, and only in the build phase
      // (during a wave a tap still shows a tower's range)
      fromTile: source === 'map' && tile && state.phase === 'build' && hasTower(state, tile) ? tile : null,
      type: trayTile ? trayTile.dataset.type : null,
      dragging: false,
    };
    // A map tower being picked up is of the type that stands there
    if (gesture.fromTile) gesture.type = towerTypeAt(state, gesture.fromTile);
  }

  function onMove(info) {
    if (!gesture) return;
    // A press on the map that did not pick up a tower scrolls the map (in any phase)
    if (gesture.source === 'map' && gesture.fromTile === null) {
      if (!gesture.panning && Math.hypot(info.x - gesture.startX, info.y - gesture.startY) < CONFIG.dragThreshold) return;
      gesture.panning = true;
      ui.scrollBy(gesture.lastY - info.y);
      gesture.lastY = info.y;
      return;
    }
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
      view.infoType = null;
      view.infoTile = null;
    }
    updateDrag(info, gesture.fromTile, gesture.type);
  }

  function onUp(info) {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    if (g.panning) return; // it was a scroll, not a tap
    if (g.dragging) {
      updateDrag(info, g.fromTile, g.type);
      finishDrag();
    } else if (g.source === 'map') {
      tapMap(g.tile);
    } else if (g.source === 'tray') {
      // A tap on a tray tile only tells what that tower does: towers are placed by dragging.
      view.selectedTower = null;
      view.infoTile = null;
      view.infoType = g.type;
      ui.refresh();
    }
  }

  function onCancel() {
    gesture = null;
    endDrag();
    ui.refresh();
  }

  // The mouse wheel scrolls a tall map
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    if (ui.skipReveal()) return;
    ui.scrollBy(event.deltaY * (event.deltaMode === 1 ? 20 : 1)); // some browsers count in lines
    if (view.drag && lastDragInfo) updateDrag(lastDragInfo, view.drag.fromTile, view.drag.type);
  }, { passive: false });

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
    // Called every frame: while a tower is held near the top or bottom of the map, scroll that way.
    autoScroll(seconds) {
      if (!view.drag || !gesture || view.drag.overTray || isOver(bottomBarEl, lastDragInfo)) return;
      const layout = getLayout();
      const zone = CONFIG.scroll.edgeZone * layout.size;
      const y = view.drag.ghost.y;
      const way = y < layout.viewTop + zone ? -1 : y > layout.viewTop + layout.viewHeight - zone ? 1 : 0;
      const before = layout.scrollY;
      if (way) ui.scrollBy(way * CONFIG.scroll.edgeSpeed * layout.size * seconds);
      if (layout.scrollY !== before) updateDrag(lastDragInfo, view.drag.fromTile, view.drag.type);
    },

    // Forget everything (used when a new map starts)
    reset() {
      gesture = null;
      view.drag = null;
      view.previewRoutes = null;
      view.selectedTower = null;
      view.infoType = null;
      view.infoTile = null;
    },
  };
}
