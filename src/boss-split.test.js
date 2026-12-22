// Tests for the boss wave and the bonus wave with several spawn points (roguelike mode): every spawn
// point sends a boss with its share of the health, and every one sends a bonus enemy. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { MODE, startRun } from './placed-run.test-helper.js';
import { refreshRoutes, placeTower } from './towers.js';
import { startWave, step, bossHealth, bossNotice } from './combat.js';
import { pickAllSpawns, pickBonusSpawn } from './spawns.js';

// A roguelike stage 1 with `count` spawn points, at its boss wave (wave 5), with a castle that survives
function atBossWave(count, seed = 'BS1') {
  const state = startRun(MODE.ROGUELIKE, seed);
  const spawns = startRun(MODE.ENDLESS, seed, 3).map.spawns.slice(0, count);
  state.map = { ...state.map, spawns };
  refreshRoutes(state);
  state.wave = CONFIG.roguelike.stageWaves;
  state.wavesSurvived = state.wave - 1;
  state.activeSpawns = pickAllSpawns(state.map);
  state.castleHp = 1e6;
  return state;
}

// Play until the phase is no longer 'enemy' (or `stopWhen` is true)
function run(state, stopWhen = () => false) {
  let ticks = 0;
  while (state.phase === 'enemy' && !stopWhen()) {
    step(state, CONFIG.tick);
    if (++ticks > 60 * 60 * 10) throw new Error('never ended');
  }
}

describe('boss wave with several spawn points (roguelike)', () => {
  it('every spawn point sends a boss', () => {
    const state = atBossWave(3);
    startWave(state);
    expect(state.spawners.map((s) => s.remaining)).toEqual([1, 1, 1]);
    step(state, CONFIG.tick);
    expect(state.enemies).toHaveLength(3);
    expect(state.enemies.every((e) => e.boss)).toBe(true);
  });

  it('each boss has its share of the boss health, so the total is the same as one boss', () => {
    for (const count of [1, 2, 3]) {
      const state = atBossWave(count);
      startWave(state);
      step(state, CONFIG.tick);
      const full = bossHealth(CONFIG.roguelike.stageWaves, state.stage, state.mode);
      expect(state.enemies).toHaveLength(count);
      for (const boss of state.enemies) {
        expect(boss.maxHp).toBeCloseTo(full / count, 5);
        expect(boss.hp).toBeCloseTo(full / count, 5);
      }
      expect(state.enemies.reduce((sum, e) => sum + e.maxHp, 0)).toBeCloseTo(full, 5);
    }
  });

  it('with one spawn point it is the whole boss, as before', () => {
    const state = atBossWave(1);
    startWave(state);
    step(state, CONFIG.tick);
    expect(state.enemies).toHaveLength(1);
    expect(state.enemies[0].maxHp).toBeCloseTo(bossHealth(CONFIG.roguelike.stageWaves, 1, 'roguelike'), 5);
  });

  it('the warning in the build phase says it', () => {
    expect(bossNotice(5, 'roguelike', 3)).toContain('each of the 3 spawn points');
    expect(bossNotice(5, 'roguelike', 1)).toMatch(/One big boss/);
    expect(bossNotice(4, 'roguelike', 3)).toBe('Next wave: a boss!');
  });
});

describe('bonus wave with several spawn points (roguelike)', () => {
  it('every spawn point sends one enemy that cannot be killed', () => {
    const map = { spawns: [{}, {}, {}], seed: 'X' };
    expect(pickBonusSpawn(map, 6, 'roguelike')).toEqual([0, 1, 2]);
    expect(pickBonusSpawn(map, 6)).toHaveLength(1); // endless mode: one
    const state = atBossWave(3);
    startWave(state);
    run(state, () => state.bonus && state.phase === 'enemy'); // the boss wave is over, the bonus wave has started
    expect(state.bonus).toBe(true);
    expect(state.activeSpawns).toEqual([0, 1, 2]);
    expect(state.spawners.map((s) => s.remaining)).toEqual([1, 1, 1]);
    step(state, CONFIG.tick);
    expect(state.enemies).toHaveLength(3);
    expect(state.enemies.every((e) => e.bonus)).toBe(true);
  });

  it('the damage done to all of them is added together', () => {
    const state = atBossWave(3);
    // Arrow towers around the castle, on tiles that keep every spawn point's route open
    const { castle } = state.map;
    const near = [];
    for (let row = castle.row - 2; row <= castle.row; row++) {
      for (let col = castle.col - 2; col <= castle.col + 2; col++) near.push({ col, row });
    }
    let placed = 0;
    for (const tile of near) {
      if (placed < 4 && placeTower(state, tile, 'arrow').ok) placed++;
    }
    expect(placed).toBeGreaterThan(0);
    startWave(state);
    run(state); // the boss wave, the bonus wave, and the end of the stage
    expect(state.phase).toBe('stagecleared');
    expect(state.bonusDamage).toBeGreaterThan(0);
    // one shared number: it is the bonus damage the pick screen goes by
    expect(state.picksTotal).toBeGreaterThanOrEqual(1);
  });
});
