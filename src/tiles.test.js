// Tests for the description of a tapped tile (what is on it, and what it does). Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileKind, tileDescription } from './grid.js';

// A plain map with one tile of every kind
function makeMap() {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  tiles[1][1] = TILE.ROCK;
  tiles[2][2] = TILE.WATER;
  tiles[3][3] = TILE.LAVA;
  tiles[4][4] = TILE.BUFF;
  return { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }] };
}

describe('tileKind', () => {
  it('says what is on a tile: terrain, the castle or a spawn point', () => {
    const map = makeMap();
    expect(tileKind(map, 0, 5)).toBe('normal');
    expect(tileKind(map, 1, 1)).toBe('rock');
    expect(tileKind(map, 2, 2)).toBe('water');
    expect(tileKind(map, 3, 3)).toBe('lava');
    expect(tileKind(map, 4, 4)).toBe('buff');
    expect(tileKind(map, 3, 11)).toBe('castle');
    expect(tileKind(map, 3, 0)).toBe('spawn');
  });

  it('is null for a tile that is not on the map', () => {
    const map = makeMap();
    expect(tileKind(map, -1, 0)).toBeNull();
    expect(tileKind(map, 7, 0)).toBeNull();
    expect(tileKind(map, 0, 12)).toBeNull();
    expect(tileKind(map, 0, -1)).toBeNull();
  });
});

describe('tileDescription', () => {
  it('has a text for every kind of tile', () => {
    for (const kind of ['normal', 'rock', 'water', 'lava', 'buff', 'castle', 'spawn']) {
      expect(tileDescription(kind)).toEqual(expect.any(String));
    }
    expect(tileDescription('nothing')).toBeNull();
  });

  it('lava names its damage for a Grunt and for a boss, from the config', () => {
    expect(tileDescription('lava')).toContain('30%');
    expect(tileDescription('lava')).toContain('boss 15%');
  });

  it('water says how slow it is and that only a Water tower can be built there', () => {
    expect(tileDescription('water')).toContain(CONFIG.walkTime.water + ' seconds');
    expect(tileDescription('water')).toContain('Water tower');
  });

  it('rock and grass say whether they can be crossed and built on', () => {
    expect(tileDescription('rock')).toMatch(/cannot cross/);
    expect(tileDescription('normal')).toMatch(/can be built/);
  });
});
