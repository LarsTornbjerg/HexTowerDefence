// hex.js - all the hexagon maths in one place. Nothing here draws anything.
//
// WHAT IS A HEX GRID?
// Our hexes are "pointy-top" (a corner points up). A tile is named by two numbers:
//   col = column (0 is the left side), row = row (0 is the top).
// Every second row is pushed half a hex to the right so the hexes fit together.
// This layout is called "odd-r offset": the odd rows (1, 3, 5, ...) are pushed right.
//
// Moving to a neighbour is not the same for every row, because of that push:
//
//        even row (0, 2, 4...)         odd row (1, 3, 5...)
//           NW  NE                         NW  NE
//          W  tile  E                     W  tile  E
//           SW  SE                         SW  SE
//
// To measure distance we convert to "cube" coordinates (q, r, s), where the
// maths is simple. You can ignore how that works; the tests check it for us.

import { CONFIG } from './config.js';

const SQRT3 = Math.sqrt(3);

// How many rows the map in play has. Endless maps have CONFIG.mapRows, Play (roguelike) maps are
// taller. It is set whenever a map is made, started or searched (see generator.js, towers.js,
// pathing.js). Only one map is in play at a time.
let rowCount = CONFIG.mapRows;
export function mapRows() {
  return rowCount;
}
export function setMapRows(rows) {
  rowCount = rows;
}

// The six neighbours as [change in col, change in row].
// The list differs for even and odd rows (see the picture above).
const NEIGHBOR_STEPS = {
  even: [[+1, 0], [0, -1], [-1, -1], [-1, 0], [-1, +1], [0, +1]],
  odd: [[+1, 0], [+1, -1], [0, -1], [-1, 0], [0, +1], [+1, +1]],
};

// Is this (col, row) on the map?
export function isInBounds(col, row) {
  return col >= 0 && col < CONFIG.mapCols && row >= 0 && row < rowCount;
}

// The up-to-six neighbours of a tile, as a list of { col, row }.
// Tiles outside the map are left out, so an edge tile has fewer.
export function neighbors(col, row) {
  const steps = row % 2 === 0 ? NEIGHBOR_STEPS.even : NEIGHBOR_STEPS.odd;
  const result = [];
  for (const [dCol, dRow] of steps) {
    const nCol = col + dCol;
    const nRow = row + dRow;
    if (isInBounds(nCol, nRow)) {
      result.push({ col: nCol, row: nRow });
    }
  }
  return result;
}

// Convert (col, row) to cube coordinates { q, r, s } (q + r + s is always 0).
export function offsetToCube(col, row) {
  const q = col - (row - (row & 1)) / 2;
  const r = row;
  return { q, r, s: -q - r };
}

// Distance in tiles between two tiles: the number of steps you need to walk.
export function distance(colA, rowA, colB, rowB) {
  const a = offsetToCube(colA, rowA);
  const b = offsetToCube(colB, rowB);
  return Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.s - b.s));
}

// The radius of the circle that is drawn for a tower with this range, measured in tile
// widths (two neighbouring tiles have their centres 1 apart).
//
// Tile centres lie at fixed distances from a tower: for example 3, 3.46, 4, 4.36 ... tile
// widths. The circle edge is put exactly halfway between the farthest tile that is IN range
// and the nearest tile that is OUT of range. So the circle holds exactly the tiles in range
// and its edge never runs through the middle of a tile.
export function rangeRadius(range) {
  let inner = 0; // the centre distance of the farthest tile in range
  let outer = Infinity; // the centre distance of the nearest tile just out of range
  for (let q = -range - 1; q <= range + 1; q++) {
    for (let r = -range - 1; r <= range + 1; r++) {
      const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)); // hex distance
      const centerDistance = Math.sqrt(q * q + q * r + r * r);
      if (ring <= range) inner = Math.max(inner, centerDistance);
      else if (ring === range + 1) outer = Math.min(outer, centerDistance);
    }
  }
  // For big ranges the rings overlap and no circle fits exactly: use a plain half-tile margin
  return outer > inner ? (inner + outer) / 2 : range + 0.5;
}

// --- Pixels <-> hexes ---
// `size` is the distance from a hex centre to one of its corners, in pixels.
// A pointy-top hex is  size * sqrt(3) wide  and  size * 2 tall.
// Pixel positions are measured from the top-left corner of the map area.

// Width of one hex in pixels.
export function hexWidth(size) {
  return SQRT3 * size;
}

// Total size of the whole map in pixels (it is half a hex wider because of the pushed rows).
// (`rows` = measure only that many rows, for example the part that fits on the screen)
export function mapPixelSize(size, rows = rowCount) {
  const width = hexWidth(size) * (CONFIG.mapCols + 0.5);
  const height = size * (1.5 * (rows - 1) + 2);
  return { width, height };
}

// The pixel position of the CENTRE of a tile.
export function hexToPixel(col, row, size) {
  const x = hexWidth(size) * (col + 0.5 + 0.5 * (row & 1));
  const y = size * (1 + 1.5 * row);
  return { x, y };
}

// The tile under a pixel position, or null if the pixel is outside the map.
export function pixelToHex(x, y, size) {
  // Shift so that (0, 0) is the centre of tile (0, 0).
  const px = x - hexWidth(size) / 2;
  const py = y - size;

  // Fractional "axial" coordinates (a position between tiles)
  const qFloat = ((SQRT3 / 3) * px - (1 / 3) * py) / size;
  const rFloat = ((2 / 3) * py) / size;

  // Round to the nearest whole hex (done in cube coordinates).
  const { q, r } = cubeRound(qFloat, rFloat, -qFloat - rFloat);

  // Back to (col, row)
  const row = r;
  const col = q + (r - (r & 1)) / 2;
  return isInBounds(col, row) ? { col, row } : null;
}

// Round fractional cube coordinates to the nearest hex.
function cubeRound(q, r, s) {
  let rq = Math.round(q);
  let rr = Math.round(r);
  let rs = Math.round(s);

  // Rounding each number separately can break q + r + s = 0.
  // Fix the one that was rounded the most.
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) {
    rq = -rr - rs;
  } else if (dr > ds) {
    rr = -rq - rs;
  } else {
    rs = -rq - rr;
  }
  return { q: rq, r: rr, s: rs };
}

// The six corner points of a hex, for drawing it.
export function hexCorners(centerX, centerY, size) {
  const corners = [];
  for (let i = 0; i < 6; i++) {
    // Pointy-top hexes start at -30 degrees and go round in steps of 60.
    const angle = ((60 * i - 30) * Math.PI) / 180;
    corners.push({
      x: centerX + size * Math.cos(angle),
      y: centerY + size * Math.sin(angle),
    });
  }
  return corners;
}
