// Tests for the roguelike picks (M7): the draw pool always adds up to 100%, the example run in the
// GDD, the options after each stage, and the same offers after Restart. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { createGameState } from './towers.js';
import { startWave, step } from './combat.js';
import { allowedOptions, pickOffers, applyPick, isOffered } from './picks.js';
import { MODE, createApp, beginRun, nextStage, choosePick, offersFor, restartRun } from './run.js';

// The game only offers Arrow now; these tests still cover the picks of every tower type
CONFIG.roguelike.pickTypes = ['arrow', 'mortar', 'buffing', 'stun', 'lure', 'water'];

const total = (pool) => Object.values(pool).reduce((sum, v) => sum + v, 0);

// Take the option for `type` from the options that are allowed with this pool
function take(pool, type) {
  return applyPick(pool, allowedOptions(pool).find((o) => o.type === type));
}

// A roguelike run that has just cleared its stage (see stages.test.js)
function clearedStage(seed = 'PK1') {
  const app = createApp();
  beginRun(app, MODE.ROGUELIKE, seed, 3);
  const state = app.state;
  state.wave = CONFIG.roguelike.stageWaves; // the boss wave
  state.wavesSurvived = state.wave - 1;
  state.castleHp = 15;
  // The boss wave and the bonus wave after it, which starts by itself (the stage is cleared after both)
  startWave(state);
  let ticks = 0;
  while (state.phase === 'enemy') {
    step(state, CONFIG.tick);
    if (++ticks > 60 * 60 * 10) throw new Error('wave never ended');
  }
  return app;
}

describe('the pool after a pick', () => {
  it('the example run in the GDD: Mortar, then Stun, then Mortar again', () => {
    let pool = { arrow: 100 };
    pool = take(pool, 'mortar');
    expect(pool).toEqual({ arrow: 90, mortar: 10 });
    pool = take(pool, 'stun');
    expect(pool).toEqual({ arrow: 81, mortar: 9, stun: 10 });
    pool = take(pool, 'mortar');
    expect(pool).toEqual({ arrow: 72, mortar: 19, stun: 9 });
  });

  it('always adds up to exactly 100, whatever is picked, many picks deep', () => {
    // Follow many different runs: every pick is chosen by a seeded shuffle of the offers
    for (let run = 0; run < 40; run++) {
      let pool = { ...CONFIG.roguelike.startPool };
      for (let stage = 1; stage <= 25; stage++) {
        const offers = pickOffers('RUN' + run, stage, pool);
        pool = applyPick(pool, offers[stage % offers.length]);
        expect(total(pool)).toBe(100);
        for (const v of Object.values(pool)) expect(v).toBeGreaterThan(0);
      }
    }
  });

  it('a new tower joins at 10% and the others share the rest in proportion', () => {
    expect(take({ arrow: 100 }, 'lure')).toEqual({ arrow: 90, lure: 10 });
    // 60/40 shrinks to 54/36
    expect(take({ arrow: 60, mortar: 40 }, 'water')).toEqual({ arrow: 54, mortar: 36, water: 10 });
  });

  it('a tower in the pool gains 10 points and never goes above 100%', () => {
    expect(take({ arrow: 60, mortar: 40 }, 'arrow')).toEqual({ arrow: 70, mortar: 30 });
    // 95% would become 105%: it stops at 100% and the rest leave the pool
    expect(applyPick({ arrow: 95, mortar: 5 }, { kind: 'more', type: 'arrow', from: 95, to: 100 })).toEqual({ arrow: 100 });
  });

  it('does not change the pool it is given', () => {
    const pool = { arrow: 100 };
    take(pool, 'mortar');
    expect(pool).toEqual({ arrow: 100 });
  });
});

describe('the options', () => {
  it('the first pick is three new towers, all different and never Arrow or Frost', () => {
    const offers = pickOffers('PK2', 1, { arrow: 100 });
    expect(offers).toHaveLength(3);
    expect(offers.every((o) => o.kind === 'new' && o.from === 0 && o.to === 10)).toBe(true);
    const types = offers.map((o) => o.type);
    expect(new Set(types).size).toBe(3);
    expect(types).not.toContain('arrow');
    expect(types).not.toContain('frost');
  });

  it('Arrow, Mortar, Buffing, Stun, Lure and Water can all be offered, and Frost never', () => {
    const seen = new Set();
    for (let run = 0; run < 100; run++) {
      for (const o of pickOffers('SEEN' + run, 1, { arrow: 100 })) seen.add(o.type);
      for (const o of pickOffers('SEEN' + run, 2, { arrow: 50, mortar: 50 })) seen.add(o.type);
    }
    expect([...seen].sort()).toEqual(['arrow', 'buffing', 'lure', 'mortar', 'stun', 'water']);
  });

  it('a type at 100% is not offered as "more often", and a type in the pool is not offered as new', () => {
    const options = allowedOptions({ arrow: 100 });
    expect(options.find((o) => o.type === 'arrow')).toBeUndefined();
    const later = allowedOptions({ arrow: 90, mortar: 10 });
    expect(later.find((o) => o.type === 'arrow')).toEqual({ kind: 'more', type: 'arrow', from: 90, to: 100 });
    expect(later.find((o) => o.type === 'mortar')).toEqual({ kind: 'more', type: 'mortar', from: 10, to: 20 });
    expect(later.find((o) => o.type === 'stun')).toEqual({ kind: 'new', type: 'stun', from: 0, to: 10 });
  });

  it('the same run, stage and pool always give the same options; another stage or run does not', () => {
    const pool = { arrow: 90, mortar: 10 };
    expect(pickOffers('PK3', 2, pool)).toEqual(pickOffers('PK3', 2, pool));
    const others = [pickOffers('PK3', 3, pool), pickOffers('PK4', 2, pool), pickOffers('PK5', 2, pool)];
    expect(others.some((o) => JSON.stringify(o) !== JSON.stringify(pickOffers('PK3', 2, pool)))).toBe(true);
  });

  it('only an offered option is accepted', () => {
    const offers = pickOffers('PK6', 1, { arrow: 100 });
    expect(isOffered('PK6', 1, { arrow: 100 }, offers[0])).toBe(true);
    expect(isOffered('PK6', 1, { arrow: 100 }, { kind: 'new', type: 'frost', from: 0, to: 10 })).toBe(false);
  });
});

describe('taking a pick', () => {
  it('shows no options before the stage is cleared, or in endless mode', () => {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'PK7');
    expect(offersFor(app.state)).toEqual([]);
    expect(choosePick(app, { kind: 'new', type: 'mortar', from: 0, to: 10 })).toBe(false);
    beginRun(app, MODE.ENDLESS, 'PK7', 3);
    expect(offersFor(app.state)).toEqual([]);
  });

  it('a cleared stage offers 3 options, and the pick changes the pool and starts the next stage', () => {
    const app = clearedStage('PK8');
    const offers = offersFor(app.state);
    const hp = app.state.castleHp; // the boss walked in, so this is below 15
    expect(offers).toHaveLength(3);
    // (the offers mix towers and terrain: take a tower here, terrain picks are in terrain-picks.test.js)
    const tower = allowedOptions(app.state.pool).find((o) => isOffered('PK8', 1, app.state.pool, o, app.state.map.terrain));
    expect(choosePick(app, tower)).toBe(true);
    expect(app.state.stage).toBe(2);
    expect(app.state.phase).toBe('build');
    expect(app.state.pool).toEqual({ arrow: 90, [tower.type]: 10 });
    expect(app.state.castleHp).toBe(hp); // still carried over
  });

  it('refuses an option that was not offered, and keeps the stage waiting', () => {
    const app = clearedStage('PK9');
    const notOffered = allowedOptions(app.state.pool).find((o) => !isOffered('PK9', 1, app.state.pool, o, app.state.map.terrain));
    expect(choosePick(app, notOffered)).toBe(false);
    expect(app.state.phase).toBe('stagecleared');
    expect(app.state.pool).toEqual({ arrow: 100 });
  });

  it('cannot be taken twice (the stage has moved on)', () => {
    const app = clearedStage('PK10');
    const offers = offersFor(app.state);
    choosePick(app, offers[0]);
    expect(choosePick(app, offers[0])).toBe(false);
    expect(app.state.stage).toBe(2);
  });

  it('after Restart the same run offers the same options', () => {
    const app = clearedStage('PK11');
    const first = offersFor(app.state);
    restartRun(app);
    expect(app.state.pool).toEqual({ arrow: 100 });
    const again = clearedStage('PK11');
    expect(offersFor(again.state)).toEqual(first);
  });
});

describe('the towers drawn from the pool', () => {
  it('the starting towers of a new stage come from the pool, the same way every time', () => {
    const app = clearedStage('PK12');
    app.state.pool = { mortar: 50, stun: 50 }; // no Arrow at all
    nextStage(app);
    expect(app.state.tray).toHaveLength(CONFIG.roguelike.startingTowers);
    expect(app.state.tray.every((id) => id === 'mortar' || id === 'stun')).toBe(true);
    const tray = [...app.state.tray];
    const again = clearedStage('PK12');
    again.state.pool = { mortar: 50, stun: 50 };
    nextStage(again);
    expect(again.state.tray).toEqual(tray);
  });

  it('the starting towers differ between stages when the pool is mixed', () => {
    const trays = new Set();
    for (let run = 0; run < 30; run++) {
      const app = clearedStage('MIX' + run);
      app.state.pool = { arrow: 50, mortar: 50 };
      nextStage(app);
      trays.add(app.state.tray.join());
    }
    expect(trays.size).toBeGreaterThan(1);
  });

  it('a new state with the starting pool starts with 3 Arrow towers, endless mode with 2', () => {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'PK13');
    expect(app.state.tray).toEqual(['arrow', 'arrow', 'arrow']);
    beginRun(app, MODE.ENDLESS, 'PK13', 3);
    expect(app.state.tray).toEqual(['arrow', 'arrow']);
  });

  it('the towers after each wave are drawn from the pool with a pick in it', () => {
    const app = createApp();
    beginRun(app, MODE.ROGUELIKE, 'PK14');
    const state = app.state;
    state.pool = { arrow: 50, buffing: 50 };
    state.castleHp = 9999;
    const seen = new Set();
    for (let i = 0; i < 9; i++) {
      startWave(state);
      let ticks = 0;
      while (state.phase === 'enemy') {
        step(state, CONFIG.tick);
        if (++ticks > 60 * 60 * 10) throw new Error('wave never ended');
      }
      for (const id of state.tray) seen.add(id);
    }
    expect([...seen].sort()).toEqual(['arrow', 'buffing']);
  });

  it('createGameState without a pool (endless) never draws starting towers from one', () => {
    const app = createApp();
    beginRun(app, MODE.ENDLESS, 'PK15', 2);
    expect(createGameState(app.state.map, 'endless').pool).toBeNull();
  });
});
