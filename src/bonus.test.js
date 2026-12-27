// Tests for the bonus wave: right after every boss wave one enemy comes that cannot be killed and
// does no damage to the castle; only the damage dealt to it is counted. It starts by itself and
// runs at its own speed. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE } from './grid.js';
import { createGameState, placeTower } from './towers.js';
import { startWave, step, advance, waveSize, gameSpeedOf } from './combat.js';
import { pickBonusSpawn } from './spawns.js';

// A plain 7 x 12 map: castle at (3,11), one spawn at (3,0)
function makeState(mode = 'endless', change) {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) {
    tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  }
  if (change) change(tiles);
  const map = { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }], seed: 'BONUS' };
  const state = createGameState(map, mode);
  state.castleHp = 1000; // with no towers the Grunts and bosses walk in: the castle must survive them
  return state;
}

function run(state, seconds) {
  const ticks = Math.round(seconds / CONFIG.tick);
  for (let i = 0; i < ticks; i++) step(state, CONFIG.tick);
}

// Play the wave that is next until it is over, or until the bonus wave has started by itself
// (`untilBonus`), or until the whole round (the wave and any bonus wave after it) is over.
function playWave(state, untilBonus = false) {
  expect(startWave(state)).toBe(true);
  let ticks = 0;
  while (state.phase === 'enemy' && !(untilBonus && state.bonus)) {
    step(state, CONFIG.tick);
    if (++ticks > 60 * 60 * 10) throw new Error('wave never ended');
  }
}

// Run until the wave that is going (and any bonus wave) is over
function finish(state) {
  let ticks = 0;
  while (state.phase === 'enemy') {
    step(state, CONFIG.tick);
    if (++ticks > 60 * 60 * 10) throw new Error('wave never ended');
  }
}

// A state whose boss wave (wave 10) has just ended, so the bonus wave has just started by itself.
// `before` can place towers first (they are there for the boss wave and the bonus wave).
function atBonusStart(mode = 'endless', change, before) {
  const state = makeState(mode, change);
  if (before) before(state);
  state.wave = 10;
  state.wavesSurvived = 9;
  playWave(state, true);
  return state;
}

// Two walls of Arrow towers beside the route: the enemy must walk past them all
function withTowers(state) {
  state.tray = new Array(40).fill('arrow');
  for (let row = 1; row <= 9; row++) {
    for (const col of [1, 2, 4, 5]) placeTower(state, { col, row }, 'arrow');
  }
}

describe('when the bonus wave comes', () => {
  it('starts by itself the moment the boss wave ends: no build phase in between', () => {
    const state = atBonusStart();
    expect(state.bonus).toBe(true);
    expect(state.phase).toBe('enemy');
    // The boss wave counts as survived; the bonus wave does not change the numbers
    expect(state.wavesSurvived).toBe(10);
    expect(state.wave).toBe(11);
  });

  it('not after an ordinary wave', () => {
    const state = makeState();
    state.wave = 9;
    state.wavesSurvived = 8;
    playWave(state);
    expect(state.bonus).toBe(false);
    expect(state.phase).toBe('build');
    expect(state.wave).toBe(10);
  });

  it('endless mode: the 2 towers of the boss wave are drawn when the bonus wave is over, not before', () => {
    const state = makeState();
    state.wave = 10;
    state.tray = [];
    startWave(state);
    while (!state.bonus) step(state, CONFIG.tick); // the boss wave
    expect(state.tray).toHaveLength(0);
    finish(state); // the bonus wave
    expect(state.phase).toBe('build');
    expect(state.tray).toHaveLength(CONFIG.towersPerWave);
  });

  it('roguelike mode: the stage is cleared after the bonus wave, with no towers drawn', () => {
    const state = atBonusStart('roguelike');
    expect(state.phase).toBe('enemy'); // not cleared yet
    const tray = state.tray.length;
    finish(state);
    expect(state.phase).toBe('stagecleared');
    expect(state.bonus).toBe(false);
    expect(state.wavesSurvived).toBe(10);
    expect(state.tray).toHaveLength(tray);
  });

  it('endless mode: then comes ordinary wave 11, with all its Grunts', () => {
    const state = atBonusStart();
    finish(state);
    expect(state.phase).toBe('build');
    expect(state.bonus).toBe(false);
    expect(state.wave).toBe(11);
    expect(state.wavesSurvived).toBe(10);
    startWave(state);
    expect(state.spawners.reduce((sum, s) => sum + s.remaining, 0)).toBe(waveSize(11));
  });

  it('comes again after the next boss wave', () => {
    const state = atBonusStart();
    finish(state);
    state.wave = 20;
    state.wavesSurvived = 19;
    playWave(state, true);
    expect(state.bonus).toBe(true);
    expect(state.wave).toBe(21);
  });

  it('does not start when the boss kills the castle: game over', () => {
    const state = makeState();
    state.wave = 10;
    state.wavesSurvived = 9;
    state.castleHp = CONFIG.boss.castleDamage;
    playWave(state);
    expect(state.phase).toBe('gameover');
    expect(state.bonus).toBe(false);
    expect(state.wavesSurvived).toBe(9);
  });
});

describe('the speed of the bonus wave', () => {
  it('always runs at 16x, whatever the speed button says, and only then', () => {
    const state = makeState();
    state.speed = 1;
    expect(gameSpeedOf(state)).toBe(1);
    state.wave = 10;
    startWave(state);
    expect(gameSpeedOf(state)).toBe(1); // the boss wave runs at the chosen speed
    while (!state.bonus) step(state, CONFIG.tick);
    expect(CONFIG.bonus.gameSpeed).toBe(16);
    expect(gameSpeedOf(state)).toBe(16);
    state.speed = 2;
    expect(gameSpeedOf(state)).toBe(16);
    finish(state);
    expect(gameSpeedOf(state)).toBe(2); // the speed button counts again
  });

  it('advance feeds the bonus wave 16 game seconds per real second', () => {
    const state = atBonusStart();
    state.speed = 1;
    expect(state.enemies).toHaveLength(0); // the enemy has not come out yet
    advance(state, 0.1); // 0.1 real seconds = 1.6 game seconds
    expect(state.enemies).toHaveLength(1);
    const enemy = state.enemies[0];
    const walked = enemy.leg - 1 + enemy.progress;
    // 1.6 game seconds at half a Grunt's speed: about 0.8 tiles
    expect(walked).toBeCloseTo(1.6 * CONFIG.bonus.speed, 1);
  });
});

describe('the bonus enemy', () => {
  it('is one enemy from one spawn point, flagged as bonus', () => {
    const state = atBonusStart();
    expect(state.spawners).toHaveLength(1);
    expect(state.spawners[0].remaining).toBe(1);
    run(state, 0.1);
    expect(state.enemies).toHaveLength(1);
    expect(state.enemies[0].bonus).toBe(true);
    expect(state.enemies[0].boss).toBe(false);
    run(state, 5);
    expect(state.enemies.length + state.spawners[0].remaining).toBe(1); // and no more come
  });

  it('only one spawn point sends it, even when several were active', () => {
    const state = makeState();
    state.map.spawns = [{ col: 3, row: 0 }, { col: 1, row: 0 }, { col: 5, row: 0 }];
    state.routes = state.map.spawns.map((spawn) => ({
      spawn,
      route: Array.from({ length: 12 }, (_, row) => ({ col: spawn.col, row })),
      cost: 11,
    }));
    state.activeSpawns = [0, 1, 2];
    state.wave = 10;
    playWave(state, true); // the boss wave, then the bonus wave starts
    expect(state.spawners.map((s) => s.remaining).reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('is sent from the spawn point the map seed picks, and the same one every time', () => {
    const map = { spawns: [{}, {}, {}], seed: 'SEEDY' };
    expect(pickBonusSpawn(map, 11)).toHaveLength(1);
    expect(pickBonusSpawn(map, 11)).toEqual(pickBonusSpawn(map, 11));
    const state = atBonusStart();
    expect(state.activeSpawns).toEqual(pickBonusSpawn(state.map, 11));
  });

  it('walks at the configured speed', () => {
    const state = atBonusStart();
    run(state, 4);
    const enemy = state.enemies[0];
    expect(enemy.leg - 1 + enemy.progress).toBeCloseTo(4 * CONFIG.bonus.speed, 0);
  });

  it('does no damage to the castle when it arrives, and the wave ends', () => {
    const state = atBonusStart();
    const hp = state.castleHp; // the boss walked in before, with no towers
    finish(state);
    expect(state.castleHp).toBe(hp);
    expect(state.castleFlash).toBe(0);
    expect(state.phase).toBe('build');
  });

  it('cannot kill the castle even when it has 1 HP left', () => {
    const state = makeState();
    state.wave = 10;
    state.castleHp = CONFIG.boss.parts * CONFIG.boss.castleDamage + 1; // the bosses leave 1
    playWave(state, true);
    expect(state.castleHp).toBe(1);
    finish(state);
    expect(state.castleHp).toBe(1);
    expect(state.phase).toBe('build');
  });

  it('is not hurt by lava, and the lava damage is not counted', () => {
    const state = atBonusStart('endless', (t) => t[2].fill(TILE.LAVA));
    run(state, 8); // slow: 2 seconds per tile, so it has passed the lava
    const enemy = state.enemies[0];
    expect(enemy.hp).toBe(enemy.maxHp);
    expect(state.bonusDamage).toBe(0);
  });
});

describe('the damage counter', () => {
  it('starts at 0 and counts every point of damage the towers deal', () => {
    const state = atBonusStart('endless', null, withTowers);
    expect(state.bonusDamage).toBe(0);
    run(state, 30);
    expect(state.bonusDamage).toBeGreaterThan(0);
    // Every shot is an Arrow shot of 10 damage (no buffs or levels here)
    expect(state.bonusDamage % 10).toBe(0);
  });

  it('towers can never kill it: it walks to the castle, however much damage it took', () => {
    const state = atBonusStart('endless', null, withTowers);
    const hp = state.castleHp;
    finish(state);
    expect(state.phase).toBe('build');
    // Far more than a boss's health: 10 x Grunt health at wave 10 is about 1000
    expect(state.bonusDamage).toBeGreaterThan(1000);
    expect(state.bonus).toBe(false);
    expect(state.castleHp).toBe(hp); // the bonus enemy did no damage
  });

  it('starts again from 0 in the next bonus wave, and keeps the result in between', () => {
    const state = atBonusStart('endless', null, withTowers);
    finish(state);
    const first = state.bonusDamage;
    expect(first).toBeGreaterThan(0);
    // The result stays until the next bonus wave starts
    state.wave = 20;
    state.wavesSurvived = 19;
    startWave(state);
    expect(state.bonusDamage).toBe(first);
    while (!state.bonus) step(state, CONFIG.tick);
    expect(state.bonusDamage).toBe(0);
  });

  it('a Mortar shell counts once, even though its splash could hit more than one enemy', () => {
    const state = atBonusStart('endless', null, (s) => {
      s.tray = ['mortar'];
      placeTower(s, { col: 2, row: 3 }, 'mortar');
    });
    run(state, 30);
    expect(state.bonusDamage).toBeGreaterThan(0);
    expect(state.bonusDamage % CONFIG.towerTypes.mortar.damage).toBe(0);
  });
});
