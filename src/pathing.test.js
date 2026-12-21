// Tests for the flow field and routes. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import { neighbors } from './hex.js';
import { computeFlowField, traceRoute, findRoutes } from './pathing.js';

// A plain 7 x 12 map with the castle at the bottom middle and a spawn at the top middle.
// Pass a function to change tiles, for example (t) => { t[5][3] = TILE.ROCK; }
function makeMap(change) {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) {
    tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  }
  if (change) change(tiles);
  return { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }] };
}

const NONE = new Set();

// Fill a whole row with rock except the columns in `gaps`
function wall(tiles, row, gaps) {
  for (let col = 0; col < CONFIG.mapCols; col++) {
    if (!gaps.includes(col)) tiles[row][col] = TILE.ROCK;
  }
}

describe('computeFlowField', () => {
  it('is 0 at the castle', () => {
    const map = makeMap();
    const field = computeFlowField(map.tiles, map.castle, NONE);
    expect(field[tileIndex(3, 11)]).toBe(0);
  });

  it('counts 1 per step on open ground (straight down is 11 steps)', () => {
    const map = makeMap();
    const field = computeFlowField(map.tiles, map.castle, NONE);
    expect(field[tileIndex(3, 0)]).toBe(11);
    expect(field[tileIndex(3, 10)]).toBe(1);
  });

  it('cannot reach tiles behind a closed wall of rock', () => {
    const map = makeMap((t) => wall(t, 5, []));
    const field = computeFlowField(map.tiles, map.castle, NONE);
    expect(field[tileIndex(3, 0)]).toBe(Infinity);
    expect(field[tileIndex(3, 8)]).toBeLessThan(Infinity);
  });

  it('treats towers (the blocked set) as walls too', () => {
    const map = makeMap();
    const blocked = new Set();
    for (let col = 0; col < CONFIG.mapCols; col++) blocked.add(tileIndex(col, 5));
    const field = computeFlowField(map.tiles, map.castle, blocked);
    expect(field[tileIndex(3, 0)]).toBe(Infinity);
  });

  it('charges 2 for water and 4 for lava when stepping onto them', () => {
    // Make row 10 (the row above the castle) all water except the tiles next to... simply
    // test one tile: put water directly above the castle and make everything else around rock.
    const map = makeMap((t) => {
      wall(t, 10, [3]); // only (3,10) is open in that row
      t[10][3] = TILE.WATER;
    });
    const field = computeFlowField(map.tiles, map.castle, NONE);
    expect(field[tileIndex(3, 10)]).toBe(1); // the castle costs 1 to step onto
    expect(field[tileIndex(3, 9)]).toBe(1 + 2); // stepping onto the water costs 2

    const lavaMap = makeMap((t) => {
      wall(t, 10, [3]);
      t[10][3] = TILE.LAVA;
    });
    const lavaField = computeFlowField(lavaMap.tiles, lavaMap.castle, NONE);
    expect(lavaField[tileIndex(3, 9)]).toBe(1 + 4);
  });

  it('treats buff tiles like normal ground (cost 1)', () => {
    const plain = makeMap();
    const buffed = makeMap((t) => {
      t[5][3] = TILE.BUFF;
      t[6][3] = TILE.BUFF;
    });
    const a = computeFlowField(plain.tiles, plain.castle, NONE);
    const b = computeFlowField(buffed.tiles, buffed.castle, NONE);
    expect(b).toEqual(a);
  });
});

describe('traceRoute', () => {
  it('walks from the spawn to the castle, one neighbour at a time', () => {
    const map = makeMap();
    const field = computeFlowField(map.tiles, map.castle, NONE);
    const route = traceRoute(map.tiles, field, map.spawns[0]);
    expect(route[0]).toEqual({ col: 3, row: 0 });
    expect(route[route.length - 1]).toEqual({ col: 3, row: 11 });
    expect(route).toHaveLength(12); // 11 steps = 12 tiles
    for (let i = 1; i < route.length; i++) {
      const touches = neighbors(route[i - 1].col, route[i - 1].row).some(
        (n) => n.col === route[i].col && n.row === route[i].row
      );
      expect(touches).toBe(true);
    }
  });

  it('returns null when there is no route', () => {
    const map = makeMap((t) => wall(t, 5, []));
    const field = computeFlowField(map.tiles, map.castle, NONE);
    expect(traceRoute(map.tiles, field, map.spawns[0])).toBeNull();
  });

  it('never goes through rocks or towers', () => {
    const map = makeMap((t) => wall(t, 5, [0])); // the only gap is on the far left
    const towers = new Set([tileIndex(2, 7)]);
    const field = computeFlowField(map.tiles, map.castle, towers);
    const route = traceRoute(map.tiles, field, map.spawns[0]);
    expect(route).not.toBeNull();
    for (const tile of route) {
      expect(map.tiles[tile.row][tile.col]).not.toBe(TILE.ROCK);
      expect(towers.has(tileIndex(tile.col, tile.row))).toBe(false);
    }
    expect(route.some((t) => t.row === 5 && t.col === 0)).toBe(true); // it used the gap
  });

  it('gives the same route every time (deterministic ties)', () => {
    const map = makeMap();
    const field = computeFlowField(map.tiles, map.castle, NONE);
    const first = traceRoute(map.tiles, field, map.spawns[0]);
    for (let i = 0; i < 5; i++) {
      expect(traceRoute(map.tiles, field, map.spawns[0])).toEqual(first);
    }
  });

  it('prefers the lower tile index when two steps are equally good', () => {
    // From (3,0) on an open map the two ways down are (2,1) and (3,1)... both are one
    // step closer. The tile index of (2,1) is lower than (3,1), so the route must take it
    // whenever both are equally cheap.
    const map = makeMap();
    const field = computeFlowField(map.tiles, map.castle, NONE);
    const route = traceRoute(map.tiles, field, map.spawns[0]);
    const a = route[1];
    const options = neighbors(3, 0).filter(
      (n) => field[tileIndex(n.col, n.row)] === field[tileIndex(a.col, a.row)]
    );
    const lowest = Math.min(...options.map((n) => tileIndex(n.col, n.row)));
    expect(tileIndex(a.col, a.row)).toBe(lowest);
  });

  // Does the route from the spawn step on tile (col, row)?
  function passesThrough(map, col, row) {
    const field = computeFlowField(map.tiles, map.castle, NONE);
    const route = traceRoute(map.tiles, field, map.spawns[0]);
    return route.some((tile) => tile.col === col && tile.row === row);
  }

  it('goes around lava when a normal gap is just as short (GDD: lava is avoided)', () => {
    // A wall across row 5 with two gaps: lava at column 3 and normal ground at column 4.
    // Both gaps give a route of 11 steps, but lava costs 3 more, so the route uses column 4.
    const map = makeMap((t) => {
      wall(t, 5, [3, 4]);
      t[5][3] = TILE.LAVA;
    });
    expect(passesThrough(map, 3, 5)).toBe(false);
    expect(passesThrough(map, 4, 5)).toBe(true);
  });

  it('still goes through lava when it is the only way', () => {
    const map = makeMap((t) => {
      wall(t, 5, [3]);
      t[5][3] = TILE.LAVA;
    });
    expect(passesThrough(map, 3, 5)).toBe(true);
    const field = computeFlowField(map.tiles, map.castle, NONE);
    expect(field[tileIndex(3, 0)]).toBe(11 + 3); // 11 steps, and the lava step costs 3 extra
  });

  it('goes through lava when every other way is more than 3 steps longer', () => {
    // A zig-zag: walls on rows 3, 5 and 7 each have one gap, on alternating sides.
    // The extra gap at (6,5) is lava: it saves the long swing to the left side.
    const map = makeMap((t) => {
      wall(t, 3, [6]);
      wall(t, 5, [0, 6]);
      wall(t, 7, [6]);
      t[5][6] = TILE.LAVA;
    });
    expect(passesThrough(map, 6, 5)).toBe(true);
  });
});

describe('findRoutes', () => {
  it('returns the route and its cost for each spawn point', () => {
    const map = makeMap();
    const found = findRoutes(map, NONE);
    expect(found.routes).toHaveLength(1);
    expect(found.routes[0].cost).toBe(11);
    expect(found.routes[0].route).toHaveLength(12);
  });

  it('returns null when ANY spawn point has no route', () => {
    const map = makeMap((t) => wall(t, 5, [1]));
    map.spawns.push({ col: 5, row: 0 });
    expect(findRoutes(map, NONE)).not.toBeNull();
    // Block the only gap with a tower: now neither spawn can get through
    expect(findRoutes(map, new Set([tileIndex(1, 5)]))).toBeNull();
  });
});
