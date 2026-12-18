// pathing.js - how enemies find their way to the castle.
//
// THE IDEA ("flow field"):
// Instead of searching from every spawn point, we start at the CASTLE and work outwards.
// Every tile gets a number: the cost for an enemy standing there to reach the castle.
// Then an enemy only has to step to the neighbour with the lowest number, again and again.
// The search method is called Dijkstra. Nothing here draws anything.

import { CONFIG } from './config.js';
import { tileIndex } from './grid.js';
import { neighbors } from './hex.js';

// What it costs an enemy to step ONTO a tile of this type (Infinity = cannot enter).
export function costOf(type) {
  return CONFIG.terrainCost[type];
}

// Work out the cost-to-castle number for every tile.
//   tiles   = the map's tiles[row][col]
//   castle  = { col, row }
//   blocked = a Set of tile indexes that enemies cannot enter (these are the towers)
// Result: a list where field[tileIndex(col, row)] is the cost, or Infinity if there is no route.
export function computeFlowField(tiles, castle, blocked) {
  const total = CONFIG.mapCols * CONFIG.mapRows;
  const field = new Array(total).fill(Infinity);
  const finished = new Array(total).fill(false);
  field[tileIndex(castle.col, castle.row)] = 0;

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

// Follow the flow field from `start` down to the castle.
// Result: a list of { col, row }, from `start` to the castle, or null if there is no route.
// When two neighbours are equally good, the one with the lower tile index is taken
// (GDD: deterministic ties), so the route never flickers between equal choices.
export function traceRoute(tiles, field, start) {
  if (field[tileIndex(start.col, start.row)] === Infinity) return null;

  const route = [{ col: start.col, row: start.row }];
  let col = start.col;
  let row = start.row;

  // The castle is the only tile with cost 0, so we stop there.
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

// The route from every spawn point of `map` to the castle, with `blocked` tiles as walls.
// Result: { field, routes } where routes is a list of { spawn, route, cost }.
//   cost = the length of the route in time units (the number on the badge).
// Result is null if ANY spawn point has no route: that is what the block rule checks.
export function findRoutes(map, blocked) {
  const field = computeFlowField(map.tiles, map.castle, blocked);
  const routes = [];
  for (const spawn of map.spawns) {
    const route = traceRoute(map.tiles, field, spawn);
    if (route === null) return null;
    routes.push({ spawn, route, cost: field[tileIndex(spawn.col, spawn.row)] });
  }
  return { field, routes };
}
