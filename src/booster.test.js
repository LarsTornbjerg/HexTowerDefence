// Tests for the booster spawn (the booster comes from wave 16) and for the bonus wave with several spawn points.
// Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { startRun } from './run.js';
import { generateMap } from './generator.js';
import { refreshRoutes } from './towers.js';
import { startWave, step, gruntHealth, boosterHealth, waveSize } from './combat.js';
import { pickAllSpawns, boosterSpawnIndex } from './spawns.js';

// A run in stage `stage` with `count` spawn points, about to start wave `wave` of that stage
function makeState(count, stage = 4, wave = 1, seed = 'BS1') {
  const state = startRun(seed);
  const spawns = generateMap(seed).spawns.slice(0, count);
  state.map = { ...state.map, spawns };
  refreshRoutes(state);
  state.stage = stage;
  state.wave = (stage - 1) * CONFIG.roguelike.stageWaves + wave;
  state.wavesSurvived = state.wave - 1;
  state.activeSpawns = pickAllSpawns(state.map, state.wave);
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

// A wave with one Grunt standing where the booster is, and one far away
function withGrunts(stunned = false) {
  const state = makeState(2);
  startWave(state);
  step(state, CONFIG.tick);
  const booster = state.enemies.find((e) => e.booster);
  const near = { ...booster, id: 998, booster: false, boss: false, speed: 1 };
  const far = { ...near, id: 999, leg: 8 };
  state.enemies = [booster, near, far];
  state.spawners.forEach((s) => { s.remaining = 0; });
  booster.stun = stunned ? 100 : 0;
  return { state, booster, near, far };
}

function ticks(state, count) {
  for (let i = 0; i < count; i++) step(state, CONFIG.tick);
}

describe('the booster spawn', () => {
  it('is the second spawn point, quiet before wave 16', () => {
    const map = { spawns: [{}, {}, {}] };
    expect(boosterSpawnIndex(map)).toBe(1);
    expect(boosterSpawnIndex({ spawns: [{}] })).toBe(-1);
    expect(pickAllSpawns(map, 15)).toEqual([0, 2]);
    expect(pickAllSpawns(map, 16)).toEqual([0, 1, 2]);
  });

  it('sends one boss and no Grunts; the other spawn points share all the Grunts', () => {
    const two = makeState(2);
    startWave(two);
    expect(two.spawners.map((s) => s.remaining)).toEqual([waveSize(1), 1]);
    const three = makeState(3, 11, 5);
    startWave(three);
    expect(three.spawners.map((s) => s.remaining)).toEqual([15, 1, 15]);
    step(three, CONFIG.tick);
    const boosters = three.enemies.filter((e) => e.booster);
    expect(boosters).toHaveLength(1);
    expect(boosters[0].boss).toBe(true);
    expect(boosters[0].maxHp).toBe(5 * gruntHealth(5, 11));
    expect(boosters[0].speed).toBe(0.75);
    expect(boosters[0].castleDamage).toBe(CONFIG.boss.castleDamage);
  });

  it('is not there before wave 16, and is there in wave 16', () => {
    const before = makeState(2, 3, 5); // wave 15
    startWave(before);
    step(before, CONFIG.tick);
    expect(before.spawners).toHaveLength(1);
    expect(before.enemies.some((e) => e.booster)).toBe(false);
    const first = makeState(2, 4, 1); // wave 16
    startWave(first);
    step(first, CONFIG.tick);
    expect(first.enemies.filter((e) => e.booster)).toHaveLength(1);
  });

  it('has the health of 5 Grunts of its wave, in every wave', () => {
    for (const stage of [4, 5]) {
      for (let wave = 1; wave <= 5; wave++) expect(boosterHealth(wave, stage)).toBe(5 * gruntHealth(wave, stage));
    }
    const state = makeState(2);
    startWave(state);
    step(state, CONFIG.tick);
    expect(state.enemies.find((e) => e.booster).maxHp).toBe(5 * gruntHealth(1, 4));
  });

  it('speeds up the Grunts near it every second, not itself and not those far away', () => {
    const { state, booster, near, far } = withGrunts();
    ticks(state, 70); // a bit over 1 second
    expect(near.boost).toBe(0.5);
    expect(near.boostTime).toBeGreaterThan(1.5);
    expect(far.boostTime).toBe(0);
    expect(booster.boostTime).toBe(0);
  });

  it('a boosted Grunt walks 50% further, and the boost wears off after 2 seconds', () => {
    const { state, near } = withGrunts(true); // the booster is stunned: no new boosts
    const walked = () => near.leg - 1 + near.progress;
    near.boost = 0.5;
    near.boostTime = 2;
    const start = walked();
    ticks(state, 120);
    expect(walked() - start).toBeCloseTo(3, 1); // 2 seconds at 1.5 tiles a second
    const after = walked();
    ticks(state, 60);
    expect(walked() - after).toBeCloseTo(1, 1);
  });

  it('does not boost while it is stunned', () => {
    const { state, near } = withGrunts(true);
    ticks(state, 200);
    expect(near.boostTime).toBe(0);
  });
});

describe('bonus wave with several spawn points', () => {
  it('every spawn point sends one enemy that cannot be killed, the booster spawn too', () => {
    const state = makeState(3, 11, 5);
    startWave(state);
    run(state, () => state.bonus && state.phase === 'enemy'); // wave 5 is over, the bonus wave has started
    expect(state.bonus).toBe(true);
    expect(state.spawners.map((s) => s.remaining)).toEqual([1, 1, 1]);
    step(state, CONFIG.tick);
    expect(state.enemies).toHaveLength(3);
    expect(state.enemies.every((e) => e.bonus && !e.booster)).toBe(true);
  });
});
