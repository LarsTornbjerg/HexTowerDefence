// Tests for the roguelike stages (M6): stage seeds, spawn points per stage, the end of a stage,
// the castle HP carried over, and Restart replaying the run. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { createGameState } from './towers.js';
import { richState } from './testkit.js';
import { startWave, step, stageEnded, waveInStage, waveSize, gruntHealth, bossHealth, lastWaveNotice } from './combat.js';
import { pickAllSpawns, isLastWave } from './spawns.js';
import { createApp, startRun, beginRun, nextStage, restartRun, stageSeed, spawnsForStage, stagesCleared } from './run.js';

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
  beginRun(app, seed);
  const state = app.state;
  state.stage = stage; // pretend the run is already at this stage (the map stays the stage 1 map)
  state.wave = CONFIG.roguelike.stageWaves; // the boss wave
  state.wavesSurvived = state.wave - 1;
  state.castleHp = 1000;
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
  it('1 spawn point up to stage 5, a second (for the booster) from stage 4 and a third after stage 10', () => {
    expect([1, 2, 3, 6, 10, 11, 12, 30].map(spawnsForStage)).toEqual([1, 1, 1, 2, 2, 3, 3, 3]);
  });

  it('every stage map is made with 3 and uses the first ones (same terrain as the run seed map)', () => {
    const first = startRun('ST2');
    expect(first.map.spawns).toHaveLength(1);
    expect(first.runSeed).toBe('ST2');
    // the first spawn point is the same one a map of that seed starts with
    expect(first.map.spawns[0]).toEqual(startRun('ST2').map.spawns[0]);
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

  it('stages 2 and 3 have a single spawn point, stages 4 and 5 have two', () => {
    const app = clearedStage('ST3');
    for (let stage = 2; stage <= 5; stage++) {
      nextStage(app);
      expect(app.state.stage).toBe(stage);
      expect(app.state.map.spawns).toHaveLength(stage < 4 ? 1 : 2);
      app.state.phase = 'stagecleared';
    }
  });
});

describe('every spawn point attacks in every wave', () => {
  it('all of them attack together', () => {
    expect(pickAllSpawns({ spawns: [{}, {}, {}] }, 99)).toEqual([0, 1, 2]);
  });

  it('a new run of a stage with one spawn point sends everything from it', () => {
    expect(pickAllSpawns(startRun('ST5').map, 1)).toEqual([0]);
  });

  it('from wave 16 on, all Grunts come from the first spawn point and one booster from the second', () => {
    const app = clearedStage('ST7', 3);
    app.state.wave = 16; // stage 4 starts at wave 16
    nextStage(app);
    const state = app.state;
    expect(state.activeSpawns).toEqual([0, 1]);
    startWave(state);
    expect(state.spawners).toHaveLength(2);
    const a = state.spawners[0].remaining;
    const b = state.spawners[1].remaining;
    expect(a).toBe(14);
    expect(b).toBe(1);
    expect(state.spawners[1].booster).toBe(true);
  });
});

describe('the end of a stage', () => {
  it('is not reached before wave 5 is over (a stage is 5 waves)', () => {
    const state = startRun('ST8');
    state.wavesSurvived = 4;
    expect(stageEnded(state)).toBe(false);
    state.wavesSurvived = 5;
    expect(stageEnded(state)).toBe(true);
    state.wavesSurvived = 10;
    expect(stageEnded(state)).toBe(true);
    state.wavesSurvived = 0;
    expect(stageEnded(state)).toBe(false);
  });

  it('wave 5 ends the stage when the castle stands, even if Grunts reached it', () => {
    const app = clearedStage('ST9');
    expect(app.state.phase).toBe('stagecleared');
    expect(app.state.wavesSurvived).toBe(5);
    // no towers: all 30 Grunts walked to the castle and hurt it, yet the stage is cleared
    expect(app.state.castleHp).toBe(1000 - 30 * CONFIG.grunt.castleDamage);
    expect(stagesCleared(app.state)).toBe(1);
  });

  it('the stage is not cleared when the boss kills the castle: game over, 4 waves survived', () => {
    const app = createApp();
    beginRun(app, 'ST10');
    const state = app.state;
    state.wave = 5;
    state.wavesSurvived = 4;
    state.castleHp = CONFIG.boss.castleDamage; // the boss will take all of it
    playWave(state);
    expect(state.phase).toBe('gameover');
    expect(state.wavesSurvived).toBe(4);
    expect(stagesCleared(state)).toBe(0);
  });

  it('gives no income at the end of a stage (the next stage starts with one income)', () => {
    const app = clearedStage('ST11');
    nextStage(app);
    expect(app.state.gold).toBe(CONFIG.roguelike.income);
  });

  it('nextStage does nothing before the stage is cleared', () => {
    const app = createApp();
    beginRun(app, 'ST12');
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
    expect(state.wave).toBe(6);
    expect(state.wavesSurvived).toBe(5);
    expect(state.phase).toBe('build');
    expect(state.runSeed).toBe('ST13');
  });

  it('a new map, an empty maze and one income of gold: savings are lost', () => {
    const app = clearedStage('ST14');
    const oldMap = app.state.map;
    app.state.gold = 60;
    nextStage(app);
    const state = app.state;
    expect(state.map.seed).toBe(stageSeed('ST14', 2));
    expect(state.map.tiles).not.toEqual(oldMap.tiles);
    expect(state.towers.size).toBe(0);
    expect(state.levels.size).toBe(0);
    expect(state.gold).toBe(CONFIG.roguelike.income);
    expect(state.speed).toBe(1);
  });

  it('the wave number keeps counting for the score: stage 2 begins at wave 6', () => {
    const app = clearedStage('ST15');
    nextStage(app);
    expect(app.state.wave).toBe(6);
    expect(app.state.wavesSurvived).toBe(5);
  });

  it('the game over screen counts the stages cleared', () => {
    const app = clearedStage('ST16');
    nextStage(app);
    app.state.castleHp = 1;
    playWave(app.state);
    expect(app.state.phase).toBe('gameover');
    expect(stagesCleared(app.state)).toBe(1);
    expect(app.state.wavesSurvived).toBe(5); // the castle fell in wave 6
  });
});

describe('difficulty per stage', () => {
  it('the wave number that sets size and health starts again at 1 in every stage', () => {
    const state = startRun('ST20');
    const seen = [];
    for (const wave of [1, 4, 5, 6, 8, 10, 11]) {
      state.wave = wave;
      seen.push(waveInStage(state));
    }
    expect(seen).toEqual([1, 4, 5, 1, 3, 5, 1]);
  });

  it('stage 2 starts with as few Grunts as stage 1 did', () => {
    const app = clearedStage('ST21');
    nextStage(app);
    startWave(app.state);
    const total = app.state.spawners.reduce((sum, s) => sum + s.remaining, 0);
    expect(total).toBe(waveSize(1));
    expect(total).toBe(14); // the old waves 1 and 2: 6 + 8 Grunts
  });

  it('a Grunt starts at 12 plus 1 per stage and the curve grows 22% plus 2 points per stage with every old wave', () => {
    const r = CONFIG.roguelike;
    expect(r.gruntStartHp).toBe(12);
    expect(r.wavesMerged).toBe(2);
    // Every wave stands for 2 steps of the old curve: health(step) = start x (1 + growth) ^ (step - 1)
    const health = (step, stage) => CONFIG.roguelike.healthMultiplier * (12 + (stage - 1)) * Math.pow(1.22 + 0.02 * (stage - 1), step - 1);
    // Stage 1 wave 1 = the health of old waves 1 and 2 (6 and 8 Grunts), shared by 14, rounded
    expect(gruntHealth(1, 1)).toBe(Math.round((6 * health(1, 1) + 8 * health(2, 1)) / 14));
    // Stage 3 wave 4 = old waves 7 and 8 (18 and 20 Grunts), shared by 26
    expect(gruntHealth(4, 3)).toBe(Math.round((18 * health(7, 3) + 20 * health(8, 3)) / 26));
  });

  it('the waves of a stage have 4 more Grunts each, and the total health of the old pairs of waves', () => {
    const health = (step, stage) => CONFIG.roguelike.healthMultiplier * (12 + (stage - 1)) * Math.pow(1.22 + 0.02 * (stage - 1), step - 1);
    for (const stage of [1, 2, 5]) {
      for (let wave = 1; wave <= 4; wave++) {
        const a = 2 * wave - 1;
        const b = 2 * wave;
        const totalHp = (4 + 2 * a) * health(a, stage) + (4 + 2 * b) * health(b, stage);
        expect(Math.abs(waveSize(wave) * gruntHealth(wave, stage) - totalHp)).toBeLessThanOrEqual(waveSize(wave) / 2); // rounding
      }
    }
    expect([1, 2, 3, 4].map((w) => waveSize(w))).toEqual([14, 18, 22, 26]);
  });

  it('the boss has exactly the health of the old wave 10 boss', () => {
    expect(bossHealth(5, 1)).toBeCloseTo(CONFIG.roguelike.healthMultiplier * 12 * Math.pow(1.22, 9) * 10, 5);
  });

  it('the health multiplier scales Grunts and bosses', () => {
    const r = CONFIG.roguelike;
    expect(r.healthMultiplier).toBe(0.72);
    const all = () => [gruntHealth(1, 1), gruntHealth(4, 3), bossHealth(5, 1)];
    r.healthMultiplier = 2;
    const strong = all();
    r.healthMultiplier = 1;
    const normal = all();
    r.healthMultiplier = 0.72; // put it back
    strong.forEach((hp, i) => expect(Math.abs(hp - 2 * normal[i])).toBeLessThanOrEqual(1)); // Grunt health is rounded
  });

  it('the first Grunt of stage 2 really has the stage 2 starting health', () => {
    const app = clearedStage('ST22');
    nextStage(app);
    startWave(app.state);
    step(app.state, CONFIG.tick);
    expect(app.state.enemies[0].maxHp).toBeCloseTo(gruntHealth(1, 2), 5);
  });

  it('a boss has 10 x a Grunt of the last step of the wave', () => {
    // (13 x 1.24^9 for stage 2)
    expect(bossHealth(5, 2)).toBeCloseTo(CONFIG.roguelike.healthMultiplier * 13 * Math.pow(1.24, 9) * CONFIG.boss.hpMultiplier, 5);
    expect(bossHealth(5, 2)).toBeGreaterThan(bossHealth(5, 1));
  });

  it('wave 5 of a stage is an ordinary wave, and the biggest', () => {
    const state = startRun('ST24');
    state.wave = 5;
    expect(waveSize(waveInStage(state))).toBe(30);
    state.wave = 4;
    expect(waveSize(waveInStage(state))).toBe(26);
  });
});

describe('a stage is 5 waves, and a wave gives 15 gold', () => {
  it('the numbers in the config', () => {
    expect(CONFIG.roguelike.stageWaves).toBe(5);
    expect(CONFIG.roguelike.income).toBe(15);
  });

  it('has a last wave every 5th wave', () => {
    const waves = [];
    for (let wave = 1; wave <= 20; wave++) if (isLastWave(wave)) waves.push(wave);
    expect(waves).toEqual([5, 10, 15, 20]);
  });

  it('the warning comes in the build phase of wave 5', () => {
    expect(lastWaveNotice(4)).toBe(null);
    expect(lastWaveNotice(5)).toMatch(/hardest/);
    expect(lastWaveNotice(6)).toBe(null);
  });

  it('a wave that is over pays the income', () => {
    const app = createApp();
    beginRun(app, 'ST40');
    app.state.castleHp = 9999;
    const before = app.state.gold;
    playWave(app.state);
    expect(app.state.gold - before).toBe(CONFIG.roguelike.income);
  });

  it('the stage is cleared after wave 5 (the boss) and its bonus wave, with no income then', () => {
    const app = createApp();
    beginRun(app, 'ST41');
    const state = app.state;
    state.castleHp = 9999;
    for (let i = 0; i < 4; i++) {
      playWave(state);
      expect(state.phase).toBe('build');
    }
    const gold = state.gold;
    expect(state.wave).toBe(5);
    playWave(state); // the boss wave, then the bonus wave by itself
    expect(state.phase).toBe('stagecleared');
    expect(state.wavesSurvived).toBe(5);
    expect(state.gold).toBe(gold);
  });
});

describe('Restart', () => {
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

});

describe('a state made the old way is unchanged', () => {
  it('stage 1, wave 1, full castle, one spawn point at a time', () => {
    const map = startRun('ST19').map;
    const state = richState(map);
    expect(state.stage).toBe(1);
    expect(state.wave).toBe(1);
    expect(state.castleHp).toBe(CONFIG.castleHp);
    expect(state.activeSpawns).toEqual([0]);
  });
});
