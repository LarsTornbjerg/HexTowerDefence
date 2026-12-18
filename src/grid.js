// grid.js - what is on each tile of the map.
//
// For M0 the map is a hand-drawn DEBUG map so every tile type can be seen.
// In M1 a seeded generator replaces it.

import { CONFIG } from './config.js';

// The tile types. A tile is "normal" ground, or one of the terrain types.
export const TILE = {
  NORMAL: 'normal',
  ROCK: 'rock',
  WATER: 'water',
  LAVA: 'lava',
  BUFF: 'buff',
};

// The debug map as text, one string per row (row 0 is the top).
// Each letter is one tile:
//   .  normal    R  rock    W  water    L  lava    B  buff
//   C  castle (on normal ground)    S  spawn point (on normal ground)
const DEBUG_MAP = [
  '...S...',
  '..R....',
  '.WW...B',
  '......R',
  '.B.LL..',
  '...L..W',
  'R....BW',
  '..W....',
  '.WW.LL.',
  '...B..R',
  'R......',
  '...C...', // the castle is always the middle tile of the bottom row (GDD)
];

const LETTER_TO_TILE = {
  '.': TILE.NORMAL,
  R: TILE.ROCK,
  W: TILE.WATER,
  L: TILE.LAVA,
  B: TILE.BUFF,
  C: TILE.NORMAL,
  S: TILE.NORMAL,
};

// Build the grid from the text map.
// Result: { tiles, castle, spawns }
//   tiles[row][col] = tile type (a string from TILE)
//   castle = { col, row }
//   spawns = list of { col, row }
export function makeDebugGrid() {
  if (DEBUG_MAP.length !== CONFIG.mapRows) {
    throw new Error('DEBUG_MAP must have ' + CONFIG.mapRows + ' rows');
  }

  const tiles = [];
  let castle = null;
  const spawns = [];

  for (let row = 0; row < CONFIG.mapRows; row++) {
    const line = DEBUG_MAP[row];
    if (line.length !== CONFIG.mapCols) {
      throw new Error('DEBUG_MAP row ' + row + ' must have ' + CONFIG.mapCols + ' letters');
    }

    const tileRow = [];
    for (let col = 0; col < CONFIG.mapCols; col++) {
      const letter = line[col];
      tileRow.push(LETTER_TO_TILE[letter]);
      if (letter === 'C') castle = { col, row };
      if (letter === 'S') spawns.push({ col, row });
    }
    tiles.push(tileRow);
  }

  return { tiles, castle, spawns };
}
