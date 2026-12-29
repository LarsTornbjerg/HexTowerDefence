// Tests for the main menu logic: the mode setting and leaving a run. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { createGameState, placeTower } from './towers.js';
import { MODE, createApp, spawnCountFor, showsSpawnsButton, startRun, beginRun, restartRun, leaveRun } from './run.js';
import { withFarthestCastle } from './generator.js';

describe('the app starts on the main menu', () => {
  it('shows the menu and has no run going', () => {
    const app = createApp();
    expect(app.screen).toBe('menu');
    expect(app.state).toBeNull();
  });
});

describe('the mode setting', () => {
  it('the Endless button starts endless mode and Play starts roguelike mode', () => {
    expect(startRun(MODE.ENDLESS, 'MENU1', 3).mode).toBe('endless');
    expect(startRun(MODE.ROGUELIKE, 'MENU1', 3).mode).toBe('roguelike');
  });

  it('a game made without a mode is an endless game (the old way)', () => {
    const state = startRun(MODE.ENDLESS, 'MENU1', 3);
    expect(createGameState(state.map).mode).toBe('endless');
  });

  it('endless mode starts exactly as before: same map, wave 1, full castle, starting towers', () => {
    const state = startRun(MODE.ENDLESS, 'MENU1', 3);
    expect(state.map.seed).toBe('MENU1');
    expect(state.phase).toBe('build');
    expect(state.wave).toBe(1);
    expect(state.castleHp).toBe(CONFIG.castleHp);
    expect(state.tray).toEqual(new Array(CONFIG.startingTowers).fill('arrow'));
    expect(state.map.spawns.length).toBe(3);
  });

  it('roguelike mode starts on stage 1: its own map (1 buff, 1 water, 1 lava) with 1 spawn point', () => {
    const roguelike = startRun(MODE.ROGUELIKE, 'MENU2', 3);
    expect(roguelike.map.seed).toBe('MENU2');
    expect(roguelike.map.castle).toEqual(withFarthestCastle(roguelike.map).castle);
    expect(roguelike.map.spawns).toHaveLength(1);
    expect(roguelike.stage).toBe(1);
    // (the terrain counts are tested in terrain-picks.test.js)
    expect(roguelike.map.terrain.counts).toEqual({ buff: 1, water: 1, lava: 1 });
  });

  it('endless mode uses the number of spawn points the Spawns button chose', () => {
    expect(startRun(MODE.ENDLESS, 'MENU3', 1).map.spawns.length).toBe(1);
    expect(startRun(MODE.ENDLESS, 'MENU3', 2).map.spawns.length).toBe(2);
    expect(spawnCountFor(MODE.ENDLESS, 2)).toBe(2);
  });

  it('roguelike mode ignores the Spawns button number and sets the spawn points by stage', () => {
    expect(spawnCountFor(MODE.ROGUELIKE, 3)).toBe(1);
    expect(spawnCountFor(MODE.ROGUELIKE, 3, 2)).toBe(1);
    expect(spawnCountFor(MODE.ROGUELIKE, 3, 6)).toBe(2);
    expect(spawnCountFor(MODE.ROGUELIKE, 3, 11)).toBe(3);
    expect(startRun(MODE.ROGUELIKE, 'MENU3', 3).map.spawns.length).toBe(1);
  });

  it('the Spawns button is shown in endless mode only', () => {
    expect(showsSpawnsButton(MODE.ENDLESS)).toBe(true);
    expect(showsSpawnsButton(MODE.ROGUELIKE)).toBe(false);
  });
});

describe('starting a run from the menu', () => {
  it('leaves the menu and puts the run in the app', () => {
    const app = createApp();
    beginRun(app, MODE.ENDLESS, 'MENU4', 3);
    expect(app.screen).toBe('game');
    expect(app.state.mode).toBe('endless');
    expect(app.state.map.seed).toBe('MENU4');
  });

  it('every start is a fresh run, even from the same seed', () => {
    const app = createApp();
    beginRun(app, MODE.ENDLESS, 'MENU4', 3);
    const first = app.state;
    first.wave = 7;
    leaveRun(app);
    beginRun(app, MODE.ENDLESS, 'MENU4', 3);
    expect(app.state).not.toBe(first);
    expect(app.state.wave).toBe(1);
  });
});

describe('Restart', () => {
  it('replays the same map from wave 1 in the same mode, with a full castle and the starting towers', () => {
    for (const mode of [MODE.ENDLESS, MODE.ROGUELIKE]) {
      const app = createApp();
      beginRun(app, mode, 'MENU5', 3);
      const before = app.state;
      // Play a little: move the wave on, hurt the castle, build a tower
      before.wave = 5;
      before.castleHp = 3;
      before.wavesSurvived = 4;
      let built = false;
      for (let row = 1; row < CONFIG.mapRows - 1 && !built; row++) {
        for (let col = 0; col < CONFIG.mapCols && !built; col++) {
          built = placeTower(before, { col, row }, 'arrow').ok;
        }
      }
      expect(built).toBe(true);

      restartRun(app);

      expect(app.screen).toBe('game');
      expect(app.state).not.toBe(before);
      expect(app.state.mode).toBe(mode);
      expect(app.state.map.tiles).toEqual(before.map.tiles);
      expect(app.state.map.seed).toBe(before.map.seed);
      expect(app.state.wave).toBe(1);
      expect(app.state.wavesSurvived).toBe(0);
      expect(app.state.castleHp).toBe(CONFIG.castleHp);
      expect(app.state.towers.size).toBe(0);
      if (mode === MODE.ROGUELIKE) expect(app.state.gold).toBe(CONFIG.roguelike.income);
      else expect(app.state.tray.length).toBe(CONFIG.startingTowers);
    }
  });
});

describe('leaving a run with the Menu button', () => {
  it('goes back to the main menu and drops the run', () => {
    const app = createApp();
    beginRun(app, MODE.ENDLESS, 'MENU6', 3);
    leaveRun(app);
    expect(app.screen).toBe('menu');
    expect(app.state).toBeNull();
  });

  it('works in the middle of a wave, and in roguelike mode too', () => {
    for (const mode of [MODE.ENDLESS, MODE.ROGUELIKE]) {
      const app = createApp();
      beginRun(app, mode, 'MENU6', 3);
      app.state.phase = 'enemy';
      leaveRun(app);
      expect(app.screen).toBe('menu');
      expect(app.state).toBeNull();
    }
  });

  it('works after game over', () => {
    const app = createApp();
    beginRun(app, MODE.ENDLESS, 'MENU6', 3);
    app.state.phase = 'gameover';
    leaveRun(app);
    expect(app.screen).toBe('menu');
  });

  it('lets the player pick the other mode afterwards', () => {
    const app = createApp();
    beginRun(app, MODE.ENDLESS, 'MENU7', 3);
    leaveRun(app);
    beginRun(app, MODE.ROGUELIKE, 'MENU8', 3);
    expect(app.screen).toBe('game');
    expect(app.state.mode).toBe('roguelike');
  });
});
