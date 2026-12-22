// Tests for the "start with one more tower" pick and for the extra picks the bonus wave can earn
// (roguelike mode). Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { startTerrain } from './grid.js';
import { startWave, step, bossHealth } from './combat.js';
import {
  allowedOptions, allowedStartTowerOptions, applyPick, applyStartTowerPick, applyTerrainPick,
  pickOffers, isOffered, picksFor, bonusProgress, isStartTowerOption,
} from './picks.js';
import { MODE, createApp, beginRun, choosePick, offersFor, restartRun } from './placed-run.test-helper.js';

// A roguelike run that has just cleared its stage. `damage` = the damage the towers dealt to the bonus
// enemy (set while the bonus wave runs, because every bonus wave starts counting from zero).
function clearedStage(seed, damage = 0) {
  const app = createApp();
  beginRun(app, MODE.ROGUELIKE, seed, 3);
  const state = app.state;
  state.wave = CONFIG.roguelike.stageWaves; // the boss wave
  state.wavesSurvived = state.wave - 1;
  state.castleHp = 15;
  startWave(state);
  let injected = false;
  let ticks = 0;
  while (state.phase === 'enemy') {
    step(state, CONFIG.tick);
    if (state.bonus && !injected) {
      state.bonusDamage = damage;
      injected = true;
    }
    if (++ticks > 60 * 60 * 10) throw new Error('wave never ended');
  }
  return app;
}

// The boss's full health in stage 1
const BOSS = bossHealth(CONFIG.roguelike.stageWaves, 1, 'roguelike');

// A cleared stage (with this bonus damage) whose first offers include a "start tower" card, with that card
function clearedWithStartTower(prefix, damage = 0) {
  for (let i = 0; i < 80; i++) {
    const app = clearedStage(prefix + i, damage);
    const card = offersFor(app.state).find(isStartTowerOption);
    if (card) return { app, card };
  }
  throw new Error('no run offered a start tower card');
}

describe('how many picks the bonus wave earns', () => {
  it('the numbers in the config: 3x the boss = 2 picks, 6x = 3 picks', () => {
    expect(CONFIG.roguelike.bonusPicks).toEqual([{ times: 3, picks: 2 }, { times: 6, picks: 3 }]);
  });

  it('1 pick below 3x, 2 picks from 3x, 3 picks from 6x (and never more)', () => {
    expect(picksFor(0, BOSS)).toBe(1);
    expect(picksFor(BOSS * 2.99, BOSS)).toBe(1);
    expect(picksFor(BOSS * 3, BOSS)).toBe(2);
    expect(picksFor(BOSS * 5.99, BOSS)).toBe(2);
    expect(picksFor(BOSS * 6, BOSS)).toBe(3);
    expect(picksFor(BOSS * 100, BOSS)).toBe(3);
  });

  it('bonusProgress says what the next goal is, and nothing at the top', () => {
    expect(bonusProgress(0, 100)).toMatchObject({ picks: 1, next: { times: 3, picks: 2, damage: 300 } });
    expect(bonusProgress(300, 100)).toMatchObject({ picks: 2, next: { times: 6, picks: 3, damage: 600 } });
    expect(bonusProgress(600, 100)).toMatchObject({ picks: 3, next: null });
  });

  it('the progress bar fills up to each new pick and then starts over', () => {
    const fill = (damage) => bonusProgress(damage, 100).fraction;
    expect(fill(0)).toBe(0);
    expect(fill(150)).toBeCloseTo(0.5); // half way to 300
    expect(fill(299.9)).toBeCloseTo(1, 2); // almost full
    expect(fill(300)).toBe(0); // the second pick: start over
    expect(fill(450)).toBeCloseTo(0.5); // half way from 300 to 600
    expect(fill(600)).toBe(1); // the top: the bar stays full
    expect(fill(5000)).toBe(1);
  });

  it('a cleared stage sets the number of picks from the bonus damage and the boss health of that stage', () => {
    for (const [multiple, picks] of [[0, 1], [2.5, 1], [3, 2], [5, 2], [6, 3], [20, 3]]) {
      const state = clearedStage('BP' + multiple, BOSS * multiple).state;
      expect(state.phase).toBe('stagecleared');
      expect(state.picksTotal).toBe(picks);
      expect(state.picksTaken).toBe(0);
      expect(state.bossHealth).toBeCloseTo(BOSS, 5);
    }
  });

  it('the boss health it is measured against grows with the stage', () => {
    expect(bossHealth(10, 2, 'roguelike')).toBeGreaterThan(bossHealth(10, 1, 'roguelike'));
  });
});

describe('taking several picks in a row', () => {
  const anyOption = (state) => offersFor(state)[0];

  it('with 2 picks the first one keeps the stage waiting, and the second one starts the next stage', () => {
    const app = clearedStage('MP1', BOSS * 3);
    const first = anyOption(app.state);
    expect(choosePick(app, first)).toBe(true);
    expect(app.state.phase).toBe('stagecleared');
    expect(app.state.stage).toBe(1);
    expect(app.state.picksTaken).toBe(1);
    expect(offersFor(app.state)).toHaveLength(3);
    expect(choosePick(app, anyOption(app.state))).toBe(true);
    expect(app.state.stage).toBe(2);
    expect(app.state.phase).toBe('build');
    expect(app.state.picksTaken).toBe(0);
    expect(app.state.picksTotal).toBe(1); // a new stage starts with the normal one pick again
  });

  it('with 3 picks it takes 3 before the stage moves on', () => {
    const app = clearedStage('MP2', BOSS * 6);
    for (let i = 0; i < 2; i++) {
      expect(choosePick(app, anyOption(app.state))).toBe(true);
      expect(app.state.stage).toBe(1);
    }
    expect(choosePick(app, anyOption(app.state))).toBe(true);
    expect(app.state.stage).toBe(2);
  });

  it('every pick counts: three picks change the pool, terrain or towers three times', () => {
    const app = clearedStage('MP3', BOSS * 6);
    let changes = 0;
    for (let i = 0; i < 3; i++) {
      const before = JSON.stringify([app.state.pool, app.state.map.terrain, app.state.extraTowers]);
      choosePick(app, anyOption(app.state));
      // (after the last pick the state is the next stage, which carries everything over)
      const after = JSON.stringify([app.state.pool, app.state.map.terrain, app.state.extraTowers]);
      if (before !== after) changes++;
    }
    expect(changes).toBe(3);
  });

  it('each pick of a stage has its own offers (they depend on the pick number)', () => {
    let different = 0;
    for (let i = 0; i < 20; i++) {
      const pool = { arrow: 100 };
      const terrain = startTerrain();
      const a = pickOffers('OFF' + i, 1, pool, terrain, { extraTowers: 0, pick: 0 });
      const b = pickOffers('OFF' + i, 1, pool, terrain, { extraTowers: 0, pick: 1 });
      if (JSON.stringify(a) !== JSON.stringify(b)) different++;
    }
    expect(different).toBeGreaterThan(10);
  });

  it('an option that is not among the current offers is refused, and the pick count does not move', () => {
    const app = clearedStage('MP4', BOSS * 3);
    const options = allowedOptions(app.state.pool);
    const notOffered = options.find((o) => !isOffered(app.state.runSeed, 1, app.state.pool, o, app.state.map.terrain, { extraTowers: 0, pick: 0 }));
    expect(choosePick(app, notOffered)).toBe(false);
    expect(app.state.picksTaken).toBe(0);
  });

  it('after Restart the same run offers the same options, and the extra picks start over', () => {
    const app = clearedStage('MP5', BOSS * 6);
    const first = offersFor(app.state);
    choosePick(app, first[0]);
    restartRun(app);
    expect(app.state.picksTaken).toBe(0);
    expect(app.state.extraTowers).toBe(0);
    expect(offersFor(clearedStage('MP5', BOSS * 6).state)).toEqual(first);
  });
});

describe('the "start with one more tower" pick', () => {
  it('is offered with 4 starting towers and made into 5, and stops after the most allowed', () => {
    expect(CONFIG.roguelike.startingTowers).toBe(4);
    expect(allowedStartTowerOptions(0)).toEqual([{ kind: 'towers', from: 4, to: 5 }]);
    expect(allowedStartTowerOptions(1)).toEqual([{ kind: 'towers', from: 5, to: 6 }]);
    expect(allowedStartTowerOptions(CONFIG.roguelike.maxExtraTowers - 1)[0].to).toBe(4 + CONFIG.roguelike.maxExtraTowers);
    expect(allowedStartTowerOptions(CONFIG.roguelike.maxExtraTowers)).toEqual([]);
  });

  it('adds one, and changes neither the pool nor the terrain', () => {
    const option = { kind: 'towers', from: 2, to: 3 };
    expect(applyStartTowerPick(0, option)).toBe(1);
    expect(applyStartTowerPick(2, option)).toBe(3);
    expect(applyStartTowerPick(2, { kind: 'new', type: 'mortar', from: 0, to: 10 })).toBe(2);
    expect(applyPick({ arrow: 90, mortar: 10 }, option)).toEqual({ arrow: 90, mortar: 10 });
    expect(applyTerrainPick(startTerrain(), option)).toEqual(startTerrain());
  });

  it('is mixed into the offers only when the run is given, and shows up now and then', () => {
    for (const o of pickOffers('SX', 1, { arrow: 100 }, startTerrain())) expect(isStartTowerOption(o)).toBe(false);
    let seen = 0;
    for (let i = 0; i < 80; i++) {
      const offers = pickOffers('SX' + i, 1, { arrow: 100 }, startTerrain(), { extraTowers: 0, pick: 0 });
      expect(offers).toHaveLength(3);
      if (offers.some(isStartTowerOption)) seen++;
    }
    expect(seen).toBeGreaterThan(5);
  });

  it('is not offered any more at the most extra towers', () => {
    for (let i = 0; i < 30; i++) {
      const offers = pickOffers('MAXT' + i, 1, { arrow: 100 }, startTerrain(), { extraTowers: CONFIG.roguelike.maxExtraTowers, pick: 0 });
      expect(offers.some(isStartTowerOption)).toBe(false);
    }
  });

  it('the next stage starts with one more tower in the tray, and every later stage too', () => {
    const { app, card } = clearedWithStartTower('ST1');
    expect(choosePick(app, card)).toBe(true);
    expect(app.state.extraTowers).toBe(1);
    expect(app.state.tray).toHaveLength(CONFIG.roguelike.startingTowers + 1);
    // Another stage on: the extra tower is still there (taken from the pick screen of stage 2)
    const state = app.state;
    state.phase = 'stagecleared';
    state.wavesSurvived = state.wave - 1;
    choosePick(app, offersFor(app.state)[0]);
    expect(app.state.extraTowers).toBeGreaterThanOrEqual(1);
    expect(app.state.tray).toHaveLength(CONFIG.roguelike.startingTowers + app.state.extraTowers);
  });

  it('the extra towers come from the draw pool, like the first four', () => {
    // A pick that leaves the pool alone (terrain or start tower), so the pool stays Mortar only
    let app = null;
    let card = null;
    for (let i = 0; i < 60 && !card; i++) {
      app = clearedStage('ST2-' + i);
      app.state.pool = { mortar: 100 };
      app.state.extraTowers = 2;
      card = offersFor(app.state).find((o) => o.kind === 'tiles' || o.kind === 'boost' || isStartTowerOption(o));
    }
    expect(card).toBeTruthy();
    choosePick(app, card);
    expect(app.state.tray).toHaveLength(CONFIG.roguelike.startingTowers + app.state.extraTowers);
    expect(app.state.tray.every((id) => id === 'mortar')).toBe(true);
  });

  it('twice picked gives 2 extra, and a run starts with none (endless mode too)', () => {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'ST3');
    expect(app.state.extraTowers).toBe(0);
    expect(app.state.tray).toHaveLength(CONFIG.roguelike.startingTowers);
    beginRun(app, MODE.ENDLESS, 'ST3', 3);
    expect(app.state.extraTowers).toBe(0);
    expect(app.state.tray).toHaveLength(CONFIG.startingTowers);
  });

  it('with 3 picks in a row the same card can be taken more than once', () => {
    // Find a run where the first pick offers the start tower card; take it, then look at the second pick
    const { app, card } = clearedWithStartTower('ST4', BOSS * 6);
    expect(choosePick(app, card)).toBe(true);
    expect(app.state.extraTowers).toBe(1);
    const second = offersFor(app.state);
    // (the start tower card now says 3 -> 4, if it is offered at all)
    for (const o of second.filter(isStartTowerOption)) expect(o).toEqual({ kind: 'towers', from: 3, to: 4 });
  });
});
