// run.js - which screen is showing (main menu or game) and how a run starts, restarts and ends.
// Nothing here draws anything or touches the page, so it can be tested on its own.
//
// The app is a plain object:
//   screen = 'menu' (the main menu) or 'game'
//   state  = the game state (see towers.js) while a run is going, otherwise null
//
// GDD (Main menu): Play starts the roguelike mode, Endless starts the endless mode. Each button
// starts a fresh run, and nothing is saved.

import { CONFIG } from './config.js';
import { generateMap, withSpawnCount } from './generator.js';
import { randomSeed } from './rng.js';
import { createGameState } from './towers.js';

export const MODE = { ROGUELIKE: 'roguelike', ENDLESS: 'endless' };

// The app when the page opens: on the main menu, with no run going.
export function createApp() {
  return { screen: 'menu', state: null };
}

// How many spawn points a run starts with. Endless mode uses the number the Spawns button chose.
// Until M6 the roguelike mode opens the same map as endless mode with all of them (GDD: stage
// 1 will use 1, stage 2 two and stage 3 onward all 3).
export function spawnCountFor(mode, chosenCount) {
  return mode === MODE.ENDLESS ? chosenCount : CONFIG.generator.spread.count;
}

// The Spawns button is for endless mode only, because roguelike mode sets the spawn points by stage.
export function showsSpawnsButton(mode) {
  return mode === MODE.ENDLESS;
}

// Make a fresh game for `seed` in `mode`. Returns the game state; state.map.seed is the seed that
// was really used (a different random one if the given seed could not make a map).
export function startRun(mode, seed, chosenSpawnCount) {
  let map;
  try {
    map = generateMap(seed);
  } catch (error) {
    // Should never happen (see generator.test.js), but never leave the player with a blank screen
    console.error(error);
    map = generateMap(randomSeed());
  }
  // The map is always made with the most spawn points; fewer just uses the first ones
  return createGameState(withSpawnCount(map, spawnCountFor(mode, chosenSpawnCount)), mode);
}

// Leave the main menu and start a run. Any run that was going is dropped.
export function beginRun(app, mode, seed, chosenSpawnCount) {
  app.state = startRun(mode, seed, chosenSpawnCount);
  app.screen = 'game';
}

// Restart replays the current run: the same map from wave 1 (endless), and from M6 on the same
// run from stage 1 (roguelike).
export function restartRun(app) {
  app.state = createGameState(app.state.map, app.state.mode);
}

// The Menu button: end the run and go back to the main menu. Nothing is kept.
export function leaveRun(app) {
  app.state = null;
  app.screen = 'menu';
}
