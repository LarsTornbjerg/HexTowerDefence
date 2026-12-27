// Tests for the fight: waves, Grunts, shots, castle damage. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import { generateMap } from './generator.js';
import { createGameState, placeTower, moveTower, removeTower, checkPlacement } from './towers.js';
import {
  waveSize,
  gruntHealth,
  startWave,
  step,
  advance,
  toggleSpeed,
  enemyPosition,
} from './combat.js';

// A plain 7 x 12 map: castle at (3,11), one spawn at (3,0). Pass a function to change tiles.
function makeState(change) {
  const tiles = [];
  for (let row = 0; row < CONFIG.mapRows; row++) {
    tiles.push(new Array(CONFIG.mapCols).fill(TILE.NORMAL));
  }
  if (change) change(tiles);
  const map = { tiles, castle: { col: 3, row: 11 }, spawns: [{ col: 3, row: 0 }] };
  return createGameState(map);
}

// Run the game for `seconds` of game time, one tick at a time.
function run(state, seconds) {
  const ticks = Math.round(seconds / CONFIG.tick);
  for (let i = 0; i < ticks; i++) step(state, CONFIG.tick);
}

// Start a wave, then take over: no Grunts are queued, so the test adds its own.
function startEmptyWave(state) {
  startWave(state);
  state.spawners = [];
}

// Put a Grunt on `route` (a list of tiles; it stands on the first one).
function addGrunt(state, route, hp = 30) {
  const enemy = {
    id: state.nextEnemyId++,
    route,
    leg: 1,
    progress: 0,
    hp,
    maxHp: hp,
    flash: 0,
    stun: 0,
    gone: false,
  };
  state.enemies.push(enemy);
  return enemy;
}

// A straight vertical route down column 3, from row `from` to row `to` (not a real hex route,
// but the Grunt only cares about the tiles in the list)
function column(from, to, col = 3) {
  const route = [];
  for (let row = from; row <= to; row++) route.push({ col, row });
  return route;
}

describe('wave numbers (GDD: Enemies and waves)', () => {
  it('a wave has 4 + 2 x wave number Grunts', () => {
    expect(waveSize(1)).toBe(6);
    expect(waveSize(5)).toBe(14);
  });

  it('Grunt health is 30 at wave 1 and grows 14% per wave', () => {
    expect(gruntHealth(1)).toBe(30);
    expect(gruntHealth(2)).toBeCloseTo(34.2, 5);
    expect(gruntHealth(3)).toBeCloseTo(30 * 1.14 * 1.14, 5);
  });
});

describe('starting a wave', () => {
  it('starts in the build phase at wave 1 with 20 castle HP', () => {
    const state = makeState();
    expect(state.phase).toBe('build');
    expect(state.wave).toBe(1);
    expect(state.castleHp).toBe(20);
  });

  it('starts the enemy phase and queues the Grunts', () => {
    const state = makeState();
    expect(startWave(state)).toBe(true);
    expect(state.phase).toBe('enemy');
    expect(state.spawners[0].remaining).toBe(6);
  });

  it('cannot start a wave while one is running', () => {
    const state = makeState();
    startWave(state);
    expect(startWave(state)).toBe(false);
  });

  it('works with zero towers on the map and towers left in the tray', () => {
    const state = makeState();
    expect(state.towers.size).toBe(0);
    expect(state.tray.length).toBe(CONFIG.startingTowers);
    expect(startWave(state)).toBe(true);
  });

  // A state with 3 spawn points in the top row, each with its own straight route down.
  function threeSpawns() {
    const state = makeState();
    state.map.spawns = [{ col: 3, row: 0 }, { col: 1, row: 0 }, { col: 5, row: 0 }];
    state.routes = state.map.spawns.map((spawn) => ({ spawn, route: column(0, 11, spawn.col), cost: 11 }));
    return state;
  }

  it('shares the Grunts evenly between the active spawn points', () => {
    const state = threeSpawns();
    state.wave = 13; // all 3 spawn points are active from wave 12 (see CONFIG.spawnSchedule)
    state.activeSpawns = [0, 1, 2];
    startWave(state); // 30 Grunts (wave 13) over 3 spawn points
    expect(state.spawners.map((s) => s.remaining)).toEqual([10, 10, 10]);

    const odd = threeSpawns();
    odd.wave = 5;
    odd.activeSpawns = [0, 1, 2];
    startWave(odd); // 14 Grunts over 3 spawn points: the first ones get the extra
    expect(odd.spawners.map((s) => s.remaining)).toEqual([5, 5, 4]);
  });

  it('only the active spawn points send Grunts, along their own routes (balance pass)', () => {
    const state = threeSpawns();
    state.activeSpawns = [2]; // wave 1, but the third spawn point is the active one
    startWave(state);
    expect(state.spawners).toHaveLength(1);
    expect(state.spawners[0].remaining).toBe(6); // all of wave 1 comes from that one
    step(state, CONFIG.tick);
    expect(state.enemies[0].route[0].col).toBe(5);
  });

  it('all active spawn points send Grunts at the same time, each along its own route', () => {
    const state = threeSpawns();
    state.wave = 12;
    state.activeSpawns = [0, 1, 2];
    startWave(state);
    step(state, CONFIG.tick);
    expect(state.enemies.length).toBe(3); // one from each, at once
    expect(state.enemies.map((e) => e.route[0].col).sort()).toEqual([1, 3, 5]);
  });
});

describe('spawning', () => {
  it('the first Grunt appears at once, then one every 0.8 seconds', () => {
    const state = makeState();
    startWave(state);
    step(state, CONFIG.tick);
    expect(state.enemies.length).toBe(1);
    run(state, 0.7); // 0.72 s in
    expect(state.enemies.length).toBe(1);
    run(state, 0.2); // 0.92 s in
    expect(state.enemies.length).toBe(2);
    run(state, 0.8); // 1.72 s in
    expect(state.enemies.length).toBe(3);
  });

  it('Grunts start at full health for the wave', () => {
    const state = makeState();
    state.wave = 3;
    startWave(state);
    step(state, CONFIG.tick);
    expect(state.enemies[0].hp).toBeCloseTo(gruntHealth(3), 5);
  });
});

describe('walking', () => {
  it('walks 1 tile per second on normal ground', () => {
    const state = makeState();
    startEmptyWave(state);
    const grunt = addGrunt(state, column(0, 5));
    run(state, 2.5);
    expect(grunt.leg).toBe(3); // arrived on tile 1 and 2, now heading to tile 3
    expect(grunt.progress).toBeCloseTo(0.5, 1);
  });

  it('walks over a buff tile at full speed', () => {
    const state = makeState((t) => (t[1][3] = TILE.BUFF));
    startEmptyWave(state);
    const grunt = addGrunt(state, column(0, 5));
    run(state, 1.05);
    expect(grunt.leg).toBe(2);
  });

  it('needs 2 seconds to cross a water tile (half the speed), and is slow only while on it', () => {
    const state = makeState((t) => (t[1][3] = TILE.WATER));
    startEmptyWave(state);
    const grunt = addGrunt(state, column(0, 5)); // stands on the normal tile (3,0)
    // Before the water: the first half of the step is on normal ground, at normal speed
    run(state, 0.45);
    expect(grunt.progress).toBeCloseTo(0.45, 1);
    // Now it is on the water tile; the water tile's centre is reached after 0.5 + 1 seconds
    run(state, 0.95);
    expect(grunt.leg).toBe(1);
    run(state, 0.2);
    expect(grunt.leg).toBe(2);
    // It spends 1 second on the water tile's second half and then runs normally again:
    // 2 seconds on the tile in all (1 before its centre and 1 after it)
    run(state, 0.8);
    expect(grunt.leg).toBe(2); // still crossing the water
    run(state, 0.25); // 2.65 s in total: 0.15 s into the normal second half of the step
    expect(grunt.leg).toBe(2);
    expect(grunt.progress).toBeCloseTo(0.5 + 0.15, 1);
    run(state, 0.4);
    expect(grunt.leg).toBe(3);
  });

  it('crosses a lava tile in 1 second and takes the lava damage per second for it', () => {
    const state = makeState((t) => (t[1][3] = TILE.LAVA));
    startEmptyWave(state);
    const grunt = addGrunt(state, column(0, 5));
    run(state, 1.05);
    expect(grunt.leg).toBe(2);
    // It has stood on the lava tile for half a second so far (from halfway across the step onto it)
    expect(grunt.hp).toBeCloseTo(30 - CONFIG.lava.damagePerSecond * 0.55, 0);
    run(state, 1);
    // It has left the lava again: one second of lava in all, and no more damage after that
    expect(grunt.hp).toBeCloseTo(30 - CONFIG.lava.damagePerSecond, 0);
    run(state, 1);
    expect(grunt.hp).toBeCloseTo(30 - CONFIG.lava.damagePerSecond, 0);
  });

  it('a lava tile does the same damage at any walking speed (a slower enemy takes less per second)', () => {
    const state = makeState((t) => (t[1][3] = TILE.LAVA));
    startEmptyWave(state);
    const slow = addGrunt(state, column(0, 5));
    slow.speed = 0.5; // twice as long on the tile
    run(state, 6); // well past the lava tile
    expect(slow.hp).toBeCloseTo(30 - CONFIG.lava.damagePerSecond, 0);
  });

  it('a stunned Grunt standing on lava keeps taking damage', () => {
    const state = makeState((t) => (t[1][3] = TILE.LAVA));
    startEmptyWave(state);
    const grunt = addGrunt(state, column(0, 5));
    run(state, 0.6); // now on the lava tile
    grunt.stun = 2;
    const before = grunt.hp;
    run(state, 1);
    expect(grunt.leg).toBe(1); // it did not move
    expect(grunt.hp).toBeCloseTo(before - CONFIG.lava.damagePerSecond, 0);
  });

  it('dies after enough lava tiles', () => {
    const state = makeState((t) => {
      for (let row = 1; row <= 10; row++) t[row][3] = TILE.LAVA;
    });
    startEmptyWave(state);
    addGrunt(state, column(0, 11));
    // 30 health and 10 damage a second: dead after 3 seconds on lava, which it reaches at 0.5 s
    run(state, 3);
    expect(state.enemies.length).toBe(1);
    run(state, 1);
    expect(state.enemies.length).toBe(0);
    expect(state.castleHp).toBe(20); // it died on the way, so the castle is not hurt
  });

  it('follows the real route from the flow field to the castle', () => {
    const state = makeState();
    startWave(state);
    run(state, state.routes[0].route.length - 1 + 0.1); // 11 steps
    expect(state.castleHp).toBe(19);
  });

  it('enemyPosition reports where the Grunt is between two tiles', () => {
    const state = makeState();
    startEmptyWave(state);
    const grunt = addGrunt(state, column(0, 5));
    run(state, 1.5);
    const pos = enemyPosition(grunt);
    expect(pos.from).toEqual({ col: 3, row: 1 });
    expect(pos.to).toEqual({ col: 3, row: 2 });
    expect(pos.t).toBeCloseTo(0.5, 1);
  });
});

describe('towers shooting', () => {
  // A tower at (3,6) and a wave with no queued Grunts. The test Grunts walk down column 2,
  // next to the tower (a Grunt never walks through a tower tile). From the tower, column 2 is
  // 4 tiles away at rows 2 and 10, 3 tiles at rows 3 and 9, and 2 tiles at rows 4 and 8.
  // An Arrow reaches 2 tiles (3 from a buff tile), so rows 4 to 8 are in range.
  function towerState(change) {
    const state = makeState(change);
    expect(placeTower(state, { col: 3, row: 6 }).ok).toBe(true);
    startEmptyWave(state);
    return state;
  }
  const side = (from, to) => column(from, to, 2);

  it('hits a Grunt in range for 10 damage', () => {
    const state = towerState();
    const grunt = addGrunt(state, side(4, 11)); // starts 2 tiles away
    step(state, CONFIG.tick);
    expect(grunt.hp).toBe(20);
  });

  it('shoots once per second', () => {
    const state = towerState();
    const grunt = addGrunt(state, side(4, 11));
    step(state, CONFIG.tick);
    expect(grunt.hp).toBe(20);
    run(state, 0.5);
    expect(grunt.hp).toBe(20); // still reloading
    run(state, 0.6);
    expect(grunt.hp).toBe(10);
  });

  it('ignores a Grunt out of range', () => {
    const state = towerState();
    const grunt = addGrunt(state, side(0, 11)); // 6 tiles away
    run(state, 0.5);
    expect(grunt.hp).toBe(30);
  });

  it('reaches 2 tiles, or 3 from a buff tile', () => {
    const plain = towerState();
    const a = addGrunt(plain, side(8, 11)); // 2 tiles away: in range
    step(plain, CONFIG.tick);
    expect(a.hp).toBe(20);

    const normal = towerState();
    const b = addGrunt(normal, side(9, 11)); // 3 tiles away: out of range of a normal tile
    step(normal, CONFIG.tick);
    expect(b.hp).toBe(30);

    const buff = towerState((t) => (t[6][3] = TILE.BUFF));
    const c = addGrunt(buff, side(9, 11)); // ...but in range of a tower on a buff tile
    step(buff, CONFIG.tick);
    expect(c.hp).toBe(20);
  });

  it('targets the Grunt furthest along its route, not the closest one', () => {
    const state = towerState();
    const behind = addGrunt(state, side(4, 11)); // row 4, 2 tiles away
    const ahead = addGrunt(state, side(8, 11)); // row 8, also 2 tiles away but further along
    step(state, CONFIG.tick);
    expect(ahead.hp).toBe(20);
    expect(behind.hp).toBe(30);
  });

  it('a Grunt that dies is removed, and no reward is given', () => {
    const state = towerState();
    const stock = state.tray.length;
    addGrunt(state, side(4, 11), 10); // one shot kills it
    addGrunt(state, side(0, 11)); // far away, so the wave goes on
    step(state, CONFIG.tick);
    expect(state.enemies.length).toBe(1);
    expect(state.phase).toBe('enemy');
    expect(state.tray.length).toBe(stock);
  });

  it('draws each shot as a line that disappears after a moment', () => {
    const state = towerState();
    addGrunt(state, side(4, 11));
    step(state, CONFIG.tick);
    expect(state.shots.length).toBe(1);
    run(state, CONFIG.shotDuration + 0.05);
    expect(state.shots.length).toBe(0);
  });
});

describe('castle damage and game over', () => {
  it('loses 1 HP for each Grunt that arrives, and the Grunt is removed', () => {
    const state = makeState();
    startEmptyWave(state);
    addGrunt(state, column(9, 11));
    run(state, 2.1);
    expect(state.castleHp).toBe(19);
    expect(state.enemies.length).toBe(0);
  });

  it('ends the game when the castle reaches 0 HP, with the waves survived so far', () => {
    const state = makeState();
    state.wave = 5;
    state.castleHp = 1;
    startEmptyWave(state);
    addGrunt(state, column(9, 11));
    run(state, 2.1);
    expect(state.castleHp).toBe(0);
    expect(state.phase).toBe('gameover');
    expect(state.wavesSurvived).toBe(4); // the castle fell in wave 5
  });

  it('stops the fight at game over', () => {
    const state = makeState();
    state.castleHp = 1;
    startWave(state);
    run(state, 30);
    expect(state.phase).toBe('gameover');
    const enemies = state.enemies.length;
    run(state, 5);
    expect(state.enemies.length).toBe(enemies);
  });
});

// A state with 3 spawn points and straight routes, for the rotation test.
function threeSpawnsForRotation() {
  const state = makeState();
  state.map.spawns = [{ col: 3, row: 0 }, { col: 1, row: 0 }, { col: 5, row: 0 }];
  state.routes = state.map.spawns.map((spawn) => ({ spawn, route: column(0, 11, spawn.col), cost: 11 }));
  return state;
}

describe('the end of a wave', () => {
  it('ends when every Grunt has arrived: tower grant, next wave number, build phase', () => {
    const state = makeState();
    startWave(state);
    run(state, 30);
    expect(state.phase).toBe('build');
    expect(state.wave).toBe(2);
    expect(state.wavesSurvived).toBe(1);
    expect(state.castleHp).toBe(14); // 6 Grunts arrived with nobody shooting
    expect(state.tray.length).toBe(CONFIG.startingTowers + CONFIG.towersPerWave);
  });

  it('picks the spawn points for the next wave when the build phase starts', () => {
    const state = threeSpawnsForRotation();
    expect(state.activeSpawns).toEqual([0]); // wave 1: always the first spawn point
    startWave(state);
    run(state, 30);
    expect(state.wave).toBe(2);
    expect(state.activeSpawns).toHaveLength(1);
    expect(state.activeSpawns).not.toEqual([0]); // it changes from wave to wave
  });

  it('does not leave the castle flashing red in the build phase', () => {
    const state = makeState();
    startWave(state);
    run(state, 30); // the last Grunt arrives on the final tick of the wave
    expect(state.phase).toBe('build');
    expect(state.castleFlash).toBe(0);
  });

  it('does not end while Grunts are still to come', () => {
    const state = makeState();
    startWave(state);
    run(state, 5); // all 8 are not even out yet (the last leaves at 5.6 s)
    expect(state.phase).toBe('enemy');
  });

  it('ends when the last Grunt is shot', () => {
    const state = makeState();
    expect(placeTower(state, { col: 3, row: 6 }).ok).toBe(true);
    startEmptyWave(state);
    addGrunt(state, column(4, 11, 2), 10);
    step(state, CONFIG.tick);
    expect(state.phase).toBe('build');
    expect(state.castleHp).toBe(20);
  });

  it('the next wave can be started after the build phase', () => {
    const state = makeState();
    startWave(state);
    run(state, 30);
    expect(startWave(state)).toBe(true);
    expect(state.spawners[0].remaining).toBe(waveSize(2));
  });
});

describe('towers are locked outside the build phase', () => {
  it('refuses place, move and remove during a wave', () => {
    const state = makeState();
    expect(placeTower(state, { col: 3, row: 3 }).ok).toBe(true);
    startWave(state);
    expect(placeTower(state, { col: 2, row: 3 })).toEqual({ ok: false, reason: 'locked' });
    expect(moveTower(state, { col: 3, row: 3 }, { col: 2, row: 3 })).toEqual({ ok: false, reason: 'locked' });
    expect(removeTower(state, { col: 3, row: 3 })).toBe(false);
    expect(checkPlacement(state, { col: 2, row: 3 }, null).reason).toBe('locked');
    expect(state.towers.has(tileIndex(3, 3))).toBe(true);
  });

  it('is open again when the wave is over', () => {
    const state = makeState();
    startWave(state);
    run(state, 30);
    expect(placeTower(state, { col: 2, row: 3 }).ok).toBe(true);
  });
});

describe('speed and real time', () => {
  // Play one real second as 60 screen frames
  function oneSecond(state) {
    for (let i = 0; i < 60; i++) advance(state, 1 / 60);
  }

  it('2x speed gives twice the game time', () => {
    const slow = makeState();
    startWave(slow);
    oneSecond(slow);

    const fast = makeState();
    startWave(fast);
    toggleSpeed(fast);
    expect(fast.speed).toBe(2);
    oneSecond(fast);

    // After 1 game second 2 Grunts are out (at 0 and 0.8 s); after 2 game seconds, 3
    expect(slow.spawners[0].remaining).toBe(4);
    expect(fast.spawners[0].remaining).toBe(3);
  });

  it('toggles 1x -> 2x -> 4x -> 1x', () => {
    const state = makeState();
    expect(toggleSpeed(state)).toBe(2);
    expect(toggleSpeed(state)).toBe(4);
    expect(toggleSpeed(state)).toBe(1);
  });

  it('never catches up a long pause (a sleeping phone) in one go', () => {
    const state = makeState();
    startWave(state);
    advance(state, 100);
    // Only a quarter of a second of game time is played
    expect(state.spawners[0].remaining).toBe(5);
    expect(state.phase).toBe('enemy');
  });

  it('does nothing outside the enemy phase', () => {
    const state = makeState();
    advance(state, 5);
    expect(state.phase).toBe('build');
    expect(state.enemies.length).toBe(0);
  });
});

describe('a whole run (the M2 gate: no errors, no soft locks)', () => {
  // Put towers on buildable tiles next to the route, as many as the tray allows
  function buildSomething(state) {
    const route = state.routes[0].route;
    for (const tile of route) {
      for (let dRow = -1; dRow <= 1 && state.tray.length > 0; dRow++) {
        for (let dCol = -1; dCol <= 1 && state.tray.length > 0; dCol++) {
          const spot = { col: tile.col + dCol, row: tile.row + dRow };
          if (spot.col < 0 || spot.row < 0 || spot.col >= CONFIG.mapCols || spot.row >= CONFIG.mapRows) continue;
          placeTower(state, spot); // refused tiles are simply skipped
        }
      }
      if (state.tray.length <= 0) return;
    }
  }

  // Play waves until game over (or `maxWaves`). Fails if one wave never ends.
  function playRun(state, maxWaves, build) {
    const maxTicksPerWave = 600 / CONFIG.tick; // a wave lasting 10 game minutes is a soft lock
    while (state.phase !== 'gameover' && state.wave <= maxWaves) {
      if (build) build(state);
      expect(startWave(state)).toBe(true);
      let ticks = 0;
      while (state.phase === 'enemy') {
        step(state, CONFIG.tick);
        ticks++;
        if (ticks > maxTicksPerWave) throw new Error('Wave ' + state.wave + ' never ended');
        for (const e of state.enemies) {
          if (!Number.isFinite(e.hp) || !Number.isFinite(e.progress)) throw new Error('Bad Grunt');
        }
      }
    }
  }

  it('with no towers the castle falls in wave 3 and the game is over', () => {
    const state = makeState();
    playRun(state, 50);
    expect(state.phase).toBe('gameover');
    expect(state.castleHp).toBe(0);
    expect(state.wavesSurvived).toBe(2); // wave 1: 20 -> 12, wave 2: 12 -> 2, wave 3: falls
  });

  it('on generated maps, with towers, every wave ends and the run reaches game over or wave 15', () => {
    for (const seed of ['alpha', 'bravo', 'charlie', 'delta', 'echo']) {
      const state = createGameState(generateMap(seed));
      playRun(state, 15, buildSomething);
      expect(['gameover', 'build']).toContain(state.phase);
      expect(state.castleHp).toBeGreaterThanOrEqual(0);
      if (state.phase === 'gameover') expect(state.wavesSurvived).toBe(state.wave - 1);
      else expect(state.wave).toBe(16);
    }
  });
});
