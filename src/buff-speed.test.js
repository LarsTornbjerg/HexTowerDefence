// Tests for the speed bonus of a buff tile: a tower there attacks 50% more often. Run with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE } from './grid.js';
import { placeTower, towerSpeed } from './towers.js';
import { richState } from './testkit.js';
import { startWave, step } from './combat.js';

// A plain 7 x 12 map with one buff tile at (2,5); the castle is at (3,11), the spawn at (3,0)
function makeState() {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  tiles[5][2] = TILE.BUFF;
  return richState({ tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }] });
}

// How often the tower of type `type` on (col, row) attacks in `seconds`, against enemies that do
// not die. `count` reads the new shots or pulses of one step.
function attacks(type, col, row, kind, seconds = 10) {
  const state = makeState();
  placeTower(state, { col, row }, type);
  startWave(state);
  state.spawners = [];
  const route = [{ col: 3, row: 5 }, { col: 3, row: 6 }];
  // Stays on its tile: it never gets anywhere, and has plenty of health
  const enemy = { id: 1, route, leg: 1, progress: 0, hp: 1e9, maxHp: 1e9, flash: 0, stun: 0, gone: false, speed: 1e-9 };
  state.enemies.push(enemy);
  const seen = new Set(); // every shot or ring that has shown up (they fade after a moment)
  for (let i = 0; i < Math.round(seconds / CONFIG.tick); i++) {
    step(state, CONFIG.tick);
    const list = kind === 'pulse' ? state.effects : state.shots;
    for (const x of list) seen.add(x);
  }
  return seen.size;
}

describe('a tower on a buff tile', () => {
  it('has 50% more attack speed, a tower elsewhere the normal one', () => {
    const { map } = makeState();
    expect(towerSpeed(map, 2, 5)).toBe(1.5);
    expect(towerSpeed(map, 4, 5)).toBe(1);
  });

  it('shoots 50% more often (Arrow)', () => {
    const normal = attacks('arrow', 4, 5);
    const buffed = attacks('arrow', 2, 5);
    expect(normal).toBeGreaterThanOrEqual(9);
    expect(normal).toBeLessThanOrEqual(10);
    expect(buffed).toBeGreaterThanOrEqual(14);
    expect(buffed).toBeLessThanOrEqual(15);
  });

  it('pulses more often (Stun)', () => {
    expect(attacks('stun', 4, 5, 'pulse', 11)).toBe(2);
    expect(attacks('stun', 2, 5, 'pulse', 11)).toBe(3);
  });
});
