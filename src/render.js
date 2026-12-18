// render.js - everything that is DRAWN on the canvas.
// Flat debug art only: coloured hexagons, circles and text, no sprites.

import { CONFIG } from './config.js';
import { hexToPixel, hexCorners, hexWidth, mapPixelSize, rangeRadius } from './hex.js';
import { tileFromIndex } from './grid.js';
import { towerRange } from './towers.js';

// Work out how big to draw the map so it fits the space we have.
// `width` and `height` are the canvas size in CSS pixels.
// Returns { size, offsetX, offsetY }:
//   size    = hex corner distance in pixels (see hex.js)
//   offsetX = where the map starts from the left, offsetY = from the top
export function computeLayout(width, height) {
  const margin = CONFIG.mapMargin;
  const availableW = width - 2 * margin;
  const availableH = height - 2 * margin;

  // Pick the biggest hex size that fits BOTH the width and the height.
  // (mapPixelSize is proportional to size, so we measure it for size 1 and scale.)
  const unit = mapPixelSize(1);
  const size = Math.min(availableW / unit.width, availableH / unit.height);

  // Centre the map in the free space.
  const used = mapPixelSize(size);
  const offsetX = (width - used.width) / 2;
  const offsetY = (height - used.height) / 2;

  // Warn (in the browser console) if the hexes are too small to tap comfortably.
  if (hexWidth(size) < CONFIG.minHexWidth) {
    console.warn(
      'Hexes are only ' + hexWidth(size).toFixed(1) + ' px wide (wanted at least ' +
        CONFIG.minHexWidth + ' px).'
    );
  }

  return { size, offsetX, offsetY };
}

// Turn a screen position (relative to the canvas) into a position on the map area,
// ready to be given to pixelToHex.
export function screenToMap(x, y, layout) {
  return { x: x - layout.offsetX, y: y - layout.offsetY };
}

// Draw one hexagon path (does not fill or stroke it yet).
function hexPath(ctx, centerX, centerY, size) {
  const corners = hexCorners(centerX, centerY, size);
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < 6; i++) {
    ctx.lineTo(corners[i].x, corners[i].y);
  }
  ctx.closePath();
}

// A pill shape (a rectangle with fully round ends), for the length badge.
// (ctx.roundRect does the same but is missing on older phone browsers.)
function pillPath(ctx, x, y, w, h) {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.closePath();
}

// A tower is a round "body" with a dark dot in the middle (debug art).
function drawTowerShape(ctx, x, y, size, fill) {
  ctx.beginPath();
  ctx.arc(x, y, size * 0.55, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = CONFIG.colors.towerOutline;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, size * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = CONFIG.colors.towerOutline;
  ctx.fill();
}

// Draw the whole scene.
//   ctx    = the canvas drawing context
//   width/height = canvas size in CSS pixels
//   layout = result of computeLayout
//   state  = the game state (see towers.js): map, towers, routes
//   view   = what to show on top of the game:
//     showCoords      true to draw the coordinate overlay
//     selectedTower   the tapped tower { col, row } or null (its range is shown)
//     previewRoutes   routes to show instead of the real ones (while dragging) or null
//     drag            null, or while dragging a tower:
//                     { fromTile, ghost: {x, y}, target, check, overTray }
export function draw(ctx, width, height, layout, state, view) {
  const colors = CONFIG.colors;
  const { size, offsetX, offsetY } = layout;
  const { map } = state;
  const drag = view.drag;

  // Background
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);

  // Helper: centre of a tile on the screen
  function centerOf(col, row) {
    const p = hexToPixel(col, row, size);
    return { x: p.x + offsetX, y: p.y + offsetY };
  }

  // 1. Every tile: a coloured hexagon
  ctx.lineWidth = 1;
  ctx.strokeStyle = colors.tileOutline;
  for (let row = 0; row < CONFIG.mapRows; row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) {
      const c = centerOf(col, row);
      hexPath(ctx, c.x, c.y, size);
      ctx.fillStyle = colors[map.tiles[row][col]];
      ctx.fill();
      ctx.stroke();
    }
  }

  // 1b. Buff tiles get a "+" so they are told apart by shape as well as by colour
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(3, size * 0.16);
  ctx.strokeStyle = colors.buffMark;
  const arm = size * 0.3; // half the length of each stroke of the plus
  for (let row = 0; row < CONFIG.mapRows; row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) {
      if (map.tiles[row][col] !== 'buff') continue;
      const c = centerOf(col, row);
      ctx.beginPath();
      ctx.moveTo(c.x - arm, c.y);
      ctx.lineTo(c.x + arm, c.y);
      ctx.moveTo(c.x, c.y - arm);
      ctx.lineTo(c.x, c.y + arm);
      ctx.stroke();
    }
  }

  // 2. Castle and spawn points: a smaller coloured hexagon with a letter
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold ' + Math.round(size * 0.7) + 'px system-ui, sans-serif';

  function drawMarker(tile, fillColor, letter) {
    const c = centerOf(tile.col, tile.row);
    hexPath(ctx, c.x, c.y, size * 0.7);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(letter, c.x, c.y + 1);
  }
  drawMarker(map.castle, colors.castle, 'C');
  for (const spawn of map.spawns) {
    drawMarker(spawn, colors.spawn, 'S');
  }

  // 3. Range of the tower being dragged (around the tile it would land on) or of the
  //    tapped tower: a circle with a clear outline.
  //    The game measures range in whole tiles (hex distance). rangeRadius gives the circle
  //    that holds exactly those tiles, with its edge between two rings of tile centres.
  //    The distance between two neighbour tiles is hexWidth.
  const rangeCenter = drag && drag.target ? drag.target : view.selectedTower;
  if (rangeCenter) {
    const c = centerOf(rangeCenter.col, rangeCenter.row);
    const range = towerRange(map, rangeCenter.col, rangeCenter.row);
    const radius = rangeRadius(range) * hexWidth(size);
    ctx.beginPath();
    ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = colors.range;
    ctx.fill();
    // A dark line under a bright one keeps the outline clear on every terrain colour
    ctx.lineWidth = 5;
    ctx.strokeStyle = colors.rangeOutlineShadow;
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = colors.rangeOutline;
    ctx.stroke();
  }

  // 4. The route from each spawn point to the castle, with its length badge.
  //    While dragging, this is the preview route for the tower's new place.
  const routes = view.previewRoutes || state.routes;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const { route } of routes) {
    ctx.beginPath();
    route.forEach((tile, i) => {
      const c = centerOf(tile.col, tile.row);
      if (i === 0) ctx.moveTo(c.x, c.y);
      else ctx.lineTo(c.x, c.y);
    });
    // A dark line under a bright one keeps it readable on every terrain colour
    ctx.lineWidth = Math.max(5, size * 0.28);
    ctx.strokeStyle = colors.routeOutline;
    ctx.stroke();
    ctx.lineWidth = Math.max(3, size * 0.14);
    ctx.strokeStyle = colors.route;
    ctx.stroke();
  }
  // The badge sits on the middle tile of the route and shows its length in time units.
  ctx.font = 'bold ' + Math.round(size * 0.55) + 'px system-ui, sans-serif';
  for (const { route, cost } of routes) {
    const middle = route[Math.floor(route.length / 2)];
    const c = centerOf(middle.col, middle.row);
    const label = String(cost);
    const badgeW = ctx.measureText(label).width + size * 0.5;
    const badgeH = size * 0.8;
    pillPath(ctx, c.x - badgeW / 2, c.y - badgeH / 2, badgeW, badgeH);
    ctx.fillStyle = colors.badgeFill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = colors.routeOutline;
    ctx.stroke();
    ctx.fillStyle = colors.badgeText;
    ctx.fillText(label, c.x, c.y + 1);
  }

  // 5. The towers. A tower being dragged from the map leaves a dashed circle behind.
  for (const index of state.towers) {
    const tile = tileFromIndex(index);
    const c = centerOf(tile.col, tile.row);
    const isLifted = drag && drag.fromTile && drag.fromTile.col === tile.col && drag.fromTile.row === tile.row;
    if (isLifted) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, size * 0.55, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = colors.tower;
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      drawTowerShape(ctx, c.x, c.y, size, colors.tower);
    }
  }

  // 6. The tapped tower: a thick white outline
  if (view.selectedTower) {
    const c = centerOf(view.selectedTower.col, view.selectedTower.row);
    hexPath(ctx, c.x, c.y, size - 1);
    ctx.lineWidth = 3;
    ctx.strokeStyle = colors.selected;
    ctx.stroke();
  }

  // 7. While dragging: the target tile turns green (allowed) or red (refused),
  //    and the tower itself follows the finger, one hex above it.
  if (drag) {
    let ghostColor = colors.ghostNeutral;
    if (drag.target && drag.check) {
      const c = centerOf(drag.target.col, drag.target.row);
      hexPath(ctx, c.x, c.y, size);
      ctx.fillStyle = drag.check.ok ? colors.valid : colors.invalid;
      ctx.fill();
      ghostColor = drag.check.ok ? colors.ghostValid : colors.ghostInvalid;
    }
    drawTowerShape(ctx, drag.ghost.x, drag.ghost.y, size, ghostColor);
  }

  // 8. Coordinate overlay (switched on with the toolbar button)
  if (view.showCoords) {
    ctx.fillStyle = colors.coordText;
    ctx.font = Math.round(size * 0.42) + 'px system-ui, sans-serif';
    for (let row = 0; row < CONFIG.mapRows; row++) {
      for (let col = 0; col < CONFIG.mapCols; col++) {
        const c = centerOf(col, row);
        // Put the label a little below the centre so it does not cover the C / S letters
        ctx.fillText(col + ',' + row, c.x, c.y + size * 0.55);
      }
    }
  }
}
