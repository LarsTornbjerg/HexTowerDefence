// spawns.js - which spawn points are open, and when the others open (GDD: Adaptation mechanic).
//
// The map lists all its spawn points in the order they open (map.spawns[0] is open from wave 1).
// CONFIG.spawnSchedule says how many are open in each wave. Nothing here draws anything.

import { CONFIG } from './config.js';

// How many spawn points are open (send Grunts) in wave number `wave`.
export function openSpawnCount(wave) {
  let open = 0;
  for (const step of CONFIG.spawnSchedule) {
    if (step.wave <= wave) open += step.count;
  }
  return open;
}

// The next group of spawn points that opens AFTER wave number `wave`, or null if none is left.
// Result: { wave, count, first, end } where the group is the spawn points first .. end-1.
export function nextOpening(wave) {
  const first = openSpawnCount(wave);
  const step = CONFIG.spawnSchedule.find((s) => s.wave > wave);
  if (!step) return null;
  return { wave: step.wave, count: step.count, first, end: first + step.count };
}

// What a spawn point is at wave `wave`:
//   'open'  sends Grunts now
//   'next'  is in the group that opens next (its route is shown dashed as a warning)
//   'later' opens after that
export function spawnStatus(wave, index) {
  if (index < openSpawnCount(wave)) return 'open';
  const next = nextOpening(wave);
  if (next && index < next.end) return 'next';
  return 'later';
}

// The wave in which spawn point number `index` opens (shown on its marker).
export function spawnOpensAt(index) {
  let total = 0;
  for (const step of CONFIG.spawnSchedule) {
    total += step.count;
    if (index < total) return step.wave;
  }
  return Infinity;
}

// The warning shown in the build phase of wave `wave`, or null if no spawn point opens soon.
export function spawnNotice(wave) {
  const now = CONFIG.spawnSchedule.find((s) => s.wave === wave && wave > 1);
  const soon = CONFIG.spawnSchedule.find((s) => s.wave === wave + 1);
  const words = (count) => (count === 1 ? '1 new spawn point' : count + ' new spawn points');
  if (now) return words(now.count) + (now.count === 1 ? ' opens' : ' open') + ' this wave!';
  if (soon) return 'Next wave: ' + words(soon.count) + (soon.count === 1 ? ' opens.' : ' open.');
  return null;
}
