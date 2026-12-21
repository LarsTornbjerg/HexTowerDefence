// Tests for the roguelike stages (M6): stage seeds, spawn points per stage, the end of a stage,
// the castle HP carried over, and Restart replaying the run. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { createGameState } from './towers.js';
import { startWave, step, stageEnded, waveInStage, waveSize, gruntHealth, bossHealth } from './combat.js';
import { pickAllSpawns, pickSpawnsFor } from './spawns.js';
import { drawTowerTypes } from './towertypes.js';
import { MODE, createApp, startRun, beginRun, nextStage, restartRun, stageSeed, spawnsForStage, stagesCleared } from './run.js';

// Play wave `state.wave` to its end with no towers, so every Grunt walks to the castle.
// Returns when the phase is no longer 'enemy'.
function playWave(state) {
  expect(startWave(state)).toBe(true);
  let ticks = 0;
  while (state.phase === 'enemy') {
    step(state, CONFIG.tick);
    if (++ticks > 60 * 60 * 10) throw new Error('wave never ended');
  }
}

// A roguelike run that has just cleared its stage: the last wave of the stage (the boss wave) was
// played with a castle that survives it, and the bonus wave that starts by itself after it too.
function clearedStage(seed = 'ST1', stage = 1) {
  const app = createApp();
  beginRun(app, MODE.ROGUELIKE, seed, 3);
  const state = app.state;
  state.stage = stage; // pretend the run is already at this stage (the map stays the stage 1 map)
  state.wave = CONFIG.roguelike.stageWaves; // the boss wave
  state.wavesSurvived = state.wave - 1;
  state.castleHp = 15;
  playWave(state); // the boss wave, and the bonus wave after it (it starts by itself)
  return app;
}

describe('stage seeds', () => {
  it('stage 1 uses the run seed itself, later stages derive their own', () => {
    expect(stageSeed('RUN', 1)).toBe('RUN');
    expect(stageSeed('RUN', 2)).not.toBe('RUN');
    expect(stageSeed('RUN', 2)).not.toBe(stageSeed('RUN', 3));
  });

  it('the same run seed always gives the same stage seeds', () => {
    expect(stageSeed('RUN', 3)).toBe(stageSeed('RUN', 3));
    expect(stageSeed('RUN', 2)).not.toBe(stageSeed('OTHER', 2));
  });
});

describe('spawn points per stage', () => {
  it('1 spawn point up to stage 5, a second after stage 5 and a third after stage 10', () => {
    expect([1, 2, 5, 6, 10, 11, 12, 30].map(spawnsForStage)).toEqual([1, 1, 1, 2, 2, 3, 3, 3]);
  });

  it('every stage map is made with 3 and uses the first ones (same terrain as the run seed map)', () => {
    const first = startRun(MODE.ROGUELIKE, 'ST2');
    expect(first.map.spawns).toHaveLength(1);
    expect(first.runSeed).toBe('ST2');
    // the first spawn point is the same one an endless map of that seed starts with
    expect(first.map.spawns[0]).toEqual(startRun(MODE.ENDLESS, 'ST2', 3).map.spawns[0]);
  });

  it('a run from stage 5 to 11 sees 1, then 2, then 3 spawn points, each map new', () => {
    const app = clearedStage('ST3', 5);
    expect(app.state.stage).toBe(5);
    const seeds = [];
    const counts = [];
    for (let i = 0; i < 6; i++) {
      expect(nextStage(app)).toBe(true);
      seeds.push(app.state.map.seed);
      counts.push(app.state.map.spawns.length);
      app.state.phase = 'stagecleared'; // pretend the stage was played
    }
    expect(app.state.stage).toBe(11);
    expect(counts).toEqual([2, 2, 2, 2, 2, 3]); // stages 6 to 11
    expect(new Set(seeds).size).toBe(6);
  });

  it('stages 2 to 5 still have a single spawn point', () => {
    const app = clearedStage('ST3');
    for (let stage = 2; stage <= 5; stage++) {
      nextStage(app);
      expect(app.state.stage).toBe(stage);
      expect(app.state.map.spawns).toHaveLength(1);
      app.state.phase = 'stagecleared';
    }
  });
});

describe('every spawn point attacks in every wave', () => {
  it('all of them attack together in a normal wave, with no rotation', () => {
    const map = startRun(MODE.ROGUELIKE, 'ST4').map;
    const three = { ...map, spawns: startRun(MODE.ENDLESS, 'ST4', 3).map.spawns };
    for (const wave of [1, 2, 3, 5, 6, 12, 19]) {
      expect(pickAllSpawns(three, wave)).toEqual([0, 1, 2]);
    }
  });

  it('a boss wave uses one spawn point, chosen by the seed', () => {
    const map = startRun(MODE.ENDLESS, 'ST5', 3).map;
    const first = pickAllSpawns(map, 10);
    expect(first).toHaveLength(1);
    expect(pickAllSpawns(map, 10)).toEqual(first);
    // a different boss wave or seed can pick another one: over many tries every one is used
    const used = new Set();
    for (let wave = 10; wave <= 300; wave += 10) used.add(pickAllSpawns(map, wave)[0]);
    expect(used.size).toBe(3);
  });

  it('roguelike mode ignores the endless wave schedule, endless mode keeps it', () => {
    const map = startRun(MODE.ENDLESS, 'ST6', 3).map;
    expect(pickSpawnsFor('roguelike', map, 1, null)).toEqual([0, 1, 2]);
    expect(pickSpawnsFor('endless', map, 1, null)).toEqual([0]);
  });

  it('stage 6 sends Grunts from both spawn points in a wave, split evenly', () => {
    const app = clearedStage('ST7', 5);
    nextStage(app);
    const state = app.state;
    expect(state.activeSpawns).toEqual([0, 1]);
    startWave(state);
    expect(state.spawners).toHaveLength(2);
    const a = state.spawners[0].remaining;
    const b = state.spawners[1].remaining;
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
  });
});

describe('the end of a stage', () => {
  it('is not reached before wave 10 is over', () => {
    const state = startRun(MODE.ROGUELIKE, 'ST8');
    state.wavesSurvived = 9;
    expect(stageEnded(state)).toBe(false);
    state.wavesSurvived = 10;
    expect(stageEnded(state)).toBe(true);
    state.wavesSurvived = 20;
    expect(stageEnded(state)).toBe(true);
    state.wavesSurvived = 0;
    expect(stageEnded(state)).toBe(false);
  });

  it('endless mode never ends a stage', () => {
    const state = startRun(MODE.ENDLESS, 'ST8', 3);
    state.wavesSurvived = 10;
    expect(stageEnded(state)).toBe(false);
  });

  it('wave 10 ends the stage when the castle stands, even if the boss reached it', () => {
    const app = clearedStage('ST9');
    expect(app.state.phase).toBe('stagecleared');
    expect(app.state.wavesSurvived).toBe(10);
    // no towers: the boss walked to the castle and hurt it (10), yet the stage is cleared
    expect(app.state.castleHp).toBe(15 - CONFIG.boss.castleDamage);
    expect(stagesCleared(app.state)).toBe(1);
  });

  it('the stage is not cleared when the boss kills the castle: game over, 9 waves survived', () => {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'ST10');
    const state = app.state;
    state.wave = 10;
    state.wavesSurvived = 9;
    state.castleHp = CONFIG.boss.castleDamage; // the boss will take all of it
    playWave(state);
    expect(state.phase).toBe('gameover');
    expect(state.wavesSurvived).toBe(9);
    expect(stagesCleared(state)).toBe(0);
  });

  it('does not hand out towers at the end of a stage (the next stage starts with 2)', () => {
    const app = clearedStage('ST11');
    expect(app.state.tray).toHaveLength(CONFIG.startingTowers);
  });

  it('nextStage does nothing before the stage is cleared, or in endless mode', () => {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'ST12');
    expect(nextStage(app)).toBe(false);
    beginRun(app, MODE.ENDLESS, 'ST12', 3);
    app.state.phase = 'stagecleared';
    expect(nextStage(app)).toBe(false);
  });
});

describe('what carries over to the next stage', () => {
  it('castle HP exactly as it was (no healing), wave and score keep counting', () => {
    const app = clearedStage('ST13');
    const hp = app.state.castleHp;
    nextStage(app);
    const state = app.state;
    expect(state.stage).toBe(2);
    expect(state.castleHp).toBe(hp);
    expect(state.wave).toBe(11);
    expect(state.wavesSurvived).toBe(10);
    expect(state.phase).toBe('build');
    expect(state.runSeed).toBe('ST13');
  });

  it('a new map, an empty maze and a tray with only the 2 starting towers', () => {
    const app = clearedStage('ST14');
    const oldMap = app.state.map;
    nextStage(app);
    const state = app.state;
    expect(state.map.seed).toBe(stageSeed('ST14', 2));
    expect(state.map.tiles).not.toEqual(oldMap.tiles);
    expect(state.towers.size).toBe(0);
    expect(state.levels.size).toBe(0);
    expect(state.tray).toEqual(new Array(CONFIG.startingTowers).fill('arrow'));
    expect(state.speed).toBe(1);
  });

  it('the wave number keeps counting for the score: stage 2 begins at wave 11', () => {
    const app = clearedStage('ST15');
    nextStage(app);
    expect(app.state.wave).toBe(11);
    expect(app.state.wavesSurvived).toBe(10);
  });

  it('the game over screen counts the stages cleared', () => {
    const app = clearedStage('ST16');
    nextStage(app);
    app.state.castleHp = 1;
    playWave(app.state);
    expect(app.state.phase).toBe('gameover');
    expect(stagesCleared(app.state)).toBe(1);
    expect(app.state.wavesSurvived).toBe(10); // the castle fell in wave 11
  });
});

describe('difficulty per stage', () => {
  it('the wave number that sets size and health starts again at 1 in every stage', () => {
    const state = startRun(MODE.ROGUELIKE, 'ST20');
    const seen = [];
    for (const wave of [1, 9, 10, 11, 15, 20, 21]) {
      state.wave = wave;
      seen.push(waveInStage(state));
    }
    expect(seen).toEqual([1, 9, 10, 1, 5, 10, 1]);
  });

  it('endless mode keeps counting up as before', () => {
    const state = startRun(MODE.ENDLESS, 'ST20', 3);
    state.wave = 25;
    expect(waveInStage(state)).toBe(25);
  });

  it('stage 2 starts with as few Grunts as stage 1 did', () => {
    const app = clearedStage('ST21');
    nextStage(app);
    startWave(app.state);
    const total = app.state.spawners.reduce((sum, s) => sum + s.remaining, 0);
    expect(total).toBe(waveSize(1));
    expect(total).toBe(CONFIG.wave.baseCount + CONFIG.wave.perWave);
  });

  it('in a roguelike stage a Grunt starts at 12 plus 1 per stage and grows 22% plus 2 points per stage each wave', () => {
    const r = CONFIG.roguelike;
    expect(r.gruntStartHp).toBe(12);
    expect(gruntHealth(1, 1, 'roguelike')).toBe(12);
    expect(gruntHealth(1, 2, 'roguelike')).toBe(13);
    expect(gruntHealth(1, 5, 'roguelike')).toBe(16);
    // stage 1 grows 22% per wave, stage 2 grows 24%, stage 3 grows 26%
    expect(gruntHealth(4, 1, 'roguelike')).toBeCloseTo(12 * Math.pow(1.22, 3), 5);
    expect(gruntHealth(4, 2, 'roguelike')).toBeCloseTo(13 * Math.pow(1.24, 3), 5);
    expect(gruntHealth(10, 3, 'roguelike')).toBeCloseTo(14 * Math.pow(1.26, 9), 5);
  });

  it('endless mode keeps 30 health growing 14% per wave, whatever the stage number says', () => {
    expect(gruntHealth(1)).toBe(30);
    expect(gruntHealth(5)).toBeCloseTo(30 * Math.pow(1.14, 4), 5);
    expect(gruntHealth(5, 3)).toBeCloseTo(30 * Math.pow(1.14, 4), 5);
  });

  it('the first Grunt of stage 2 really has the stage 2 starting health', () => {
    const app = clearedStage('ST22');
    nextStage(app);
    startWave(app.state);
    step(app.state, CONFIG.tick);
    expect(app.state.enemies[0].maxHp).toBe(13);
  });

  it('the boss follows: 10 x a Grunt of the same wave and stage', () => {
    expect(bossHealth(10, 2, 'roguelike')).toBeCloseTo(gruntHealth(10, 2, 'roguelike') * CONFIG.boss.hpMultiplier, 5);
    expect(bossHealth(10, 2, 'roguelike')).toBeGreaterThan(bossHealth(10, 1, 'roguelike'));
    // the boss of stage 2 (wave 20) is the 10th wave of its stage
    const state = startRun(MODE.ROGUELIKE, 'ST23');
    state.stage = 2;
    state.wave = 20;
    startWave(state);
    step(state, CONFIG.tick);
    expect(state.enemies[0].boss).toBe(true);
    expect(state.enemies[0].maxHp).toBeCloseTo(bossHealth(10, 2, 'roguelike'), 5);
  });

  it('a boss wave is still wave 10 and 20 of the whole run, one boss each', () => {
    const state = startRun(MODE.ROGUELIKE, 'ST24');
    state.wave = 20;
    expect(waveSize(waveInStage(state))).toBe(1);
  });
});

describe('the draw pool (Arrow only until the picks of M7)', () => {
  it('a roguelike run starts with the pool Arrow 100%', () => {
    expect(startRun(MODE.ROGUELIKE, 'ST30').pool).toEqual({ arrow: 100 });
  });

  it('endless mode has no pool and keeps the fixed mix', () => {
    expect(startRun(MODE.ENDLESS, 'ST30', 3).pool).toBeNull();
  });

  it('every tower drawn from an Arrow-only pool is an Arrow, over many draws', () => {
    for (let wave = 1; wave <= 200; wave++) {
      expect(drawTowerTypes('POOL', wave, 2, { arrow: 100 })).toEqual(['arrow', 'arrow']);
    }
  });

  it('only types with a chance are drawn, and every one of them can come', () => {
    const seen = new Set();
    for (let wave = 1; wave <= 300; wave++) {
      for (const id of drawTowerTypes('POOL', wave, 2, { arrow: 50, stun: 50 })) seen.add(id);
    }
    expect([...seen].sort()).toEqual(['arrow', 'stun']);
  });

  it('without a pool the fixed mix is used as before', () => {
    const seen = new Set();
    for (let wave = 1; wave <= 300; wave++) for (const id of drawTowerTypes('POOL', wave, 2)) seen.add(id);
    expect(seen.has('mortar')).toBe(true);
    expect(seen.has('frost')).toBe(false); // Frost has a 0% draw chance
  });

  it('waves 1 to 10 of a real roguelike run only ever give Arrow towers', () => {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'ST31');
    const state = app.state;
    state.castleHp = 9999; // survive without towers
    for (let i = 0; i < 9; i++) {
      playWave(state);
      expect(state.tray.every((id) => id === 'arrow')).toBe(true);
    }
    expect(state.tray).toHaveLength(CONFIG.startingTowers + 9 * CONFIG.towersPerWave);
  });

  it('the pool is carried to the next stage and reset by Restart', () => {
    const app = clearedStage('ST32');
    app.state.pool = { arrow: 90, mortar: 10 };
    nextStage(app);
    expect(app.state.pool).toEqual({ arrow: 90, mortar: 10 });
    restartRun(app);
    expect(app.state.pool).toEqual({ arrow: 100 });
  });
});

describe('Restart in roguelike mode', () => {
  it('replays the same run from stage 1: same maps, full castle, wave 1', () => {
    const app = clearedStage('ST17');
    nextStage(app);
    const stage2 = app.state.map;
    restartRun(app);
    expect(app.state.stage).toBe(1);
    expect(app.state.wave).toBe(1);
    expect(app.state.wavesSurvived).toBe(0);
    expect(app.state.castleHp).toBe(CONFIG.castleHp);
    expect(app.state.map.seed).toBe('ST17');
    expect(app.state.map.spawns).toHaveLength(1);
    // and the next stage is the same map as the first time round
    app.state.phase = 'stagecleared';
    nextStage(app);
    expect(app.state.map.tiles).toEqual(stage2.tiles);
    expect(app.state.map.spawns).toEqual(stage2.spawns);
  });

  it('endless mode still replays the same map', () => {
    const app = createApp();
    beginRun(app, MODE.ENDLESS, 'ST18', 2);
    const map = app.state.map;
    restartRun(app);
    expect(app.state.map).toBe(map);
  });
});

describe('a state made the old way is unchanged', () => {
  it('stage 1, wave 1, full castle, one spawn point at a time', () => {
    const map = startRun(MODE.ENDLESS, 'ST19', 3).map;
    const state = createGameState(map);
    expect(state.stage).toBe(1);
    expect(state.wave).toBe(1);
    expect(state.castleHp).toBe(CONFIG.castleHp);
    expect(state.activeSpawns).toEqual([0]);
  });
});
