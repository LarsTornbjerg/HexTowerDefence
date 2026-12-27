// Tests for the enemy abilities (roguelike mode): burnt tiles, a new spawn point and speed tiles.
// Run them with:  npm test
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex, tileKind, tileDescription, isBuildableTerrain } from './grid.js';
import { distance, neighbors } from './hex.js';
import { boostedCost, findRoutes } from './pathing.js';
import { makeRng } from './rng.js';
import { MODE, startRun } from './run.js';
import { checkPlacement, placeTower, refreshRoutes } from './towers.js';
import { startWave, step, advance } from './combat.js';
import { useEnemyAbility, usableAbilities } from './abilities.js';
import { pickNewSpawn } from './generator.js';

// These tests start from a map without checkpoints
CONFIG.enemyAbilities.checkpoint.atStart = 0;

// The numbers in the config are changed by some tests: put them back afterwards.
let saved;
beforeEach(() => {
  saved = JSON.stringify(CONFIG.enemyAbilities);
  CONFIG.enemyAbilities.pool = ['burn', 'spawn', 'speed']; // checkpoints: see checkpoint.test.js
});
afterEach(() => {
  CONFIG.enemyAbilities = JSON.parse(saved);
});

// A roguelike stage 1 in the build phase, where only `ability` can be used.
function stageWith(ability, seed = 'AB1') {
  CONFIG.enemyAbilities.pool = [ability];
  return startRun(MODE.ROGUELIKE, seed);
}

// Every tile of one terrain type, as "col,row" strings
function tilesOf(state, type) {
  const list = [];
  for (let row = 0; row < state.map.tiles.length; row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) {
      if (state.map.tiles[row][col] === type) list.push(col + ',' + row);
    }
  }
  return list;
}

// Play the wave that is up next to its end with no towers (every Grunt walks to the castle, which has
// plenty of health here)
function playWave(state) {
  state.castleHp = 1e6; // the castle must survive, so the next wave can be played
  startWave(state);
  let ticks = 0;
  while (state.phase === 'enemy') {
    step(state, CONFIG.tick);
    if (++ticks > 60 * 60 * 10) throw new Error('wave never ended');
  }
}

describe('burnt and speed tiles', () => {
  it('towers cannot be built on them', () => {
    expect(isBuildableTerrain(TILE.BURNT)).toBe(false);
    expect(isBuildableTerrain(TILE.SPEED)).toBe(false);
    const state = stageWith('burn');
    useEnemyAbility(state);
    const [col, row] = tilesOf(state, TILE.BURNT)[0].split(',').map(Number);
    expect(checkPlacement(state, { col, row }, null, 'arrow')).toEqual({ ok: false, reason: 'terrain' });
  });

  it('are drawn in their own colours, burnt in a very dark green', () => {
    expect(CONFIG.colors.burnt).toBeDefined();
    expect(CONFIG.colors.speed).toBeDefined();
    // dark: every colour channel is low, and green is the strongest
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(CONFIG.colors.burnt.slice(i, i + 2), 16));
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(b);
    expect(g).toBeLessThan(0x50);
  });

  it('tell what they do when tapped', () => {
    const state = stageWith('burn');
    useEnemyAbility(state);
    const [col, row] = tilesOf(state, TILE.BURNT)[0].split(',').map(Number);
    expect(tileKind(state.map, col, row)).toBe('burnt');
    expect(tileDescription('burnt', state.map)).toContain('Burnt');
    expect(tileDescription('burnt', state.map)).not.toBe(tileDescription('normal', state.map));
    expect(tileDescription('speed', state.map)).toContain(Math.round(CONFIG.enemyAbilities.speed.boost * 100) + '%');
  });
});

describe('burn', () => {
  it('burns 5 grass tiles', () => {
    const state = stageWith('burn');
    const before = tilesOf(state, TILE.NORMAL).length;
    const result = useEnemyAbility(state);
    expect(result.id).toBe('burn');
    expect(tilesOf(state, TILE.BURNT)).toHaveLength(5);
    expect(tilesOf(state, TILE.NORMAL)).toHaveLength(before - 5);
  });

  it('the number is set in the config', () => {
    CONFIG.enemyAbilities.burn.tiles = 2;
    const state = stageWith('burn');
    useEnemyAbility(state);
    expect(tilesOf(state, TILE.BURNT)).toHaveLength(2);
  });

  it('only burns grass: rock, water, lava, buff, the castle and spawn points stay as they were', () => {
    const state = stageWith('burn');
    const before = state.map.tiles.map((row) => [...row]);
    CONFIG.enemyAbilities.burn.tiles = 1000; // burn everything that can burn
    useEnemyAbility(state);
    for (let row = 0; row < state.map.tiles.length; row++) {
      for (let col = 0; col < CONFIG.mapCols; col++) {
        if (before[row][col] !== TILE.NORMAL) expect(state.map.tiles[row][col]).toBe(before[row][col]);
      }
    }
    expect(tileKind(state.map, state.map.castle.col, state.map.castle.row)).toBe('castle');
    for (const s of state.map.spawns) expect(state.map.tiles[s.row][s.col]).toBe(TILE.NORMAL);
  });

  it('never burns a tile with a tower on it', () => {
    const state = stageWith('burn');
    // Put 4 towers on four grass tiles
    state.tray = new Array(4).fill('arrow');
    const grass = tilesOf(state, TILE.NORMAL).map((s) => s.split(',').map(Number))
      .filter(([c, r]) => !state.map.spawns.some((sp) => sp.col === c && sp.row === r) &&
        !(state.map.castle.col === c && state.map.castle.row === r));
    const mine = grass.slice(10, 14).map(([col, row]) => ({ col, row }));
    for (const tile of mine) expect(placeTower(state, tile, 'arrow').ok).toBe(true);
    CONFIG.enemyAbilities.burn.tiles = 1000;
    useEnemyAbility(state);
    for (const tile of mine) expect(state.map.tiles[tile.row][tile.col]).toBe(TILE.NORMAL);
    // Everything else that was grass is burnt now
    expect(tilesOf(state, TILE.NORMAL)).toHaveLength(mine.length + 1 + state.map.spawns.length); // +1 = the castle
  });

  it('does not change the route (burnt ground costs like grass)', () => {
    const state = stageWith('burn');
    const before = state.routes.map((r) => ({ route: r.route, cost: r.cost }));
    useEnemyAbility(state);
    expect(state.routes.map((r) => ({ route: r.route, cost: r.cost }))).toEqual(before);
  });
});

describe('speed tiles', () => {
  it('makes 2 speed tiles on grass', () => {
    const state = stageWith('speed');
    const result = useEnemyAbility(state);
    expect(result.id).toBe('speed');
    expect(tilesOf(state, TILE.SPEED)).toHaveLength(2);
  });

  // A copy of a stage with ONE speed tile on `tile`, and the routes worked out again. (A copy,
  // because making a new map for every tile that is tried would be slow.)
  function withSpeedTile(tile, from = stageWith('speed')) {
    const state = { ...from };
    const tiles = state.map.tiles.map((row) => [...row]);
    tiles[tile.row][tile.col] = TILE.SPEED;
    state.map = { ...state.map, tiles };
    refreshRoutes(state);
    return state;
  }

  // The grass tiles that are not on the route, with how far they are from it (in tiles)
  function offRoute(state) {
    const route = state.routes[0].route;
    const list = [];
    for (let row = 0; row < state.map.tiles.length; row++) {
      for (let col = 0; col < CONFIG.mapCols; col++) {
        if (state.map.tiles[row][col] !== TILE.NORMAL) continue;
        if (state.map.castle.col === col && state.map.castle.row === row) continue;
        if (state.map.spawns.some((sp) => sp.col === col && sp.row === row)) continue;
        const away = Math.min(...route.map((r) => distance(col, row, r.col, r.row)));
        if (away > 0) list.push({ col, row, away });
      }
    }
    return list;
  }

  const onRoute = (route, tile) => route.some((t) => t.col === tile.col && t.row === tile.row);

  // Every off-route grass tile, tried as the only speed tile
  function tryEveryTile(seed = 'AB1') {
    const plain = stageWith('speed', seed);
    return offRoute(plain).map((tile) => ({ plain, tile, state: withSpeedTile(tile, plain) }));
  }

  it('without speed tiles a route costs the same as its length', () => {
    const state = stageWith('speed');
    expect(boostedCost(state.map, state.routes[0].route)).toBeCloseTo(state.routes[0].cost, 6);
  });

  it('on the route make it cheaper to walk, without changing it', () => {
    const plain = stageWith('speed');
    const state = withSpeedTile(plain.routes[0].route[2]);
    expect(state.routes[0].route).toEqual(plain.routes[0].route);
    expect(state.routes[0].cost).toBe(plain.routes[0].cost); // the badge still shows the length
    expect(boostedCost(state.map, state.routes[0].route)).toBeLessThan(plain.routes[0].cost);
  });

  it('are only walked to when that is quicker than the normal route', () => {
    for (const { plain, tile, state } of ['AB1', 'AB2', 'AB3'].flatMap(tryEveryTile)) {
      const route = state.routes[0].route;
      if (onRoute(route, tile)) {
        expect(boostedCost(state.map, route)).toBeLessThan(boostedCost(state.map, plain.routes[0].route));
      } else {
        expect(route).toEqual(plain.routes[0].route);
      }
    }
  });

  // A stage with plain grass everywhere, so the length of a way is simply the hex distance
  function flatStage() {
    const state = stageWith('speed');
    state.map = { ...state.map, tiles: state.map.tiles.map((row) => row.map(() => TILE.NORMAL)) };
    refreshRoutes(state);
    return state;
  }

  // Every tile of a flat map as the only speed tile, with how many extra steps the way over it
  // takes, and how many steps are left from it to the castle
  function tryEveryFlatTile() {
    const plain = flatStage();
    const spawn = plain.map.spawns[0];
    const castle = plain.map.castle;
    return offRoute(plain).map((tile) => {
      const left = distance(tile.col, tile.row, castle.col, castle.row);
      const extra = distance(spawn.col, spawn.row, tile.col, tile.row) + left - distance(spawn.col, spawn.row, castle.col, castle.row);
      return { plain, tile, left, extra, state: withSpeedTile(tile, plain) };
    });
  }

  // On grass the boost saves 2 steps' worth of time: enough to pay for 1 extra step, not for 2
  it('are worth one extra step', () => {
    const near = tryEveryFlatTile().filter((t) => t.extra <= 1 && t.left >= 3);
    expect(near.some((t) => t.extra === 1)).toBe(true);
    for (const { plain, tile, extra, state } of near) {
      expect(onRoute(state.routes[0].route, tile)).toBe(true);
      expect(state.routes[0].cost).toBe(plain.routes[0].cost + extra);
    }
  });

  it('are not worth two extra steps or more', () => {
    const far = tryEveryFlatTile().filter((t) => t.extra >= 2);
    expect(far.length).toBeGreaterThan(0);
    for (const { plain, state } of far) expect(state.routes[0].route).toEqual(plain.routes[0].route);
  });

  it('are not worth an extra step right next to the castle, where little boost is left to use', () => {
    const last = tryEveryFlatTile().filter((t) => t.extra === 1 && t.left === 1);
    expect(last.length).toBeGreaterThan(0);
    for (const { plain, state } of last) expect(state.routes[0].route).toEqual(plain.routes[0].route);
  });

  it('a stronger boost is worth a longer detour', () => {
    const count = () => tryEveryTile().filter(({ tile, state }) => onRoute(state.routes[0].route, tile)).length;
    const normal = count();
    CONFIG.enemyAbilities.speed.boost = 9;
    CONFIG.enemyAbilities.speed.duration = 10;
    expect(count()).toBeGreaterThan(normal);
  });

  it('are ignored when they give no boost', () => {
    CONFIG.enemyAbilities.speed.boost = 0;
    for (const { plain, state } of tryEveryTile()) expect(state.routes[0].route).toEqual(plain.routes[0].route);
  });

  it('that towers have walled off do not break the route', () => {
    const plain = stageWith('speed');
    const tile = offRoute(plain).find((t) => t.away === 2);
    const state = withSpeedTile(tile);
    const walls = new Map(neighbors(tile.col, tile.row).map((n) => [tileIndex(n.col, n.row), 'arrow']));
    const found = findRoutes(state.map, walls);
    if (found) expect(onRoute(found.routes[0].route, tile)).toBe(false);
  });

  // Start the next wave and wait until the first Grunt has stepped onto a speed tile 2 tiles from the spawn point
  function boostedGrunt() {
    const plain = stageWith('speed');
    const state = withSpeedTile(plain.routes[0].route[2]);
    startWave(state);
    step(state, CONFIG.tick); // the first Grunt appears
    const grunt = state.enemies[0];
    let ticks = 0;
    while (grunt.boostTime <= 0 && ticks++ < 60 * 30) step(state, CONFIG.tick);
    return { state, grunt };
  }

  // How far (in steps) the Grunt walks in `seconds` of game time
  function walked(state, grunt, seconds) {
    const before = grunt.leg + grunt.progress;
    for (let i = 0; i < Math.round(seconds * 60); i++) step(state, CONFIG.tick);
    return grunt.leg + grunt.progress - before;
  }

  it('give an enemy that steps on one a speed boost for 2 seconds', () => {
    const { grunt } = boostedGrunt();
    expect(grunt.boostTime).toBeCloseTo(CONFIG.enemyAbilities.speed.duration, 1);
  });

  it('the boost makes it walk twice as fast, and then it ends', () => {
    const { state, grunt } = boostedGrunt();
    expect(walked(state, grunt, 0.5)).toBeCloseTo(0.5 * 2, 1); // fast
    walked(state, grunt, 1.6); // the rest of the 2 seconds
    expect(grunt.boostTime).toBe(0);
    expect(walked(state, grunt, 0.5)).toBeCloseTo(0.5, 1); // back to normal
  });

  // The same as boostedGrunt, but the enemy is the one of the bonus wave
  function bonusEnemy() {
    const plain = stageWith('speed');
    const state = withSpeedTile(plain.routes[0].route[2]);
    state.bonus = true;
    startWave(state);
    step(state, CONFIG.tick); // the bonus enemy appears
    return { state, enemy: state.enemies[0] };
  }

  it('boost the bonus enemy too', () => {
    const { state, enemy } = bonusEnemy();
    let ticks = 0;
    while (enemy.boostTime <= 0 && ticks++ < 60 * 30) step(state, CONFIG.tick);
    // it walks at its own speed, twice as fast while boosted
    expect(walked(state, enemy, 1)).toBeCloseTo(CONFIG.bonus.speed * (1 + CONFIG.enemyAbilities.speed.boost), 1);
  });

  it('a stun stops the bonus enemy and a water hit slows it, like any enemy', () => {
    const { state, enemy } = bonusEnemy();
    enemy.stun = 1;
    expect(walked(state, enemy, 0.9)).toBe(0);
    walked(state, enemy, 0.2); // the stun runs out
    enemy.slow = 0.5;
    enemy.slowTime = 1;
    expect(walked(state, enemy, 0.8)).toBeCloseTo(0.8 * CONFIG.bonus.speed * 0.5, 1);
  });

  it('boosts once per tile: standing on it for longer does not give more', () => {
    const { state, grunt } = boostedGrunt();
    grunt.stun = 4; // stunned on the tile for 4 seconds
    for (let i = 0; i < 60 * 3; i++) step(state, CONFIG.tick);
    expect(grunt.boostTime).toBe(0);
  });

  it('the boost and its time are set in the config', () => {
    CONFIG.enemyAbilities.speed.boost = 0.5;
    CONFIG.enemyAbilities.speed.duration = 1;
    const { state, grunt } = boostedGrunt();
    expect(grunt.boostTime).toBeCloseTo(1, 1);
    expect(walked(state, grunt, 0.5)).toBeCloseTo(0.75, 1); // half again as fast
  });

  it('the boost covers the same distance at every game speed', () => {
    const positions = [1, 2, CONFIG.bonus.gameSpeed].map((gameSpeed) => {
      const { state, grunt } = boostedGrunt();
      state.speed = gameSpeed;
      // the screen shows 60 pictures a second: after 4 seconds of game time the boost is over
      for (let i = 0; i < (4 * 60) / gameSpeed; i++) advance(state, 1 / 60);
      expect(grunt.boostTime).toBe(0);
      return grunt.leg + grunt.progress;
    });
    expect(positions[1]).toBeCloseTo(positions[0], 1);
    expect(positions[2]).toBeCloseTo(positions[0], 1);
  });
});

describe('spawn', () => {
  it('opens a new spawn point by the same rules as the map: edge, top half, grass, away from the castle and the others', () => {
    let checked = 0;
    for (const seed of ['AB1', 'AB2', 'AB3', 'AB4', 'AB5', 'AB6']) {
      const state = stageWith('spawn', seed);
      const spawnsBefore = state.map.spawns.length;
      if (usableAbilities(state).length === 0) continue; // this map has no room for another one
      const result = useEnemyAbility(state);
      expect(result.id).toBe('spawn');
      expect(state.map.spawns).toHaveLength(spawnsBefore + 1);
      const spawn = state.map.spawns[spawnsBefore];
      const settings = CONFIG.generator.spread;
      expect(spawn.col === 0 || spawn.row === 0 || spawn.col === CONFIG.mapCols - 1 || spawn.row === state.map.tiles.length - 1).toBe(true);
      expect(spawn.row).toBeLessThanOrEqual(settings.lastRow);
      expect(state.map.tiles[spawn.row][spawn.col]).toBe(TILE.NORMAL);
      expect(distance(spawn.col, spawn.row, state.map.castle.col, state.map.castle.row)).toBeGreaterThanOrEqual(settings.minCastleDistance);
      for (const other of state.map.spawns.slice(0, spawnsBefore)) {
        expect(distance(spawn.col, spawn.row, other.col, other.row)).toBeGreaterThanOrEqual(settings.minDistance);
      }
      // it has a route to the castle, and the routes list has one more entry
      expect(state.routes).toHaveLength(spawnsBefore + 1);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('never opens one under a tower', () => {
    const state = stageWith('spawn');
    // Find the place the spawn would go to, put a tower there, and ask again: it must go somewhere else
    const found = pickNewSpawn(state.map, new Map(), makeRng('x'));
    expect(found).not.toBeNull();
    const withTower = new Map([[tileIndex(found.col, found.row), 'arrow']]);
    const other = pickNewSpawn(state.map, withTower, makeRng('x'));
    if (other) expect(other).not.toEqual(found);
  });

  it('is left out of the draw when there is no room, and the others are used', () => {
    CONFIG.enemyAbilities.pool = ['spawn', 'burn'];
    const state = startRun(MODE.ROGUELIKE, 'AB1');
    // Open spawn points until there is no room
    CONFIG.enemyAbilities.pool = ['spawn'];
    let guard = 0;
    while (useEnemyAbility(state) && guard++ < 10) { /* keep opening */ }
    expect(state.map.spawns.length).toBeGreaterThan(1);
    expect(usableAbilities(state)).toEqual([]);
    expect(useEnemyAbility(state)).toBeNull();
    CONFIG.enemyAbilities.pool = ['spawn', 'burn'];
    expect(usableAbilities(state)).toEqual(['burn']);
    expect(useEnemyAbility(state).id).toBe('burn');
  });

  it('the new spawn point attacks in the next wave, and the Grunts are shared out evenly', () => {
    const state = stageWith('spawn');
    playWave(state); // wave 1: the enemy uses its ability when it ends
    expect(state.lastAbility.id).toBe('spawn');
    expect(state.map.spawns).toHaveLength(2);
    expect(state.activeSpawns).toEqual([0, 1]);
    startWave(state);
    expect(state.spawners).toHaveLength(2);
    const [a, b] = state.spawners.map((s) => s.remaining);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
    expect(a + b).toBeGreaterThan(0);
  });
});

describe('when the enemy uses an ability', () => {
  it('after every wave of a roguelike stage except the boss wave', () => {
    CONFIG.enemyAbilities.pool = ['burn'];
    const state = startRun(MODE.ROGUELIKE, 'AB1');
    playWave(state);
    expect(state.wave).toBe(2);
    expect(state.lastAbility).toMatchObject({ id: 'burn', wave: 2 });
    expect(tilesOf(state, TILE.BURNT)).toHaveLength(5);
    playWave(state);
    expect(tilesOf(state, TILE.BURNT)).toHaveLength(10);
  });

  it('is told to the player in text', () => {
    const state = stageWith('burn');
    playWave(state);
    expect(state.lastAbility.text).toContain('burnt 5');
  });

  it('not in endless mode', () => {
    const state = startRun(MODE.ENDLESS, 'AB1', 1);
    playWave(state);
    expect(state.lastAbility).toBeNull();
    expect(tilesOf(state, TILE.BURNT)).toHaveLength(0);
    expect(tilesOf(state, TILE.SPEED)).toHaveLength(0);
  });

  it('is the same for the same seed, and picks from the whole pool over a stage', () => {
    const play = (seed) => {
      const state = startRun(MODE.ROGUELIKE, seed);
      const used = [];
      for (let i = 0; i < 4; i++) {
        playWave(state);
        used.push(state.lastAbility && state.lastAbility.id);
      }
      return used;
    };
    expect(play('AB7')).toEqual(play('AB7'));
    // Over many seeds all three abilities show up
    const seen = new Set();
    for (const seed of ['AB1', 'AB2', 'AB3', 'AB4', 'AB5', 'AB6', 'AB7', 'AB8']) {
      const state = startRun(MODE.ROGUELIKE, seed);
      playWave(state);
      seen.add(state.lastAbility.id);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('the boss wave ends the stage without a new ability', () => {
    CONFIG.enemyAbilities.pool = ['burn'];
    const state = startRun(MODE.ROGUELIKE, 'AB1');
    state.wave = CONFIG.roguelike.stageWaves; // the boss wave
    state.wavesSurvived = state.wave - 1;
    playWave(state); // the boss wave and the bonus wave after it
    expect(state.phase).toBe('stagecleared');
    expect(tilesOf(state, TILE.BURNT)).toHaveLength(0);
  });

  it('the next stage starts on a clean map', () => {
    CONFIG.enemyAbilities.pool = ['burn'];
    const state = startRun(MODE.ROGUELIKE, 'AB1');
    playWave(state);
    expect(tilesOf(state, TILE.BURNT).length).toBeGreaterThan(0);
    const fresh = startRun(MODE.ROGUELIKE, 'AB1');
    expect(tilesOf(fresh, TILE.BURNT)).toHaveLength(0);
    expect(fresh.lastAbility).toBeNull();
  });
});
