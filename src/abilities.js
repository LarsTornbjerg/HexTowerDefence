// abilities.js - the enemy's abilities (GDD: Enemy abilities).
//
// When a wave ends, the enemy uses ONE ability, picked at random from CONFIG.enemyAbilities.pool.
// The pick is seeded from the map's seed and the wave number, so replaying a seed gives the same
// abilities. Four abilities so far:
//   burn    some grass tiles become burnt: no tower can be built there any more
//   spawn   a new spawn point appears (all Grunts of a wave are shared out evenly between them)
//   speed   some grass tiles become speed tiles: an enemy that steps on one runs faster for a
//           moment, and Grunts go out of their way to walk over them (see pathing.js)
//   checkpoint  a free grass tile away from the enemy routes becomes a checkpoint: every enemy must walk over it (and over every
//           other checkpoint) before it goes to the castle (see pathing.js)
// The tiles change on the map of the stage, so they last until the stage ends (the next stage has a
// new map). Nothing here draws anything.

import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import { makeRng } from './rng.js';
import { pickNewSpawn } from './generator.js';
import { distance, mapRows } from './hex.js';
import { findRoutes } from './pathing.js';
import { refreshRoutes } from './towers.js';

// The tiles an ability may change: plain grass with no tower on it, that is not the castle or a
// spawn point. A list of { col, row }, in tile order.
function freeGrass(state) {
  const { map } = state;
  const list = [];
  for (let row = 0; row < mapRows(); row++) {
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

// The map of `state` with one more checkpoint, on `tile`.
function withCheckpoint(state, tile) {
  const tiles = state.map.tiles.map((row) => [...row]);
  tiles[tile.row][tile.col] = TILE.CHECKPOINT;
  return { ...state.map, tiles, checkpoints: [...(state.map.checkpoints || []), tile] };
}

// The free grass tiles that can be a checkpoint: every spawn point must still have a route over it
// (a tile walled in by towers or rocks is no good).
function checkpointTiles(state) {
  return freeGrass(state).filter((tile) => findRoutes(withCheckpoint(state, tile), state.towers, state.levels) !== null);
}

// How many tiles `tile` is away from the nearest tile of any enemy route (0 = on a route).
function distanceToRoutes(state, tile) {
  let nearest = Infinity;
  for (const { route } of state.routes) {
    for (const t of route) nearest = Math.min(nearest, distance(tile.col, tile.row, t.col, t.row));
  }
  return nearest;
}

// The tiles of `tiles` that are at least `minRouteDistance` tiles (config) away from every enemy route
// as it is now. When there are none that far away, the farthest ones there are.
// (Routes go over every older checkpoint, so this also keeps checkpoints apart from each other.)
function awayFromRoutes(state, tiles) {
  const far = tiles.map((tile) => distanceToRoutes(state, tile));
  const wanted = Math.min(CONFIG.enemyAbilities.checkpoint.minRouteDistance, Math.max(...far));
  return tiles.filter((_, i) => far[i] >= wanted);
}

// How many checkpoints every map of this run has without any pick: `checkpoint.atStart` plus the
// character's own (Chuck Checkpoint).
export function baseCheckpoints(state) {
  return CONFIG.enemyAbilities.checkpoint.atStart + CONFIG.characters[state.character].checkpoints;
}

// The checkpoints a new stage map starts with: the base ones plus one for every "checkpoint" pick
// of the run, placed like the ability places them, away from the enemy routes. The same map seed gives the same tiles.
export function placeStartCheckpoints(state) {
  const rng = makeRng((state.map.seed || '') + '#startcheckpoint');
  const count = baseCheckpoints(state) + (state.extraCheckpoints || 0);
  for (let i = 0; i < count; i++) {
    const options = checkpointTiles(state);
    if (options.length === 0) return; // no room
    state.map = withCheckpoint(state, rng.pick(awayFromRoutes(state, options)));
    refreshRoutes(state);
  }
}

// Debug button: switch the order in which checkpoints are visited ('shortest' <-> 'fixed') and work
// out the routes again. Not during a wave, because routes are fixed then. Returns the order in use.
export function toggleCheckpointOrder(state) {
  const settings = CONFIG.enemyAbilities.checkpoint;
  if (state.phase !== 'build') return settings.order;
  settings.order = settings.order === 'fixed' ? 'shortest' : 'fixed';
  refreshRoutes(state);
  return settings.order;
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
  checkpoint: {
    canUse: (state) => checkpointTiles(state).length > 0,
    use(state, rng) {
      // Any tile that is not too close to the enemy routes, picked by the seed
      const tile = rng.pick(awayFromRoutes(state, checkpointTiles(state)));
      state.map = withCheckpoint(state, tile);
      return { text: 'The enemy placed a checkpoint! Every enemy must walk over it.', tiles: [tile] };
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

// The enemy uses one ability now (call it when a wave has ended and a build
// phase follows). The routes are worked out again, because the map may have changed. The result is
// also kept in state.lastAbility = { id, text, tiles, wave } for the screen to tell the player.
// Returns that, or null when no ability can be used.
export function useEnemyAbility(state) {
  state.lastAbility = null;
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
