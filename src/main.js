// main.js - starts the game and connects the pieces:
//   config.js (numbers)      rng.js (seeded random)   generator.js (the map)
//   hex.js (maths)           pathing.js (routes)      towers.js (towers and rules)
//   render.js (drawing)      controller.js (what touches mean)   input.js (raw touches)

import { generateMap } from './generator.js';
import { randomSeed } from './rng.js';
import { createGameState } from './towers.js';
import { computeLayout, draw } from './render.js';
import { createController } from './controller.js';

const canvas = document.getElementById('game');
const stage = document.getElementById('stage');
const seedLabel = document.getElementById('seed-label');
const coordsButton = document.getElementById('coords-button');
const newMapButton = document.getElementById('new-map-button');
const messageEl = document.getElementById('message');
const bottomBar = document.getElementById('bottom-bar');
const trayTower = document.getElementById('tray-tower');
const trayCount = document.getElementById('tray-count');
const ctx = canvas.getContext('2d');

// The game: the map, the towers and the routes (see towers.js). Set by startGame().
let state = null;

// What the player currently sees on top of the game. The drawing code reads this.
const view = {
  showCoords: false,
  selectedTower: null, // the tapped tower, or null
  previewRoutes: null, // routes shown while dragging, or null
  drag: null, // the tower being dragged, or null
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
  if (!state || !layout) return;
  draw(ctx, width, height, layout, state, view);
}

// --- Screen updates ------------------------------------------------------------

// The tray shows how many towers are left, and the bar lights up when a tower from the map
// is dragged over it.
function updateTray() {
  trayCount.textContent = 'x' + state.stock;
  trayTower.classList.toggle('empty', state.stock === 0);
  bottomBar.classList.toggle('drop-target', !!(view.drag && view.drag.fromTile && view.drag.overTray));
}

// The message over the map ("Path blocked", "Cannot build here"). It shows while the
// dragged tower hovers over a tile that is refused, and goes away when that stops.
function showMessage(text) {
  messageEl.textContent = text;
  messageEl.classList.add('visible');
}

function hideMessage() {
  messageEl.classList.remove('visible');
}

function refresh() {
  redraw();
  updateTray();
}

// --- Input -------------------------------------------------------------------

const controller = createController({
  canvas,
  trayTowerEl: trayTower,
  bottomBarEl: bottomBar,
  getState: () => state,
  getLayout: () => layout,
  view,
  ui: { refresh, showMessage, hideMessage },
});

// --- Starting a game -----------------------------------------------------------

// Make the map for `seed` and start with an empty maze. The seed goes into the address
// bar, so the page can be reloaded or shared and gives the same map.
function startGame(seed) {
  let map;
  try {
    map = generateMap(seed);
  } catch (error) {
    // Should never happen (see generator.test.js), but never leave the player with a blank screen
    console.error(error);
    seed = randomSeed();
    map = generateMap(seed);
  }

  state = createGameState(map);
  controller.reset();
  hideMessage();
  seedLabel.textContent = 'Seed: ' + seed;

  const url = new URL(window.location.href);
  url.searchParams.set('seed', seed);
  window.history.replaceState(null, '', url);

  refresh();
}

// The buttons in the top bar.
coordsButton.addEventListener('click', () => {
  view.showCoords = !view.showCoords;
  coordsButton.textContent = 'Coords: ' + (view.showCoords ? 'on' : 'off');
  redraw();
});

newMapButton.addEventListener('click', () => startGame(randomSeed()));

// Redraw whenever the window changes size (or the phone is rotated).
window.addEventListener('resize', resize);

// Start with the seed from the address (?seed=...), or a new random one.
const seedFromUrl = (new URLSearchParams(window.location.search).get('seed') || '').trim().slice(0, 20);
startGame(seedFromUrl || randomSeed());
resize();
