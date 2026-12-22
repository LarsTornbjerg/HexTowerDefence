// towers.js - the towers on the map and the rules for placing them. Nothing here draws anything.
//
// THE BIG RULE (GDD: Pathing and blocking rules):
//   Towers are walls. A placement or move is REFUSED if, afterwards, an enemy spawn point
//   has no route to the castle. So the maze can be long but is never closed.
//
// The game state is a plain object:
//   map    = the map from generator.js. map.castlePlaced === false means the player has not put the
//            castle down yet (roguelike mode, see placeCastle); map.castle is then only a stand-in
//   mode   = 'endless' or 'roguelike' (the button pressed in the main menu)
//   stage  = the stage number in roguelike mode (1, 2, 3 ...); always 1 in endless mode
//   runSeed = the seed of the whole run; in roguelike mode every stage's map seed comes from it
//   extraTowers = roguelike: how many towers more than CONFIG.roguelike.startingTowers every stage starts with
//            (the "start with more towers" pick), 0 in endless mode
//   picksTotal, picksTaken = roguelike: how many picks the cleared stage gives (the bonus wave
//            decides, see picks.js picksFor) and how many have been taken so far
//   pool   = the draw pool (type id -> chance in %) the towers after each wave are drawn from in
//            roguelike mode; null in endless mode, which uses the fixed mix of the config file
//   towers = a Map: tile index -> tower type id ('arrow', 'mortar', ...), for every tower on the map
//   levels = a Map: tile index -> level (2 or 3) of the towers that have been upgraded.
//            A tower that is not in this Map is level 1. Only towers on the map have a level.
//   tray   = a list of the type ids of the towers still in the tray, in tray order (M4)
//   field  = the flow field (cost to castle per tile) with the current towers
//   routes = a list of { spawn, route, cost }, one per spawn point
//
// And the fight (combat.js changes these):
//   phase  = 'build' (towers can be moved), 'enemy' (a wave is running), 'stagecleared' (roguelike:
//            the last wave of a stage is over, the next stage waits) or 'gameover'
//   wave   = the wave number: the one being fought, or the next one to start
//   wavesSurvived, castleHp, speed (1 or 2), enemies, spawners, shots, cooldowns, castleFlash
//   bonus  = true while the bonus wave after a boss is running, bonusDamage = the damage it has taken
//   activeSpawns = the indexes (into map.spawns) of the spawn points that send Grunts this wave

import { CONFIG } from './config.js';
import { TILE, tileIndex, isBuildableTerrain, buffRangeBonus } from './grid.js';
import { distance } from './hex.js';
import { findRoutes } from './pathing.js';
import { pickSpawnsFor } from './spawns.js';
import { typeOf, attacks, needsWater, sortTray, drawTowerTypes } from './towertypes.js';

// `mode` is 'endless' (one map, endless waves) or 'roguelike' (see run.js). In roguelike mode
// every spawn point attacks in every wave (see spawns.js) and a stage ends after 10 waves.
// `carry` = what a new stage takes over from the one before (run.js): { stage, wave,
// wavesSurvived, castleHp, runSeed, pool, extraTowers }. A new run takes nothing over.
export function createGameState(map, mode = 'endless', carry = {}) {
  const wave = carry.wave ?? 1;
  const pool = mode === 'roguelike' ? { ...(carry.pool ?? CONFIG.roguelike.startPool) } : null;
  const extraTowers = mode === 'roguelike' ? (carry.extraTowers ?? 0) : 0;
  const state = {
    map,
    mode,
    stage: carry.stage ?? 1,
    runSeed: carry.runSeed ?? map.seed,
    pool,
    extraTowers,
    picksTotal: 1,
    picksTaken: 0,
    bossHealth: 0, // the full health of the boss of the stage that was cleared (set when it is cleared)
    towers: new Map(),
    levels: new Map(),
    tray: startingTray(map, pool, extraTowers),
    field: null,
    routes: [],
    // The fight
    phase: 'build',
    wave,
    bonus: false, // true while the bonus wave (which starts by itself after a boss wave) is running
    bonusDamage: 0, // the damage the towers dealt to the bonus enemy in the latest bonus wave
    activeSpawns: pickSpawnsFor(mode, map, wave, null),
    wavesSurvived: carry.wavesSurvived ?? 0,
    castleHp: carry.castleHp ?? CONFIG.castleHp,
    speed: 1,
    enemies: [], // Grunts on the map
    spawners: [], // per spawn point: how many Grunts are still to come
    shots: [], // the lines of recent shots (drawn for a moment)
    cooldowns: new Map(), // tower tile index -> seconds until it can shoot again
    pulses: new Map(), // Stun tower tile index -> seconds until its next pulse
    effects: [], // blast rings and stun rings (drawn for a moment)
    castleFlash: 0, // seconds left of the red flash after a Grunt arrives
    lastAbility: null, // roguelike: what the enemy did when the last wave ended { id, text, tiles, wave }, or null (abilities.js)
    nextEnemyId: 1,
    timeBank: 0, // real time not yet turned into game steps (see combat.js)
  };
  refreshRoutes(state);
  return state;
}

// The towers a game starts with (GDD: Economy). Endless mode starts with Arrow towers only. In
// roguelike mode they are drawn from the run's draw pool (GDD: What carries over between stages),
// using the map's seed, so the same stage always starts with the same towers. With the starting
// pool (Arrow 100%) that is Arrow towers only too. `extra` = the towers more than the normal number
// that the player has picked (roguelike): they are the later draws of the same seeded draw.
function startingTray(map, pool, extra = 0) {
  if (!pool) return new Array(CONFIG.startingTowers).fill('arrow');
  return sortTray(drawTowerTypes(map.seed || '', 'start', CONFIG.roguelike.startingTowers + extra, pool));
}

// Recalculate the flow field and the routes. Done after EVERY tower change (GDD), and when an enemy
// ability changes the map (abilities.js).
export function refreshRoutes(state) {
  const found = findRoutes(state.map, state.towers, state.levels);
  state.field = found.field;
  state.routes = found.routes;
}

export function hasTower(state, tile) {
  return state.towers.has(tileIndex(tile.col, tile.row));
}

// The type of the tower on this tile, or undefined if there is none.
export function towerTypeAt(state, tile) {
  return state.towers.get(tileIndex(tile.col, tile.row));
}

// The level (1 to 3) of the tower on the tile with this index. Level 1 if it was never upgraded.
export function levelOfIndex(state, index) {
  return state.levels.get(index) || 1;
}

// The level (1 to 3) of the tower on this tile ({ col, row }).
export function levelAt(state, tile) {
  return levelOfIndex(state, tileIndex(tile.col, tile.row));
}

// The level the tower on `target` gets when another tower of the same type is dropped on it. A tower
// is worth its level in towers, so the two levels are added: a tower from the tray (`fromTile`
// null) is level 1, and a tower from the map brings its own level (level 2 on level 1 makes level
// 3). The most a tower can reach is CONFIG.tower.maxLevel.
export function upgradedLevel(state, target, fromTile = null) {
  const brought = fromTile ? levelAt(state, fromTile) : 1;
  return Math.min(CONFIG.tower.maxLevel, levelAt(state, target) + brought);
}

// How far a tower of type `type` on this tile reaches, in tiles: the shooting range of an Arrow
// (2), Mortar (1) or Water tower (2), or the radius of a Buffing (1), Frost (2), Stun (1) or
// Lure (1) tower. Every type reaches 1 tile further when it stands on a buff tile, except the
// Lure tower: its radius is how close Grunts must come, so a bigger one would only be weaker.
// The Lure is also the one type whose radius grows with the level (`level`, 1 to 3).
export function towerRange(map, col, row, type = 'arrow', level = 1) {
  const config = typeOf(type);
  const base = attacks(type) ? config.range : (config.aura || config.pulse || config.lure).radius;
  const onBuff = map.tiles[row][col] === TILE.BUFF && !config.lure;
  const perLevel = config.lure ? (level - 1) * config.lure.radiusPerLevel : 0;
  return base + perLevel + (onBuff ? buffRangeBonus(map) : 0);
}

// Every tile a tower of type `type` on (col, row) would reach, as a list of { col, row }.
export function tilesInRange(map, col, row, type = 'arrow') {
  const range = towerRange(map, col, row, type);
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
// `type` = the type of the tower that lands (it matters for a Lure tower, which bends the
// routes; without it only the wall counts). The real state is not changed. This is used for
// the live preview while dragging.
export function previewRoutes(state, fromTile, toTile, type) {
  const towers = new Map(state.towers);
  const levels = new Map(state.levels);
  let landing = type || 'any';
  let level = 1; // a tower from the tray is level 1, a tower from the map keeps its level
  if (fromTile) {
    const fromIndex = tileIndex(fromTile.col, fromTile.row);
    landing = towers.get(fromIndex);
    level = levelOfIndex(state, fromIndex);
    towers.delete(fromIndex);
    levels.delete(fromIndex);
  }
  if (toTile) {
    const toIndex = tileIndex(toTile.col, toTile.row);
    if (towers.has(toIndex)) {
      // Dropped on a tower of the same type: that tower goes up a level (a bigger Lure radius)
      levels.set(toIndex, Math.min(CONFIG.tower.maxLevel, levelOfIndex(state, toIndex) + level));
    } else {
      towers.set(toIndex, landing);
      if (level > 1) levels.set(toIndex, level);
    }
  }
  return findRoutes(state.map, towers, levels);
}

// Can a tower go on `tile`? `fromTile` is the tile it is being moved from (null if it
// comes from the tray). `type` is the type of the tower when it comes from the tray (a tower
// from the map has its type on its own tile).
// Returns { ok: true } or { ok: false, reason } where reason is 'locked', 'outside', 'castle',
// 'spawn', 'terrain', 'occupied', 'needwater', 'blocked' or 'maxlevel'.
// A tower dropped on a tower of the SAME type is an upgrade: { ok: true, upgrade: true }.
// (An upgrade never changes which tiles are walls, except that it frees the tile the dragged
// tower came from, so it can never block a route and needs no route check.)
export function checkPlacement(state, tile, fromTile, type) {
  const { map } = state;
  // Towers can only be changed in the build phase (GDD: placement is locked during a wave)
  if (state.phase !== 'build') return { ok: false, reason: 'locked' };
  if (!tile) return { ok: false, reason: 'outside' };
  // The castle comes first: no towers until it is on the map
  if (awaitingCastle(state)) return { ok: false, reason: 'nocastle' };

  if (tile.col === map.castle.col && tile.row === map.castle.row) {
    return { ok: false, reason: 'castle' };
  }
  if (map.spawns.some((s) => s.col === tile.col && s.row === tile.row)) {
    return { ok: false, reason: 'spawn' };
  }
  const draggedType = fromTile ? towerTypeAt(state, fromTile) : type;
  const terrain = map.tiles[tile.row][tile.col];
  if (draggedType && needsWater(draggedType)) {
    // A Water tower goes ON a water tile and nowhere else
    if (terrain !== TILE.WATER) return { ok: false, reason: 'needwater' };
  } else if (!isBuildableTerrain(terrain)) {
    return { ok: false, reason: 'terrain' };
  }

  const isOwnTile = fromTile && fromTile.col === tile.col && fromTile.row === tile.row;
  if (hasTower(state, tile) && !isOwnTile) {
    if (draggedType && draggedType === towerTypeAt(state, tile)) {
      if (levelAt(state, tile) >= CONFIG.tower.maxLevel) return { ok: false, reason: 'maxlevel' };
      return { ok: true, upgrade: true };
    }
    return { ok: false, reason: 'occupied' };
  }

  // The block rule: would every spawn point still have a route?
  if (previewRoutes(state, fromTile, tile) === null) {
    return { ok: false, reason: 'blocked' };
  }
  return { ok: true };
}

// --- The castle (roguelike mode) ------------------------------------------------
// The player places the castle before anything else, and may move it in any later build phase.
// It can stand on plain grass with no tower or spawn point on it, as long as every spawn point
// still has a route to it.

// Is the game waiting for the player to place the castle?
export function awaitingCastle(state) {
  return state.map.castlePlaced === false;
}

// The routes we WOULD get with the castle on `tile`: { field, routes }, or null if a spawn point
// would have no route. The real state is not changed.
export function previewCastle(state, tile) {
  return findRoutes({ ...state.map, castle: { col: tile.col, row: tile.row } }, state.towers, state.levels);
}

// Can the castle go on `tile`? Returns { ok: true } or { ok: false, reason } where reason is
// 'fixed' (endless mode), 'locked', 'outside', 'spawn', 'terrain', 'occupied' or 'blocked'.
export function checkCastle(state, tile) {
  const { map } = state;
  if (state.mode !== 'roguelike') return { ok: false, reason: 'fixed' };
  if (state.phase !== 'build') return { ok: false, reason: 'locked' };
  if (!tile || map.tiles[tile.row]?.[tile.col] === undefined) return { ok: false, reason: 'outside' };
  if (map.spawns.some((s) => s.col === tile.col && s.row === tile.row)) return { ok: false, reason: 'spawn' };
  if (map.tiles[tile.row][tile.col] !== TILE.NORMAL) return { ok: false, reason: 'terrain' };
  if (hasTower(state, tile)) return { ok: false, reason: 'occupied' };
  if (previewCastle(state, tile) === null) return { ok: false, reason: 'blocked' };
  return { ok: true };
}

// Put the castle on `tile` (the first time, or a move). Returns the check result.
export function placeCastle(state, tile) {
  const check = checkCastle(state, tile);
  if (!check.ok) return check;
  state.map = { ...state.map, castle: { col: tile.col, row: tile.row }, castlePlaced: true };
  refreshRoutes(state);
  return check;
}

// Put a tower into the tray (in its place in tray order).
export function addToTray(state, type) {
  state.tray.push(type);
  sortTray(state.tray);
}

// Take a tower of type `type` from the tray and put it on `tile`. Returns the check result.
export function placeTower(state, tile, type = 'arrow') {
  const inTray = state.tray.indexOf(type);
  if (inTray === -1) return { ok: false, reason: 'empty' };
  const check = checkPlacement(state, tile, null, type);
  if (!check.ok) return check;
  state.tray.splice(inTray, 1);
  if (check.upgrade) {
    raiseLevel(state, tile); // the tower from the tray is used up
  } else {
    state.towers.set(tileIndex(tile.col, tile.row), type);
  }
  refreshRoutes(state);
  return check;
}

// Move the tower on `from` to `to`. Returns the check result.
// If `to` holds a tower of the same type this is an upgrade instead: the tower from `from` is
// used up and the one on `to` goes up a level.
export function moveTower(state, from, to) {
  const check = checkPlacement(state, to, from);
  if (!check.ok) return check;
  const fromIndex = tileIndex(from.col, from.row);
  const type = state.towers.get(fromIndex);
  const level = levelOfIndex(state, fromIndex);
  // The level the target gets, worked out while the dragged tower is still there
  const upgraded = check.upgrade ? upgradedLevel(state, to, from) : 1;
  state.towers.delete(fromIndex);
  state.levels.delete(fromIndex);
  if (check.upgrade) {
    state.levels.set(tileIndex(to.col, to.row), upgraded); // the two levels are added together
  } else {
    // A moved tower keeps its level
    state.towers.set(tileIndex(to.col, to.row), type);
    if (level > 1) state.levels.set(tileIndex(to.col, to.row), level);
  }
  refreshRoutes(state);
  return check;
}

// The tower on `tile` goes up one level (the caller has already checked it is below the maximum).
// (A tower from the tray is level 1, so it adds one level; see upgradedLevel for one from the map.)
function raiseLevel(state, tile) {
  const index = tileIndex(tile.col, tile.row);
  state.levels.set(index, levelOfIndex(state, index) + 1);
}

// Take the tower on `tile` off the map and back into the tray. Always allowed for a level 1
// tower: removing a wall can never close a route. An upgraded tower cannot go back, because the
// tray does not remember levels and the upgrade would be lost.
export function removeTower(state, tile) {
  if (state.phase !== 'build') return false;
  if (!hasTower(state, tile)) return false;
  if (levelAt(state, tile) > 1) return false;
  const type = state.towers.get(tileIndex(tile.col, tile.row));
  state.towers.delete(tileIndex(tile.col, tile.row));
  addToTray(state, type);
  refreshRoutes(state);
  return true;
}
