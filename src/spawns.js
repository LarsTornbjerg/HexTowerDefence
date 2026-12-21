// spawns.js - which spawn points send Grunts in each wave (GDD: Adaptation mechanic).
//
// The map has a few spawn points (map.spawns), all marked from the start. In each wave only
// SOME of them send Grunts, and which ones changes from wave to wave:
//   - wave 1 always uses the first spawn point (the map is built around it),
//   - after that the choice is random but comes from the map's seed, so the same map always
//     gives the same order (and Restart replays it),
//   - the choice is never the same as in the wave before (when there is any other choice),
//   - CONFIG.spawnSchedule says how many send Grunts at once: 1 early on, 2 and then 3 later,
//   - in a boss wave only ONE spawn point is active: the boss comes from there. (Roguelike mode is
//     different: every spawn point sends a boss with its share of the health, see pickAllSpawns.)
// The choice is made when the build phase starts, so the player can see where the next Grunts
// will come from and shape the maze for it. Nothing here draws anything.

import { CONFIG } from './config.js';
import { makeRng } from './rng.js';

// How many spawn points send Grunts at the same time in wave number `wave`.
export function activeSpawnCount(wave) {
  let active = 1;
  for (const step of CONFIG.spawnSchedule) {
    if (step.wave <= wave) active = step.active;
  }
  return active;
}

// Is wave number `wave` a boss wave? Endless mode: every 10th (10, 20, 30 ...), CONFIG.boss.everyWaves.
// Roguelike mode: the last wave of every stage (5, 10, 15 ...), CONFIG.roguelike.stageWaves, counted
// on the wave number of the whole run (it does not restart in a new stage).
export function isBossWave(wave, mode = 'endless') {
  const every = mode === 'roguelike' ? CONFIG.roguelike.stageWaves : CONFIG.boss.everyWaves;
  return wave > 0 && wave % every === 0;
}

// Every way to choose `size` numbers out of 0 .. total-1, as sorted lists.
// Example: 3 numbers, choose 2 -> [0,1], [0,2], [1,2].
function combinations(total, size, start = 0) {
  if (size === 0) return [[]];
  const result = [];
  for (let i = start; i <= total - size; i++) {
    for (const rest of combinations(total, size - 1, i + 1)) result.push([i, ...rest]);
  }
  return result;
}

// Which spawn points send Grunts in wave number `wave`: a sorted list of indexes into map.spawns.
// `previous` = the list used in the wave before (null for wave 1).
export function pickActiveSpawns(map, wave, previous) {
  const total = map.spawns.length;
  // A boss wave is one boss from one spawn point, however far the schedule has got
  const size = isBossWave(wave) ? 1 : Math.min(activeSpawnCount(wave), total);
  if (wave <= 1 || !previous) return combinations(total, size)[0]; // wave 1: the first spawn point(s)

  // Do not repeat the last wave's choice, unless it is the only choice there is
  let options = combinations(total, size);
  const different = options.filter((o) => o.join() !== previous.join());
  if (different.length > 0) options = different;

  // Seeded, so the same map always gives the same order of spawn points
  const rng = makeRng((map.seed || '') + '#spawns#' + wave);
  return rng.pick(options);
}

// Roguelike mode (GDD: Spawn points per stage): EVERY spawn point of the stage attacks in every
// wave, all at once, with no rotation and no wave schedule. That goes for a boss wave too: every
// spawn point sends a boss, and the boss's health is shared between them (see combat.js).
export function pickAllSpawns(map) {
  return map.spawns.map((_, index) => index);
}

// The spawn points that send an enemy in the bonus wave after a boss wave. Roguelike mode: every
// spawn point sends one, and the damage done to all of them is added up. Endless mode: ONE spawn
// point, chosen by the map's seed (the same map always gives the same one).
// Returns a list of indexes into map.spawns.
export function pickBonusSpawn(map, wave, mode = 'endless') {
  const all = map.spawns.map((_, index) => index);
  if (mode === 'roguelike') return all;
  return [makeRng((map.seed || '') + '#bonus#' + wave).pick(all)];
}

// Which spawn points attack in wave `wave` in the mode the game is in (see the two pickers above).
// `previous` = the list used in the wave before (only endless mode looks at it).
export function pickSpawnsFor(mode, map, wave, previous) {
  return mode === 'roguelike' ? pickAllSpawns(map) : pickActiveSpawns(map, wave, previous);
}

// The warning shown in the build phase of wave `wave`, or null if nothing changes soon.
// (It is about the number of spawn points that attack at once.) `total` = how many spawn points
// the map has: a map with fewer than the schedule asks for never gets the warning.
export function spawnNotice(wave, total = Infinity) {
  const attacking = (w) => Math.min(activeSpawnCount(w), total);
  if (wave > 1 && attacking(wave) > attacking(wave - 1)) {
    return attacking(wave) + ' spawn points attack at once this wave!';
  }
  if (attacking(wave + 1) > attacking(wave)) {
    return 'Next wave: ' + attacking(wave + 1) + ' spawn points attack at once.';
  }
  return null;
}
