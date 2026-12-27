// Tests for the card changes in roguelike mode: no tower variants, the "tower damage" card and the
// "checkpoint" card.
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { startWave, step } from './combat.js';
import {
  pickOffers, applyPick, allowedOptions, allowedDamageOptions, allowedCheckpointOptions, damageBonusFactor,
} from './picks.js';
import { startTerrain, tileIndex } from './grid.js';
import { MODE, createApp, beginRun, choosePick, offersFor, restartRun, nextStage } from './run.js';

const RUN = { extraTowers: 0, damagePicks: 0, extraCheckpoints: 0, pick: 0 };

// A roguelike run whose stage counts as cleared, with an offer of this kind on the pick screen
function offering(kind) {
  for (let i = 0; i < 100; i++) {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'UP' + i);
    app.state.phase = 'stagecleared';
    const card = offersFor(app.state).find((o) => o.kind === kind);
    if (card) return { app, card };
  }
  throw new Error('no run offered a ' + kind + ' card');
}

// The damage the first shot of one Arrow tower does in the first wave
function firstShot(damagePicks) {
  const app = createApp();
  beginRun(app, MODE.ROGUELIKE, 'DMG');
  const state = app.state;
  state.damagePicks = damagePicks;
  startWave(state);
  step(state, CONFIG.tick);
  const enemy = state.enemies[0];
  const at = state.routes[0].route[0];
  state.towers.set(tileIndex(at.col, at.row), 'arrow');
  const before = enemy.hp;
  for (let i = 0; i < 60 && enemy.hp === before; i++) step(state, CONFIG.tick);
  return before - enemy.hp;
}

describe('no tower variants', () => {
  it('never offers Mortar, Buffing, Stun, Lure, Water or Frost', () => {
    expect(allowedOptions({ arrow: 100 })).toEqual([]);
    for (let i = 0; i < 100; i++) {
      const offers = pickOffers('NV' + i, 1, { arrow: 100 }, startTerrain(), RUN);
      expect(offers).toHaveLength(CONFIG.roguelike.offers);
      for (const o of offers) expect(o.type).toBeUndefined();
    }
  });
});

describe('the tower damage card', () => {
  it('adds 10% per pick, with no limit', () => {
    expect(allowedDamageOptions(0)).toEqual([{ kind: 'damage', from: 0, to: 10 }]);
    expect(allowedDamageOptions(20)).toEqual([{ kind: 'damage', from: 200, to: 210 }]);
    expect(damageBonusFactor(2)).toBeCloseTo(1.2);
  });

  it('makes an Arrow do 10, then 11, then 12 damage', () => {
    expect(firstShot(0)).toBeCloseTo(10);
    expect(firstShot(1)).toBeCloseTo(11);
    expect(firstShot(2)).toBeCloseTo(12);
  });

  it('lasts for the rest of the run and is gone after Restart', () => {
    const { app, card } = offering('damage');
    expect(choosePick(app, card)).toBe(true);
    expect(app.state.damagePicks).toBe(1);
    expect(app.state.pool).toEqual({ arrow: 100 });
    app.state.phase = 'stagecleared';
    nextStage(app);
    expect(app.state.damagePicks).toBe(1);
    restartRun(app);
    expect(app.state.damagePicks).toBe(0);
  });
});

describe('the checkpoint card', () => {
  const count = (state) => (state.map.checkpoints || []).length;

  it('can be taken until every map has 4 checkpoints', () => {
    expect(allowedCheckpointOptions(0)).toEqual([{ kind: 'checkpoint', from: 1, to: 2 }]);
    expect(allowedCheckpointOptions(2)).toEqual([{ kind: 'checkpoint', from: 3, to: 4 }]);
    expect(allowedCheckpointOptions(3)).toEqual([]);
    expect(applyPick({ arrow: 100 }, allowedCheckpointOptions(0)[0])).toEqual({ arrow: 100 });
  });

  it('puts one more checkpoint on every later map, and every route walks over them all', () => {
    const { app, card } = offering('checkpoint');
    expect(count(app.state)).toBe(1);
    expect(choosePick(app, card)).toBe(true);
    for (let stage = 2; stage <= 4; stage++) {
      expect(app.state.stage).toBe(stage);
      expect(count(app.state)).toBe(2);
      for (const { route } of app.state.routes) {
        const walked = new Set(route.map((t) => tileIndex(t.col, t.row)));
        for (const c of app.state.map.checkpoints) expect(walked.has(tileIndex(c.col, c.row))).toBe(true);
      }
      app.state.phase = 'stagecleared';
      nextStage(app);
    }
  });

  it('works with the most checkpoints', () => {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'CPMAX');
    for (let i = 0; i < 10; i++) {
      app.state.extraCheckpoints = CONFIG.roguelike.maxExtraCheckpoints;
      app.state.phase = 'stagecleared';
      nextStage(app);
      expect(count(app.state)).toBe(4);
    }
  });
});
