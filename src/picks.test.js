// Tests for the rare cards: now and then the pick screen offers new tower types
// and checkpoints instead of the normal cards. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { startWave, step } from './combat.js';
import {
  pickOffers, lockedTypes, applyUnlockPick, isRareOption, doubleOptions, legendaryOptions, allowedIncomeOptions, allowedDamageOptions,
  applyIncomePick, applyDamagePick,
} from './picks.js';
import { startTerrain } from './grid.js';
import { createApp, beginRun, choosePick, offersFor, restartRun } from './run.js';

// A roguelike run that has just cleared its stage (see stages.test.js)
function clearedStage(seed = 'PK1', stage = 1) {
  const app = createApp();
  beginRun(app, seed);
  const state = app.state;
  state.stage = stage; // pretend the run is already at this stage
  state.wave = CONFIG.roguelike.stageWaves; // the boss wave
  state.wavesSurvived = state.wave - 1;
  state.castleHp = 1000;
  // The boss wave and the bonus wave after it, which starts by itself (the stage is cleared after both)
  startWave(state);
  let ticks = 0;
  while (state.phase === 'enemy') {
    step(state, CONFIG.tick);
    if (++ticks > 60 * 60 * 10) throw new Error('wave never ended');
  }
  return app;
}

const ALL = ['mortar', 'buffing', 'stun'];
const cardsFor = (i, run = {}) => pickOffers('RARE' + i, 1, startTerrain(), run);

// A cleared stage whose cards include one of this kind
function offering(kind) {
  for (let i = 0; i < 200; i++) {
    const app = clearedStage('OF' + i);
    const card = offersFor(app.state).find((o) => o.kind === kind);
    if (card) return { app, card, seed: 'OF' + i };
  }
  throw new Error('no run offered a ' + kind + ' card');
}

describe('the rare bucket', () => {
  it('is used for about 25% of the offers, and then all 3 cards are rare', () => {
    let rare = 0;
    for (let i = 0; i < 2000; i++) {
      const cards = cardsFor(i);
      expect(cards).toHaveLength(3);
      const count = cards.filter(isRareOption).length;
      expect([0, 3]).toContain(count);
      if (count) rare++;
    }
    expect(rare / 2000).toBeGreaterThan(0.21);
    expect(rare / 2000).toBeLessThan(0.29);
  });

  it('holds Mortar, Buffing, Stun, the checkpoint and double cards, never Lure, Water or Frost', () => {
    const seen = new Set();
    for (let i = 0; i < 400; i++) {
      for (const o of cardsFor(i).filter(isRareOption)) seen.add(o.rare ? 'double ' + o.kind : o.type || o.kind);
    }
    expect([...seen].sort()).toEqual([
      'buffing', 'checkpoint', 'double damage', 'double income', 'double tiles', 'mortar', 'stun',
    ]);
  });

  it('fills with normal cards when fewer than 3 rare ones are left', () => {
    // Everything at its limit: only the double income and damage cards are left (they have none)
    const { maxTiles, maxBoost, maxExtraRocks, maxExtraCheckpoints } = CONFIG.roguelike;
    const full = {
      counts: { buff: maxTiles, water: maxTiles, lava: maxTiles },
      boost: { buff: maxBoost, water: maxBoost, lava: maxBoost },
      rocks: maxExtraRocks,
    };
    const run = { unlocked: ['arrow', ...ALL], extraCheckpoints: maxExtraCheckpoints };
    let rare = 0;
    for (let i = 0; i < 100; i++) {
      const cards = pickOffers('FULL' + i, 1, full, run);
      expect(cards.filter((o) => !o.rare && !o.legendary).map((o) => o.kind)).not.toContain('tiles');
      expect(cards).toHaveLength(3);
      if (cards.some(isRareOption)) rare++;
    }
    expect(rare).toBeGreaterThan(0);
  });
});

describe('the double cards', () => {
  it('are tiles, income and damage only, and only while both steps fit', () => {
    const { maxTiles } = CONFIG.roguelike;
    const normal = [
      { kind: 'tiles', terrain: 'water', from: 1, to: 2 },
      { kind: 'tiles', terrain: 'lava', from: maxTiles - 1, to: maxTiles },
      ...allowedIncomeOptions(0),
      { kind: 'boost', terrain: 'lava', from: 0, to: 1 },
      { kind: 'rocks', terrain: 'rock', from: 0, to: 3 },
      ...allowedDamageOptions(1),
    ];
    expect(doubleOptions(normal)).toEqual([
      { kind: 'tiles', terrain: 'water', from: 1, to: 3, rare: true },
      { kind: 'income', from: 15, to: 19, rare: true },
      { kind: 'damage', from: 10, to: 30, rare: true },
    ]);
  });

  it('count as two picks of income or damage', () => {
    expect(applyIncomePick(1, { kind: 'income', from: 17, to: 21, rare: true })).toBe(3);
    expect(applyDamagePick(1, { kind: 'damage', from: 10, to: 30, rare: true })).toBe(3);
  });

  it('give double when taken in a run', () => {
    let done = false;
    for (let i = 0; i < 200 && !done; i++) {
      const app = clearedStage('DB' + i);
      const card = offersFor(app.state).find((o) => o.rare && o.kind === 'income');
      if (!card) continue;
      expect(choosePick(app, card)).toBe(true);
      expect(app.state.gold).toBe(CONFIG.roguelike.income + 2 * CONFIG.roguelike.incomeStep);
      done = true;
    }
    expect(done).toBe(true);
  });
});

describe('the legendary cards', () => {
  it('go five steps, and only when all of them fit under the limit', () => {
    const normal = [
      { kind: 'tiles', terrain: 'water', from: 3, to: 4 },
      { kind: 'tiles', terrain: 'lava', from: 4, to: 5 },
      { kind: 'boost', terrain: 'buff', from: 0, to: 1 },
      { kind: 'boost', terrain: 'water', from: 0, to: 1 },
      { kind: 'boost', terrain: 'lava', from: 2, to: 3 },
      { kind: 'rocks', terrain: 'rock', from: 0, to: 3 },
      { kind: 'income', from: 35, to: 37 },
      { kind: 'damage', from: 10, to: 20 },
    ];
    expect(legendaryOptions(normal)).toEqual([
      { kind: 'tiles', terrain: 'water', from: 3, to: 8, legendary: true },
      { kind: 'boost', terrain: 'lava', from: 2, to: 7, legendary: true },
      { kind: 'income', from: 35, to: 45, legendary: true },
      { kind: 'damage', from: 10, to: 60, legendary: true },
    ]);
  });

  it('are offered about 1 time in 100, three at a time', () => {
    let seen = 0;
    for (let i = 0; i < 3000; i++) {
      const cards = pickOffers('LEG' + i, 1, startTerrain());
      if (!cards.some((o) => o.legendary)) continue;
      seen++;
      expect(cards.every((o) => o.legendary)).toBe(true);
    }
    expect(seen).toBeGreaterThan(10);
    expect(seen).toBeLessThan(60);
  });
});

describe('unlocking a tower in a run', () => {
  it('adds one type, without changing the list given', () => {
    const unlocked = ['arrow'];
    expect(lockedTypes(unlocked)).toEqual(ALL);
    expect(applyUnlockPick(unlocked, { kind: 'unlock', type: 'stun' })).toEqual(['arrow', 'stun']);
    expect(unlocked).toEqual(['arrow']);
  });

  it('counts as the pick of the stage, and the tower stays', () => {
    const { app, card } = offering('unlock');
    expect(choosePick(app, card)).toBe(true);
    expect(app.state.stage).toBe(2);
    expect(app.state.unlocked).toEqual(['arrow', card.type]);
  });

  it('refuses a tower that is not offered', () => {
    const app = clearedStage('PK4');
    expect(choosePick(app, { kind: 'unlock', type: 'lure' })).toBe(false);
    expect(app.state.phase).toBe('stagecleared');
  });

  it('is forgotten after Restart, and the same run offers the same cards', () => {
    const { app, card, seed } = offering('unlock');
    const first = offersFor(app.state);
    choosePick(app, card);
    restartRun(app);
    expect(app.state.unlocked).toEqual(['arrow']);
    expect(offersFor(clearedStage(seed).state)).toEqual(first);
  });

});
