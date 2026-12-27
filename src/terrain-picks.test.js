// Tests for the terrain picks (roguelike mode): the maps start with 1 buff, 1 water and 1 lava
// tile, the pick screen can add one more tile of each, and can make each terrain stronger.
// Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, startTerrain, boostOf, buffRangeBonus, walkSeconds, lavaDamagePerSecond, tileDescription } from './grid.js';
import { generateMap, validateMap } from './generator.js';
import { createGameState, towerRange } from './towers.js';
import { startWave, step } from './combat.js';
import {
  allowedOptions, allowedTerrainOptions, applyPick, applyTerrainPick, pickOffers, isOffered,
  isTerrainOption, describeTerrainOption,
} from './picks.js';
import { MODE, createApp, beginRun, choosePick, offersFor, restartRun, nextStage } from './run.js';

// How many tiles of one terrain a map has
// The game only offers Arrow now; these tests still cover the picks of every tower type
CONFIG.roguelike.pickTypes = ['arrow', 'mortar', 'buffing', 'stun', 'lure', 'water'];

function count(map, type) {
  return map.tiles.flat().filter((t) => t === type).length;
}

// A roguelike run that has just cleared its stage (the last wave and the bonus wave are over)
function clearedStage(seed) {
  const app = createApp();
  beginRun(app, MODE.ROGUELIKE, seed, 3);
  const state = app.state;
  state.wave = CONFIG.roguelike.stageWaves;
  state.wavesSurvived = state.wave - 1;
  state.castleHp = 15;
  startWave(state);
  let ticks = 0;
  while (state.phase === 'enemy') {
    step(state, CONFIG.tick);
    if (++ticks > 60 * 60 * 10) throw new Error('wave never ended');
  }
  return app;
}

// Clear stages one after another, taking the first terrain option offered each time (and a tower
// option when none is offered). Returns the app after `stages` stages.
function playStages(seed, stages, chooser) {
  let app = clearedStage(seed);
  for (let i = 0; i < stages; i++) {
    const offers = offersFor(app.state);
    expect(choosePick(app, chooser(offers))).toBe(true);
    if (i < stages - 1) {
      // Skip the fight: the next stage counts as cleared at once
      const state = app.state;
      state.phase = 'stagecleared';
      state.wavesSurvived = state.wave - 1;
    }
  }
  return app;
}

describe('maps with an exact number of tiles', () => {
  it('a roguelike run starts with exactly 1 buff, 1 water and 1 lava tile', () => {
    expect(CONFIG.roguelike.startTiles).toEqual({ buff: 1, water: 1, lava: 1 });
    for (let i = 0; i < 25; i++) {
      const app = createApp();
      beginRun(app, MODE.ROGUELIKE, 'TP' + i);
      const map = app.state.map;
      expect(count(map, TILE.BUFF)).toBe(1);
      expect(count(map, TILE.WATER)).toBe(1);
      expect(count(map, TILE.LAVA)).toBe(1);
    }
  });

  it('endless mode keeps its random share of terrain, and no terrain strength', () => {
    const app = createApp();
    beginRun(app, MODE.ENDLESS, 'TPE', 3);
    expect(app.state.map.terrain).toBeUndefined();
    expect(count(app.state.map, TILE.WATER)).toBeGreaterThan(1);
    expect(buffRangeBonus(app.state.map)).toBe(CONFIG.tower.buffRangeBonus);
  });

  it('works for any number from 1 up to the most allowed, and the map is still valid', () => {
    const most = CONFIG.roguelike.maxTiles;
    for (let i = 0; i < 12; i++) {
      for (const n of [1, 2, 4, most]) {
        const counts = { buff: n, water: most + 1 - n, lava: n };
        const map = generateMap('MAX' + i, counts);
        expect(count(map, TILE.BUFF)).toBe(n);
        expect(count(map, TILE.WATER)).toBe(most + 1 - n);
        expect(count(map, TILE.LAVA)).toBe(n);
        expect(validateMap(map, counts)).toEqual([]);
      }
    }
  });

  it('a map with all three terrains at the most still makes a map', () => {
    const most = CONFIG.roguelike.maxTiles;
    for (let i = 0; i < 20; i++) {
      const counts = { buff: most, water: most, lava: most };
      expect(validateMap(generateMap('FULL' + i, counts), counts)).toEqual([]);
    }
  });

  it('the same seed and counts give the same map', () => {
    const counts = { buff: 3, water: 2, lava: 4 };
    expect(generateMap('SAME', counts).tiles).toEqual(generateMap('SAME', counts).tiles);
  });
});

describe('the terrain options', () => {
  it('at the start there is "one more tile" and "stronger" for each of buff, water and lava', () => {
    const options = allowedTerrainOptions(startTerrain());
    expect(options).toHaveLength(7); // the six below, and more rocks;
    expect(options).toContainEqual({ kind: 'tiles', terrain: 'water', from: 1, to: 2 });
    expect(options).toContainEqual({ kind: 'boost', terrain: 'lava', from: 0, to: 1 });
    expect(options.every(isTerrainOption)).toBe(true);
  });

  it('a terrain at the most tiles, or at the highest strength, is no longer offered', () => {
    const terrain = startTerrain();
    terrain.counts.buff = CONFIG.roguelike.maxTiles;
    terrain.boost.lava = CONFIG.roguelike.maxBoost;
    const options = allowedTerrainOptions(terrain);
    expect(options.find((o) => o.kind === 'tiles' && o.terrain === 'buff')).toBeUndefined();
    expect(options.find((o) => o.kind === 'boost' && o.terrain === 'lava')).toBeUndefined();
    expect(options).toHaveLength(5);
  });

  it('taking one changes only that count or level, and never the terrain you gave', () => {
    const terrain = startTerrain();
    const more = applyTerrainPick(terrain, { kind: 'tiles', terrain: 'water', from: 1, to: 2 });
    expect(more.counts).toEqual({ buff: 1, water: 2, lava: 1 });
    expect(more.boost).toEqual({ buff: 0, water: 0, lava: 0 });
    const stronger = applyTerrainPick(more, { kind: 'boost', terrain: 'lava', from: 0, to: 1 });
    expect(stronger.counts).toEqual({ buff: 1, water: 2, lava: 1 });
    expect(stronger.boost).toEqual({ buff: 0, water: 0, lava: 1 });
    expect(terrain).toEqual(startTerrain());
  });

  it('a terrain option leaves the draw pool alone, and a tower option leaves the terrain alone', () => {
    const pool = { arrow: 90, mortar: 10 };
    expect(applyPick(pool, { kind: 'tiles', terrain: 'buff', from: 1, to: 2 })).toEqual(pool);
    const tower = allowedOptions(pool)[0];
    expect(applyTerrainPick(startTerrain(), tower)).toEqual(startTerrain());
  });

  it('they are mixed in with the tower options: 3 offers, towers and terrain both show up', () => {
    const pool = { arrow: 100 };
    let towers = 0;
    let terrain = 0;
    for (let run = 0; run < 60; run++) {
      const offers = pickOffers('MIX' + run, 1, pool, startTerrain());
      expect(offers).toHaveLength(3);
      for (const o of offers) (isTerrainOption(o) ? terrain++ : towers++);
    }
    expect(towers).toBeGreaterThan(0);
    expect(terrain).toBeGreaterThan(0);
  });

  it('without terrain only towers are offered (the old behaviour)', () => {
    for (const o of pickOffers('OLD', 1, { arrow: 100 })) expect(isTerrainOption(o)).toBe(false);
  });

  it('is offered only when it is among the offers', () => {
    const pool = { arrow: 100 };
    const terrain = startTerrain();
    const offers = pickOffers('OFF', 1, pool, terrain);
    expect(offers.every((o) => isOffered('OFF', 1, pool, o, terrain))).toBe(true);
    const notOffered = [...allowedOptions(pool), ...allowedTerrainOptions(terrain)].find((o) => !isOffered('OFF', 1, pool, o, terrain));
    expect(notOffered).toBeDefined();
    expect(isOffered('OFF', 1, pool, { kind: 'tiles', terrain: 'water', from: 1, to: 9 }, terrain)).toBe(false);
  });

  it('has a card text with the numbers before and after', () => {
    expect(describeTerrainOption({ kind: 'tiles', terrain: 'water', from: 1, to: 2 }).title).toBe('Water tiles 1 \u2192 2');
    expect(describeTerrainOption({ kind: 'boost', terrain: 'lava', from: 0, to: 1 }).title).toBe('Lava 10 \u2192 20 damage/s');
    expect(describeTerrainOption({ kind: 'boost', terrain: 'water', from: 1, to: 2 }).title).toBe('Water 3 \u2192 4 s per tile');
    expect(describeTerrainOption({ kind: 'boost', terrain: 'buff', from: 0, to: 1 }).title).toBe('Buff range +1 \u2192 +2');
  });
});

describe('taking a terrain pick in a run', () => {
  const tilePick = (offers) => offers.find((o) => o.kind === 'tiles') || offers.find(isTerrainOption);

  it('"more tiles" gives the next stage one more of that terrain, and keeps the pool', () => {
    // Find a run whose first offers include a "more tiles" card
    let app = null;
    let pick = null;
    for (let i = 0; i < 40 && !pick; i++) {
      app = clearedStage('MORE' + i);
      pick = offersFor(app.state).find((o) => o.kind === 'tiles');
    }
    expect(pick).toBeTruthy();
    const pool = { ...app.state.pool };
    expect(choosePick(app, pick)).toBe(true);
    expect(app.state.stage).toBe(2);
    expect(app.state.pool).toEqual(pool);
    const wanted = { buff: 1, water: 1, lava: 1 };
    wanted[pick.terrain] = 2;
    for (const id of ['buff', 'water', 'lava']) expect(count(app.state.map, id)).toBe(wanted[id]);
    expect(app.state.map.terrain.counts).toEqual(wanted);
  });

  it('"stronger" keeps the same number of tiles and makes the next stage\'s terrain stronger', () => {
    let app = null;
    let pick = null;
    for (let i = 0; i < 40 && !pick; i++) {
      app = clearedStage('STRONG' + i);
      pick = offersFor(app.state).find((o) => o.kind === 'boost');
    }
    expect(pick).toBeTruthy();
    expect(choosePick(app, pick)).toBe(true);
    expect(app.state.map.terrain.counts).toEqual({ buff: 1, water: 1, lava: 1 });
    expect(boostOf(app.state.map, pick.terrain)).toBe(1);
    for (const id of ['buff', 'water', 'lava']) if (id !== pick.terrain) expect(boostOf(app.state.map, id)).toBe(0);
  });

  it('terrain picks add up over several stages', () => {
    // Always take a terrain card when there is one (else the first card); try a few runs
    let best = 0;
    for (let i = 0; i < 6; i++) {
      const app = playStages('ADD' + i, 4, (offers) => tilePick(offers) || offers[0]);
      const t = app.state.map.terrain;
      const taken = Object.values(t.counts).reduce((a, b) => a + b, 0) - 3 + Object.values(t.boost).reduce((a, b) => a + b, 0);
      best = Math.max(best, taken);
      // every tile on the map is what the run asks for
      for (const id of ['buff', 'water', 'lava']) expect(count(app.state.map, id)).toBe(t.counts[id]);
    }
    expect(best).toBeGreaterThanOrEqual(3);
  });

  it('Restart goes back to 1 buff, 1 water, 1 lava and no strength', () => {
    const app = clearedStage('RST1');
    const pick = offersFor(app.state).find(isTerrainOption);
    if (pick) choosePick(app, pick);
    restartRun(app);
    expect(app.state.map.terrain).toEqual(startTerrain());
    expect(count(app.state.map, TILE.WATER)).toBe(1);
  });

  it('the same run and the same picks always give the same maps', () => {
    const a = clearedStage('SAMEP');
    const b = clearedStage('SAMEP');
    const pick = offersFor(a.state)[0];
    choosePick(a, pick);
    choosePick(b, offersFor(b.state)[0]);
    expect(b.state.map.tiles).toEqual(a.state.map.tiles);
  });
});

// A plain 7 x 12 map with `terrain` set (the strength levels) and one row changed
function makeState(boost, change) {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  if (change) change(tiles);
  const map = {
    tiles,
    castle: { col: 3, row: 11 },
    spawns: [{ col: 3, row: 0 }],
    terrain: { counts: { buff: 1, water: 1, lava: 1 }, boost: { buff: 0, water: 0, lava: 0, ...boost } },
  };
  return createGameState(map);
}

function run(state, seconds) {
  const ticks = Math.round(seconds / CONFIG.tick);
  for (let i = 0; i < ticks; i++) step(state, CONFIG.tick);
}

describe('what the strength levels do', () => {
  it('the numbers: 1 / 2 s / 10 per second at the start, then +1 range, +1 s and +10 per level', () => {
    const none = makeState({}).map;
    expect(buffRangeBonus(none)).toBe(1);
    expect(walkSeconds(none, TILE.WATER)).toBe(2);
    expect(lavaDamagePerSecond(none)).toBe(10);
    const strong = makeState({ buff: 2, water: 2, lava: 2 }).map;
    expect(buffRangeBonus(strong)).toBe(3);
    expect(walkSeconds(strong, TILE.WATER)).toBe(4);
    expect(lavaDamagePerSecond(strong)).toBe(30);
    // other terrain is not touched
    expect(walkSeconds(strong, TILE.NORMAL)).toBe(CONFIG.walkTime.normal);
    expect(walkSeconds(strong, TILE.LAVA)).toBe(CONFIG.walkTime.lava);
  });

  it('a tower on a buff tile reaches further, the Lure still does not', () => {
    const state = makeState({ buff: 1 }, (t) => { t[5][3] = TILE.BUFF; });
    expect(towerRange(state.map, 3, 5, 'arrow')).toBe(CONFIG.towerTypes.arrow.range + 2);
    expect(towerRange(state.map, 3, 5, 'lure')).toBe(CONFIG.towerTypes.lure.lure.radius);
    // a tile that is not buff does not get it
    expect(towerRange(state.map, 2, 5, 'arrow')).toBe(CONFIG.towerTypes.arrow.range);
  });

  it('lava hurts more', () => {
    const damage = (boost) => {
      const state = makeState(boost, (t) => t[2].fill(TILE.LAVA)); // the route cannot go around
      state.wave = 8; // a Grunt with enough health to survive 30 damage
      startWave(state);
      run(state, 5);
      const grunt = state.enemies[0];
      return grunt.maxHp - grunt.hp;
    };
    expect(damage({})).toBeCloseTo(10, 0);
    expect(damage({ lava: 1 })).toBeCloseTo(20, 0);
    expect(damage({ lava: 2 })).toBeCloseTo(30, 0);
  });

  it('water slows Grunts more: each level adds one second to a water tile', () => {
    // Seconds until the first Grunt reaches the castle, with a whole row of water on its way
    const arrival = (boost) => {
      const state = makeState(boost, (t) => t[5].fill(TILE.WATER));
      startWave(state);
      let ticks = 0;
      while (state.castleHp === CONFIG.castleHp && ticks < 60 * 120) {
        step(state, CONFIG.tick);
        ticks++;
      }
      return ticks * CONFIG.tick;
    };
    const base = arrival({});
    expect(arrival({ water: 1 }) - base).toBeCloseTo(1, 0);
    expect(arrival({ water: 3 }) - base).toBeCloseTo(3, 0);
  });

  it('the tile descriptions show the current numbers', () => {
    const strong = makeState({ buff: 1, water: 1, lava: 1 }).map;
    expect(tileDescription(TILE.LAVA, strong)).toContain('20 damage');
    expect(tileDescription(TILE.WATER, strong)).toContain('3 seconds');
    expect(tileDescription(TILE.BUFF, strong)).toContain('2 tiles');
    // with no map the plain numbers
    expect(tileDescription(TILE.LAVA)).toContain('10 damage');
    expect(tileDescription(TILE.BUFF)).toContain('1 tile ');
  });
});

describe('the "more rocks" pick', () => {
  const rocksOption = (terrain) => allowedTerrainOptions(terrain).find((o) => o.kind === 'rocks');

  it('adds 3 rocks each time, up to 9 extra', () => {
    let terrain = startTerrain();
    for (const extra of [3, 6, 9]) {
      terrain = applyTerrainPick(terrain, rocksOption(terrain));
      expect(terrain.rocks).toBe(extra);
    }
    expect(rocksOption(terrain)).toBeUndefined();
  });

  it('puts the extra rocks on every later map', () => {
    for (const extra of [3, 6, 9]) {
      for (let i = 0; i < 10; i++) {
        const app = createApp();
        beginRun(app, MODE.ROGUELIKE, 'ROCKS' + i);
        app.state.phase = 'stagecleared';
        nextStage(app, { ...startTerrain(), rocks: extra });
        const count = app.state.map.tiles.flat().filter((t) => t === 'rock').length;
        expect(count).toBeGreaterThanOrEqual(12 + extra);
        expect(count).toBeLessThanOrEqual(14 + extra);
      }
    }
  });
});
