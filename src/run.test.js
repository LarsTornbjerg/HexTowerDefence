// Tests for the main menu: characters, starting, restarting and leaving a run. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { TILE } from './grid.js';
import {
  createApp, chooseCharacter, isUnlocked, startRun, beginRun, restartRun, leaveRun, choosePick, offersFor, nextStage,
} from './run.js';

const count = (map, type) => map.tiles.flat().filter((t) => t === type).length;

// A run whose stage is cleared and whose offers include a checkpoint card
function runOfferingCheckpoint(character = 'lerry') {
  const app = createApp();
  app.character = character;
  for (let i = 0; i < 2000; i++) {
    beginRun(app, 'CHAR' + i);
    app.state.phase = 'stagecleared';
    const card = offersFor(app.state).find((o) => o.kind === 'checkpoint');
    if (card) return { app, card };
  }
  throw new Error('no checkpoint card in any run');
}

describe('characters', () => {
  it('there are three to start with, and Chuck Checkpoint is locked', () => {
    const app = createApp();
    expect(Object.keys(CONFIG.characters)).toEqual(['lerry', 'waldo', 'bambi', 'chuck']);
    expect(['lerry', 'waldo', 'bambi'].every((id) => isUnlocked(app, id))).toBe(true);
    expect(isUnlocked(app, 'chuck')).toBe(false);
    expect(chooseCharacter(app, 'chuck')).toBe(false);
    expect(app.character).toBe('lerry');
  });

  it('each one starts with its own tiles and checkpoints, and the rocks', () => {
    for (const [id, character] of Object.entries(CONFIG.characters)) {
      const state = startRun('START', id);
      expect(state.character).toBe(id);
      for (const tile of [TILE.LAVA, TILE.WATER, TILE.BUFF]) expect(count(state.map, tile)).toBe(character.tiles[tile]);
      expect(count(state.map, TILE.CHECKPOINT)).toBe(character.checkpoints);
      expect(count(state.map, TILE.ROCK)).toBeGreaterThanOrEqual(12);
    }
  });

  it('every character can get a card for a tile it does not start with', () => {
    for (const id of Object.keys(CONFIG.characters)) {
      const app = createApp();
      app.unlocked.add('chuck');
      chooseCharacter(app, id);
      const wanted = new Set([TILE.LAVA, TILE.WATER, TILE.BUFF].filter((tile) => CONFIG.characters[id].tiles[tile] === 0));
      for (let i = 0; i < 300 && wanted.size > 0; i++) {
        beginRun(app, 'MORE' + i);
        app.state.phase = 'stagecleared';
        for (const o of offersFor(app.state)) {
          if (o.kind === 'tiles' && !o.rare) wanted.delete(o.terrain);
          // no "stronger" card for a tile the map does not have
          if (o.kind === 'boost') expect(CONFIG.characters[id].tiles[o.terrain]).toBeGreaterThan(0);
        }
      }
      expect([...wanted]).toEqual([]);
    }
  });

  it('the character and its checkpoint stay in the next stage and after Restart', () => {
    const app = createApp();
    app.unlocked.add('chuck');
    chooseCharacter(app, 'chuck');
    beginRun(app, 'CHUCK');
    app.state.phase = 'stagecleared';
    nextStage(app);
    expect(app.state.character).toBe('chuck');
    expect(count(app.state.map, TILE.CHECKPOINT)).toBe(1);
    restartRun(app);
    expect(app.state.character).toBe('chuck');
    expect(count(app.state.map, TILE.CHECKPOINT)).toBe(1);
  });
});

describe('unlocking Chuck Checkpoint', () => {
  it('happens when a checkpoint card is taken, and lasts after leaving the run', () => {
    const { app, card } = runOfferingCheckpoint();
    expect(isUnlocked(app, 'chuck')).toBe(false); // being offered is not enough
    expect(choosePick(app, card)).toBe(true);
    leaveRun(app);
    expect(isUnlocked(app, 'chuck')).toBe(true);
    expect(chooseCharacter(app, 'chuck')).toBe(true);
  });

  it('is not saved: a new visit starts locked again', () => {
    expect(isUnlocked(createApp(), 'chuck')).toBe(false);
  });

  it('a checkpoint card counts Chuck\'s own checkpoint', () => {
    const app = createApp();
    app.unlocked.add('chuck');
    for (let i = 0; i < 2000; i++) {
      chooseCharacter(app, 'chuck');
      beginRun(app, 'CC' + i);
      app.state.phase = 'stagecleared';
      const card = offersFor(app.state).find((o) => o.kind === 'checkpoint');
      if (!card) continue;
      expect(card).toMatchObject({ from: 1, to: 2 });
      choosePick(app, card);
      expect(count(app.state.map, TILE.CHECKPOINT)).toBe(2);
      return;
    }
    throw new Error('no checkpoint card in any run');
  });
});

describe('the menu', () => {
  it('opens with no run, and Play starts one', () => {
    const app = createApp();
    expect(app.screen).toBe('menu');
    expect(app.state).toBe(null);
    beginRun(app, 'MENU1');
    expect(app.screen).toBe('game');
    expect(app.state.stage).toBe(1);
    expect(app.state.map.spawns).toHaveLength(1);
  });

  it('Restart replays the same run from stage 1', () => {
    const app = createApp();
    beginRun(app, 'MENU2');
    const first = app.state.map.tiles;
    app.state.castleHp = 3;
    app.state.wave = 4;
    restartRun(app);
    expect(app.state.map.tiles).toEqual(first);
    expect(app.state.wave).toBe(1);
    expect(app.state.castleHp).toBe(CONFIG.castleHp);
  });

  it('the Menu button drops the run', () => {
    const app = createApp();
    beginRun(app, 'MENU3');
    leaveRun(app);
    expect(app.screen).toBe('menu');
    expect(app.state).toBe(null);
  });
});
