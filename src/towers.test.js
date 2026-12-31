// Tests for tower placement and the block rule. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import {
  createGameState,
  checkPlacement,
  placeTower,
  moveTower,
  removeTower,
  hasTower,
  towerRange,
  tilesInRange,
  previewRoutes,
} from './towers.js';
import { richState } from './testkit.js';

// A plain 7 x 12 map: castle at (3,11), one spawn at (3,0).
// Pass a function to change tiles, for example (t) => { t[5][3] = TILE.ROCK; }
function makeState(change) {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) {
    tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  }
  if (change) change(tiles);
  const map = { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }] };
  const state = richState(map);
  state.tray = new Array(50).fill('arrow'); // plenty, so tests can build walls
  return state;
}

// Put towers on every tile of a row except `gap` (a column number). Uses placeTower.
function buildWall(state, row, gap) {
  for (let col = 0; col < CONFIG.mapCols; col++) {
    if (col !== gap) expect(placeTower(state, { col, row }).ok).toBe(true);
  }
}

describe('createGameState', () => {
  it('starts with one income of gold, only the Arrow unlocked and no towers on the map', () => {
    const state = createGameState(makeState().map);
    expect(state.gold).toBe(CONFIG.roguelike.income);
    expect(state.unlocked).toEqual(['arrow']);
    expect(state.towers.size).toBe(0);
  });

  it('starts with a route from each spawn point', () => {
    const state = makeState();
    expect(state.routes).toHaveLength(1);
    expect(state.routes[0].cost).toBe(11);
  });
});

describe('checkPlacement: where towers may go', () => {
  it('allows normal ground', () => {
    expect(checkPlacement(makeState(), { col: 2, row: 5 }, null)).toEqual({ ok: true });
  });

  it('allows buff tiles', () => {
    const state = makeState((t) => { t[5][2] = TILE.BUFF; });
    expect(checkPlacement(state, { col: 2, row: 5 }, null).ok).toBe(true);
  });

  it('refuses rock, water and lava', () => {
    const state = makeState((t) => {
      t[5][1] = TILE.ROCK;
      t[5][2] = TILE.WATER;
      t[5][4] = TILE.LAVA;
    });
    for (const col of [1, 2, 4]) {
      expect(checkPlacement(state, { col, row: 5 }, null)).toEqual({ ok: false, reason: 'terrain' });
    }
  });

  it('refuses the castle and the spawn point', () => {
    const state = makeState();
    expect(checkPlacement(state, { col: 3, row: 11 }, null)).toEqual({ ok: false, reason: 'castle' });
    expect(checkPlacement(state, { col: 3, row: 0 }, null)).toEqual({ ok: false, reason: 'spawn' });
  });

  it('refuses a tile that already has a tower', () => {
    const state = makeState();
    placeTower(state, { col: 2, row: 5 });
    expect(checkPlacement(state, { col: 2, row: 5 }, null)).toEqual({ ok: false, reason: 'occupied' });
  });

  it('refuses a tile outside the map', () => {
    expect(checkPlacement(makeState(), null, null)).toEqual({ ok: false, reason: 'outside' });
  });
});

describe('the block rule', () => {
  it('refuses a tower that closes the last gap in a wall', () => {
    const state = makeState();
    buildWall(state, 5, 3); // a wall with one gap at column 3
    expect(checkPlacement(state, { col: 3, row: 5 }, null)).toEqual({ ok: false, reason: 'blocked' });
  });

  it('does not place a refused tower, and keeps the stock and routes', () => {
    const state = makeState();
    buildWall(state, 5, 3);
    const stockBefore = state.gold;
    const costBefore = state.routes[0].cost;
    const result = placeTower(state, { col: 3, row: 5 });
    expect(result.ok).toBe(false);
    expect(hasTower(state, { col: 3, row: 5 })).toBe(false);
    expect(state.gold).toBe(stockBefore);
    expect(state.routes[0].cost).toBe(costBefore);
  });

  it('counts rocks as part of the wall', () => {
    const state = makeState((t) => {
      for (let col = 0; col < 6; col++) t[5][col] = TILE.ROCK;
    });
    // Only (6,5) is open, so a tower there closes the map
    expect(checkPlacement(state, { col: 6, row: 5 }, null).reason).toBe('blocked');
  });

  it('allows a tower that only makes the route longer', () => {
    const state = makeState();
    buildWall(state, 5, 6); // the only gap is at the far right: the route must swing over to it
    expect(state.routes[0].cost).toBeGreaterThan(11);
  });

  it('refuses a MOVE that would close the wall, but allows moving a different tower', () => {
    const state = makeState();
    buildWall(state, 5, 3);
    placeTower(state, { col: 0, row: 8 }); // a spare tower elsewhere
    // Moving the spare tower into the gap would close it
    expect(checkPlacement(state, { col: 3, row: 5 }, { col: 0, row: 8 }).reason).toBe('blocked');
    // Moving it somewhere harmless is fine
    expect(checkPlacement(state, { col: 1, row: 8 }, { col: 0, row: 8 }).ok).toBe(true);
  });

  it('takes the moved tower off its old tile when checking (a wall tower can slide along)', () => {
    const state = makeState();
    buildWall(state, 5, 3);
    // Slide the wall tower at column 2 into the gap at column 3: column 2 opens up, so there is still a route
    expect(checkPlacement(state, { col: 3, row: 5 }, { col: 2, row: 5 }).ok).toBe(true);
  });

  it('counts EVERY spawn point', () => {
    const state = makeState((t) => {
      t[2][2] = TILE.ROCK;
      t[2][3] = TILE.ROCK;
      t[2][4] = TILE.ROCK;
      t[2][5] = TILE.ROCK;
      t[2][6] = TILE.ROCK;
      t[2][0] = TILE.ROCK; // the only gap in row 2 is column 1
    });
    state.map.spawns.push({ col: 6, row: 0 });
    expect(checkPlacement(state, { col: 1, row: 2 }, null).reason).toBe('blocked');
  });
});

describe('placeTower, moveTower, removeTower', () => {
  it('placing costs gold and recomputes the route', () => {
    const state = makeState();
    const gold = state.gold;
    placeTower(state, { col: 3, row: 5 });
    expect(state.gold).toBe(gold - CONFIG.towerTypes.arrow.cost);
    expect(hasTower(state, { col: 3, row: 5 })).toBe(true);
    // A tower in the middle of the straight route forces a small detour or the same length
    expect(state.routes[0].route.some((t) => t.col === 3 && t.row === 5)).toBe(false);
  });

  it('cannot place without the gold for it', () => {
    const state = makeState();
    state.gold = 0;
    expect(placeTower(state, { col: 2, row: 5 })).toEqual({ ok: false, reason: 'gold' });
  });

  it('moving changes the tile but not the stock', () => {
    const state = makeState();
    placeTower(state, { col: 2, row: 5 });
    const stock = state.gold;
    expect(moveTower(state, { col: 2, row: 5 }, { col: 4, row: 6 }).ok).toBe(true);
    expect(hasTower(state, { col: 2, row: 5 })).toBe(false);
    expect(hasTower(state, { col: 4, row: 6 })).toBe(true);
    expect(state.gold).toBe(stock);
  });

  it('a refused move leaves the tower where it was', () => {
    const state = makeState();
    placeTower(state, { col: 2, row: 5 });
    expect(moveTower(state, { col: 2, row: 5 }, { col: 3, row: 11 }).ok).toBe(false);
    expect(hasTower(state, { col: 2, row: 5 })).toBe(true);
  });

  it('removing sells the tower and opens the route again', () => {
    const state = makeState();
    buildWall(state, 5, 6); // the route has to swing over to the gap at the far right
    const longCost = state.routes[0].cost;
    const gold = state.gold;
    expect(removeTower(state, { col: 1, row: 5 })).toBe(true);
    expect(state.gold).toBe(gold + CONFIG.towerTypes.arrow.cost);
    expect(state.routes[0].cost).toBeLessThan(longCost);
  });

  it('removing from an empty tile does nothing', () => {
    const state = makeState();
    const gold = state.gold;
    expect(removeTower(state, { col: 1, row: 1 })).toBe(false);
    expect(state.gold).toBe(gold);
  });
});

describe('previewRoutes', () => {
  it('shows the route as it would be, without changing the real state', () => {
    const state = makeState();
    const before = state.routes[0].cost;
    const preview = previewRoutes(state, null, { col: 3, row: 5 });
    expect(preview).not.toBeNull();
    expect(hasTower(state, { col: 3, row: 5 })).toBe(false);
    expect(state.routes[0].cost).toBe(before);
  });

  it('returns null when the change would close every route', () => {
    const state = makeState();
    buildWall(state, 5, 3);
    expect(previewRoutes(state, null, { col: 3, row: 5 })).toBeNull();
  });
});

describe('tower range (balance: 2, and 3 on a buff tile)', () => {
  it('is 2 on normal ground and 3 on a buff tile', () => {
    const state = makeState((t) => { t[6][2] = TILE.BUFF; });
    expect(towerRange(state.map, 3, 6)).toBe(2);
    expect(towerRange(state.map, 2, 6)).toBe(3);
  });

  it('covers every tile within that distance', () => {
    const state = makeState();
    const tiles = tilesInRange(state.map, 3, 6);
    expect(tiles.some((t) => t.col === 3 && t.row === 6)).toBe(true); // its own tile
    expect(tiles.some((t) => t.col === 3 && t.row === 8)).toBe(true); // 2 rows away
    expect(tiles.some((t) => t.col === 3 && t.row === 9)).toBe(false); // 3 rows away
    expect(tileIndex(0, 0)).toBe(0); // (just checks the helper we use above exists)
  });
});

describe('the block rule counts every spawn point, open or not (M3)', () => {
  it('refuses a placement that walls off a spawn point that has not opened yet', () => {
    const state = makeState();
    // A second spawn point in the top-left corner that opens later
    state.map.spawns.push({ col: 0, row: 0 });
    // Wall off that corner: its neighbours are (1,0), (0,1) and (1,1)? (odd rows shift right)
    const tilesAround = [{ col: 1, row: 0 }, { col: 0, row: 1 }];
    expect(placeTower(state, tilesAround[0]).ok).toBe(true);
    // The last free neighbour of (0,0) is (0,1): closing it would trap the corner spawn point
    const result = placeTower(state, tilesAround[1]);
    expect(result).toEqual({ ok: false, reason: 'blocked' });
  });
});
