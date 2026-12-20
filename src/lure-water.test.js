// Tests for the Lure tower (every route must walk up to it) and the Water tower (built on a water tile).
// Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import { distance, neighbors } from './hex.js';
import { slowAt } from './effects.js';
import {
  createGameState, placeTower, moveTower, checkPlacement, previewRoutes, towerRange, levelAt,
} from './towers.js';
import { startWave, step } from './combat.js';
import { attacks, typeIds, sortTray } from './towertypes.js';

// A plain 7 x 12 map: castle at (3,11), one spawn at (3,0). The tray holds plenty of every type.
function makeState(change) {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  if (change) change(tiles);
  const map = { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }] };
  const state = createGameState(map);
  state.tray = sortTray(typeIds().flatMap((id) => new Array(10).fill(id)));
  return state;
}

const at = (col, row) => ({ col, row });

function build(state, type, col, row) {
  expect(placeTower(state, at(col, row), type).ok).toBe(true);
}

function run(state, seconds) {
  const ticks = Math.round(seconds / CONFIG.tick);
  for (let i = 0; i < ticks; i++) step(state, CONFIG.tick);
}

function startEmptyWave(state) {
  startWave(state);
  state.spawners = [];
}

const ROUTE = Array.from({ length: 12 }, (_, row) => ({ col: 3, row }));
function gruntAt(state, row, hp = 1000) {
  const enemy = {
    id: state.nextEnemyId++, route: ROUTE, leg: row + 1, progress: 0,
    hp, maxHp: hp, flash: 0, stun: 0, gone: false,
  };
  state.enemies.push(enemy);
  return enemy;
}

// Does the first route walk on a tile next to `tile` (or on a tile within `radius`)?
function passesNear(state, tile, radius = 1) {
  return state.routes[0].route.some((r) => distance(r.col, r.row, tile.col, tile.row) <= radius);
}
const sameRoute = (a, b) => JSON.stringify(a) === JSON.stringify(b);

describe('the Lure tower: the pull zone', () => {
  // On the plain map the route runs down the left side: (3,0) (2,1) (2,2) (1,3) (1,4) (0,5) ...
  // (0,0), (6,0) and (0,11) are 3 tiles from it (inside the zone), (6,5) is 6 tiles away.
  const pulled = [[0, 0], [6, 0], [0, 11]];

  it('a route that comes within 3 tiles must walk up to a tile NEXT to the Lure tower', () => {
    for (const [col, row] of pulled) {
      const plain = makeState();
      expect(passesNear(plain, at(col, row), 1)).toBe(false); // it did not pass right next to it before
      const state = makeState();
      build(state, 'lure', col, row);
      expect(passesNear(state, at(col, row), 1)).toBe(true);
    }
  });

  it('a route that stays outside the zone is not bent at all', () => {
    for (const [col, row] of [[6, 5], [6, 3], [6, 1]]) {
      const plain = makeState().routes[0].route;
      const state = makeState();
      build(state, 'lure', col, row);
      expect(sameRoute(state.routes[0].route, plain)).toBe(true);
    }
  });

  it('starts at the spawn point, ends at the castle and never walks on the Lure tower', () => {
    const state = makeState();
    build(state, 'lure', 0, 0);
    const { route } = state.routes[0];
    expect(route[0]).toEqual({ col: 3, row: 0 });
    expect(route[route.length - 1]).toEqual({ col: 3, row: 11 });
    expect(route.some((r) => r.col === 0 && r.row === 0)).toBe(false);
  });

  it('makes the route longer, and the badge shows the real length', () => {
    const state = makeState();
    const plain = state.routes[0];
    build(state, 'lure', 0, 0);
    const { route, cost } = state.routes[0];
    expect(route.length).toBeGreaterThan(plain.route.length);
    expect(cost).toBe(route.length - 1); // every step costs 1 on plain ground
    expect(cost).toBeGreaterThan(plain.cost);
  });

  it('every spawn point is judged on its own route', () => {
    // Two spawn points: (3,0) comes within 3 tiles of a Lure tower at (0,0), (6,5) does not
    const tiles = [];
    for (let row = 0; row < CONFIG.mapRows; row++) tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
    const map = { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }, { col: 6, row: 5 }] };
    const state = createGameState(map);
    state.tray = ['lure'];
    const plainFar = state.routes[1].route;
    build(state, 'lure', 0, 0);
    expect(passesNear({ routes: [state.routes[0]] }, at(0, 0), 1)).toBe(true); // pulled
    expect(sameRoute(state.routes[1].route, plainFar)).toBe(true); // far away: not bent
  });

  it('goes from Lure tower to Lure tower: after the first, the way on may pass the second', () => {
    const state = makeState();
    build(state, 'lure', 0, 0);
    build(state, 'lure', 6, 11);
    expect(passesNear(state, at(0, 0), 1)).toBe(true);
    expect(passesNear(state, at(6, 11), 1)).toBe(true);
  });

  it('counts a Lure tower the route already passes right next to: nothing changes', () => {
    const state = makeState();
    const plain = state.routes[0].route;
    const onRoute = plain[5];
    const beside = neighbors(onRoute.col, onRoute.row).find(
      (n) => !plain.some((r) => r.col === n.col && r.row === n.row)
    );
    build(state, 'lure', beside.col, beside.row);
    expect(sameRoute(state.routes[0].route, plain)).toBe(true);
  });

  it('ignores a Lure tower that cannot be reached', () => {
    const rocks = (t) => {
      for (const n of neighbors(0, 0)) t[n.row][n.col] = TILE.ROCK; // walled in by rock
    };
    const without = makeState(rocks).routes[0].route;
    const state = makeState(rocks);
    build(state, 'lure', 0, 0);
    expect(sameRoute(state.routes[0].route, without)).toBe(true);
  });
});

describe('the Lure tower: radius and levels', () => {
  it('the pull zone is 3 tiles, 4 at level 2 and 5 at level 3', () => {
    const state = makeState();
    expect(towerRange(state.map, 6, 6, 'lure')).toBe(3);
    expect(towerRange(state.map, 6, 6, 'lure', 2)).toBe(4);
    expect(towerRange(state.map, 6, 6, 'lure', 3)).toBe(5);
  });

  it('a buff tile does not widen it', () => {
    const state = makeState((t) => (t[6][6] = TILE.BUFF));
    expect(towerRange(state.map, 6, 6, 'lure')).toBe(3);
  });

  it('dropping a Lure tower on another one raises its level', () => {
    const state = makeState();
    build(state, 'lure', 6, 3);
    expect(placeTower(state, at(6, 3), 'lure')).toEqual({ ok: true, upgrade: true });
    expect(levelAt(state, at(6, 3))).toBe(2);
  });

  it('a bigger zone pulls routes that were too far away, and they STILL walk right next to it', () => {
    // (6,3) is 5 tiles from the plain route: outside the level 1 zone (3), inside level 3 (5)
    const level1 = makeState();
    const plain = level1.routes[0].route;
    build(level1, 'lure', 6, 3);
    expect(sameRoute(level1.routes[0].route, plain)).toBe(true);

    const level3 = makeState();
    build(level3, 'lure', 6, 3);
    placeTower(level3, at(6, 3), 'lure');
    placeTower(level3, at(6, 3), 'lure');
    expect(levelAt(level3, at(6, 3))).toBe(3);
    expect(sameRoute(level3.routes[0].route, plain)).toBe(false);
    expect(passesNear(level3, at(6, 3), 1)).toBe(true);
  });

  it('the preview shows the route a Lure upgrade would make', () => {
    const state = makeState();
    build(state, 'lure', 6, 3);
    const now = state.routes[0].route;
    const after = previewRoutes(state, null, at(6, 3), 'lure');
    expect(sameRoute(after.routes[0].route, now)).toBe(true); // level 2: zone 4, still too far
    state.levels.set(tileIndex(6, 3), 2);
    const afterLevel3 = previewRoutes(state, null, at(6, 3), 'lure');
    expect(sameRoute(afterLevel3.routes[0].route, now)).toBe(false); // level 3: zone 5, pulled
  });
});

describe('the Lure tower: other rules', () => {
  it('never attacks', () => {
    expect(attacks('lure')).toBe(false);
    const state = makeState();
    build(state, 'lure', 2, 5);
    startEmptyWave(state);
    const grunt = gruntAt(state, 5);
    run(state, 2);
    expect(grunt.hp).toBe(1000);
  });

  it('does not change how fast Grunts walk', () => {
    const state = makeState();
    build(state, 'lure', 1, 5);
    startEmptyWave(state);
    const grunt = gruntAt(state, 4);
    run(state, 2);
    expect(grunt.leg).toBe(7); // walked 2 tiles in 2 seconds, from leg 5
  });

  it('the preview while dragging a Lure tower shows the longer route', () => {
    const state = makeState();
    const plain = previewRoutes(state, null, at(0, 0), 'arrow').routes[0].route;
    const bent = previewRoutes(state, null, at(0, 0), 'lure').routes[0].route;
    expect(bent.length).toBeGreaterThan(plain.length);
  });

  it('a Lure tower still cannot close the last route', () => {
    // Rocks leave one gap in row 5, at column 3
    const state = makeState((t) => {
      for (const col of [0, 1, 2, 4, 5, 6]) t[5][col] = TILE.ROCK;
    });
    expect(checkPlacement(state, at(3, 5), null, 'lure')).toEqual({ ok: false, reason: 'blocked' });
  });

  it('Grunts on a detoured route are targeted by how far they are along THAT route', () => {
    const state = makeState();
    build(state, 'lure', 0, 0);
    const route = state.routes[0].route;
    const k = Math.floor(route.length / 2);
    const tower = neighbors(route[k].col, route[k].row).find(
      (n) => !route.some((r) => r.col === n.col && r.row === n.row) && n.col !== 0
    );
    build(state, 'arrow', tower.col, tower.row);
    startEmptyWave(state);
    const make = (leg) => {
      const e = { id: state.nextEnemyId++, route, leg, progress: 0, hp: 1000, maxHp: 1000, flash: 0, stun: 99, gone: false };
      state.enemies.push(e);
      return e;
    };
    const behind = make(k);
    const ahead = make(k + 1);
    step(state, CONFIG.tick);
    expect(ahead.hp).toBe(1000 - 10);
    expect(behind.hp).toBe(1000);
  });
});

describe('the Water tower', () => {
  // Water at (1,5) and (5,8); a plain tile at (2,5) next to the first one
  const water = at(1, 5);
  const makeWaterState = () => makeState((t) => {
    t[5][1] = TILE.WATER;
    t[8][5] = TILE.WATER;
  });

  it('can be built on a water tile', () => {
    const state = makeWaterState();
    expect(placeTower(state, water, 'water').ok).toBe(true);
    expect(state.towers.get(tileIndex(1, 5))).toBe('water');
  });

  it('is refused on any other tile, and the tray keeps it', () => {
    const state = makeWaterState();
    const trayBefore = state.tray.length;
    expect(placeTower(state, at(2, 5), 'water')).toEqual({ ok: false, reason: 'needwater' }); // next to water is not enough
    expect(placeTower(state, at(5, 3), 'water')).toEqual({ ok: false, reason: 'needwater' });
    expect(state.tray.length).toBe(trayBefore);
  });

  it('is the only tower that can be built on water', () => {
    const state = makeWaterState();
    expect(placeTower(state, water, 'arrow')).toEqual({ ok: false, reason: 'terrain' });
    expect(placeTower(state, water, 'lure')).toEqual({ ok: false, reason: 'terrain' });
  });

  it('can be moved to another water tile but not to plain ground', () => {
    const state = makeWaterState();
    expect(placeTower(state, water, 'water').ok).toBe(true);
    expect(moveTower(state, water, at(2, 5))).toEqual({ ok: false, reason: 'needwater' });
    expect(moveTower(state, water, at(5, 8)).ok).toBe(true);
    expect(state.towers.has(tileIndex(5, 8))).toBe(true);
    expect(state.towers.has(tileIndex(1, 5))).toBe(false);
  });

  it('can be upgraded by dropping another Water tower on it', () => {
    const state = makeWaterState();
    build(state, 'water', 1, 5);
    expect(placeTower(state, water, 'water')).toEqual({ ok: true, upgrade: true });
  });

  it('is a wall like any tower: it cannot close the last route', () => {
    // Rocks across row 5 except column 3, which is water
    const state = makeState((t) => {
      for (const col of [0, 1, 2, 4, 5, 6]) t[5][col] = TILE.ROCK;
      t[5][3] = TILE.WATER;
    });
    expect(checkPlacement(state, at(3, 5), null, 'water')).toEqual({ ok: false, reason: 'blocked' });
  });

  it('shoots once a second for 5 damage, half an Arrow, and hurts the Grunts next to the target too', () => {
    const state = makeWaterState();
    build(state, 'water', 1, 5);
    startEmptyWave(state);
    // Stunned Grunts stand still. (3,5) is 2 tiles from the tower, (3,6) is next to it
    const target = gruntAt(state, 5);
    const beside = gruntAt(state, 6);
    const far = gruntAt(state, 9);
    for (const g of [target, beside, far]) g.stun = 99;
    run(state, 2.5); // shots at 0, 1 and 2 seconds
    expect(target.hp).toBeCloseTo(1000 - 3 * 5, 5);
    expect(beside.hp).toBeCloseTo(1000 - 3 * 5, 5);
    expect(far.hp).toBe(1000);
  });

  it('has no slowing aura any more: only the Grunts it hits are slowed', () => {
    const state = makeWaterState();
    build(state, 'water', 1, 5);
    expect(slowAt(state, at(2, 5))).toBe(0);
    startEmptyWave(state);
    const far = gruntAt(state, 9); // out of range
    run(state, 0.5);
    expect(far.slowTime).toBe(0);
  });

  it('slows every Grunt it hits by a third, the target and the ones next to it', () => {
    const state = makeWaterState();
    build(state, 'water', 1, 5);
    startEmptyWave(state);
    const target = gruntAt(state, 5);
    const beside = gruntAt(state, 6);
    step(state, CONFIG.tick);
    for (const g of [target, beside]) {
      expect(g.slow).toBeCloseTo(1 / 3, 9);
      expect(g.slowTime).toBeGreaterThan(0.9);
    }
  });

  it('a slowed Grunt walks two thirds as fast', () => {
    const state = makeWaterState();
    build(state, 'water', 1, 5);
    startEmptyWave(state);
    const slowed = gruntAt(state, 5); // 2 tiles from the tower: hit all the time
    const free = gruntAt(state, 9);
    run(state, 1.5);
    expect(free.leg - 10 + free.progress).toBeCloseTo(1.5, 1); // 1 tile a second
    const walked = slowed.leg - 6 + slowed.progress;
    expect(walked).toBeGreaterThan(0.8); // about 1 tile instead of 1.5
    expect(walked).toBeLessThan(1.2);
  });

  it('the slow has no gaps while the tower keeps shooting', () => {
    const state = makeWaterState();
    build(state, 'water', 1, 5);
    startEmptyWave(state);
    const grunt = gruntAt(state, 5);
    for (let i = 0; i < 180; i++) {
      step(state, CONFIG.tick);
      if (i > 5) expect(grunt.slowTime).toBeGreaterThan(0); // 3 seconds: always slowed after the first shot
    }
  });

  it('the slow wears off 1.5 seconds after the last hit', () => {
    const state = makeState();
    startEmptyWave(state); // no towers
    const grunt = gruntAt(state, 2);
    grunt.slow = 1 / 3;
    grunt.slowTime = 1.5;
    run(state, 1.55);
    expect(grunt.slowTime).toBe(0);
    const before = grunt.leg + grunt.progress;
    run(state, 1);
    expect(grunt.leg + grunt.progress - before).toBeCloseTo(1, 1); // full speed again
  });

  it('a higher level slows more: a third, half and two thirds, never above the cap', () => {
    for (const [level, expected] of [[1, 1 / 3], [2, 1 / 2], [3, 2 / 3]]) {
      const state = makeWaterState();
      build(state, 'water', 1, 5);
      if (level > 1) state.levels.set(tileIndex(1, 5), level);
      startEmptyWave(state);
      const grunt = gruntAt(state, 5);
      step(state, CONFIG.tick);
      expect(grunt.slow).toBeCloseTo(expected, 9);
      expect(grunt.slow).toBeLessThanOrEqual(CONFIG.tower.maxSlow);
    }
  });
});
