// Tests for the checkpoint ability: a grass tile that every enemy must walk over.
// Run them with:  npm test
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex, tileKind, tileDescription } from './grid.js';
import { distance, neighbors } from './hex.js';
import { findRoutes } from './pathing.js';
import { MODE, startRun, createApp, beginRun, restartRun, nextStage } from './run.js';
import { checkPlacement, refreshRoutes } from './towers.js';
import { startWave, step } from './combat.js';
import { useEnemyAbility, usableAbilities, toggleCheckpointOrder } from './abilities.js';
import { pickNewSpawn } from './generator.js';
import { makeRng } from './rng.js';

// These tests start from a map without checkpoints
CONFIG.enemyAbilities.checkpoint.atStart = 0;

// The numbers in the config are changed by some tests: put them back afterwards.
let saved;
beforeEach(() => {
  saved = JSON.stringify(CONFIG.enemyAbilities);
  CONFIG.enemyAbilities.pool = ['checkpoint'];
  CONFIG.enemyAbilities.checkpoint.order = 'shortest';
});
afterEach(() => {
  CONFIG.enemyAbilities = JSON.parse(saved);
});

// A map of plain grass with one spawn point at the top, the castle at the bottom and these checkpoints
function openField(checkpoints, castle = { col: 4, row: CONFIG.mapRows - 1 }) {
  const state = startRun(MODE.ROGUELIKE, 'CP1');
  const tiles = state.map.tiles.map((row) => row.map(() => TILE.NORMAL));
  for (const c of checkpoints) tiles[c.row][c.col] = TILE.CHECKPOINT;
  state.map = { ...state.map, tiles, checkpoints, castle, spawns: [{ col: 4, row: 0 }] };
  state.activeSpawns = [0];
  refreshRoutes(state);
  return state;
}

const at = (route, tile) => route.findIndex((t) => t.col === tile.col && t.row === tile.row);

// Every step of a route goes to a neighbour, and only the last tile is the castle
function expectValid(state, route) {
  for (let i = 1; i < route.length; i++) {
    expect(distance(route[i - 1].col, route[i - 1].row, route[i].col, route[i].row)).toBe(1);
  }
  expect(at(route, state.map.castle)).toBe(route.length - 1);
}

// Play the wave that is up next to its end. Returns, per enemy, the tiles it stood on.
function playWave(state) {
  state.castleHp = 1e6;
  startWave(state);
  const walked = new Map();
  let ticks = 0;
  while (state.phase === 'enemy') {
    step(state, CONFIG.tick);
    for (const e of state.enemies) {
      const id = (e.bonus ? 'bonus' : e.boss ? 'boss' : 'grunt') + e.id;
      if (!walked.has(id)) walked.set(id, new Set());
      const tile = e.route[e.progress < 0.5 ? e.leg - 1 : e.leg];
      if (tile) walked.get(id).add(tileIndex(tile.col, tile.row));
    }
    if (++ticks > 60 * 60 * 10) throw new Error('wave never ended');
  }
  return walked;
}

describe('the checkpoint ability', () => {
  it('turns one free grass tile into a checkpoint after a wave, and they add up', () => {
    const state = startRun(MODE.ROGUELIKE, 'CP1');
    for (let n = 1; n <= 4; n++) {
      const before = state.map.tiles;
      playWave(state);
      expect(state.lastAbility.id).toBe('checkpoint');
      expect(state.lastAbility.text).toContain('checkpoint');
      expect(state.map.checkpoints).toHaveLength(n);
      const { col, row } = state.map.checkpoints[n - 1];
      expect(before[row][col]).toBe(TILE.NORMAL);
      expect(tileKind(state.map, col, row)).toBe('checkpoint');
    }
    expect(startRun(MODE.ROGUELIKE, 'CP1').map.checkpoints).toBeUndefined(); // a new map has none
  });

  // How far a tile is from the nearest tile of any of these routes
  const away = (routes, tile) => Math.min(...routes.flatMap((r) => r.route.map((t) => distance(tile.col, tile.row, t.col, t.row))));

  it('lands at least minRouteDistance tiles from every enemy route', () => {
    for (const min of [1, 2]) {
      CONFIG.enemyAbilities.checkpoint.minRouteDistance = min;
      for (const seed of ['CP1', 'CP2', 'CP3', 'CP4']) {
        const state = startRun(MODE.ROGUELIKE, seed);
        if (seed === 'CP4') { // two spawn points: the routes of both count
          const spawn = pickNewSpawn(state.map, state.towers, makeRng('x'));
          state.map = { ...state.map, spawns: [...state.map.spawns, spawn] };
          refreshRoutes(state);
          expect(state.routes).toHaveLength(2);
        }
        for (let n = 0; n < 4; n++) {
          const { routes } = state; // as they are before the checkpoint is placed
          const older = state.map.checkpoints || [];
          const [tile] = useEnemyAbility(state).tiles;
          expect(away(routes, tile)).toBeGreaterThanOrEqual(min);
          // ... and so just as far from the older checkpoints
          for (const c of older) expect(distance(c.col, c.row, tile.col, tile.row)).toBeGreaterThanOrEqual(min);
          state.wave += 1;
        }
      }
    }
  });

  it('is not always the farthest tile: near and far ones both come up', () => {
    CONFIG.enemyAbilities.checkpoint.minRouteDistance = 1;
    const found = new Set();
    for (let wave = 1; wave <= 30; wave++) {
      const state = openField([]);
      state.wave = wave; // another wave number gives another draw
      const { routes } = state;
      found.add(away(routes, useEnemyAbility(state).tiles[0]));
    }
    expect(found.has(1)).toBe(true);
    expect(found.size).toBeGreaterThan(2);
  });

  it('takes the farthest tile there is when none is far enough away', () => {
    CONFIG.enemyAbilities.checkpoint.minRouteDistance = 99;
    const state = openField([]);
    const { routes, map } = state;
    const most = Math.max(...map.tiles.flatMap((line, row) => line.map((_, col) => away(routes, { col, row }))));
    expect(away(routes, useEnemyAbility(state).tiles[0])).toBe(most);
  });

  it('gives the same checkpoints for the same seed', () => {
    const play = () => {
      const state = startRun(MODE.ROGUELIKE, 'CP2');
      for (let i = 0; i < 3; i++) useEnemyAbility(state);
      return state.map.checkpoints;
    };
    expect(play()).toEqual(play());
  });

  it('never picks a tile the enemies cannot reach', () => {
    const state = openField([]);
    // Everything is walled off by rock except the column of the route
    const open = new Set(state.routes[0].route.map((t) => tileIndex(t.col, t.row)));
    const pocket = { col: 6, row: 5 };
    state.map.tiles = state.map.tiles.map((row, r) => row.map((_, c) =>
      open.has(tileIndex(c, r)) || (c === pocket.col && r === pocket.row) ? TILE.NORMAL : TILE.ROCK));
    refreshRoutes(state);
    const size = open.size - 2; // not the spawn point or the castle
    for (let i = 0; i < Math.min(size, 4); i++) {
      const [tile] = useEnemyAbility(state).tiles;
      expect(tile).not.toEqual(pocket);
    }
    // With only the pocket left there is no room
    const full = openField([]);
    full.map.tiles = state.map.tiles.map((row, r) => row.map((_, c) =>
      c === pocket.col && r === pocket.row ? TILE.NORMAL : open.has(tileIndex(c, r)) ? TILE.BURNT : TILE.ROCK));
    refreshRoutes(full);
    expect(usableAbilities(full)).toEqual([]);
  });

  it('every enemy walks over all checkpoints: Grunts, bosses and bonus enemies', () => {
    for (const order of ['shortest', 'fixed']) {
      CONFIG.enemyAbilities.checkpoint.order = order;
      const state = startRun(MODE.ROGUELIKE, 'CP3');
      for (let wave = 1; wave <= CONFIG.roguelike.stageWaves; wave++) {
        const points = (state.map.checkpoints || []).map((c) => tileIndex(c.col, c.row));
        const walked = playWave(state);
        expect(walked.size).toBeGreaterThan(0);
        for (const tiles of walked.values()) for (const p of points) expect(tiles.has(p)).toBe(true);
        if (wave === CONFIG.roguelike.stageWaves) {
          expect(points).toHaveLength(4);
          expect([...walked.keys()].some((k) => k.startsWith('boss'))).toBe(true);
          expect([...walked.keys()].some((k) => k.startsWith('bonus'))).toBe(true);
        }
      }
    }
  });
});

describe('the order of the checkpoints', () => {
  const low = { col: 1, row: CONFIG.mapRows - 3 };
  const high = { col: 6, row: 2 };

  it('shortest: the best order, whatever order they appeared in', () => {
    const a = openField([low, high]).routes[0];
    const b = openField([high, low]).routes[0];
    expect(at(a.route, high)).toBeLessThan(at(a.route, low));
    expect(a.cost).toBe(b.cost);
  });

  it('fixed: the order they appeared in, also when that is longer', () => {
    const short = openField([low, high]);
    CONFIG.enemyAbilities.checkpoint.order = 'fixed';
    const fixed = openField([low, high]);
    expectValid(short, short.routes[0].route);
    expectValid(fixed, fixed.routes[0].route);
    expect(at(fixed.routes[0].route, low)).toBeLessThan(at(fixed.routes[0].route, high));
    expect(fixed.routes[0].cost).toBeGreaterThan(short.routes[0].cost);
  });

  it('shortest is never longer than fixed, with towers, Lures and speed tiles too', () => {
    for (const seed of ['CP1', 'CP2', 'CP3', 'CP4']) {
      const state = startRun(MODE.ROGUELIKE, seed);
      for (let i = 0; i < 4; i++) {
        useEnemyAbility(state);
        state.wave += 1;
      }
      const shortest = findRoutes(state.map, state.towers).routes;
      CONFIG.enemyAbilities.checkpoint.order = 'fixed';
      const fixed = findRoutes(state.map, state.towers).routes;
      CONFIG.enemyAbilities.checkpoint.order = 'shortest';
      shortest.forEach((r, i) => {
        expectValid(state, r.route);
        expectValid(state, fixed[i].route);
        expect(r.cost).toBeLessThanOrEqual(fixed[i].cost);
      });
    }
    // A Lure tower and a speed tile on the way do not make the enemies skip a checkpoint
    const state = openField([low, high]);
    state.map.tiles[6][2] = TILE.SPEED;
    state.towers.set(tileIndex(5, 6), 'lure');
    refreshRoutes(state);
    expectValid(state, state.routes[0].route);
    expect(at(state.routes[0].route, low)).toBeGreaterThan(-1);
    expect(at(state.routes[0].route, high)).toBeGreaterThan(-1);
  });

  it('the debug button switches it and the routes, but not during a wave', () => {
    const state = openField([low, high]);
    const short = state.routes[0].cost;
    expect(toggleCheckpointOrder(state)).toBe('fixed');
    expect(state.routes[0].cost).toBeGreaterThan(short);
    startWave(state);
    expect(toggleCheckpointOrder(state)).toBe('fixed');
    state.phase = 'build';
    expect(toggleCheckpointOrder(state)).toBe('shortest');
    expect(state.routes[0].cost).toBe(short);
  });
});

describe('building around a checkpoint', () => {
  it('no tower on it, and it cannot be walled in', () => {
    const point = { col: 1, row: 6 };
    const state = openField([point]);
    expect(checkPlacement(state, point, null, 'arrow')).toEqual({ ok: false, reason: 'terrain' });
    const around = neighbors(point.col, point.row);
    for (const n of around.slice(1)) state.towers.set(tileIndex(n.col, n.row), 'arrow');
    refreshRoutes(state);
    expect(checkPlacement(state, around[0], null, 'arrow')).toEqual({ ok: false, reason: 'blocked' });
  });

  it('enemies walk around the castle to a checkpoint behind it', () => {
    const state = openField([{ col: 4, row: 10 }], { col: 4, row: 6 });
    expectValid(state, state.routes[0].route);
    expect(at(state.routes[0].route, { col: 4, row: 10 })).toBeGreaterThan(-1);
    // Also when a Lure tower or a speed tile lies behind the castle
    state.towers.set(tileIndex(4, 8), 'lure');
    state.map.tiles[7][4] = TILE.SPEED;
    refreshRoutes(state);
    expectValid(state, state.routes[0].route);
  });

  it('a new spawn point can always reach the checkpoints', () => {
    const state = startRun(MODE.ROGUELIKE, 'CP1');
    useEnemyAbility(state);
    const spawn = pickNewSpawn(state.map, state.towers, makeRng('x'));
    const map = { ...state.map, spawns: [...state.map.spawns, spawn] };
    expect(findRoutes(map, state.towers)).not.toBeNull();
  });

  it('has a colour and a description', () => {
    expect(CONFIG.colors.checkpoint).toBeDefined();
    expect(tileDescription('checkpoint')).toContain('Checkpoint');
  });
});

describe('the checkpoint a map starts with', () => {
  const count = (state) => (state.map.checkpoints || []).length;

  it('every roguelike stage has one, the same one for the same seed', () => {
    CONFIG.enemyAbilities.checkpoint.atStart = 1;
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'CPSTART');
    expect(count(app.state)).toBe(1);
    const first = app.state.map.checkpoints[0];
    for (const { route } of app.state.routes) expect(route).toContainEqual(first);
    restartRun(app);
    expect(app.state.map.checkpoints).toEqual([first]);
    app.state.phase = 'stagecleared';
    nextStage(app);
    expect(count(app.state)).toBe(1);
    beginRun(app, MODE.ENDLESS, 'CPSTART', 3);
    expect(count(app.state)).toBe(0);
    CONFIG.enemyAbilities.checkpoint.atStart = 0;
  });
});
