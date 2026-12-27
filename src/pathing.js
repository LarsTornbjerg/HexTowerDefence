// pathing.js - how enemies find their way to the castle.
//
// THE IDEA ("flow field"):
// Instead of searching from every spawn point, we start at the CASTLE and work outwards.
// Every tile gets a number: the cost for an enemy standing there to reach the castle.
// Then an enemy only has to step to the neighbour with the lowest number, again and again.
// The search method is called Dijkstra. Nothing here draws anything.
//
// LURE TOWERS: a Lure tower is a stop on the way. A route that comes within its pull zone must
// first walk to a tile next to it, and only then go on to the castle (see routeVia below).
//
// SPEED TILES: Grunts take a detour to one only when that gets them there sooner (see quickestRoute).
//
// CHECKPOINTS: stops that every enemy MUST visit before it goes to the castle (see checkpointOrders).

import { CONFIG } from './config.js';
import { tileIndex, tileFromIndex, walkSeconds } from './grid.js';
import { neighbors, distance, mapRows, setMapRows } from './hex.js';
import { typeOf } from './towertypes.js';

// What it costs an enemy to step ONTO a tile of this type (Infinity = cannot enter).
export function costOf(type) {
  return CONFIG.terrainCost[type];
}

// Work out the cost-to-target number for every tile.
//   tiles   = the map's tiles[row][col]
//   target  = { col, row }: the castle, or a tile next to a Lure tower
//   blocked = a Set of tile indexes that enemies cannot enter (these are the towers)
// Result: a list where field[tileIndex(col, row)] is the cost, or Infinity if there is no route.
export function computeFlowField(tiles, target, blocked) {
  setMapRows(tiles.length);
  const total = CONFIG.mapCols * mapRows();
  const field = new Array(total).fill(Infinity);
  const finished = new Array(total).fill(false);
  field[tileIndex(target.col, target.row)] = 0;

  while (true) {
    // Take the unfinished tile with the lowest cost so far.
    // We scan upwards, so on a tie the lowest tile index wins (the same answer every time).
    let current = -1;
    for (let i = 0; i < total; i++) {
      if (finished[i] || field[i] === Infinity) continue;
      if (current === -1 || field[i] < field[current]) current = i;
    }
    if (current === -1) break; // nothing left to reach
    finished[current] = true;

    const col = current % CONFIG.mapCols;
    const row = Math.floor(current / CONFIG.mapCols);
    // An enemy stepping from a neighbour ONTO this tile pays this tile's cost.
    const stepCost = costOf(tiles[row][col]);

    for (const n of neighbors(col, row)) {
      const index = tileIndex(n.col, n.row);
      if (finished[index] || blocked.has(index)) continue; // a tower is a wall
      if (costOf(tiles[n.row][n.col]) === Infinity) continue; // a rock is a wall
      const newCost = field[current] + stepCost;
      if (newCost < field[index]) field[index] = newCost;
    }
  }
  return field;
}

// Follow the flow field from `start` down to the target.
// Result: a list of { col, row }, from `start` to the target, or null if there is no route.
// When two neighbours are equally good, the one with the lower tile index is taken
// (GDD: deterministic ties), so the route never flickers between equal choices.
export function traceRoute(tiles, field, start) {
  if (field[tileIndex(start.col, start.row)] === Infinity) return null;

  const route = [{ col: start.col, row: start.row }];
  let col = start.col;
  let row = start.row;

  // The target is the only tile with cost 0, so we stop there.
  while (field[tileIndex(col, row)] > 0) {
    let best = null;
    let bestScore = Infinity;
    let bestIndex = Infinity;
    for (const n of neighbors(col, row)) {
      const index = tileIndex(n.col, n.row);
      if (field[index] === Infinity) continue;
      // Cost of stepping onto this neighbour, plus what is left from there
      const score = field[index] + costOf(tiles[n.row][n.col]);
      if (score < bestScore || (score === bestScore && index < bestIndex)) {
        best = n;
        bestScore = score;
        bestIndex = index;
      }
    }
    route.push(best);
    col = best.col;
    row = best.row;
  }
  return route;
}

// For every tile of a route: how much route cost is still ahead from there to the end of the
// route. left[i] = what it costs to walk from route[i] to the last tile. Grunts use this to know
// who is furthest along (a Lure tower makes routes that no flow field can measure).
export function routeLeft(tiles, route) {
  const left = new Array(route.length).fill(0);
  for (let i = route.length - 2; i >= 0; i--) {
    left[i] = left[i + 1] + costOf(tiles[route[i + 1].row][route[i + 1].col]);
  }
  return left;
}

// The Lure towers among `towers` (a Map of tile index -> type id), sorted by tile index so the
// result is always the same. Each one has:
//   radius = its pull zone: it only bends routes that come within this many tiles of it (3, plus 1
//            for every level above 1)
//   stops  = the tiles right next to it that a Grunt can walk on (not rock, not another tower),
//            each with the flow field that leads to it. A bent route goes to one of these.
// An empty list when there are no Lure towers (also for a plain Set of walls: map generation).
// `walls` = the tiles that cannot be walked through on the way to a stop (the towers, see findRoutes).
function lureTowers(map, towers, levels, walls) {
  if (!(towers instanceof Map)) return [];
  const lures = [];
  for (const [index, id] of [...towers].sort((a, b) => a[0] - b[0])) {
    const lure = typeOf(id) && typeOf(id).lure;
    if (!lure) continue;
    const at = tileFromIndex(index);
    const level = (levels && levels.get(index)) || 1;
    const radius = lure.radius + (level - 1) * lure.radiusPerLevel;
    const stops = [];
    for (let row = 0; row < mapRows(); row++) {
      for (let col = 0; col < CONFIG.mapCols; col++) {
        const here = tileIndex(col, row);
        if (here === index || towers.has(here)) continue;
        if (costOf(map.tiles[row][col]) === Infinity) continue;
        if (distance(at.col, at.row, col, row) > 1) continue; // only the tiles next to the tower
        stops.push({ tile: { col, row }, field: computeFlowField(map.tiles, { col, row }, walls) });
      }
    }
    lures.push({ at, radius, stops });
  }
  return lures;
}

// Goes on from the end of `walked` (a route so far) to the target of the flow field `field`, bent by
// the Lure towers. The Grunt follows its cheapest way there. If that way comes within the pull zone of
// a Lure tower, it first walks to a tile next to that tower (the stop that adds least to the whole
// trip), and from there the cheapest way is worked out again, so it can be pulled by the next
// Lure tower. A Lure tower the route passes right next to counts as visited. A Lure tower that
// cannot be reached (walled in, or no way on to the target from its stops) is ignored.
// Returns the whole route: `walked` with the new tiles added.
function routeVia(map, field, walked, lures) {
  const same = (a, b) => a.col === b.col && a.row === b.row;
  const visited = (lure, route) => lure.stops.some((s) => route.some((t) => same(t, s.tile)));

  let route = walked;
  let here = route[route.length - 1];
  let todo = lures.filter((lure) => !visited(lure, route));

  while (todo.length > 0) {
    // The Lure towers that pull: the way on from here comes within their radius
    const rest = traceRoute(map.tiles, field, here);
    const pulling = todo.filter((lure) =>
      rest.some((t) => distance(lure.at.col, lure.at.row, t.col, t.row) <= lure.radius)
    );
    let best = null;
    let bestTotal = Infinity;
    for (const lure of pulling) {
      for (const stop of lure.stops) {
        const toStop = stop.field[tileIndex(here.col, here.row)];
        const total = toStop + field[tileIndex(stop.tile.col, stop.tile.row)];
        if (total < bestTotal) {
          best = stop;
          bestTotal = total;
        }
      }
    }
    if (best === null) break; // nothing pulls, or what pulls cannot be reached
    route = route.concat(traceRoute(map.tiles, best.field, here).slice(1));
    here = best.tile;
    todo = todo.filter((lure) => !visited(lure, route));
  }
  return route.concat(traceRoute(map.tiles, field, here).slice(1));
}

// SPEED TILES (an enemy ability, see abilities.js): a Grunt that steps on one runs faster for a short
// time. Grunts only leave their way for a speed tile when that gets them to the castle sooner.
// So we compare: the normal route, against routes that first walk to one or more speed tiles.

// What a route costs a Grunt, counting the speed boosts on it. Without speed tiles this is just the
// sum of the tile costs. A step walked while boosted takes less time, so it counts that much less.
// The boost works as in combat.js: it starts halfway onto the speed tile, lasts `duration` seconds,
// and the same tile does not start it again.
export function boostedCost(map, route) {
  const { boost, duration } = CONFIG.enemyAbilities.speed;
  let total = 0;
  let boostLeft = 0; // seconds of boost left
  let boostedOn = -1; // the speed tile that gave the last boost

  for (let i = 1; i < route.length; i++) {
    const to = route[i];
    const toType = map.tiles[to.row][to.col];
    let normal = 0; // seconds this step takes without a boost
    let actual = 0; // seconds it really takes

    // The first half of a step is walked on the tile left behind, the second half on the new one
    for (const [half, tile] of [route[i - 1], to].entries()) {
      const index = tileIndex(tile.col, tile.row);
      if (half === 1 && toType === 'speed' && index !== boostedOn) {
        boostLeft = duration;
        boostedOn = index;
      }
      const seconds = walkSeconds(map, map.tiles[tile.row][tile.col]) / CONFIG.grunt.tilesPerSecond / 2;
      const boosted = Math.min(boostLeft, seconds / (1 + boost)); // seconds spent running fast
      boostLeft -= boosted;
      normal += seconds;
      actual += boosted + (seconds - boosted * (1 + boost));
    }
    total += costOf(toType) * (actual / normal);
  }
  return total;
}

// Every speed tile of the map, with the flow field that leads to it (around the `walls`).
function speedTiles(map, walls) {
  const found = [];
  for (let row = 0; row < mapRows(); row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) {
      if (map.tiles[row][col] !== 'speed') continue;
      found.push({ field: computeFlowField(map.tiles, { col, row }, walls), at: tileIndex(col, row) });
    }
  }
  return found;
}

// CHECKPOINTS (an enemy ability, see abilities.js): every enemy must walk over all of them before it
// goes to the castle.

// The walls for the parts of a trip that come before the castle: the towers, and the castle itself
// (an enemy cannot walk through the castle on its way to a checkpoint).
function wallsWithCastle(map, blocked) {
  const towers = blocked instanceof Map ? blocked.keys() : blocked;
  return new Set([...towers, tileIndex(map.castle.col, map.castle.row)]);
}

// Every checkpoint of the map, in the order they appeared, with the flow field that leads to it.
function checkpointStops(map, blocked) {
  const list = map.checkpoints || [];
  if (list.length === 0) return [];
  const walls = wallsWithCastle(map, blocked);
  return list.map((tile) => ({ field: computeFlowField(map.tiles, tile, walls) }));
}

// Can an enemy on `tile` walk to every checkpoint of the map? (`blocked` = the towers)
export function reachesCheckpoints(map, blocked, tile) {
  return checkpointStops(map, blocked).every((c) => c.field[tileIndex(tile.col, tile.row)] !== Infinity);
}

// The orders in which the checkpoints may be visited, as a list of lists.
//   'fixed'     only the order they appeared in
//   'shortest'  every possible order (a stage has at most 4 checkpoints, so at most 24 orders)
function checkpointOrders(checkpoints) {
  if (CONFIG.enemyAbilities.checkpoint.order === 'fixed') return [checkpoints];
  if (checkpoints.length <= 1) return [checkpoints];
  const orders = [];
  for (const first of checkpoints) {
    const others = checkpoints.filter((c) => c !== first);
    for (const rest of checkpointOrders(others)) orders.push([first, ...rest]);
  }
  return orders;
}

// The quickest route from `spawn` to the castle, over every checkpoint. Start with the normal route
// (with checkpoints: the best of the orders they may be visited in). Then try to add each speed
// tile as a stop on the way, keep the one that helps the most, and repeat until no other speed
// tile makes the trip any quicker.
function quickestRoute(map, field, spawn, speeds, lures, checkpoints) {
  // The route that walks to each tile of `stops` in turn, and then to the castle
  const routeThrough = (stops) => {
    let route = [{ col: spawn.col, row: spawn.row }];
    for (const stop of stops) route = routeVia(map, stop.field, route, lures);
    return routeVia(map, field, route, lures);
  };

  // A speed tile walled off by towers cannot be a stop
  const reachable = speeds.filter((s) => s.field[tileIndex(spawn.col, spawn.row)] !== Infinity);

  let stops = null;
  let route = null;
  let cost = Infinity;
  for (const order of checkpointOrders(checkpoints)) {
    const tryRoute = routeThrough(order);
    const tryCost = boostedCost(map, tryRoute);
    // (on a tie the first order wins, so the route never flickers)
    if (tryCost < cost - 0.000001) {
      stops = order;
      route = tryRoute;
      cost = tryCost;
    }
  }
  while (true) {
    let better = null;
    for (const speed of reachable) {
      if (stops.includes(speed)) continue;
      for (let i = 0; i <= stops.length; i++) {
        const tryStops = [...stops.slice(0, i), speed, ...stops.slice(i)];
        const tryRoute = routeThrough(tryStops);
        const tryCost = boostedCost(map, tryRoute);
        // Only a real saving counts (the small margin ignores rounding errors)
        if (tryCost < cost - 0.000001) {
          cost = tryCost;
          better = { stops: tryStops, route: tryRoute };
        }
      }
    }
    if (better === null) return route;
    ({ stops, route } = better);
  }
}

// The route from every spawn point of `map` to the castle, with `blocked` tiles as walls.
// Result: { field, routes } where routes is a list of { spawn, route, cost }.
//   cost = the length of the route in time units (the number on the badge). It grows when a
//          Lure tower makes the route longer. Speed boosts are not taken off it.
// Result is null if ANY spawn point has no route to the castle or to a checkpoint: that is what the
// block rule checks.
// (A Lure tower can never block anything: it only adds stops to routes that already exist.)
// `levels` = (optional) Map of tile index -> level: a higher level Lure tower has a bigger pull zone.
export function findRoutes(map, blocked, levels = null) {
  const field = computeFlowField(map.tiles, map.castle, blocked);
  const checkpoints = checkpointStops(map, blocked);
  // With checkpoints on the map, a stop on the way may not lead through the castle
  const walls = checkpoints.length > 0 ? wallsWithCastle(map, blocked) : blocked;
  const lures = lureTowers(map, blocked, levels, walls);
  const speeds = speedTiles(map, walls);
  const routes = [];
  for (const spawn of map.spawns) {
    if (traceRoute(map.tiles, field, spawn) === null) return null;
    if (checkpoints.some((c) => c.field[tileIndex(spawn.col, spawn.row)] === Infinity)) return null;
    const route = quickestRoute(map, field, spawn, speeds, lures, checkpoints);
    // Add up what the tiles of the route cost: every step pays the cost of the tile it enters
    let cost = 0;
    for (let i = 1; i < route.length; i++) cost += costOf(map.tiles[route[i].row][route[i].col]);
    routes.push({ spawn, route, cost });
  }
  return { field, routes };
}
