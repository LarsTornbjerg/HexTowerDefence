// main.js - starts the game and connects the pieces:
//   config.js (numbers)  grid.js (the map)  hex.js (maths)
//   render.js (drawing)  input.js (touch and mouse)

import { makeDebugGrid } from './grid.js';
import { pixelToHex } from './hex.js';
import { computeLayout, draw, screenToMap } from './render.js';
import { attachInput } from './input.js';

const canvas = document.getElementById('game');
const stage = document.getElementById('stage');
const infoLine = document.getElementById('info');
const coordsButton = document.getElementById('coords-button');
const ctx = canvas.getContext('2d');

const grid = makeDebugGrid();

// What the player currently sees. The drawing code reads this.
const view = {
  selected: null, // the tapped tile, or null
  trail: [], // tiles passed over during the current / last drag
  showCoords: false,
};

// Canvas size in CSS pixels and the map layout. Set by resize().
let width = 0;
let height = 0;
let layout = null;

// --- Sizing -----------------------------------------------------------------

// Make the canvas fill the stage and sharp on high-resolution (retina) phone screens.
function resize() {
  const box = stage.getBoundingClientRect();
  width = box.width;
  height = box.height;

  // devicePixelRatio is how many real screen pixels make up one CSS pixel.
  // Phones often have 2 or 3. We draw at that finer resolution to avoid a blurry map.
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0); // after this we can keep using CSS pixels

  layout = computeLayout(width, height);
  redraw();
}

function redraw() {
  draw(ctx, width, height, layout, grid, view);
}

// --- Info line ---------------------------------------------------------------

function describeTile(tile) {
  const kind = grid.tiles[tile.row][tile.col];
  let text = 'Tile ' + tile.col + ',' + tile.row + ' (' + kind + ')';
  if (grid.castle.col === tile.col && grid.castle.row === tile.row) text += ' - castle';
  for (const spawn of grid.spawns) {
    if (spawn.col === tile.col && spawn.row === tile.row) text += ' - spawn point';
  }
  return text;
}

function updateInfo() {
  if (!view.selected) {
    infoLine.textContent = 'Tap a tile';
  } else if (view.trail.length > 1) {
    infoLine.textContent =
      'Dragged over ' + view.trail.length + ' tiles. Now on: ' + describeTile(view.selected);
  } else {
    infoLine.textContent = describeTile(view.selected);
  }
}

// --- Input -------------------------------------------------------------------

// Which tile is under this canvas position? (null if none)
function getTileAt(x, y) {
  const p = screenToMap(x, y, layout);
  return pixelToHex(p.x, p.y, layout.size);
}

attachInput(canvas, getTileAt, {
  // Finger down: start a new selection and a new trail
  onPress(tile) {
    view.selected = tile;
    view.trail = tile ? [tile] : [];
    updateInfo();
    redraw();
  },
  // Finger moved onto a different tile: add it to the trail
  onDrag(tile) {
    if (tile) {
      view.selected = tile;
      view.trail.push(tile);
    }
    updateInfo();
    redraw();
  },
  // Finger up: nothing to do yet. The last tile stays highlighted.
  onRelease() {},
});

// The coordinates button turns the overlay on and off.
coordsButton.addEventListener('click', () => {
  view.showCoords = !view.showCoords;
  coordsButton.textContent = 'Coordinates: ' + (view.showCoords ? 'on' : 'off');
  redraw();
});

// Redraw whenever the window changes size (or the phone is rotated).
window.addEventListener('resize', resize);
resize();
