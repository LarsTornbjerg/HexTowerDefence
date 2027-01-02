// spawns.js - the spawn points that send enemies (GDD: Spawn points per stage).
//
// EVERY spawn point of the stage attacks in every wave, all at once. How many the map has depends
// on the stage (see run.js). The second one is the booster's: it sends no Grunts, and from wave
// CONFIG.booster.fromWave one booster boss per wave. Nothing here draws anything.

import { CONFIG } from './config.js';

// Is wave number `wave` the last one of its stage (5, 10, 15 ...)?
// CONFIG.roguelike.stageWaves, counted on the wave number of the whole run (it does not restart in
// a new stage).
export function isLastWave(wave) {
  return wave > 0 && wave % CONFIG.roguelike.stageWaves === 0;
}

// The index in map.spawns of the booster's spawn point, or -1 when there is none.
// A map with only one spawn point never has a booster: somebody has to send the Grunts.
export function boosterSpawnIndex(map) {
  const { spawnIndex } = CONFIG.booster;
  return map.spawns.length > spawnIndex ? spawnIndex : -1;
}

// Which spawn points send enemies: a list of indexes into map.spawns (all of them, the booster's
// included from wave CONFIG.booster.fromWave on; before that it is quiet). The bonus wave uses them too.
// `wave` = the wave number of the whole run.
export function pickAllSpawns(map, wave) {
  const quiet = wave < CONFIG.booster.fromWave ? boosterSpawnIndex(map) : -1;
  return map.spawns.map((_, index) => index).filter((index) => index !== quiet);
}
