// generator.js - makes a map from a seed, and checks that the map is good enough to play.
//
// How it works: build a candidate map from the seed, check it, and if it fails build another
// (attempt 1, 2, 3 ...). The attempts are also seeded, so the same seed always ends up
// with the same map, however many attempts it needed.

import { CONFIG } from './config.js';
import { TILE, tileIndex } from './grid.js';
import { neighbors, distance } from './hex.js';
import { makeRng } from './rng.js';
import { computeFlowField, traceRoute } from './pathing.js';

// Every tile of the map, as a list of { col, row }.
function allTiles() {
  const list = [];
  for (let row = 0; row < CONFIG.mapRows; row++) {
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
    tile.row === CONFIG.mapRows - 1
  );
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

// Build one candidate map. Returns null if the terrain could not be placed.
function buildCandidate(seed, attempt) {
  const rng = makeRng(seed + '#' + attempt);
  const cols = CONFIG.mapCols;
  const rows = CONFIG.mapRows;
  const settings = CONFIG.generator;

  // Start with all normal ground.
  const tiles = [];
  for (let row = 0; row < rows; row++) {
    tiles.push(new Array(cols).fill(TILE.NORMAL));
  }

  // The castle is always the middle tile of the bottom row (GDD).
  // The first spawn point is a random tile on the top edge.
  const castle = { col: Math.floor(cols / 2), row: rows - 1 };
  const spawn = { col: rng.int(0, cols - 1), row: 0 };
  const keepClear = new Set([
    tileIndex(castle.col, castle.row),
    tileIndex(spawn.col, spawn.row),
  ]);
  const everyTile = allTiles();

  // A tile where terrain may still be placed: plain ground, and not the castle or the spawn.
  function isFree(tile) {
    return tiles[tile.row][tile.col] === TILE.NORMAL && !keepClear.has(tileIndex(tile.col, tile.row));
  }

  // Rocks should be scattered singles and pairs, so a rock may not touch another cluster of rocks.
  // `cluster` is the tiles of the rock cluster we are building right now.
  function rockFits(tile, cluster) {
    for (const n of neighbors(tile.col, tile.row)) {
      const inCluster = cluster.some((c) => c.col === n.col && c.row === n.row);
      if (tiles[n.row][n.col] === TILE.ROCK && !inCluster) return false;
    }
    return true;
  }

  // Place ONE cluster of `size` tiles. The first tile is picked from `startOptions`
  // (any free tile if that is null), the others grow outwards from it.
  function placeCluster(type, size, startOptions) {
    const options = (startOptions || everyTile).filter(
      (t) => isFree(t) && (type !== TILE.ROCK || rockFits(t, []))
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
          if (!known && isFree(n) && (type !== TILE.ROCK || rockFits(n, cluster))) edge.push(n);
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
    const [lowShare, highShare] = settings.share[type];
    const [minSize, maxSize] = settings.clusterSize[type];
    const lowCount = Math.ceil(lowShare * everyTile.length);
    const highCount = Math.floor(highShare * everyTile.length);
    const total = rng.int(lowCount, highCount);
    for (const size of planClusterSizes(total, minSize, maxSize, rng)) {
      const onTheLine = lineTiles && rng.next() < settings.lineBias;
      let placed = placeCluster(type, size, onTheLine ? lineTiles : startOptions);
      // If the line was too crowded, try again anywhere
      if (!placed && onTheLine) placed = placeCluster(type, size, startOptions);
      if (!placed) return false;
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
  const nearRoute = everyTile.filter((t) =>
    route.some((r) => distance(t.col, t.row, r.col, r.row) <= settings.buffNearPath.distance)
  );
  if (!placeTerrain(TILE.BUFF, nearRoute)) return null;

  return { tiles, castle, spawns: [spawn] };
}

// Check a map against the GDD rules. Returns a list of problems (empty list = the map is good).
export function validateMap(map) {
  const settings = CONFIG.generator;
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
    if (steps < settings.pathSteps[0] || steps > settings.pathSteps[1]) {
      problems.push('starting route is ' + steps + ' steps');
    }
  }

  // 1b. Each terrain type has its share of the map (GDD table).
  const everyTile = allTiles();
  for (const type of ['rock', 'water', 'lava', 'buff']) {
    const count = everyTile.filter((t) => map.tiles[t.row][t.col] === type).length;
    const [low, high] = settings.share[type];
    if (count / everyTile.length < low || count / everyTile.length > high) {
      problems.push(count + ' ' + type + ' tiles is outside its share');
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

  // 3. At least 4 buff tiles near the starting route.
  if (route !== null) {
    let nearBuff = 0;
    for (const t of allTiles()) {
      if (map.tiles[t.row][t.col] !== TILE.BUFF) continue;
      if (route.some((r) => distance(t.col, t.row, r.col, r.row) <= settings.buffNearPath.distance)) {
        nearBuff++;
      }
    }
    if (nearBuff < settings.buffNearPath.count) problems.push('only ' + nearBuff + ' buff tiles near the route');
  }

  // 4. Room for the later spawn points (M3): enough edge tiles that can reach the castle
  //    and are far enough from each other. We pick them greedily, lowest tile index first.
  const spawnsSoFar = [...map.spawns];
  for (const t of allTiles()) {
    if (!isEdge(t) || map.tiles[t.row][t.col] !== TILE.NORMAL) continue;
    if (field[tileIndex(t.col, t.row)] === Infinity) continue; // no route to the castle
    if (t.col === map.castle.col && t.row === map.castle.row) continue;
    const farEnough = spawnsSoFar.every(
      (s) => distance(t.col, t.row, s.col, s.row) >= settings.spread.minDistance
    );
    if (farEnough) spawnsSoFar.push(t);
  }
  if (spawnsSoFar.length < settings.spread.count) {
    problems.push('room for only ' + spawnsSoFar.length + ' spawn points');
  }

  return problems;
}

// Make the map for a seed. The same seed always gives the same map.
// Result: { tiles, castle, spawns, seed, attempts }
export function generateMap(seed) {
  for (let attempt = 0; attempt < CONFIG.generator.maxAttempts; attempt++) {
    const map = buildCandidate(seed, attempt);
    if (map !== null && validateMap(map).length === 0) {
      map.seed = seed;
      map.attempts = attempt + 1;
      return map;
    }
  }
  throw new Error('No valid map found for seed "' + seed + '"');
}
