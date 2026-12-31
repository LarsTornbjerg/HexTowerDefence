// testkit.js - a helper for the tests only (the game never imports it).
import { createGameState } from './towers.js';
import { typeIds } from './towertypes.js';

// A game where the test can build whatever it wants: every tower type unlocked and lots of gold.
export function richState(map) {
  return Object.assign(createGameState(map), { unlocked: typeIds(), gold: 100000 });
}
