// render.js - everything that is DRAWN on the canvas.
// Flat debug art only: coloured hexagons and text, no sprites.

import { CONFIG } from './config.js';
import { hexToPixel, hexCorners, hexWidth, mapPixelSize } from './hex.js';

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

// Draw the whole scene.
//   ctx    = the canvas drawing context
//   width/height = canvas size in CSS pixels
//   layout = result of computeLayout
//   grid   = result of makeDebugGrid
//   view   = what to show: { selected, trail, showCoords }
export function draw(ctx, width, height, layout, grid, view) {
  const colors = CONFIG.colors;
  const { size, offsetX, offsetY } = layout;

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
      ctx.fillStyle = colors[grid.tiles[row][col]];
      ctx.fill();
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
  drawMarker(grid.castle, colors.castle, 'C');
  for (const spawn of grid.spawns) {
    drawMarker(spawn, colors.spawn, 'S');
  }

  // 3. The trail of tiles passed over while dragging (a light wash on top)
  for (const tile of view.trail) {
    const c = centerOf(tile.col, tile.row);
    hexPath(ctx, c.x, c.y, size);
    ctx.fillStyle = colors.trail;
    ctx.fill();
  }

  // 4. The selected (tapped) tile: a thick white outline
  if (view.selected) {
    const c = centerOf(view.selected.col, view.selected.row);
    hexPath(ctx, c.x, c.y, size - 1);
    ctx.lineWidth = 3;
    ctx.strokeStyle = colors.selected;
    ctx.stroke();
  }

  // 5. Coordinate overlay (switched on with the toolbar button)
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

// Turn a screen position (relative to the canvas) into a position on the map area,
// ready to be given to pixelToHex.
export function screenToMap(x, y, layout) {
  return { x: x - layout.offsetX, y: y - layout.offsetY };
}
