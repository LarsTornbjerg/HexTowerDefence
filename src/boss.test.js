// Tests for the boss enemy (it comes from the booster spawn, see booster.test.js) and for the last
// wave of a stage, which is an ordinary wave. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE } from './grid.js';
import { richState } from './testkit.js';
import { isLastWave } from './spawns.js';
import { waveSize, gruntHealth, bossHealth, lastWaveNotice, startWave, step } from './combat.js';

// A plain 7 x 12 map: castle at (3,11), one spawn at (3,0)
function makeState() {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) {
    tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  }
  const map = { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }] };
  return richState(map);
}

function run(state, seconds) {
  const ticks = Math.round(seconds / CONFIG.tick);
  for (let i = 0; i < ticks; i++) step(state, CONFIG.tick);
}

describe('the last wave of a stage', () => {
  it('is every 5th wave', () => {
    const last = [];
    for (let wave = 1; wave <= 20; wave++) if (isLastWave(wave)) last.push(wave);
    expect(last).toEqual([5, 10, 15, 20]);
  });

  it('is the biggest wave of Grunts, with no boss', () => {
    expect(waveSize(5)).toBe(30);
    expect(waveSize(5)).toBeGreaterThan(waveSize(4));
    expect(gruntHealth(5)).toBeGreaterThan(gruntHealth(4));
    const state = makeState();
    state.wave = 5;
    startWave(state);
    run(state, 0.1);
    expect(state.enemies[0].boss).toBe(false);
  });

  it('is announced in its build phase', () => {
    expect(lastWaveNotice(4)).toBe(null);
    expect(lastWaveNotice(5)).toMatch(/hardest/);
  });

  it('a Grunt costs the castle 1 HP', () => {
    const state = makeState(); // 14 Grunts, and the castle has 20 HP
    startWave(state);
    run(state, 300);
    expect(state.castleHp).toBe(CONFIG.castleHp - waveSize(1) * CONFIG.grunt.castleDamage);
  });

  it('a boss has several Grunts\' health, and more in a later stage', () => {
    expect(bossHealth(5)).toBeGreaterThan(gruntHealth(5) * 5);
    expect(bossHealth(5, 2)).toBeGreaterThan(bossHealth(5));
  });
});
