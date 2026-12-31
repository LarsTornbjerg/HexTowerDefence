// spawns.js - the spawn points that send enemies (GDD: Spawn points per stage), and boss waves.
//
// EVERY spawn point of the stage attacks in every wave, all at once. How many the map has depends
// on the stage (see run.js). Nothing here draws anything.

import { CONFIG } from './config.js';

// Is wave number `wave` a boss wave? The last wave of every stage (5, 10, 15 ...),
// CONFIG.roguelike.stageWaves, counted on the wave number of the whole run (it does not restart in
// a new stage).
export function isBossWave(wave) {
  return wave > 0 && wave % CONFIG.roguelike.stageWaves === 0;
}

// Which spawn points send enemies: a list of indexes into map.spawns (all of them). That goes for a
// boss wave too (the bosses are shared between them, see combat.js) and for the bonus wave.
export function pickAllSpawns(map) {
  return map.spawns.map((_, index) => index);
}
