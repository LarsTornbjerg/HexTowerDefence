// Tests for the boss: the last wave of a stage is the boss, split into 4. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE } from './grid.js';
import { placeTower } from './towers.js';
import { richState } from './testkit.js';
import { isBossWave } from './spawns.js';
import { waveSize, gruntHealth, bossHealth, bossNotice, startWave, step } from './combat.js';

// A plain 7 x 12 map: castle at (3,11), one spawn at (3,0)
function makeState(change) {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) {
    tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  }
  if (change) change(tiles);
  const map = { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }] };
  return richState(map);
}

// A state that is about to start wave number `wave`
function stateAtWave(wave) {
  const state = makeState();
  state.wave = wave;
  return state;
}

function run(state, seconds) {
  const ticks = Math.round(seconds / CONFIG.tick);
  for (let i = 0; i < ticks; i++) step(state, CONFIG.tick);
}

describe('which waves have a boss', () => {
  it('the last wave of every stage does, the others do not', () => {
    const bossWaves = [];
    for (let wave = 1; wave <= 20; wave++) if (isBossWave(wave)) bossWaves.push(wave);
    expect(bossWaves).toEqual([5, 10, 15, 20]);
  });

  it('a boss wave is just the 4 bosses, other waves are full of Grunts', () => {
    expect(waveSize(5)).toBe(4);
    expect(waveSize(4)).toBe(38);
  });

  it('the build phase warns one wave ahead and during the boss wave', () => {
    expect(bossNotice(3)).toBe(null);
    expect(bossNotice(4)).toBe('Next wave: a boss!');
    expect(bossNotice(5)).toMatch(/Boss wave/);
    expect(bossNotice(6)).toBe(null);
  });
});

describe('the boss itself', () => {
  it('has more health than a Grunt of its wave, and more in a later stage', () => {
    expect(bossHealth(5)).toBeGreaterThan(gruntHealth(5) * CONFIG.boss.hpMultiplier);
    expect(bossHealth(5, 2)).toBeGreaterThan(bossHealth(5));
  });

  it('comes as 4 bosses with a quarter of the health each, and nothing else', () => {
    const state = stateAtWave(5);
    startWave(state);
    expect(state.spawners).toHaveLength(1);
    expect(state.spawners[0].remaining).toBe(4);
    run(state, 0.1);
    expect(state.enemies).toHaveLength(1); // one after another
    const boss = state.enemies[0];
    expect(boss.boss).toBe(true);
    expect(boss.hp).toBeCloseTo(bossHealth(5) / 4, 5);
    expect(boss.maxHp).toBeCloseTo(bossHealth(5) / 4, 5);
    // And no more than 4 come, however long we wait
    run(state, 5);
    expect(state.enemies).toHaveLength(4);
    expect(state.spawners[0].remaining).toBe(0);
  });

  it('shares the bosses between the spawn points', () => {
    const state = stateAtWave(5);
    state.map.spawns = [{ col: 3, row: 0 }, { col: 1, row: 0 }, { col: 5, row: 0 }];
    state.routes = state.map.spawns.map((spawn) => ({
      spawn,
      route: Array.from({ length: 12 }, (_, row) => ({ col: spawn.col, row })),
      cost: 11,
    }));
    state.activeSpawns = [0, 1, 2];
    startWave(state);
    expect(state.spawners.map((s) => s.remaining)).toEqual([2, 1, 1]);
  });

  it('takes the same lava damage per second as a Grunt', () => {
    // The whole of row 2 is lava, so the route cannot go around it
    const state = makeState((t) => t[2].fill(TILE.LAVA));
    state.wave = 5;
    startWave(state);
    run(state, 5); // it walks as fast as a Grunt, so it has passed the one lava tile by now
    const boss = state.enemies[0];
    expect(boss.hp).toBeCloseTo(boss.maxHp - CONFIG.lava.damagePerSecond, 0) // one lava tile = the same damage as for a Grunt;
  });

  it('ordinary waves still send Grunts, not a boss', () => {
    const state = stateAtWave(4);
    startWave(state);
    run(state, 0.1);
    expect(state.enemies[0].boss).toBe(false);
    expect(state.enemies[0].hp).toBeCloseTo(gruntHealth(4), 5);
  });

  it('walks at its own speed, a share of a Grunt (the same speed by default)', () => {
    expect(CONFIG.boss.speed).toBe(1);
    const boss = stateAtWave(5);
    startWave(boss);
    run(boss, 4);
    const grunt = stateAtWave(4);
    startWave(grunt);
    run(grunt, 4);
    // After 4 s a Grunt has walked about 4 tiles, the boss about 2
    const distanceOf = (state) => state.enemies[0].leg - 1 + state.enemies[0].progress;
    expect(distanceOf(grunt)).toBeCloseTo(4, 0);
    expect(distanceOf(boss)).toBeCloseTo(4 * CONFIG.boss.speed, 0);
  });

  it('takes the configured castle HP when it arrives', () => {
    const state = stateAtWave(5);
    startWave(state);
    run(state, 200); // no towers: it walks all the way
    expect(state.enemies).toHaveLength(0);
    expect(state.castleHp).toBe(CONFIG.castleHp - 4 * 3); // 3 for each of the 4
    expect(state.wavesSurvived).toBe(5);
    expect(state.wave).toBe(6);
  });

  it('a Grunt still only costs the castle 1 HP', () => {
    const state = stateAtWave(1); // 14 Grunts, and the castle has 20 HP
    startWave(state);
    run(state, 300);
    expect(state.castleHp).toBe(CONFIG.castleHp - waveSize(1) * CONFIG.grunt.castleDamage);
  });

  it('can be killed by towers, and then the wave is over', () => {
    const state = stateAtWave(5);
    // Two walls of Arrow towers beside the route: it must walk past them all (it is as fast as a
    // Grunt, so it needs more towers than when it was slow)
    for (let row = 1; row <= 9; row++) {
      for (const col of [1, 2, 4, 5]) placeTower(state, { col, row }, 'arrow');
    }
    startWave(state);
    run(state, 400);
    expect(state.phase).toBe('stagecleared');
    expect(state.castleHp).toBe(CONFIG.castleHp); // it died on the way
    expect(state.wave).toBe(6);
  });
});
