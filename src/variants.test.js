// Tests for the tower variants (M4): Mortar, Buffing, Frost, Stun, aura tiles and the random draw.
// Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import { createGameState, placeTower, moveTower, removeTower, towerRange } from './towers.js';
import { richState } from './testkit.js';
import { startWave, step } from './combat.js';
import { tilesAround, speedMultiplier, slowAt } from './effects.js';
import { typeIds } from './towertypes.js';
import { distance } from './hex.js';

// A plain 7 x 12 map: castle at (3,11), one spawn at (3,0). The tray holds plenty of every type.
function makeState(change, seed) {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  if (change) change(tiles);
  const map = { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }], seed };
  const state = richState(map);
  return state;
}

function build(state, type, col, row) {
  expect(placeTower(state, { col, row }, type).ok).toBe(true);
}

function run(state, seconds) {
  const ticks = Math.round(seconds / CONFIG.tick);
  for (let i = 0; i < ticks; i++) step(state, CONFIG.tick);
}

// A wave with no Grunts queued: the test adds its own
function startEmptyWave(state) {
  startWave(state);
  state.spawners = [];
}

// A straight vertical route down column 3
const ROUTE = Array.from({ length: 12 }, (_, row) => ({ col: 3, row }));

// A Grunt standing on (3, row), with lots of health so it survives the test
function gruntAt(state, row, hp = 1000) {
  const enemy = {
    id: state.nextEnemyId++, route: ROUTE, leg: row + 1, progress: 0,
    hp, maxHp: hp, flash: 0, stun: 0, gone: false,
  };
  state.enemies.push(enemy);
  return enemy;
}

describe('buying tower types', () => {
  it('places the type that was asked for, and refuses a type that is not unlocked', () => {
    const state = makeState();
    state.unlocked = ['arrow', 'frost'];
    expect(placeTower(state, { col: 1, row: 4 }, 'frost').ok).toBe(true);
    expect(state.towers.get(tileIndex(1, 4))).toBe('frost');
    expect(placeTower(state, { col: 2, row: 4 }, 'mortar')).toEqual({ ok: false, reason: 'gold' });
  });

  it('keeps the type when a tower is moved, and sells it for its own price', () => {
    const state = makeState();
    build(state, 'stun', 2, 4);
    expect(moveTower(state, { col: 2, row: 4 }, { col: 4, row: 4 }).ok).toBe(true);
    expect(state.towers.get(tileIndex(4, 4))).toBe('stun');
    expect(state.towers.has(tileIndex(2, 4))).toBe(false);
    const gold = state.gold;
    removeTower(state, { col: 4, row: 4 });
    expect(state.gold).toBe(gold + CONFIG.towerTypes.stun.cost);
  });
});

describe('range and aura tiles', () => {
  it('gives every type its range or radius, plus 1 on a buff tile', () => {
    const state = makeState((t) => (t[6][2] = TILE.BUFF));
    expect(towerRange(state.map, 3, 6, 'arrow')).toBe(2);
    expect(towerRange(state.map, 2, 6, 'arrow')).toBe(3);
    expect(towerRange(state.map, 3, 6, 'mortar')).toBe(1);
    expect(towerRange(state.map, 2, 6, 'mortar')).toBe(2);
    expect([3, 6].map((col) => towerRange(state.map, col, 6, 'buffing'))).toEqual([1, 1]);
    expect(towerRange(state.map, 2, 6, 'buffing')).toBe(2);
    expect(towerRange(state.map, 3, 6, 'frost')).toBe(2);
    expect(towerRange(state.map, 2, 6, 'frost')).toBe(3);
    expect(towerRange(state.map, 3, 6, 'stun')).toBe(1);
    expect(towerRange(state.map, 2, 6, 'stun')).toBe(2);
  });

  it('a buff tile widens the aura of Buffing, Frost and Stun towers', () => {
    const state = makeState((t) => {
      t[5][2] = TILE.BUFF;
      t[5][4] = TILE.BUFF;
      t[8][2] = TILE.BUFF;
    });
    build(state, 'buffing', 2, 5); // on a buff tile: reaches 2 tiles
    expect(speedMultiplier(state, { col: 3, row: 7 })).toBe(2); // 2 tiles away
    expect(speedMultiplier(state, { col: 3, row: 8 })).toBe(1); // 3 tiles away
    build(state, 'frost', 4, 5); // on a buff tile: reaches 3 tiles
    expect(slowAt(state, { col: 4, row: 8 })).toBe(0.4); // 3 tiles away
    expect(slowAt(state, { col: 4, row: 9 })).toBe(0); // 4 tiles away
  });

  it('lists the tiles around a tower without the tower itself, and stops at the map edge', () => {
    expect(tilesAround(3, 5, 1)).toHaveLength(6);
    expect(tilesAround(3, 5, 1).some((t) => t.col === 3 && t.row === 5)).toBe(false);
    expect(tilesAround(3, 5, 2)).toHaveLength(18);
    expect(tilesAround(0, 0, 1).length).toBeLessThan(6);
  });
});

describe('the Mortar', () => {
  it('hurts the target and every Grunt within 1 tile of it, not the ones further away', () => {
    const state = makeState();
    build(state, 'mortar', 3, 5);
    startEmptyWave(state);
    const near = gruntAt(state, 5); // on the tower's own tile, 1 tile from the target
    const target = gruntAt(state, 6); // furthest along and in range 1
    const far = gruntAt(state, 8); // out of range, and 2 tiles from the target
    step(state, CONFIG.tick);
    expect(target.hp).toBe(1000 - 20);
    expect(near.hp).toBe(1000 - 20);
    expect(far.hp).toBe(1000);
    expect(state.effects.some((e) => e.kind === 'blast')).toBe(true);
  });

  it('shoots once every 2 seconds', () => {
    const state = makeState();
    build(state, 'mortar', 2, 5); // beside the route: Grunts never walk through a tower
    startEmptyWave(state);
    const grunt = gruntAt(state, 4);
    run(state, 1.9);
    expect(grunt.hp).toBe(1000 - 20);
    run(state, 0.2);
    expect(grunt.hp).toBe(1000 - 40);
  });
});

describe('the Buffing tower', () => {
  it('makes an Arrow next to it shoot twice as often, with the same damage', () => {
    const state = makeState();
    build(state, 'arrow', 3, 5);
    build(state, 'buffing', 3, 4);
    startEmptyWave(state);
    const grunt = gruntAt(state, 6);
    step(state, CONFIG.tick);
    expect(grunt.hp).toBeCloseTo(1000 - 10, 5);
    run(state, 0.55); // a second shot after half a second
    expect(grunt.hp).toBeCloseTo(1000 - 20, 5);
  });

  it('does nothing for a tower further away, and not for the Buffing tower itself', () => {
    const state = makeState();
    build(state, 'buffing', 3, 4);
    expect(speedMultiplier(state, { col: 3, row: 5 })).toBe(2);
    expect(speedMultiplier(state, { col: 3, row: 6 })).toBe(1); // 2 tiles away
    expect(speedMultiplier(state, { col: 3, row: 4 })).toBe(1); // itself
  });

  it('does not stack: two Buffing towers still give +100%', () => {
    const state = makeState();
    build(state, 'buffing', 3, 4);
    build(state, 'buffing', 2, 5);
    expect(speedMultiplier(state, { col: 3, row: 5 })).toBe(2);
  });

  it('speeds up the Mortar too', () => {
    const state = makeState();
    build(state, 'mortar', 3, 5);
    build(state, 'buffing', 3, 4);
    startEmptyWave(state);
    const grunt = gruntAt(state, 6);
    step(state, CONFIG.tick);
    expect(grunt.hp).toBeCloseTo(1000 - 20, 5); // the same damage ...
    expect([...state.cooldowns.values()]).toEqual([1]); // ... every second instead of every 2
  });

  it('shortens the time between two Stun pulses', () => {
    const state = makeState();
    build(state, 'stun', 3, 5);
    build(state, 'buffing', 3, 4);
    startWave(state);
    expect([...state.pulses.values()]).toEqual([2.5]);
  });
});

describe('support towers never attack', () => {
  it('Buffing, Frost and Stun towers deal no damage', () => {
    const state = makeState();
    build(state, 'buffing', 2, 5);
    build(state, 'frost', 4, 5);
    build(state, 'stun', 2, 6);
    startEmptyWave(state);
    const grunt = gruntAt(state, 5);
    run(state, 3);
    expect(grunt.hp).toBe(1000);
  });
});

describe('the Frost tower', () => {
  it('slows Grunts within 2 tiles by 40%, and only the strongest slow counts', () => {
    const state = makeState();
    build(state, 'frost', 2, 5);
    expect(slowAt(state, { col: 3, row: 5 })).toBe(0.4);
    expect(slowAt(state, { col: 3, row: 7 })).toBe(0.4);
    expect(slowAt(state, { col: 3, row: 9 })).toBe(0); // too far
    build(state, 'frost', 4, 5);
    expect(slowAt(state, { col: 3, row: 5 })).toBe(0.4); // two towers: still 40%
  });

  it('makes a Grunt need 1 / 0.6 seconds for a tile instead of 1', () => {
    const state = makeState();
    build(state, 'frost', 2, 5);
    startEmptyWave(state);
    const grunt = gruntAt(state, 5);
    run(state, 1.6);
    expect(grunt.leg).toBe(6); // still on its first step
    run(state, 0.15);
    expect(grunt.leg).toBe(7);
  });

  it('does not slow a Grunt outside its reach', () => {
    const state = makeState();
    build(state, 'frost', 0, 10);
    startEmptyWave(state);
    const grunt = gruntAt(state, 1);
    run(state, 1.05);
    expect(grunt.leg).toBe(3);
  });
});

describe('the Stun tower', () => {
  it('sends its first pulse 5 seconds after the wave starts, then every 5 seconds', () => {
    const state = makeState();
    build(state, 'stun', 2, 5);
    startEmptyWave(state);
    gruntAt(state, 0); // a Grunt far away, so the wave does not end
    const index = tileIndex(2, 5);
    expect(state.pulses.get(index)).toBe(5);
    run(state, 4.9);
    expect(state.effects.some((e) => e.kind === 'pulse')).toBe(false);
    run(state, 0.2);
    expect(state.effects.some((e) => e.kind === 'pulse')).toBe(true);
    expect(state.pulses.get(index)).toBeGreaterThan(4.5); // the next one is about 5 s later
  });

  it('stops Grunts within 1 tile for 1 second, and not Grunts further away', () => {
    const state = makeState();
    build(state, 'stun', 2, 5);
    startEmptyWave(state);
    state.pulses.set(tileIndex(2, 5), CONFIG.tick); // pulse on the next step
    const close = gruntAt(state, 5); // next to the tower
    const away = gruntAt(state, 8);
    step(state, CONFIG.tick);
    expect(close.stun).toBeGreaterThan(0.9);
    expect(away.stun).toBe(0);
    run(state, 0.9);
    expect(close.leg).toBe(6);
    expect(close.progress).toBe(0); // has not moved
    run(state, 1.2);
    expect(close.leg).toBe(7); // walks again after the stun, one tile per second
    expect(away.leg).toBeGreaterThan(9); // the other one never stopped
  });

  it('reaches 2 tiles instead of 1 when it stands on a buff tile', () => {
    const state = makeState((t) => (t[5][2] = TILE.BUFF));
    build(state, 'stun', 2, 5);
    startEmptyWave(state);
    state.pulses.set(tileIndex(2, 5), CONFIG.tick);
    const twoAway = gruntAt(state, 7); // 2 tiles from (2,5)
    step(state, CONFIG.tick);
    expect(twoAway.stun).toBeGreaterThan(0.9);
  });

  it('never extends a stun that is already running', () => {
    const state = makeState();
    build(state, 'stun', 2, 5);
    startEmptyWave(state);
    const index = tileIndex(2, 5);
    state.pulses.set(index, CONFIG.tick);
    const grunt = gruntAt(state, 5);
    run(state, 0.5);
    expect(grunt.stun).toBeLessThan(0.55);
    state.pulses.set(index, CONFIG.tick); // a second pulse while the stun still runs
    run(state, CONFIG.tick * 2);
    expect(grunt.stun).toBeLessThan(0.5); // still counting down, not back at 1
  });
});

describe('range is counted in tiles, not in a circle', () => {
  // A Grunt is in range when the TILE it stands on is within the hex distance of the tower. It
  // stands on the tile it left until it is halfway across, then on the tile it walks onto.
  it('hits a Grunt on the last tile in range and misses one on the first tile out of range', () => {
    const tower = { col: 1, row: 5 };
    // Find two neighbouring tiles of the route: the last one in range (3) and the first one out (4)
    const inside = ROUTE.findIndex(
      (tile, i) =>
        i + 1 < ROUTE.length &&
        distance(tower.col, tower.row, tile.col, tile.row) === CONFIG.towerTypes.arrow.range &&
        distance(tower.col, tower.row, ROUTE[i + 1].col, ROUTE[i + 1].row) === CONFIG.towerTypes.arrow.range + 1
    );
    expect(inside).toBeGreaterThan(-1);

    function hpAfterOneStep(progress, leg) {
      const state = makeState();
      build(state, 'arrow', tower.col, tower.row);
      startEmptyWave(state);
      const grunt = gruntAt(state, 0);
      grunt.leg = leg;
      grunt.progress = progress;
      step(state, CONFIG.tick);
      return grunt.hp;
    }
    // Walking from the in-range tile to the out-of-range one: still on the first tile at 0.4 ...
    expect(hpAfterOneStep(0.4, inside + 1)).toBe(1000 - 10);
    // ... and on the second tile at 0.6, even though it is hardly any further away on screen
    expect(hpAfterOneStep(0.6, inside + 1)).toBe(1000);
  });
});
