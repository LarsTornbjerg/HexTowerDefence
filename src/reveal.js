// reveal.js - how a new tall map appears: row by row from the enemy spawns at the top down to the
// castle, with the camera following. Only timing and numbers here; render.js draws it and main.js
// runs it.
//
// A reveal is { rows, start, time }: the rows of the map, when it began (ms) and how many seconds it
// has been going.

import { CONFIG } from './config.js';

export function createReveal(rows, now) {
  return { rows, start: now, time: 0 };
}

// When the tile at (col, row) starts to appear, in seconds.
function tileStart(col, row) {
  const { rowsPerSecond, colDelay } = CONFIG.reveal;
  return row / rowsPerSecond + col * colDelay;
}

// How much of the tile at (col, row) is there: 0 = nothing yet, 1 = all of it.
export function tileProgress(reveal, col, row) {
  return Math.max(0, Math.min(1, (reveal.time - tileStart(col, row)) / CONFIG.reveal.fade));
}

// Is the last tile there?
export function revealDone(reveal, now) {
  const end = tileStart(CONFIG.mapCols - 1, reveal.rows - 1) + CONFIG.reveal.fade;
  return (now - reveal.start) / 1000 >= end;
}

// How many rows down the reveal has come (a fraction, so the camera moves smoothly).
export function revealFront(reveal) {
  return Math.min(reveal.rows, reveal.time * CONFIG.reveal.rowsPerSecond);
}

// Where the camera wants to be: the newest row three quarters of the way down the screen. (A row is
// 1.5 hex sizes high.) setScroll keeps it inside the map.
export function revealScroll(reveal, layout) {
  return revealFront(reveal) * 1.5 * layout.size - layout.viewHeight * 0.75;
}
