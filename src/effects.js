// effects.js - the maths of auras: which tiles a tower reaches, and what it does for the
// towers and Grunts standing there (GDD: Tower variants). Nothing here draws anything.
//
// Radius is measured in hex distance from the tower's tile and ignores rocks and other
// towers, like range. Effects do not stack: a tower gets only the strongest speed buff in
// reach, and a Grunt gets only the strongest slow.

import { CONFIG } from './config.js';
import { tileFromIndex } from './grid.js';
import { distance, mapRows } from './hex.js';
import { typeOf, levelFactor } from './towertypes.js';
import { towerRange, levelOfIndex } from './towers.js';

// Every tile within `radius` of (col, row), not counting (col, row) itself, as { col, row }.
export function tilesAround(col, row, radius) {
  const result = [];
  for (let r = 0; r < mapRows(); r++) {
    for (let c = 0; c < CONFIG.mapCols; c++) {
      if ((c !== col || r !== row) && distance(col, row, c, r) <= radius) result.push({ col: c, row: r });
    }
  }
  return result;
}

// The biggest value of `key` ('speedBonus' or 'slow') among the aura towers that reach `tile`.
// 0 if no tower reaches it. A tower never reaches its own tile (nothing buffs itself).
// An aura tower on a buff tile reaches 1 tile further (see towerRange).
function strongestAura(state, tile, key) {
  let best = 0;
  for (const [index, id] of state.towers) {
    const aura = typeOf(id).aura;
    if (!aura || !aura[key]) continue;
    const at = tileFromIndex(index);
    const near = distance(at.col, at.row, tile.col, tile.row) <= towerRange(state.map, at.col, at.row, id);
    const sameTile = at.col === tile.col && at.row === tile.row;
    // A higher level makes the aura stronger (Buffing 100% -> 200% -> 300%, Frost 40% -> 60% -> 80%)
    const level = levelOfIndex(state, index);
    const factor = key === 'speedBonus' ? level : levelFactor(level);
    if (near && !sameTile) best = Math.max(best, aura[key] * factor);
  }
  // A Grunt is never slowed completely
  return key === 'slow' ? Math.min(best, CONFIG.tower.maxSlow) : best;
}

// How many times as often a tower on `tile` attacks or pulses because of a Buffing tower:
// 1 = normal, 2 = +100%. A buff tile multiplies with this (see combat.js attackSpeed).
export function speedMultiplier(state, tile) {
  return 1 + strongestAura(state, tile, 'speedBonus');
}

// How much slower a Grunt on `tile` walks: 0 = normal, 0.4 = 40% slower (Frost tower).
export function slowAt(state, tile) {
  return strongestAura(state, tile, 'slow');
}
