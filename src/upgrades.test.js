// Tests for tower upgrades: drop a tower on another of the same type to raise its level (1 to 3).
// Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import {
  createGameState, placeTower, moveTower, removeTower, checkPlacement, levelAt, upgradedLevel, previewRoutes,
} from './towers.js';
import { startWave, step } from './combat.js';
import { damageMultiplier, slowAt } from './effects.js';
import { typeIds, sortTray, levelFactor } from './towertypes.js';

// A plain 7 x 12 map: castle at (3,11), one spawn at (3,0). The tray holds plenty of every type.
function makeState() {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  const map = { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }] };
  const state = createGameState(map);
  state.tray = sortTray(typeIds().flatMap((id) => new Array(10).fill(id)));
  return state;
}

const at = (col, row) => ({ col, row });

function build(state, type, col, row) {
  expect(placeTower(state, at(col, row), type).ok).toBe(true);
}

// Upgrade the tower on (col, row) with a tower from the tray, `times` times
function upgrade(state, type, col, row, times = 1) {
  for (let i = 0; i < times; i++) expect(placeTower(state, at(col, row), type).upgrade).toBe(true);
}

function startEmptyWave(state) {
  startWave(state);
  state.spawners = [];
}

// A straight vertical route down column 3; a Grunt standing on (3, row) with lots of health
const ROUTE = Array.from({ length: 12 }, (_, row) => ({ col: 3, row }));
function gruntAt(state, row, hp = 1000) {
  const enemy = {
    id: state.nextEnemyId++, route: ROUTE, leg: row + 1, progress: 0,
    hp, maxHp: hp, flash: 0, stun: 0, gone: false,
  };
  state.enemies.push(enemy);
  return enemy;
}

describe('levelFactor', () => {
  it('is 1, 1.5 and 2 for levels 1, 2 and 3', () => {
    expect(levelFactor(1)).toBe(1);
    expect(levelFactor(2)).toBe(1.5);
    expect(levelFactor(3)).toBe(2);
  });
});

describe('upgrading with a tower from the tray', () => {
  it('a new tower is level 1', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    expect(levelAt(state, at(2, 5))).toBe(1);
  });

  it('uses up the tray tower, keeps the same number of towers on the map and raises the level', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    const trayBefore = state.tray.length;
    const result = placeTower(state, at(2, 5), 'arrow');
    expect(result).toEqual({ ok: true, upgrade: true });
    expect(levelAt(state, at(2, 5))).toBe(2);
    expect(state.towers.size).toBe(1);
    expect(state.tray.length).toBe(trayBefore - 1);
  });

  it('can be done two times (level 3) and a third time is refused', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    upgrade(state, 'arrow', 2, 5, 2);
    expect(levelAt(state, at(2, 5))).toBe(3);
    const trayBefore = state.tray.length;
    const result = placeTower(state, at(2, 5), 'arrow');
    expect(result).toEqual({ ok: false, reason: 'maxlevel' });
    expect(levelAt(state, at(2, 5))).toBe(3);
    expect(state.tray.length).toBe(trayBefore); // nothing was used up
  });

  it('works for every tower type', () => {
    for (const type of typeIds()) {
      const state = makeState();
      // The Water tower is built on a water tile
      if (type === 'water') state.map.tiles[5][2] = TILE.WATER;
      build(state, type, 2, 5);
      upgrade(state, type, 2, 5);
      expect(levelAt(state, at(2, 5))).toBe(2);
    }
  });

  it('is refused when the types differ', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    expect(placeTower(state, at(2, 5), 'mortar')).toEqual({ ok: false, reason: 'occupied' });
    expect(levelAt(state, at(2, 5))).toBe(1);
  });

  it('is refused during a wave', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    startEmptyWave(state);
    expect(placeTower(state, at(2, 5), 'arrow')).toEqual({ ok: false, reason: 'locked' });
  });

  it('does not change the routes', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    const before = JSON.stringify(state.routes);
    upgrade(state, 'arrow', 2, 5);
    expect(JSON.stringify(state.routes)).toBe(before);
  });
});

describe('upgrading with a tower from the map', () => {
  it('uses up the dragged tower, frees its tile and raises the level of the target', () => {
    const state = makeState();
    build(state, 'frost', 1, 5);
    build(state, 'frost', 5, 5);
    const result = moveTower(state, at(1, 5), at(5, 5));
    expect(result).toEqual({ ok: true, upgrade: true });
    expect(state.towers.has(tileIndex(1, 5))).toBe(false);
    expect(state.towers.size).toBe(1);
    expect(levelAt(state, at(5, 5))).toBe(2);
  });

  it('a dragged upgraded tower brings its level: the two levels are added (never above 3)', () => {
    const cases = [[2, 1, 3], [3, 1, 3], [2, 2, 3], [1, 2, 3]]; // [dragged level, target level, result]
    for (const [dragged, target, result] of cases) {
      const state = makeState();
      build(state, 'arrow', 1, 5);
      upgrade(state, 'arrow', 1, 5, dragged - 1);
      build(state, 'arrow', 5, 5);
      upgrade(state, 'arrow', 5, 5, target - 1);
      expect(moveTower(state, at(1, 5), at(5, 5))).toEqual({ ok: true, upgrade: true });
      expect(levelAt(state, at(5, 5))).toBe(result);
      expect(state.towers.size).toBe(1);
      expect(state.levels.has(tileIndex(1, 5))).toBe(false); // no level left behind
    }
  });

  it('a level 2 tower dragged onto a level 1 tower of the same type gives level 3 (it is not just lost)', () => {
    const state = makeState();
    build(state, 'mortar', 1, 5);
    upgrade(state, 'mortar', 1, 5, 1); // level 2
    build(state, 'mortar', 5, 5);
    const check = checkPlacement(state, at(5, 5), at(1, 5));
    expect(check).toEqual({ ok: true, upgrade: true });
    expect(upgradedLevel(state, at(5, 5), at(1, 5))).toBe(3);
    moveTower(state, at(1, 5), at(5, 5));
    expect(levelAt(state, at(5, 5))).toBe(3);
  });

  it('the preview of the routes uses the same level (a Lure tower\'s radius depends on it)', () => {
    const state = makeState();
    build(state, 'lure', 1, 5);
    upgrade(state, 'lure', 1, 5, 1);
    build(state, 'lure', 5, 5);
    const real = (() => {
      const copy = makeState();
      build(copy, 'lure', 1, 5);
      upgrade(copy, 'lure', 1, 5, 1);
      build(copy, 'lure', 5, 5);
      moveTower(copy, at(1, 5), at(5, 5));
      return copy.routes.map((r) => r.route);
    })();
    expect(previewRoutes(state, at(1, 5), at(5, 5)).routes.map((r) => r.route)).toEqual(real);
  });

  it('is refused when the target is level 3, and both towers stay', () => {
    const state = makeState();
    build(state, 'arrow', 1, 5);
    build(state, 'arrow', 5, 5);
    upgrade(state, 'arrow', 5, 5, 2);
    expect(moveTower(state, at(1, 5), at(5, 5))).toEqual({ ok: false, reason: 'maxlevel' });
    expect(state.towers.size).toBe(2);
    expect(levelAt(state, at(5, 5))).toBe(3);
  });

  it('is refused when the types differ', () => {
    const state = makeState();
    build(state, 'arrow', 1, 5);
    build(state, 'mortar', 5, 5);
    expect(moveTower(state, at(1, 5), at(5, 5))).toEqual({ ok: false, reason: 'occupied' });
  });

  it('dropping a tower back on its own tile upgrades nothing', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    expect(checkPlacement(state, at(2, 5), at(2, 5))).toEqual({ ok: true });
    moveTower(state, at(2, 5), at(2, 5));
    expect(levelAt(state, at(2, 5))).toBe(1);
    expect(state.towers.size).toBe(1);
  });

  it('a moved tower keeps its level', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    upgrade(state, 'arrow', 2, 5);
    expect(moveTower(state, at(2, 5), at(4, 6)).ok).toBe(true);
    expect(levelAt(state, at(4, 6))).toBe(2);
    expect(levelAt(state, at(2, 5))).toBe(1); // nothing left on the old tile
  });
});

describe('the tray and levels', () => {
  it('a level 1 tower can still go back to the tray', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    expect(removeTower(state, at(2, 5))).toBe(true);
    expect(state.towers.size).toBe(0);
  });

  it('an upgraded tower cannot go back to the tray (the tray would forget its level)', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    upgrade(state, 'arrow', 2, 5);
    const trayBefore = state.tray.length;
    expect(removeTower(state, at(2, 5))).toBe(false);
    expect(state.towers.size).toBe(1);
    expect(levelAt(state, at(2, 5))).toBe(2);
    expect(state.tray.length).toBe(trayBefore);
  });

  it('a new game starts with no levels', () => {
    const state = makeState();
    build(state, 'arrow', 2, 5);
    upgrade(state, 'arrow', 2, 5);
    const again = createGameState(state.map);
    expect(again.levels.size).toBe(0);
  });
});

describe('what a level does', () => {
  it('Arrow: level 2 does 15 damage and level 3 does 20', () => {
    for (const [level, damage] of [[1, 10], [2, 15], [3, 20]]) {
      const state = makeState();
      build(state, 'arrow', 3, 5);
      upgrade(state, 'arrow', 3, 5, level - 1);
      startEmptyWave(state);
      const grunt = gruntAt(state, 6);
      step(state, CONFIG.tick);
      expect(grunt.hp).toBeCloseTo(1000 - damage, 5);
    }
  });

  it('Mortar: level 3 does 40 damage', () => {
    const state = makeState();
    build(state, 'mortar', 3, 5);
    upgrade(state, 'mortar', 3, 5, 2);
    startEmptyWave(state);
    const grunt = gruntAt(state, 6);
    step(state, CONFIG.tick);
    expect(grunt.hp).toBeCloseTo(1000 - 40, 5);
  });

  it('the level and a Buffing tower multiply: level 2 Arrow next to Buffing does 10 x 1.25 x 1.5', () => {
    const state = makeState();
    build(state, 'arrow', 3, 5);
    upgrade(state, 'arrow', 3, 5);
    build(state, 'buffing', 3, 4);
    startEmptyWave(state);
    const grunt = gruntAt(state, 6);
    step(state, CONFIG.tick);
    expect(grunt.hp).toBeCloseTo(1000 - 10 * 1.25 * 1.5, 5);
  });

  it('Buffing: 25% at level 1, 37.5% at level 2, 50% at level 3', () => {
    for (const [level, bonus] of [[1, 1.25], [2, 1.375], [3, 1.5]]) {
      const state = makeState();
      build(state, 'buffing', 3, 4);
      upgrade(state, 'buffing', 3, 4, level - 1);
      expect(damageMultiplier(state, at(3, 5))).toBeCloseTo(bonus, 5);
    }
  });

  it('Frost: 40% slower at level 1, 60% at level 2, 80% at level 3', () => {
    for (const [level, slow] of [[1, 0.4], [2, 0.6], [3, 0.8]]) {
      const state = makeState();
      build(state, 'frost', 3, 4);
      upgrade(state, 'frost', 3, 4, level - 1);
      expect(slowAt(state, at(3, 6))).toBeCloseTo(slow, 5);
    }
  });

  it('the strongest tower wins when towers of different levels reach the same tile', () => {
    const state = makeState();
    build(state, 'frost', 2, 5);
    build(state, 'frost', 4, 5);
    upgrade(state, 'frost', 4, 5, 2);
    expect(slowAt(state, at(3, 5))).toBeCloseTo(0.8, 5);
  });

  it('Stun: stuns for 1 second at level 1, 1.5 at level 2, 2 at level 3', () => {
    for (const [level, seconds] of [[1, 1], [2, 1.5], [3, 2]]) {
      const state = makeState();
      build(state, 'stun', 2, 5);
      upgrade(state, 'stun', 2, 5, level - 1);
      startEmptyWave(state);
      state.pulses.set(tileIndex(2, 5), CONFIG.tick); // pulse on the next step
      const grunt = gruntAt(state, 5);
      step(state, CONFIG.tick);
      expect(grunt.stun).toBeCloseTo(seconds, 5);
    }
  });

  it('range does not grow with the level', () => {
    const state = makeState();
    build(state, 'arrow', 3, 2);
    upgrade(state, 'arrow', 3, 2, 2);
    startEmptyWave(state);
    const farAway = gruntAt(state, 6); // 4 tiles away: out of an Arrow's range of 3
    step(state, CONFIG.tick);
    expect(farAway.hp).toBe(1000);
  });
});
