// abilities.js - the enemy's abilities (roguelike mode, GDD: Enemy abilities).
//
// When a wave ends, the enemy uses ONE ability, picked at random from CONFIG.enemyAbilities.pool.
// The pick is seeded from the map's seed and the wave number, so replaying a seed gives the same
// abilities. Three abilities so far:
//   burn    some grass tiles become burnt: no tower can be built there any more
//   spawn   a new spawn point appears (all Grunts of a wave are shared out evenly between them)
//   speed   some grass tiles become speed tiles: an enemy that steps on one runs faster for a
//           moment, and Grunts go out of their way to walk over them (see pathing.js)
// The tiles change on the map of the stage, so they last until the stage ends (the next stage has a
// new map). Nothing here draws anything.

import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import { makeRng } from './rng.js';
import { pickNewSpawn } from './generator.js';
import { refreshRoutes } from './towers.js';

// The tiles an ability may change: plain grass with no tower on it, that is not the castle or a
// spawn point. A list of { col, row }, in tile order.
function freeGrass(state) {
  const { map } = state;
  const list = [];
  for (let row = 0; row < CONFIG.mapRows; row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) {
      if (map.tiles[row][col] !== TILE.NORMAL) continue;
      if (state.towers.has(tileIndex(col, row))) continue;
      if (map.castle.col === col && map.castle.row === row) continue;
      if (map.spawns.some((s) => s.col === col && s.row === row)) continue;
      list.push({ col, row });
    }
  }
  return list;
}

// Turn up to `count` random free grass tiles into tiles of type `type`. The map gets a new tiles
// list (the old map object is not changed). Returns the tiles that changed.
function changeGrass(state, rng, count, type) {
  const options = freeGrass(state);
  const chosen = [];
  while (chosen.length < count && options.length > 0) {
    chosen.push(...options.splice(rng.int(0, options.length - 1), 1));
  }
  const tiles = state.map.tiles.map((row) => [...row]);
  for (const t of chosen) tiles[t.row][t.col] = type;
  state.map = { ...state.map, tiles };
  return chosen;
}

// One entry per ability:
//   canUse(state)      is there room for it right now?
//   use(state, rng)    do it; returns { text, tiles } (text = what the player is told)
const ABILITIES = {
  burn: {
    canUse: (state) => freeGrass(state).length > 0,
    use(state, rng) {
      const tiles = changeGrass(state, rng, CONFIG.enemyAbilities.burn.tiles, TILE.BURNT);
      return { text: 'The enemy burnt ' + tiles.length + (tiles.length === 1 ? ' grass tile!' : ' grass tiles!'), tiles };
    },
  },
  speed: {
    canUse: (state) => freeGrass(state).length > 0,
    use(state, rng) {
      const tiles = changeGrass(state, rng, CONFIG.enemyAbilities.speed.tiles, TILE.SPEED);
      return { text: 'The enemy made ' + tiles.length + (tiles.length === 1 ? ' speed tile!' : ' speed tiles!'), tiles };
    },
  },
  spawn: {
    canUse: (state) => pickNewSpawn(state.map, state.towers, makeRng('probe')) !== null,
    use(state, rng) {
      const spawn = pickNewSpawn(state.map, state.towers, rng);
      state.map = { ...state.map, spawns: [...state.map.spawns, spawn] };
      return { text: 'The enemy opened a new spawn point!', tiles: [spawn] };
    },
  },
};

// The abilities in the pool that can be used right now.
export function usableAbilities(state) {
  return CONFIG.enemyAbilities.pool.filter((id) => ABILITIES[id] && ABILITIES[id].canUse(state));
}

// The enemy uses one ability now (roguelike mode only; call it when a wave has ended and a build
// phase follows). The routes are worked out again, because the map may have changed. The result is
// also kept in state.lastAbility = { id, text, tiles, wave } for the screen to tell the player.
// Returns that, or null when no ability can be used (or this is not roguelike mode).
export function useEnemyAbility(state) {
  state.lastAbility = null;
  if (state.mode !== 'roguelike') return null;
  const usable = usableAbilities(state);
  if (usable.length === 0) return null;

  // Seeded by the map and the wave: the same stage always gets the same abilities in the same order
  // (as long as the player's towers leave the same room, since an ability needs free tiles)
  const rng = makeRng((state.map.seed || '') + '#ability#' + state.wave);
  const id = rng.pick(usable);
  const result = ABILITIES[id].use(state, rng);
  refreshRoutes(state);
  state.lastAbility = { id, text: result.text, tiles: result.tiles, wave: state.wave };
  return state.lastAbility;
}
