// towers.js - the towers on the map and the rules for placing them. Nothing here draws anything.
//
// THE BIG RULE (GDD: Pathing and blocking rules):
//   Towers are walls. A placement or move is REFUSED if, afterwards, an enemy spawn point
//   has no route to the castle. So the maze can be long but is never closed.
//
// The game state is a plain object:
//   map    = the map from generator.js
//   towers = a Set of tile indexes that have a tower on them
//   stock  = towers still in the tray
//   field  = the flow field (cost to castle per tile) with the current towers
//   routes = a list of { spawn, route, cost }, one per spawn point
//
// And the fight (combat.js changes these):
//   phase  = 'build' (towers can be moved), 'enemy' (a wave is running) or 'gameover'
//   wave   = the wave number: the one being fought, or the next one to start
//   wavesSurvived, castleHp, speed (1 or 2), enemies, spawners, shots, cooldowns, castleFlash
//   activeSpawns = the indexes (into map.spawns) of the spawn points that send Grunts this wave

import { CONFIG } from './config.js';
import { TILE, tileIndex, isBuildableTerrain } from './grid.js';
import { distance } from './hex.js';
import { findRoutes } from './pathing.js';
import { pickActiveSpawns } from './spawns.js';

export function createGameState(map) {
  const state = {
    map,
    towers: new Set(),
    stock: CONFIG.startingTowers,
    field: null,
    routes: [],
    // The fight
    phase: 'build',
    wave: 1,
    activeSpawns: pickActiveSpawns(map, 1, null),
    wavesSurvived: 0,
    castleHp: CONFIG.castleHp,
    speed: 1,
    enemies: [], // Grunts on the map
    spawners: [], // per spawn point: how many Grunts are still to come
    shots: [], // the lines of recent shots (drawn for a moment)
    cooldowns: new Map(), // tower tile index -> seconds until it can shoot again
    castleFlash: 0, // seconds left of the red flash after a Grunt arrives
    nextEnemyId: 1,
    timeBank: 0, // real time not yet turned into game steps (see combat.js)
  };
  refreshRoutes(state);
  return state;
}

// Recalculate the flow field and the routes. Done after EVERY tower change (GDD).
function refreshRoutes(state) {
  const found = findRoutes(state.map, state.towers);
  state.field = found.field;
  state.routes = found.routes;
}

export function hasTower(state, tile) {
  return state.towers.has(tileIndex(tile.col, tile.row));
}

// How far a tower on this tile can shoot, in tiles (GDD: 3, and 4 on a buff tile).
export function towerRange(map, col, row) {
  const onBuff = map.tiles[row][col] === TILE.BUFF;
  return CONFIG.tower.range + (onBuff ? CONFIG.tower.buffRangeBonus : 0);
}

// Every tile a tower on (col, row) would reach, as a list of { col, row }.
export function tilesInRange(map, col, row) {
  const range = towerRange(map, col, row);
  const result = [];
  for (let r = 0; r < CONFIG.mapRows; r++) {
    for (let c = 0; c < CONFIG.mapCols; c++) {
      if (distance(col, row, c, r) <= range) result.push({ col: c, row: r });
    }
  }
  return result;
}

// The routes we WOULD get if the tower on `fromTile` were lifted off (null = none)
// and a tower were put on `toTile` (null = none). Returns { field, routes },
// or null if that would leave a spawn point with no route.
// The real state is not changed. This is used for the live preview while dragging.
export function previewRoutes(state, fromTile, toTile) {
  const towers = new Set(state.towers);
  if (fromTile) towers.delete(tileIndex(fromTile.col, fromTile.row));
  if (toTile) towers.add(tileIndex(toTile.col, toTile.row));
  return findRoutes(state.map, towers);
}

// Can a tower go on `tile`? `fromTile` is the tile it is being moved from (null if it
// comes from the tray). Returns { ok: true } or { ok: false, reason } where reason is
// 'locked', 'outside', 'castle', 'spawn', 'terrain', 'occupied' or 'blocked'.
export function checkPlacement(state, tile, fromTile) {
  const { map } = state;
  // Towers can only be changed in the build phase (GDD: placement is locked during a wave)
  if (state.phase !== 'build') return { ok: false, reason: 'locked' };
  if (!tile) return { ok: false, reason: 'outside' };

  if (tile.col === map.castle.col && tile.row === map.castle.row) {
    return { ok: false, reason: 'castle' };
  }
  if (map.spawns.some((s) => s.col === tile.col && s.row === tile.row)) {
    return { ok: false, reason: 'spawn' };
  }
  if (!isBuildableTerrain(map.tiles[tile.row][tile.col])) {
    return { ok: false, reason: 'terrain' };
  }

  const isOwnTile = fromTile && fromTile.col === tile.col && fromTile.row === tile.row;
  if (hasTower(state, tile) && !isOwnTile) {
    return { ok: false, reason: 'occupied' };
  }

  // The block rule: would every spawn point still have a route?
  if (previewRoutes(state, fromTile, tile) === null) {
    return { ok: false, reason: 'blocked' };
  }
  return { ok: true };
}

// Take a tower from the tray and put it on `tile`. Returns the check result.
export function placeTower(state, tile) {
  if (state.stock <= 0) return { ok: false, reason: 'empty' };
  const check = checkPlacement(state, tile, null);
  if (!check.ok) return check;
  state.towers.add(tileIndex(tile.col, tile.row));
  state.stock -= 1;
  refreshRoutes(state);
  return check;
}

// Move the tower on `from` to `to`. Returns the check result.
export function moveTower(state, from, to) {
  const check = checkPlacement(state, to, from);
  if (!check.ok) return check;
  state.towers.delete(tileIndex(from.col, from.row));
  state.towers.add(tileIndex(to.col, to.row));
  refreshRoutes(state);
  return check;
}

// Take the tower on `tile` off the map and back into the tray. Always allowed:
// removing a wall can never close a route.
export function removeTower(state, tile) {
  if (state.phase !== 'build') return false;
  if (!hasTower(state, tile)) return false;
  state.towers.delete(tileIndex(tile.col, tile.row));
  state.stock += 1;
  refreshRoutes(state);
  return true;
}
