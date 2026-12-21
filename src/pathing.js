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

import { CONFIG } from './config.js';
import { tileIndex, tileFromIndex } from './grid.js';
import { neighbors, distance } from './hex.js';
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
  const total = CONFIG.mapCols * CONFIG.mapRows;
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
function lureTowers(map, towers, levels) {
  if (!(towers instanceof Map)) return [];
  const lures = [];
  for (const [index, id] of [...towers].sort((a, b) => a[0] - b[0])) {
    const lure = typeOf(id) && typeOf(id).lure;
    if (!lure) continue;
    const at = tileFromIndex(index);
    const level = (levels && levels.get(index)) || 1;
    const radius = lure.radius + (level - 1) * lure.radiusPerLevel;
    const stops = [];
    for (let row = 0; row < CONFIG.mapRows; row++) {
      for (let col = 0; col < CONFIG.mapCols; col++) {
        const here = tileIndex(col, row);
        if (here === index || towers.has(here)) continue;
        if (costOf(map.tiles[row][col]) === Infinity) continue;
        if (distance(at.col, at.row, col, row) > 1) continue; // only the tiles next to the tower
        stops.push({ tile: { col, row }, field: computeFlowField(map.tiles, { col, row }, towers) });
      }
    }
    lures.push({ at, radius, stops });
  }
  return lures;
}

// The speed tiles of the map (an enemy ability, see abilities.js) work like Lure towers that a Grunt
// walks ONTO: a route that comes within CONFIG.enemyAbilities.speed.pull tiles of one must first
// walk to that tile, and then goes on to the castle. Returned in the same shape as lureTowers
// (the one stop is the tile itself). A speed tile never has a tower on it, so it can always be reached.
function speedPulls(map, towers) {
  const pulls = [];
  for (let row = 0; row < CONFIG.mapRows; row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) {
      if (map.tiles[row][col] !== 'speed') continue;
      const tile = { col, row };
      pulls.push({ at: tile, radius: CONFIG.enemyAbilities.speed.pull, stops: [{ tile, field: computeFlowField(map.tiles, tile, towers) }] });
    }
  }
  return pulls;
}

// The route from `spawn`, bent by the Lure towers. `field` = the flow field to the castle.
// The Grunt follows its cheapest way to the castle. If that way comes within the pull zone of a
// Lure tower, it first walks to a tile next to that tower (the stop that adds least to the whole
// trip), and from there the cheapest way is worked out again, so it can be pulled by the next
// Lure tower. A Lure tower the route passes right next to counts as visited. A Lure tower that
// cannot be reached (walled in, or no way on to the castle from its stops) is ignored.
function routeVia(map, field, spawn, lures) {
  const same = (a, b) => a.col === b.col && a.row === b.row;
  const visited = (lure, route) => lure.stops.some((s) => route.some((t) => same(t, s.tile)));

  let route = [{ col: spawn.col, row: spawn.row }];
  let here = route[0];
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

// The route from every spawn point of `map` to the castle, with `blocked` tiles as walls.
// Result: { field, routes } where routes is a list of { spawn, route, cost }.
//   cost = the length of the route in time units (the number on the badge). It grows when a
//          Lure tower makes the route longer.
// Result is null if ANY spawn point has no route: that is what the block rule checks.
// (A Lure tower can never block anything: it only adds stops to routes that already exist.)
// `levels` = (optional) Map of tile index -> level: a higher level Lure tower has a bigger pull zone.
export function findRoutes(map, blocked, levels = null) {
  const field = computeFlowField(map.tiles, map.castle, blocked);
  const lures = [...lureTowers(map, blocked, levels), ...speedPulls(map, blocked)];
  const routes = [];
  for (const spawn of map.spawns) {
    let route = traceRoute(map.tiles, field, spawn);
    if (route === null) return null;
    if (lures.length > 0) route = routeVia(map, field, spawn, lures);
    // Add up what the tiles of the route cost: every step pays the cost of the tile it enters
    let cost = 0;
    for (let i = 1; i < route.length; i++) cost += costOf(map.tiles[route[i].row][route[i].col]);
    routes.push({ spawn, route, cost });
  }
  return { field, routes };
}
