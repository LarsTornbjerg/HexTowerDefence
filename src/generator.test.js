// Tests for the map generator. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import { distance, neighbors } from './hex.js';
import { computeFlowField } from './pathing.js';
import { generateMap, validateMap, withSpawnCount } from './generator.js';

// Count how many tiles of a type a map has
function countOf(map, type) {
  return map.tiles.flat().filter((t) => t === type).length;
}

// 60 different seeds are enough to catch a rule that only fails sometimes
const SEEDS = Array.from({ length: 60 }, (_, i) => 'TEST' + i);
// Make them once, so every test below can look at the same 60 maps
const MAPS = SEEDS.map((seed) => generateMap(seed));

describe('generateMap', () => {
  it('gives the same map for the same seed', () => {
    const a = generateMap('SAMESEED');
    const b = generateMap('SAMESEED');
    expect(b.tiles).toEqual(a.tiles);
    expect(b.spawns).toEqual(a.spawns);
  });

  it('gives different maps for different seeds', () => {
    const a = generateMap('SEED-ONE');
    const b = generateMap('SEED-TWO');
    expect(b.tiles).not.toEqual(a.tiles);
  });

  it('is 7 columns by 12 rows (GDD)', () => {
    const map = generateMap('SIZE');
    expect(map.tiles).toHaveLength(12);
    for (const row of map.tiles) expect(row).toHaveLength(7);
  });

  it('always puts the castle on the middle tile of the bottom row (GDD)', () => {
    for (const map of MAPS) {
      expect(map.castle).toEqual({ col: 3, row: 11 });
    }
  });

  it('puts the first spawn point in the top rows, on normal ground', () => {
    for (const map of MAPS) {
      expect(map.spawns[0].row).toBeLessThan(CONFIG.generator.spread.startRows);
      expect(map.tiles[map.spawns[0].row][map.spawns[0].col]).toBe(TILE.NORMAL);
    }
  });

  it('has 3 spawn points, on normal ground, no two on the same tile (M3)', () => {
    for (const map of MAPS) {
      expect(map.spawns).toHaveLength(CONFIG.generator.spread.count);
      const keys = new Set(map.spawns.map((s) => s.col + ',' + s.row));
      expect(keys.size).toBe(3);
      for (const s of map.spawns) {
        expect(map.tiles[s.row][s.col]).toBe(TILE.NORMAL);
      }
    }
  });

  it('only puts spawn points in the top 3 rows', () => {
    expect(CONFIG.generator.spread.startRows).toBe(3);
    for (const map of MAPS) {
      for (const s of map.spawns) expect(s.row).toBeLessThan(3);
    }
  });

  it('spreads the first spawn point over every column and every top row', () => {
    const maps = Array.from({ length: 100 }, (_, i) => generateMap('SPREAD' + i));
    expect(new Set(maps.map((m) => m.spawns[0].col)).size).toBe(CONFIG.mapCols);
    expect(new Set(maps.map((m) => m.spawns[0].row)).size).toBe(3);
  });

  it('keeps every spawn point at least 3 tiles from the others and 7 from the castle', () => {
    for (const map of MAPS) {
      for (let i = 0; i < map.spawns.length; i++) {
        const a = map.spawns[i];
        expect(distance(a.col, a.row, map.castle.col, map.castle.row)).toBeGreaterThanOrEqual(
          CONFIG.generator.spread.minCastleDistance
        );
        for (let j = i + 1; j < map.spawns.length; j++) {
          const b = map.spawns[j];
          expect(distance(a.col, a.row, b.col, b.row)).toBeGreaterThanOrEqual(CONFIG.generator.spread.startDistance);
        }
      }
    }
  });

  it('gives every spawn point a route to the castle on the empty map', () => {
    for (const map of MAPS) {
      const field = computeFlowField(map.tiles, map.castle, new Set());
      for (const s of map.spawns) {
        expect(field[tileIndex(s.col, s.row)]).not.toBe(Infinity);
      }
    }
  });

  it('keeps the castle tile normal ground', () => {
    for (const map of MAPS) {
      expect(map.tiles[map.castle.row][map.castle.col]).toBe(TILE.NORMAL);
    }
  });

  it('uses the terrain shares from the GDD', () => {
    const total = CONFIG.mapCols * CONFIG.mapRows;
    for (const map of MAPS) {
      for (const type of ['rock', 'water', 'lava', 'buff']) {
        const [low, high] = CONFIG.generator.share[type];
        const share = countOf(map, type) / total;
        expect(share).toBeGreaterThanOrEqual(low);
        expect(share).toBeLessThanOrEqual(high);
      }
    }
  });

  it('only makes maps that pass every rule (route, 14-20 steps, 40 buildable, 3 buff near the route)', () => {
    for (const map of MAPS) {
      expect(validateMap(map)).toEqual([]);
    }
  });

  it('never has a group of more than 2 touching tiles of the same terrain', () => {
    for (const map of MAPS) {
      expect(validateMap(map).filter((p) => p.includes('a cluster of more than 2'))).toEqual([]);
    }
  });

  it('water, lava and buff are almost always single tiles: touching pairs are rare', () => {
    // Count the maps (out of 60) that have at least one touching pair of water, lava or buff
    let withPair = 0;
    for (const map of MAPS) {
      const pairs = ['water', 'lava', 'buff'].some((type) => {
        const tiles = [];
        map.tiles.forEach((row, r) => row.forEach((t, c) => t === type && tiles.push({ col: c, row: r })));
        return tiles.some((a) => tiles.some((b) => a !== b && distance(a.col, a.row, b.col, b.row) === 1));
      });
      if (pairs) withPair++;
    }
    expect(withPair).toBeLessThan(MAPS.length / 2);
  });

  it('has only 4 or 5 buff tiles (fewer buff tiles)', () => {
    for (const map of MAPS) {
      expect(countOf(map, 'buff')).toBeGreaterThanOrEqual(4);
      expect(countOf(map, 'buff')).toBeLessThanOrEqual(5);
    }
  });

  it('only has normal ground or buff next to the castle and every spawn point (no rock, water or lava)', () => {
    for (const map of MAPS) {
      for (const special of [map.castle, ...map.spawns]) {
        for (const n of neighbors(special.col, special.row)) {
          expect([TILE.NORMAL, TILE.BUFF]).toContain(map.tiles[n.row][n.col]);
        }
      }
    }
  });

  it('still lets buff tiles appear next to the castle or a spawn point', () => {
    // Only rock, water and lava are banned there: over 60 maps a buff tile shows up there at least once
    const seen = new Set();
    for (const map of MAPS) {
      for (const special of [map.castle, ...map.spawns]) {
        for (const n of neighbors(special.col, special.row)) seen.add(map.tiles[n.row][n.col]);
      }
    }
    expect(seen.has(TILE.BUFF)).toBe(true);
  });

  it('finds a map quickly: well inside the attempt limit', () => {
    let worst = 0;
    for (const map of MAPS) {
      worst = Math.max(worst, map.attempts);
    }
    expect(worst).toBeLessThan(CONFIG.generator.maxAttempts / 2);
  });
});

describe('validateMap', () => {
  // A hand-made map that is wide open: the route is only 11 steps
  function openMap() {
    const tiles = [];
    for (let row = 0; row < CONFIG.mapRows; row++) {
      tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
    }
    return { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }] };
  }

  it('rejects a route that is too short (not enough to extend)', () => {
    const map = openMap();
    map.spawns = [{ col: 3, row: 3 }]; // 8 steps from the castle
    expect(validateMap(map).some((p) => p.includes('starting route'))).toBe(true);
  });

  it('rejects a map with fewer spawn points than the schedule needs', () => {
    const problems = validateMap(openMap());
    expect(problems.some((p) => p.includes('spawn points instead of'))).toBe(true);
  });

  it('rejects spawn points that are too close to each other', () => {
    const map = openMap();
    map.spawns = [{ col: 3, row: 0 }, { col: 4, row: 0 }, { col: 0, row: 3 }];
    expect(validateMap(map).some((p) => p.includes('too close'))).toBe(true);
  });

  it('rejects a spawn point below the top rows', () => {
    const map = openMap();
    map.spawns = [{ col: 3, row: 0 }, { col: 0, row: 8 }, { col: 6, row: 3 }];
    expect(validateMap(map).some((p) => p.includes('not in the top rows'))).toBe(true);
  });

  it('rejects a map where the spawn cannot reach the castle', () => {
    const map = openMap();
    for (let col = 0; col < CONFIG.mapCols; col++) map.tiles[5][col] = TILE.ROCK;
    const problems = validateMap(map);
    expect(problems).toContain('no route from the first spawn point');
  });

  it('rejects rock, water or lava next to the castle or a spawn point, but not buff', () => {
    const touching = (map) => validateMap(map).some((p) => p.includes('touches the tile'));
    for (const type of [TILE.ROCK, TILE.WATER, TILE.LAVA]) {
      const atCastle = openMap();
      atCastle.tiles[10][3] = type; // next to the castle at (3, 11)
      expect(touching(atCastle)).toBe(true);
      const atSpawn = openMap();
      atSpawn.tiles[1][3] = type; // next to the spawn at (3, 0)
      expect(touching(atSpawn)).toBe(true);
    }

    const withBuff = openMap();
    withBuff.tiles[10][3] = TILE.BUFF;
    withBuff.tiles[1][3] = TILE.BUFF;
    expect(touching(withBuff)).toBe(false);
  });

  it('rejects a group of more than 2 touching tiles of the same terrain', () => {
    const map = openMap();
    map.tiles[5][1] = TILE.WATER;
    map.tiles[5][2] = TILE.WATER;
    expect(validateMap(map).some((p) => p.includes('a cluster of more than 2'))).toBe(false); // a pair is fine
    map.tiles[5][3] = TILE.WATER;
    expect(validateMap(map).some((p) => p.includes('a cluster of more than 2 water'))).toBe(true);
  });

  it('rejects a map with too few buildable tiles', () => {
    const map = openMap();
    // Fill most of the map with water (not buildable) but keep a path open
    for (let row = 1; row < CONFIG.mapRows - 1; row++) {
      for (let col = 0; col < CONFIG.mapCols; col++) map.tiles[row][col] = TILE.WATER;
    }
    const problems = validateMap(map);
    expect(problems.some((p) => p.includes('buildable'))).toBe(true);
  });
});

describe('withSpawnCount (the Spawns button)', () => {
  it('keeps the first spawn points and the same terrain', () => {
    const map = generateMap('SPAWNCOUNT');
    for (let count = 1; count <= map.spawns.length; count++) {
      const smaller = withSpawnCount(map, count);
      expect(smaller.spawns).toEqual(map.spawns.slice(0, count));
      expect(smaller.tiles).toBe(map.tiles);
      expect(smaller.castle).toEqual(map.castle);
      expect(smaller.seed).toBe(map.seed);
    }
  });

  it('never gives fewer than 1 or more than the map has', () => {
    const map = generateMap('SPAWNCOUNT');
    expect(withSpawnCount(map, 0).spawns).toHaveLength(1);
    expect(withSpawnCount(map, 99).spawns).toHaveLength(map.spawns.length);
  });

  it('leaves the original map alone', () => {
    const map = generateMap('SPAWNCOUNT');
    const before = map.spawns.length;
    withSpawnCount(map, 1);
    expect(map.spawns).toHaveLength(before);
  });

  it('gives a map with a route for every spawn point that is left', () => {
    for (const map of MAPS.slice(0, 20)) {
      for (let count = 1; count <= map.spawns.length; count++) {
        const field = computeFlowField(map.tiles, map.castle, new Set());
        for (const spawn of withSpawnCount(map, count).spawns) {
          expect(field[tileIndex(spawn.col, spawn.row)]).not.toBe(Infinity);
        }
      }
    }
  });
});
