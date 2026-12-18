// grid.js - the tile types and small helpers for tiles.
//
// A map is made by generator.js. It looks like this:
//   { tiles, castle, spawns, seed }
//     tiles[row][col] = tile type (a string from TILE)
//     castle = { col, row }
//     spawns = list of { col, row }

import { CONFIG } from './config.js';

// The tile types. A tile is "normal" ground, or one of the terrain types.
export const TILE = {
  NORMAL: 'normal',
  ROCK: 'rock',
  WATER: 'water',
  LAVA: 'lava',
  BUFF: 'buff',
};

// Every tile gets one number: 0 is the top-left tile, then along the row, then the next row.
// We use it to store tiles in lists and to break ties in the same way every time.
export function tileIndex(col, row) {
  return row * CONFIG.mapCols + col;
}

// The opposite of tileIndex: the { col, row } of tile number `index`.
export function tileFromIndex(index) {
  return { col: index % CONFIG.mapCols, row: Math.floor(index / CONFIG.mapCols) };
}

// Can a tower stand on this kind of ground? (GDD: normal and buff tiles only)
export function isBuildableTerrain(type) {
  return type === TILE.NORMAL || type === TILE.BUFF;
}

// Are these two tiles the same one? (Either can be null.)
export function sameTile(a, b) {
  if (a === null || b === null) return a === b;
  return a.col === b.col && a.row === b.row;
}
