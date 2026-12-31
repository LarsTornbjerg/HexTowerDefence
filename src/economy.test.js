// Tests for the gold economy: buying, upgrading and selling towers.
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { startRun } from './run.js';
import { placeTower, removeTower, moveTower, checkPlacement } from './towers.js';
import { TILE, tileIndex } from './grid.js';

// Free grass tiles that towers can be built on without closing the route
function spots(state) {
  const list = [];
  for (let row = 0; row < state.map.tiles.length; row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) {
      if (checkPlacement(state, { col, row }, null).ok && state.map.tiles[row][col] === TILE.NORMAL) list.push({ col, row });
    }
  }
  return list;
}

describe('buying towers', () => {
  it('starts with 15 gold, an Arrow costs 5 and the others 10', () => {
    const state = startRun('GOLD1');
    expect(state.gold).toBe(15);
    expect(state.unlocked).toEqual(['arrow']);
    expect(CONFIG.towerTypes.arrow.cost).toBe(5);
    for (const type of CONFIG.roguelike.unlockTypes) expect(CONFIG.towerTypes[type].cost).toBe(10);
  });

  it('pays for 3 Arrows, and then there is not enough gold', () => {
    const state = startRun('GOLD2');
    const [a, b, c, d] = spots(state);
    for (const tile of [a, b, c]) expect(placeTower(state, tile, 'arrow').ok).toBe(true);
    expect(state.gold).toBe(0);
    expect(placeTower(state, d, 'arrow')).toEqual({ ok: false, reason: 'gold' });
    expect(state.towers.size).toBe(3);
  });

  it('refuses a locked type, and sells an unlocked one for 10 gold', () => {
    const state = startRun('GOLD3');
    const [tile] = spots(state);
    expect(placeTower(state, tile, 'mortar').reason).toBe('gold');
    state.unlocked = ['arrow', 'mortar'];
    expect(placeTower(state, tile, 'mortar').ok).toBe(true);
    expect(state.gold).toBe(5);
    expect(removeTower(state, tile)).toBe(true);
    expect(state.gold).toBe(15);
  });

  it('an upgrade costs a tower, moving is free, and an upgraded tower cannot be sold', () => {
    const state = startRun('GOLD4');
    const [a, b] = spots(state);
    placeTower(state, a, 'arrow');
    expect(moveTower(state, a, b).ok).toBe(true);
    expect(state.gold).toBe(10);
    expect(placeTower(state, b, 'arrow').upgrade).toBe(true);
    expect(state.gold).toBe(5);
    expect(state.levels.get(tileIndex(b.col, b.row))).toBe(2);
    expect(removeTower(state, b)).toBe(false);
    expect(state.gold).toBe(5);
  });

});
