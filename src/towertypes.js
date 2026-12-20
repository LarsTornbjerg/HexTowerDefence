// towertypes.js - what each tower type is, and which type is drawn next (GDD: Tower variants).
// The numbers live in CONFIG.towerTypes. Nothing here draws anything.

import { CONFIG } from './config.js';
import { makeRng } from './rng.js';

// All the type ids, in tray order: ['arrow', 'mortar', 'buffing', 'frost', 'stun']
export function typeIds() {
  return Object.keys(CONFIG.towerTypes);
}

// The config entry of a type.
export function typeOf(id) {
  return CONFIG.towerTypes[id];
}

// Does this type shoot? (Arrow, Mortar and Water do. Buffing, Frost, Stun and Lure never attack.)
export function attacks(id) {
  return typeOf(id).damage > 0;
}

// Can this type only be built on a tile that touches water? (the Water tower)
export function needsWater(id) {
  return Boolean(typeOf(id).needsWater);
}

// How many times stronger a tower of this level is: level 1 = 1, level 2 = 1.5, level 3 = 2
// (GDD: Tower upgrades). Damage, aura strength and stun time are multiplied by this.
export function levelFactor(level) {
  return 1 + CONFIG.tower.levelBonus * (level - 1);
}

// Sort a tray (a list of type ids) into tray order.
export function sortTray(tray) {
  const order = typeIds();
  return tray.sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

// The towers granted when a wave ends (GDD: Random draw): `count` types picked at random,
// each with its chance from CONFIG.towerTypes[...].weight, or from `pool` (a map of type id to
// chance, the roguelike run's draw pool) when one is given. A type missing from the pool never comes.
// The draw comes from the map's seed and the wave number, so the same map always gives the
// same towers in the same order, and Restart replays them.
export function drawTowerTypes(seed, wave, count, pool = null) {
  const rng = makeRng(seed + '#towers#' + wave);
  const weightOf = (id) => (pool ? pool[id] || 0 : typeOf(id).weight);
  const ids = typeIds();
  const total = ids.reduce((sum, id) => sum + weightOf(id), 0);
  const drawn = [];
  for (let i = 0; i < count; i++) {
    let roll = rng.next() * total;
    // The fallback is the last type that can be drawn at all
    let pick = [...ids].reverse().find((id) => weightOf(id) > 0);
    for (const id of ids) {
      if (roll < weightOf(id)) {
        pick = id;
        break;
      }
      roll -= weightOf(id);
    }
    drawn.push(pick);
  }
  return drawn;
}
