// grid.js - the tile types and small helpers for tiles.
//
// A map is made by generator.js. It looks like this:
//   { tiles, castle, spawns, seed }
//     tiles[row][col] = tile type (a string from TILE)
//     castle = { col, row }
//     spawns = list of { col, row }
//     checkpoints = list of { col, row } in the order they appeared (only once an enemy ability made one)

import { CONFIG } from './config.js';

// The tile types. A tile is "normal" ground, or one of the terrain types.
export const TILE = {
  NORMAL: 'normal',
  ROCK: 'rock',
  WATER: 'water',
  LAVA: 'lava',
  BUFF: 'buff',
  // The tiles an enemy ability makes out of grass (see abilities.js). None of them can be built on
  // (isBuildableTerrain only allows normal and buff tiles).
  BURNT: 'burnt',
  SPEED: 'speed',
  CHECKPOINT: 'checkpoint',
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
// 'buff', 'burnt', 'speed', 'checkpoint'). Returns null for a tile that is not on the map.
export function tileKind(map, col, row) {
  const rowTiles = map.tiles[row];
  if (!rowTiles || rowTiles[col] === undefined) return null;
  if (map.castle.col === col && map.castle.row === row) return 'castle';
  if (map.spawns.some((s) => s.col === col && s.row === row)) return 'spawn';
  return rowTiles[col];
}

// --- Terrain strength (terrain picks) ---------------------------------------
// The three terrains that a pick can add more of or make stronger.
export const PICK_TERRAINS = ['buff', 'water', 'lava'];

// A map made for a run carries `map.terrain = { counts, boost }`: how many buff, water and
// lava tiles the run asks for, and how many "stronger" picks each has had (0 = none). `rocks` is
// the number of extra rock tiles from the "more rocks" picks. A map without `terrain` (tests)
// gets the plain config numbers from everything below.
// The terrain of a run before any pick: the tiles of the chosen character (CONFIG.characters).
export function startTerrain(character = 'lerry') {
  return {
    counts: { ...CONFIG.characters[character].tiles },
    boost: { buff: 0, water: 0, lava: 0 },
    rocks: 0,
  };
}

// How many "stronger" picks `terrain` ('buff', 'water' or 'lava') has had on this map.
export function boostOf(map, terrain) {
  return (map.terrain && map.terrain.boost[terrain]) || 0;
}

// Extra tiles of range for a tower on a buff tile.
export function buffRangeBonus(map) {
  return CONFIG.tower.buffRangeBonus + boostOf(map, 'buff') * CONFIG.roguelike.boostStep.buff;
}

// Seconds a Grunt needs to cross one tile of this terrain type at speed 1 (config walkTime, and
// water gets slower with each "stronger water" pick). This is only the walking time: which way
// Grunts go (terrainCost) does not change.
export function walkSeconds(map, type) {
  const extra = type === TILE.WATER ? boostOf(map, 'water') * CONFIG.roguelike.boostStep.water : 0;
  return CONFIG.walkTime[type] + extra;
}

// Damage per second on a lava tile.
export function lavaDamagePerSecond(map) {
  return CONFIG.lava.damagePerSecond + boostOf(map, 'lava') * CONFIG.roguelike.boostStep.lava;
}

// A short description of a kind of tile, shown when the player taps it (see tileKind). The numbers
// come from the config file (and the terrain picks of `map`, if given), so the text stays true.
export function tileDescription(kind, map = {}) {
  const seconds = (type) => walkSeconds(map, type);
  // (Kept short: the text goes in the hint under the tray, and a long one makes the bar grow.)
  if (kind === TILE.NORMAL) {
    return 'Grass: plain ground. Grunts cross it in ' + seconds('normal') + ' second; towers can be built here.';
  }
  if (kind === TILE.ROCK) return 'Rock: Grunts cannot cross it and towers cannot be built on it.';
  if (kind === TILE.WATER) {
    return 'Water: Grunts need ' + seconds('water') + ' seconds per tile. Only a Water tower can be built here.';
  }
  if (kind === TILE.LAVA) {
    return 'Lava: ' + lavaDamagePerSecond(map) + ' damage for every second an enemy stands on it. Grunts avoid it. No towers.';
  }
  if (kind === TILE.BUFF) {
    const range = buffRangeBonus(map);
    const faster = Math.round(CONFIG.tower.buffSpeedBonus * 100);
    return 'Buff tile: a tower built here reaches ' + range + (range === 1 ? ' tile' : ' tiles') + ' further (not the Lure) and attacks ' + faster + '% faster.';
  }
  if (kind === TILE.BURNT) {
    return 'Burnt ground: the enemy burnt this grass. No towers can be built here. Grunts cross it in ' + seconds('burnt') + ' second.';
  }
  if (kind === TILE.SPEED) {
    const { boost, duration } = CONFIG.enemyAbilities.speed;
    return 'Speed tile: an enemy that steps here runs ' + Math.round(boost * 100) + '% faster for ' + duration + ' seconds. Grunts take a detour to it when that gets them there sooner. No towers.';
  }
  if (kind === TILE.CHECKPOINT) return 'Checkpoint: every enemy must walk over it before it goes to the castle. No towers.';
  if (kind === 'castle') return 'Castle: every Grunt that gets here costs it health.';
  if (kind === 'spawn') return 'Spawn point: the Grunts come out here. No towers.';
  return null;
}

// Are these two tiles the same one? (Either can be null.)
export function sameTile(a, b) {
  if (a === null || b === null) return a === b;
  return a.col === b.col && a.row === b.row;
}
