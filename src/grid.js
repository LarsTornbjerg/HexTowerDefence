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

// What is on this tile: 'castle', 'spawn' or the terrain type ('normal', 'rock', 'water', 'lava',
// 'buff'). Returns null for a tile that is not on the map.
export function tileKind(map, col, row) {
  const rowTiles = map.tiles[row];
  if (!rowTiles || rowTiles[col] === undefined) return null;
  if (map.castle.col === col && map.castle.row === row) return 'castle';
  if (map.spawns.some((s) => s.col === col && s.row === row)) return 'spawn';
  return rowTiles[col];
}

// A short description of a kind of tile, shown when the player taps it (see tileKind). The numbers
// come from the config file, so the text stays true when they are tuned.
export function tileDescription(kind) {
  const percent = (share) => Math.round(share * 100) + '%';
  const seconds = (type) => CONFIG.walkTime[type];
  // (Kept short: the text goes in the hint under the tray, and a long one makes the bar grow.)
  if (kind === TILE.NORMAL) {
    return 'Grass: plain ground. Grunts cross it in ' + seconds('normal') + ' second; towers can be built here.';
  }
  if (kind === TILE.ROCK) return 'Rock: Grunts cannot cross it and towers cannot be built on it.';
  if (kind === TILE.WATER) {
    return 'Water: Grunts need ' + seconds('water') + ' seconds per tile. Only a Water tower can be built here.';
  }
  if (kind === TILE.LAVA) {
    return 'Lava: costs a Grunt ' + percent(CONFIG.grunt.lavaDamage) + ' of its health per tile (boss ' +
      percent(CONFIG.boss.lavaDamage) + '). Grunts avoid it. No towers.';
  }
  if (kind === TILE.BUFF) {
    return 'Buff tile: a tower built here reaches ' + CONFIG.tower.buffRangeBonus + ' tile further (not the Lure).';
  }
  if (kind === 'castle') return 'Castle: every Grunt that gets here costs it health.';
  if (kind === 'spawn') return 'Spawn point: the Grunts come out here. No towers.';
  return null;
}

// Are these two tiles the same one? (Either can be null.)
export function sameTile(a, b) {
  if (a === null || b === null) return a === b;
  return a.col === b.col && a.row === b.row;
}
