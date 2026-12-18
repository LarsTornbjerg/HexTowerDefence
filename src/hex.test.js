// Tests for the hex maths. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { neighbors, distance, hexToPixel, pixelToHex, isInBounds, hexWidth, rangeRadius } from './hex.js';

describe('neighbors', () => {
  it('gives six neighbours for a tile in the middle', () => {
    expect(neighbors(3, 4)).toHaveLength(6); // even row
    expect(neighbors(3, 5)).toHaveLength(6); // odd row
  });

  it('gives fewer neighbours at the corners of the map', () => {
    expect(neighbors(0, 0)).toHaveLength(2); // top-left: only east and south-east
    expect(neighbors(6, 11)).toHaveLength(2); // bottom-right: only west and north-west
    expect(neighbors(0, 1)).toHaveLength(5); // left edge of an odd row loses just one
  });

  it('gives the right tiles for an even and an odd row', () => {
    const even = neighbors(3, 4).map((n) => n.col + ',' + n.row).sort();
    expect(even).toEqual(['2,3', '2,4', '2,5', '3,3', '3,5', '4,4']);

    const odd = neighbors(3, 5).map((n) => n.col + ',' + n.row).sort();
    expect(odd).toEqual(['2,5', '3,4', '3,6', '4,4', '4,5', '4,6']);
  });

  it('is symmetric: if B is a neighbour of A, then A is a neighbour of B', () => {
    for (let row = 0; row < CONFIG.mapRows; row++) {
      for (let col = 0; col < CONFIG.mapCols; col++) {
        for (const n of neighbors(col, row)) {
          const back = neighbors(n.col, n.row).some((b) => b.col === col && b.row === row);
          expect(back).toBe(true);
        }
      }
    }
  });
});

describe('distance', () => {
  it('is 0 to itself and 1 to every neighbour', () => {
    expect(distance(3, 4, 3, 4)).toBe(0);
    for (const n of neighbors(3, 4)) {
      expect(distance(3, 4, n.col, n.row)).toBe(1);
    }
  });

  it('is the same in both directions', () => {
    expect(distance(0, 0, 6, 11)).toBe(distance(6, 11, 0, 0));
  });

  it('counts steps along a row and down the map', () => {
    expect(distance(0, 0, 5, 0)).toBe(5); // straight along a row
    expect(distance(0, 0, 0, 2)).toBe(2); // two rows down
    expect(distance(0, 0, 6, 11)).toBe(12); // corner to corner: 11 rows down, 1 column over
  });
});

describe('pixels and hexes', () => {
  const size = 24;

  it('turns the centre of every tile back into the same tile', () => {
    for (let row = 0; row < CONFIG.mapRows; row++) {
      for (let col = 0; col < CONFIG.mapCols; col++) {
        const { x, y } = hexToPixel(col, row, size);
        expect(pixelToHex(x, y, size)).toEqual({ col, row });
      }
    }
  });

  it('still finds the tile when the pixel is a little off-centre', () => {
    const { x, y } = hexToPixel(2, 3, size);
    expect(pixelToHex(x + 5, y - 5, size)).toEqual({ col: 2, row: 3 });
  });

  it('returns null outside the map', () => {
    expect(pixelToHex(-50, -50, size)).toBeNull();
    expect(pixelToHex(5000, 5000, size)).toBeNull();
  });
});

describe('isInBounds', () => {
  it('accepts tiles on the map and refuses tiles off it', () => {
    expect(isInBounds(0, 0)).toBe(true);
    expect(isInBounds(6, 11)).toBe(true);
    expect(isInBounds(7, 0)).toBe(false);
    expect(isInBounds(0, 12)).toBe(false);
    expect(isInBounds(-1, 5)).toBe(false);
  });
});

describe('rangeRadius (the circle drawn for a tower range)', () => {
  // Look at a patch of tiles around the middle tile (20, 20), using the same pixel maths as the game
  const middle = { col: 20, row: 20 };
  const centre = hexToPixel(middle.col, middle.row, 1);

  // Distance from the middle tile's centre to another tile's centre, in tile widths
  function centreDistance(col, row) {
    const p = hexToPixel(col, row, 1);
    return Math.hypot(p.x - centre.x, p.y - centre.y) / hexWidth(1);
  }

  for (const range of [1, 2, 3, 4, 5, 6]) {
    it('for range ' + range + ' holds every tile in range and no tile out of range', () => {
      const radius = rangeRadius(range);
      for (let row = 20 - range - 3; row <= 20 + range + 3; row++) {
        for (let col = 20 - range - 3; col <= 20 + range + 3; col++) {
          const inRange = distance(middle.col, middle.row, col, row) <= range;
          expect(centreDistance(col, row) < radius).toBe(inRange);
        }
      }
    });
  }

  it('keeps the circle edge clear of every tile centre for the ranges we use (3 and 4)', () => {
    // At least 0.15 of a tile width from the nearest tile centre, so it never runs through a middle
    for (const range of [3, 4]) {
      const radius = rangeRadius(range);
      for (let row = 10; row <= 30; row++) {
        for (let col = 10; col <= 30; col++) {
          expect(Math.abs(centreDistance(col, row) - radius)).toBeGreaterThan(0.15);
        }
      }
    }
  });
});
