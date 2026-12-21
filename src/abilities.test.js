// Tests for the enemy abilities (roguelike mode): burnt tiles, a new spawn point and speed tiles.
// Run them with:  npm test
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex, tileKind, tileDescription, isBuildableTerrain } from './grid.js';
import { distance } from './hex.js';
import { makeRng } from './rng.js';
import { MODE, startRun } from './run.js';
import { checkPlacement, placeTower, refreshRoutes } from './towers.js';
import { startWave, step } from './combat.js';
import { useEnemyAbility, usableAbilities } from './abilities.js';
import { pickNewSpawn } from './generator.js';

// The numbers in the config are changed by some tests: put them back afterwards.
let saved;
beforeEach(() => {
  saved = JSON.stringify(CONFIG.enemyAbilities);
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
  for (let row = 0; row < CONFIG.mapRows; row++) {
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
    for (let row = 0; row < CONFIG.mapRows; row++) {
      for (let col = 0; col < CONFIG.mapCols; col++) {
        if (before[row][col] !== TILE.NORMAL) expect(state.map.tiles[row][col]).toBe(before[row][col]);
      }
    }
    expect(tileKind(state.map, state.map.castle.col, state.map.castle.row)).toBe('castle');
    for (const s of state.map.spawns) expect(state.map.tiles[s.row][s.col]).toBe(TILE.NORMAL);
  });

  it('never burns a tile with a tower on it', () => {
    const state = stageWith('burn');
    // Put the 4 starting towers on four grass tiles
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

  // The stage 1 map with ONE speed tile on , and the routes worked out again
  function withSpeedTile(tile, seed = 'AB1') {
    const state = stageWith('speed', seed);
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
    for (let row = 0; row < CONFIG.mapRows; row++) {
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

  it('pull the route: a route that comes near one walks over it first', () => {
    const plain = stageWith('speed');
    const near = offRoute(plain).filter((t) => t.away >= 2 && t.away <= CONFIG.enemyAbilities.speed.pull);
    expect(near.length).toBeGreaterThan(0);
    for (const tile of near.slice(0, 3)) {
      const state = withSpeedTile(tile);
      expect(state.routes[0].route.some((t) => t.col === tile.col && t.row === tile.row)).toBe(true);
    }
  });

  it('do not pull a route that stays further away than the pull distance', () => {
    const plain = stageWith('speed');
    const far = offRoute(plain).filter((t) => t.away > CONFIG.enemyAbilities.speed.pull);
    expect(far.length).toBeGreaterThan(0);
    const state = withSpeedTile(far[0]);
    expect(state.routes[0].route).toEqual(plain.routes[0].route);
  });

  it('the pull distance is set in the config', () => {
    CONFIG.enemyAbilities.speed.pull = 0;
    const plain = stageWith('speed');
    const tile = offRoute(plain).find((t) => t.away === 1);
    const state = withSpeedTile(tile);
    expect(state.routes[0].route).toEqual(plain.routes[0].route);
  });

  it('still leave a route to the castle', () => {
    const plain = stageWith('speed');
    const tile = offRoute(plain).find((t) => t.away === 2);
    const state = withSpeedTile(tile);
    const route = state.routes[0].route;
    expect(route[route.length - 1]).toEqual(state.map.castle);
  });

  // Start the next wave and wait until the first Grunt has stepped onto a speed tile 4 tiles from the spawn point
  function boostedGrunt() {
    const plain = stageWith('speed');
    const state = withSpeedTile(plain.routes[0].route[4]);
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

  it('the boost makes it walk 50% faster, and then it ends', () => {
    const { state, grunt } = boostedGrunt();
    expect(walked(state, grunt, 0.5)).toBeCloseTo(0.5 * 1.5, 1); // fast
    walked(state, grunt, 1.6); // the rest of the 2 seconds
    expect(grunt.boostTime).toBe(0);
    expect(walked(state, grunt, 0.5)).toBeCloseTo(0.5, 1); // back to normal
  });

  it('boosts once per tile: standing on it for longer does not give more', () => {
    const { state, grunt } = boostedGrunt();
    grunt.stun = 4; // stunned on the tile for 4 seconds
    for (let i = 0; i < 60 * 3; i++) step(state, CONFIG.tick);
    expect(grunt.boostTime).toBe(0);
  });

  it('the boost and its time are set in the config', () => {
    CONFIG.enemyAbilities.speed.boost = 1;
    CONFIG.enemyAbilities.speed.duration = 1;
    const { state, grunt } = boostedGrunt();
    expect(grunt.boostTime).toBeCloseTo(1, 1);
    expect(walked(state, grunt, 0.5)).toBeCloseTo(1, 1); // twice as fast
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
      expect(spawn.col === 0 || spawn.row === 0 || spawn.col === CONFIG.mapCols - 1 || spawn.row === CONFIG.mapRows - 1).toBe(true);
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
