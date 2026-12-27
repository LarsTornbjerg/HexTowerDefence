// Tests for where the castle stands. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex, tileKind } from './grid.js';
import { neighbors } from './hex.js';
import { generateMap, withSpawnCount, withFarthestCastle } from './generator.js';
import { computeFlowField } from './pathing.js';
import { MODE, createApp, beginRun, restartRun, nextStage, startRun } from './run.js';

// The length of the way from the nearest spawn point to a castle on `tile`
const nearestWay = (map, tile) => {
  const field = computeFlowField(map.tiles, tile, new Set());
  return Math.min(...map.spawns.map((s) => field[tileIndex(s.col, s.row)]));
};
// May the castle stand on `tile`?
const allowed = (map, tile) =>
  map.tiles[tile.row][tile.col] === TILE.NORMAL &&
  !map.spawns.some((s) => s.col === tile.col && s.row === tile.row) &&
  neighbors(tile.col, tile.row).every((n) => ![TILE.WATER, TILE.LAVA].includes(map.tiles[n.row][n.col]));

describe('the castle is as far from the spawn points as possible', () => {
  for (const spawnCount of [1, 2, 3]) {
    it('with ' + spawnCount + ' spawn points', () => {
      const map = withFarthestCastle(withSpawnCount(generateMap('CASTLE1'), spawnCount));
      expect(allowed(map, map.castle)).toBe(true);
      const best = nearestWay(map, map.castle);
      for (let row = 0; row < CONFIG.mapRows; row++) {
        for (let col = 0; col < CONFIG.mapCols; col++) {
          if (allowed(map, { col, row })) expect(nearestWay(map, { col, row })).toBeLessThanOrEqual(best);
        }
      }
    });
  }

  it('is at least 10 steps from every starting spawn point', () => {
    for (let i = 0; i < 50; i++) {
      const map = withFarthestCastle(generateMap('MIN' + i));
      expect(nearestWay(map, map.castle)).toBeGreaterThanOrEqual(10);
    }
  });

  it('in both modes, with the routes leading to it', () => {
    for (const mode of [MODE.ROGUELIKE, MODE.ENDLESS]) {
      const state = startRun(mode, 'CASTLE1', 3);
      expect(state.map.castle).toEqual(withFarthestCastle(state.map).castle);
      expect(tileKind(state.map, state.map.castle.col, state.map.castle.row)).toBe('castle');
      for (const { route } of state.routes) expect(route.at(-1)).toEqual(state.map.castle);
    }
  });

  it('also after Restart and on a new stage', () => {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'CASTLE2');
    const first = app.state.map.castle;
    restartRun(app);
    expect(app.state.map.castle).toEqual(first);
    app.state.phase = 'stagecleared';
    nextStage(app);
    expect(app.state.map.castle).toEqual(withFarthestCastle(app.state.map).castle);
  });
});
