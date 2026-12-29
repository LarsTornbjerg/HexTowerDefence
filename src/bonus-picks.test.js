// Tests for the "income" pick and for the extra picks the bonus wave can earn
// (roguelike mode). Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { startTerrain } from './grid.js';
import { startWave, step, bossHealth } from './combat.js';
import {
  allowedIncomeOptions, applyIncomePick, applyTerrainPick, allowedTerrainOptions, pickOffers, isOffered,
  picksFor, bonusProgress,
} from './picks.js';
import { MODE, createApp, beginRun, choosePick, offersFor, restartRun } from './run.js';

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

const isIncome = (option) => option.kind === 'income' && !option.rare;

// A cleared stage (with this bonus damage) whose first offers include an income card, with that card
function clearedWithIncome(prefix, damage = 0) {
  for (let i = 0; i < 80; i++) {
    const app = clearedStage(prefix + i, damage);
    const card = offersFor(app.state).find(isIncome);
    if (card) return { app, card };
  }
  throw new Error('no run offered an income card');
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

  it('every pick counts: three picks change the run three times', () => {
    const app = clearedStage('MP3', BOSS * 6);
    const run = () => JSON.stringify([app.state.map.terrain, app.state.incomePicks, app.state.damagePicks, app.state.extraCheckpoints, app.state.unlocked]);
    let changes = 0;
    for (let i = 0; i < 3; i++) {
      const before = run();
      choosePick(app, anyOption(app.state));
      // (after the last pick the state is the next stage, which carries everything over)
      if (before !== run()) changes++;
    }
    expect(changes).toBe(3);
  });

  it('each pick of a stage has its own offers (they depend on the pick number)', () => {
    let different = 0;
    for (let i = 0; i < 20; i++) {
      const a = pickOffers('OFF' + i, 1, startTerrain(), { pick: 0 });
      const b = pickOffers('OFF' + i, 1, startTerrain(), { pick: 1 });
      if (JSON.stringify(a) !== JSON.stringify(b)) different++;
    }
    expect(different).toBeGreaterThan(10);
  });

  it('an option that is not among the current offers is refused, and the pick count does not move', () => {
    const app = clearedStage('MP4', BOSS * 3);
    const offers = offersFor(app.state);
    const notOffered = allowedTerrainOptions(app.state.map.terrain).find((o) => !isOffered(offers, o));
    expect(choosePick(app, notOffered)).toBe(false);
    expect(app.state.picksTaken).toBe(0);
  });

  it('after Restart the same run offers the same options, and the extra picks start over', () => {
    const app = clearedStage('MP5', BOSS * 6);
    const first = offersFor(app.state);
    choosePick(app, first[0]);
    restartRun(app);
    expect(app.state.picksTaken).toBe(0);
    expect(app.state.incomePicks).toBe(0);
    expect(offersFor(clearedStage('MP5', BOSS * 6).state)).toEqual(first);
  });
});

describe('the "income" pick', () => {
  const { income, incomeStep, maxIncomePicks } = CONFIG.roguelike;

  it('takes the income from 15 to 17 and on, and stops after the most allowed', () => {
    expect([income, incomeStep]).toEqual([15, 2]);
    expect(allowedIncomeOptions(0)).toEqual([{ kind: 'income', from: 15, to: 17 }]);
    expect(allowedIncomeOptions(1)).toEqual([{ kind: 'income', from: 17, to: 19 }]);
    expect(allowedIncomeOptions(maxIncomePicks)).toEqual([]);
  });

  it('counts one pick, and changes no terrain', () => {
    const option = { kind: 'income', from: 15, to: 17 };
    expect(applyIncomePick(0, option)).toBe(1);
    expect(applyIncomePick(2, { kind: 'damage', from: 0, to: 10 })).toBe(2);
    expect(applyTerrainPick(startTerrain(), option)).toEqual(startTerrain());
  });

  it('is offered now and then, and not at the most', () => {
    let seen = 0;
    for (let i = 0; i < 80; i++) {
      if (pickOffers('SX' + i, 1, startTerrain(), {}).some(isIncome)) seen++;
      expect(pickOffers('SX' + i, 1, startTerrain(), { incomePicks: maxIncomePicks }).some(isIncome)).toBe(false);
    }
    expect(seen).toBeGreaterThan(5);
  });

  it('raises the gold of the next stage, and of every wave', () => {
    const { app, card } = clearedWithIncome('ST1');
    expect(choosePick(app, card)).toBe(true);
    expect(app.state.incomePicks).toBe(1);
    expect(app.state.gold).toBe(income + incomeStep);
    app.state.castleHp = 9999;
    startWave(app.state);
    for (let i = 0; i < 20000 && app.state.phase === 'enemy'; i++) step(app.state, 0.05);
    expect(app.state.gold).toBe(2 * (income + incomeStep));
  });
});
