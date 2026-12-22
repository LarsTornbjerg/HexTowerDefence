// Tests for placing and moving the castle (roguelike mode). Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { tileKind, TILE } from './grid.js';
import { awaitingCastle, checkCastle, placeCastle, placeTower, checkPlacement } from './towers.js';
import { startWave } from './combat.js';
import { MODE, createApp, beginRun, restartRun, nextStage, startRun } from './run.js';

// Every tile of the map
const tiles = () => {
  const list = [];
  for (let row = 0; row < CONFIG.mapRows; row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) list.push({ col, row });
  }
  return list;
};
const newRun = () => startRun(MODE.ROGUELIKE, 'CASTLE1');
// A tile the castle can go on, other than the stand-in one
const freeTile = (state) =>
  tiles().find((t) => checkCastle(state, t).ok && !(t.col === state.map.castle.col && t.row === state.map.castle.row));

describe('the castle is placed first', () => {
  it('a roguelike run waits for the castle: no towers and no wave', () => {
    const state = newRun();
    expect(awaitingCastle(state)).toBe(true);
    expect(tileKind(state.map, state.map.castle.col, state.map.castle.row)).not.toBe('castle');
    expect(checkPlacement(state, freeTile(state), null, 'arrow').reason).toBe('nocastle');
    expect(startWave(state)).toBe(false);
  });

  it('placing it moves the routes there and opens the game up', () => {
    const state = newRun();
    const tile = freeTile(state);
    expect(placeCastle(state, tile).ok).toBe(true);
    expect(awaitingCastle(state)).toBe(false);
    expect(state.map.castle).toEqual(tile);
    for (const { route } of state.routes) expect(route.at(-1)).toEqual(tile);
    expect(startWave(state)).toBe(true);
  });

  it('endless mode keeps its fixed castle', () => {
    const state = startRun(MODE.ENDLESS, 'CASTLE1', 3);
    expect(awaitingCastle(state)).toBe(false);
    expect(checkCastle(state, { col: 0, row: 6 }).reason).toBe('fixed');
  });
});

describe('moving the castle', () => {
  it('works in the build phase and not during a wave', () => {
    const state = newRun();
    placeCastle(state, freeTile(state));
    const next = freeTile(state);
    expect(placeCastle(state, next).ok).toBe(true);
    expect(state.map.castle).toEqual(next);
    startWave(state);
    expect(checkCastle(state, freeTile(state) ?? next).reason).toBe('locked');
  });

  it('refuses spawn points, terrain, towers and walled-in tiles', () => {
    const state = newRun();
    placeCastle(state, freeTile(state));
    expect(checkCastle(state, state.map.spawns[0]).reason).toBe('spawn');
    const water = tiles().find((t) => state.map.tiles[t.row][t.col] === TILE.WATER);
    expect(checkCastle(state, water).reason).toBe('terrain');
    const tower = freeTile(state);
    expect(placeTower(state, tower, 'arrow').ok).toBe(true);
    expect(checkCastle(state, tower).reason).toBe('occupied');
    // Wall a corner in with rocks: the castle may not go there
    const rows = state.map.tiles.map((row) => [...row]);
    const last = CONFIG.mapRows - 1;
    rows[last][0] = TILE.NORMAL;
    rows[last][1] = TILE.ROCK;
    rows[last - 1][0] = TILE.ROCK;
    rows[last - 1][1] = TILE.ROCK;
    state.map = { ...state.map, tiles: rows };
    expect(checkCastle(state, { col: 0, row: last }).reason).toBe('blocked');
  });
});

describe('the castle is placed again', () => {
  it('after Restart and on every new stage, with the castle HP kept', () => {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'CASTLE2');
    placeCastle(app.state, freeTile(app.state));
    restartRun(app);
    expect(awaitingCastle(app.state)).toBe(true);
    placeCastle(app.state, freeTile(app.state));
    app.state.castleHp = 7;
    app.state.phase = 'stagecleared';
    nextStage(app);
    expect(awaitingCastle(app.state)).toBe(true);
    expect(app.state.castleHp).toBe(7);
  });
});
