// generator.js - makes a map from a seed, and checks that the map is good enough to play.
//
// How it works: build a candidate map from the seed, check it, and if it fails build another
// (attempt 1, 2, 3 ...). The attempts are also seeded, so the same seed always ends up
// with the same map, however many attempts it needed.

import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import { neighbors, distance, mapRows, setMapRows } from './hex.js';
import { makeRng } from './rng.js';
import { computeFlowField, traceRoute, reachesCheckpoints } from './pathing.js';

// Every tile of the map, as a list of { col, row }.
function allTiles() {
  const list = [];
  for (let row = 0; row < mapRows(); row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) {
      list.push({ col, row });
    }
  }
  return list;
}

// Is this tile on the outer edge of the map?
function isEdge(tile) {
  return (
    tile.col === 0 ||
    tile.row === 0 ||
    tile.col === CONFIG.mapCols - 1 ||
    tile.row === mapRows() - 1
  );
}

// Does any tile next to `tile` hold a rock, water or lava?
// Rule: the tiles around the castle and around a spawn point are plain ground or buff only, so
// they are never walled in or slowed by terrain, and towers can be built there.
function touchesHazard(tiles, tile) {
  return neighbors(tile.col, tile.row).some((n) => {
    const type = tiles[n.row][n.col];
    return type === TILE.ROCK || type === TILE.WATER || type === TILE.LAVA;
  });
}

// The share of the map that `type` should have: [lowest, highest]
function shareOf(type, counts) {
  if (type === TILE.ROCK && counts && counts.rockShare) return counts.rockShare;
  return CONFIG.generator.share[type];
}

// Plan the clusters of a terrain that is mostly single tiles: `total` tiles become mostly
// clusters of 1, and each one has the chance `pairChance` (0 to 1) of being a pair of 2 instead.
// Example: 4 tiles could become [1, 1, 1, 1] (almost always) or [2, 1, 1].
function planMostlySingles(total, pairChance, rng) {
  const sizes = [];
  let left = total;
  while (left > 0) {
    const size = left >= 2 && rng.next() < pairChance ? 2 : 1;
    sizes.push(size);
    left -= size;
  }
  return sizes;
}

// The sizes of the groups of touching tiles of one terrain type on the map.
// Example: two rocks next to each other and one on its own give [2, 1].
function groupSizes(tiles, type) {
  const seen = new Set();
  const sizes = [];
  for (const start of allTiles()) {
    if (tiles[start.row][start.col] !== type || seen.has(tileIndex(start.col, start.row))) continue;
    // Walk out from this tile to every touching tile of the same type
    const todo = [start];
    seen.add(tileIndex(start.col, start.row));
    let size = 0;
    while (todo.length > 0) {
      const tile = todo.pop();
      size++;
      for (const n of neighbors(tile.col, tile.row)) {
        const index = tileIndex(n.col, n.row);
        if (tiles[n.row][n.col] === type && !seen.has(index)) {
          seen.add(index);
          todo.push(n);
        }
      }
    }
    sizes.push(size);
  }
  return sizes;
}

// Split `total` tiles into cluster sizes between minSize and maxSize.
// Example: 7 water tiles with sizes 2 to 5 could become [3, 4] or [2, 5] or [5, 2].
function planClusterSizes(total, minSize, maxSize, rng) {
  const sizes = [];
  let left = total;
  while (left > 0) {
    if (left <= maxSize) {
      sizes.push(left);
      break;
    }
    // Leave at least minSize behind so the last cluster is not too small
    const biggest = Math.min(maxSize, left - minSize);
    const size = rng.int(minSize, biggest);
    sizes.push(size);
    left -= size;
  }
  return sizes;
}

// How long the starting route must be: [fewest, most] steps.
function pathStepsOf(counts) {
  return (counts && counts.pathSteps) || CONFIG.generator.pathSteps;
}

// Build one candidate map. Returns null if the terrain could not be placed.
// `counts` (optional) = an exact number of tiles for some terrains, e.g. { buff: 1, water: 1, lava: 1 }
// (the game does this). A terrain that is not in `counts` gets a random number inside its share.
// `counts.rockShare` (optional) = another share for rock than the one in the config.
// `counts.rows` and `counts.pathSteps` (optional) = a taller map and the route length it needs.
function buildCandidate(seed, attempt, counts = null) {
  const rng = makeRng(seed + '#' + attempt);
  const cols = CONFIG.mapCols;
  const rows = (counts && counts.rows) || CONFIG.mapRows;
  setMapRows(rows);
  const settings = CONFIG.generator;
  const pathSteps = pathStepsOf(counts);

  // Start with all normal ground.
  const tiles = [];
  for (let row = 0; row < rows; row++) {
    tiles.push(new Array(cols).fill(TILE.NORMAL));
  }

  // The map is built as if the castle were the middle tile of the bottom row. In a game the castle
  // is then moved as far from the spawn points as it can be (withFarthestCastle below).
  // The first spawn point is a random tile in the top `startRows` rows.
  const castle = { col: Math.floor(cols / 2), row: rows - 1 };
  const spawn = { col: rng.int(0, cols - 1), row: rng.int(0, settings.spread.startRows - 1) };
  const keepClear = new Set([
    tileIndex(castle.col, castle.row),
    tileIndex(spawn.col, spawn.row),
  ]);
  const everyTile = allTiles();

  // The tiles that touch the castle or the first spawn point: only buff may go there, no rock,
  // water or lava. (The other spawn points are picked later, and pickSpawns avoids tiles that
  // touch a rock, water or lava.)
  const hazardFree = new Set();
  for (const special of [castle, spawn]) {
    for (const n of neighbors(special.col, special.row)) hazardFree.add(tileIndex(n.col, n.row));
  }

  // A tile where terrain of `type` may still be placed: plain ground, not the castle or the
  // spawn, and not next to them unless the terrain is buff.
  function isFree(tile, type) {
    const index = tileIndex(tile.col, tile.row);
    if (tiles[tile.row][tile.col] !== TILE.NORMAL || keepClear.has(index)) return false;
    return type === TILE.BUFF || !hazardFree.has(index);
  }

  // Clusters of the same terrain must not touch each other (rocks stay scattered, and water,
  // lava and buff stay single tiles), so a tile of `type` may not touch a tile of the same type
  // that belongs to another cluster. `cluster` is the tiles of the cluster we are building now.
  function fitsApart(type, tile, cluster) {
    for (const n of neighbors(tile.col, tile.row)) {
      const inCluster = cluster.some((c) => c.col === n.col && c.row === n.row);
      if (tiles[n.row][n.col] === type && !inCluster) return false;
    }
    return true;
  }

  // Is every rock, water and lava tile at least `apart` tiles from `tile`?
  function farFromHazards(tile, apart) {
    return apart <= 1 || everyTile.every((t) => {
      const type = tiles[t.row][t.col];
      const hazard = type === TILE.ROCK || type === TILE.WATER || type === TILE.LAVA;
      return !hazard || distance(tile.col, tile.row, t.col, t.row) >= apart;
    });
  }

  // Place ONE cluster of `size` tiles. The first tile is picked from `startOptions`
  // (any free tile if that is null), the others grow outwards from it.
  function placeCluster(type, size, startOptions) {
    const options = (startOptions || everyTile).filter(
      (t) => isFree(t, type) && fitsApart(type, t, [])
    );
    if (options.length === 0) return false;

    const first = rng.pick(options);
    const cluster = [first];
    tiles[first.row][first.col] = type;

    while (cluster.length < size) {
      // Free tiles that touch the cluster
      const edge = [];
      for (const t of cluster) {
        for (const n of neighbors(t.col, t.row)) {
          const known = edge.some((e) => e.col === n.col && e.row === n.row);
          if (!known && isFree(n, type) && fitsApart(type, n, cluster)) edge.push(n);
        }
      }
      if (edge.length === 0) {
        // Boxed in, cannot grow. Take back the tiles of this cluster so none are left over.
        for (const t of cluster) tiles[t.row][t.col] = TILE.NORMAL;
        return false;
      }
      const next = rng.pick(edge);
      tiles[next.row][next.col] = type;
      cluster.push(next);
    }
    return true;
  }

  // Place all the tiles of one terrain type, in clusters, using the shares from the config.
  // `startOptions` = where clusters may start (null = anywhere).
  // `lineTiles` (optional) = tiles near the direct line from spawn to castle. Each cluster
  // starts there with the chance `lineBias` from the config, so there is something in the way.
  function placeTerrain(type, startOptions, lineTiles) {
    const [lowShare, highShare] = shareOf(type, counts);
    const lowCount = Math.ceil(lowShare * everyTile.length);
    const highCount = Math.floor(highShare * everyTile.length);
    const total = counts && counts[type] !== undefined ? counts[type] : rng.int(lowCount, highCount);
    // Rock is in clusters of 1 to 2; water, lava and buff are single tiles with a rare pair
    const sizes = settings.pairChance[type] !== undefined
      ? planMostlySingles(total, settings.pairChance[type], rng)
      : planClusterSizes(total, ...settings.clusterSize[type], rng);
    for (const size of sizes) {
      const onTheLine = lineTiles && rng.next() < settings.lineBias;
      // Special tiles mostly keep off the edge of the map
      const offEdge = rng.next() >= settings.edgeChance;
      const wanted = (t) => !offEdge || !isEdge(t);
      const anywhere = startOptions || everyTile;
      // Rock, water and lava also keep their distance from each other (buff tiles do not: they
      // are placed close to the route)
      const spacing = type === TILE.BUFF ? 0 : settings.spacing;
      // The places to try, the best ones first. Each later list asks for less.
      const tries = [];
      for (let apart = spacing; apart >= 0; apart--) {
        const roomy = (t) => wanted(t) && farFromHazards(t, apart);
        if (onTheLine) tries.push(lineTiles.filter(roomy));
        tries.push(anywhere.filter(roomy));
      }
      tries.push(anywhere);
      if (!tries.some((options) => placeCluster(type, size, options))) return false;
    }
    return true;
  }

  // The direct line: the route across an EMPTY map, and every tile within `lineWidth` of it.
  const emptyField = computeFlowField(tiles, castle, new Set());
  const directRoute = traceRoute(tiles, emptyField, spawn);
  const lineTiles = everyTile.filter((t) =>
    directRoute.some((r) => distance(t.col, t.row, r.col, r.row) <= settings.lineWidth)
  );

  if (!placeTerrain(TILE.ROCK, null, lineTiles)) return null;
  if (!placeTerrain(TILE.WATER, null, lineTiles)) return null;
  if (!placeTerrain(TILE.LAVA, null, lineTiles)) return null;

  // Buff tiles cost the same as normal ground, so they do not change the route.
  // That means we can find the starting route first and put the buff tiles next to it.
  const field = computeFlowField(tiles, castle, new Set());
  const route = traceRoute(tiles, field, spawn);
  if (route === null) return null;
  // Most candidates fail on the length of this route (validateMap checks it again), so stop here
  // instead of placing buff tiles and spawn points that will be thrown away. (Buff tiles cost the
  // same as normal ground, so they cannot change the route, and a map that passes is the same.)
  const steps = route.length - 1;
  if (steps < pathSteps[0] || steps > pathSteps[1]) return null;
  const nearRoute = everyTile.filter((t) =>
    route.some((r) => distance(t.col, t.row, r.col, r.row) <= settings.buffNearPath.distance)
  );
  if (!placeTerrain(TILE.BUFF, nearRoute)) return null;

  // The other spawn points go on the map edge, now that the terrain is final.
  const spawns = pickSpawns(tiles, castle, spawn, rng, pathSteps[0]);
  if (spawns === null) return null;

  return { tiles, castle, spawns };
}

// Pick the other spawn points (the first one is already chosen). Returns the whole list of
// spawn points in the order they open, or null if no good places were found.
// A starting spawn point must be: anywhere in the top `startRows` rows, on normal ground with no
// rock, water or lava next to it, able to reach the castle, far enough from the castle, and far enough from
// every other spawn point (4 tiles, see config.js).
function pickSpawns(tiles, castle, firstSpawn, rng, fewestSteps) {
  const settings = CONFIG.generator.spread;
  const field = computeFlowField(tiles, castle, new Set());

  const candidates = allTiles().filter(
    (t) =>
      t.row < settings.startRows &&
      tiles[t.row][t.col] === TILE.NORMAL &&
      field[tileIndex(t.col, t.row)] !== Infinity &&
      field[tileIndex(t.col, t.row)] >= fewestSteps &&
      !touchesHazard(tiles, t) &&
      distance(t.col, t.row, castle.col, castle.row) >= settings.minCastleDistance &&
      !(t.col === firstSpawn.col && t.row === firstSpawn.row)
  );

  // Picking at random can paint us into a corner, so we may start over a few times.
  for (let attempt = 0; attempt < settings.tries; attempt++) {
    const spawns = [firstSpawn];
    while (spawns.length < settings.count) {
      const options = candidates.filter((t) =>
        spawns.every((s) => distance(t.col, t.row, s.col, s.row) >= settings.startDistance)
      );
      if (options.length === 0) break;
      spawns.push(rng.pick(options));
    }
    if (spawns.length === settings.count) return spawns;
  }
  return null;
}

// A NEW spawn point for a map that is already being played (the enemy ability "spawn", see
// abilities.js). It goes on the
// map edge in the top half, on plain grass with no rock, water or lava next to it, far enough from
// the castle and from every spawn point that is already there, and able to reach the castle (and
// every checkpoint). The
// towers count as walls for that last rule, and a tile with a tower on it is not allowed.
// `towers` = a Map or Set of tile indexes (see towers.js). Returns { col, row }, or null if there is
// no place left. `rng` picks among the places that are left.
export function pickNewSpawn(map, towers, rng) {
  const settings = CONFIG.generator.spread;
  const field = computeFlowField(map.tiles, map.castle, towers);
  const options = allTiles().filter((t) => {
    const index = tileIndex(t.col, t.row);
    return (
      isEdge(t) &&
      t.row <= settings.lastRow &&
      map.tiles[t.row][t.col] === TILE.NORMAL &&
      !towers.has(index) &&
      field[index] !== Infinity &&
      !touchesHazard(map.tiles, t) &&
      distance(t.col, t.row, map.castle.col, map.castle.row) >= settings.minCastleDistance &&
      map.spawns.every((s) => distance(t.col, t.row, s.col, s.row) >= settings.minDistance) &&
      reachesCheckpoints(map, towers, t)
    );
  });
  return options.length > 0 ? rng.pick(options) : null;
}

// Check a map against the GDD rules. Returns a list of problems (empty list = the map is good).
// `counts` (optional) = the exact tile counts the map was asked for (see buildCandidate): those
// terrains must have exactly that many tiles instead of a share of the map.
export function validateMap(map, counts = null) {
  setMapRows(map.tiles.length);
  const settings = CONFIG.generator;
  const pathSteps = pathStepsOf(counts);
  const problems = [];
  const spawn = map.spawns[0];

  const field = computeFlowField(map.tiles, map.castle, new Set());
  const route = traceRoute(map.tiles, field, spawn);

  // 1. There is a route, and it is 14 to 20 steps (so there is something to extend,
  //    but the map is not already a maze).
  if (route === null) {
    problems.push('no route from the first spawn point');
  } else {
    const steps = route.length - 1;
    if (steps < pathSteps[0] || steps > pathSteps[1]) {
      problems.push('starting route is ' + steps + ' steps');
    }
  }

  // 1b. Each terrain type has its share of the map (GDD table).
  const everyTile = allTiles();
  for (const type of ['rock', 'water', 'lava', 'buff']) {
    const count = everyTile.filter((t) => map.tiles[t.row][t.col] === type).length;
    const [low, high] = shareOf(type, counts);
    if (counts && counts[type] !== undefined) {
      if (count !== counts[type]) problems.push(count + ' ' + type + ' tiles instead of ' + counts[type]);
    } else if (count / everyTile.length < low || count / everyTile.length > high) {
      problems.push(count + ' ' + type + ' tiles is outside its share');
    }
  }

  // 1b2. Terrain stays scattered: no group of touching tiles of one type is bigger than a pair.
  for (const type of ['rock', 'water', 'lava', 'buff']) {
    if (groupSizes(map.tiles, type).some((size) => size > 2)) {
      problems.push('a cluster of more than 2 ' + type + ' tiles');
    }
  }

  // 1c. No rock, water or lava touches the castle or a spawn point.
  for (const special of [map.castle, ...map.spawns]) {
    if (touchesHazard(map.tiles, special)) {
      problems.push('rock, water or lava touches the tile at ' + special.col + ',' + special.row);
    }
  }

  // 2. Enough tiles to build on (normal or buff, not counting the castle and spawn points).
  let buildable = 0;
  for (const t of allTiles()) {
    const type = map.tiles[t.row][t.col];
    const special =
      (t.col === map.castle.col && t.row === map.castle.row) ||
      map.spawns.some((s) => s.col === t.col && s.row === t.row);
    if ((type === TILE.NORMAL || type === TILE.BUFF) && !special) buildable++;
  }
  if (buildable < settings.minBuildable) problems.push('only ' + buildable + ' buildable tiles');

  // 3. At least 3 buff tiles near the starting route (settings.buffNearPath.count).
  if (route !== null) {
    let nearBuff = 0;
    for (const t of allTiles()) {
      if (map.tiles[t.row][t.col] !== TILE.BUFF) continue;
      if (route.some((r) => distance(t.col, t.row, r.col, r.row) <= settings.buffNearPath.distance)) {
        nearBuff++;
      }
    }
    // (a map that asks for fewer buff tiles than that only needs all of them near the route)
    const needNear = counts && counts.buff !== undefined ? Math.min(settings.buffNearPath.count, counts.buff) : settings.buffNearPath.count;
    if (nearBuff < needNear) problems.push('only ' + nearBuff + ' buff tiles near the route');
  }

  // 4. All the spawn points (M3): the right number, each on the edge in the top half of the map,
  //    on normal ground, with a route to the castle, far from the castle and far from each
  //    other (GDD).
  const spread = settings.spread;
  if (map.spawns.length !== spread.count) {
    problems.push(map.spawns.length + ' spawn points instead of ' + spread.count);
  }
  map.spawns.forEach((s, i) => {
    if (i > 0 && field[tileIndex(s.col, s.row)] === Infinity) problems.push('no route from spawn point ' + (i + 1));
    if (s.row >= spread.startRows) problems.push('spawn point ' + (i + 1) + ' is not in the top rows');
    if (map.tiles[s.row][s.col] !== TILE.NORMAL) problems.push('spawn point ' + (i + 1) + ' is not on normal ground');
    if (distance(s.col, s.row, map.castle.col, map.castle.row) < spread.minCastleDistance && map.spawns.length > 1) {
      problems.push('spawn point ' + (i + 1) + ' is too close to the castle');
    }
    for (let j = i + 1; j < map.spawns.length; j++) {
      const other = map.spawns[j];
      if (distance(s.col, s.row, other.col, other.row) < spread.startDistance) {
        problems.push('spawn points ' + (i + 1) + ' and ' + (j + 1) + ' are too close');
      }
    }
  });

  return problems;
}

// The same map with only its first `count` spawn points (1 to the number the map has). The terrain
// does not change, so the "Spawns" button can change the number without making a new map. A spawn
// point that is left out is just plain ground again.
export function withSpawnCount(map, count) {
  const keep = Math.max(1, Math.min(Math.round(count), map.spawns.length));
  return { ...map, spawns: map.spawns.slice(0, keep) };
}

// Does any tile next to `tile` hold water or lava? (Rock is allowed next to the castle.)
function touchesWaterOrLava(tiles, tile) {
  return neighbors(tile.col, tile.row).some((n) => {
    const type = tiles[n.row][n.col];
    return type === TILE.WATER || type === TILE.LAVA;
  });
}

// The same map with the castle as far from the spawn points as it can be: the tile where the
// NEAREST spawn point has the longest way to it (on the map without towers), and of those the one
// that is farthest from all of them together. The castle needs plain grass with no spawn point on
// it and no water or lava next to it (rock is fine). Call it after withSpawnCount, so that only the spawn
// points in use count.
export function withFarthestCastle(map) {
  let best = null;
  for (const tile of allTiles()) {
    if (map.tiles[tile.row][tile.col] !== TILE.NORMAL || touchesWaterOrLava(map.tiles, tile)) continue;
    if (map.spawns.some((s) => s.col === tile.col && s.row === tile.row)) continue;
    const field = computeFlowField(map.tiles, tile, new Set());
    const ways = map.spawns.map((s) => field[tileIndex(s.col, s.row)]);
    if (ways.includes(Infinity)) continue;
    const nearest = Math.min(...ways);
    const total = ways.reduce((sum, way) => sum + way, 0);
    if (!best || nearest > best.nearest || (nearest === best.nearest && total > best.total)) {
      best = { tile, nearest, total };
    }
  }
  return best ? { ...map, castle: best.tile } : map;
}

// Make the map for a seed. The same seed (and the same `counts`) always gives the same map.
// `counts` (optional) = exact numbers of buff, water and/or lava tiles, see buildCandidate.
// Result: { tiles, castle, spawns, seed, attempts }
export function generateMap(seed, counts = null) {
  for (let attempt = 0; attempt < CONFIG.generator.maxAttempts; attempt++) {
    const map = buildCandidate(seed, attempt, counts);
    if (map !== null && validateMap(map, counts).length === 0) {
      map.seed = seed;
      map.attempts = attempt + 1;
      return map;
    }
  }
  throw new Error('No valid map found for seed "' + seed + '"');
}
