import { describe, it, expect } from 'vitest';
import { twoWaySteps, linePoints } from './route.js';

const tile = (col, row) => ({ col, row });

describe('route line', () => {
  it('finds the steps that are walked both ways', () => {
    // Along, down a side branch, back up, and on
    const route = [tile(0, 0), tile(1, 0), tile(1, 1), tile(1, 0), tile(2, 0)];
    expect(twoWaySteps(route)).toEqual([false, true, true, false]);
  });

  it('keeps a one-way route through the tile centres', () => {
    const centers = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }];
    const points = linePoints(centers, [false, false], 3);
    expect(points.map((p) => p.in)).toEqual(centers);
    expect(points.every((p) => p.in === p.out && !p.turn)).toBe(true);
  });

  it('keeps a two-way step to the side all the way, and lets the one-way step slant to it', () => {
    const centers = [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 20 }];
    expect(linePoints(centers, [false, true], 3).map((p) => p.in)).toEqual([{ x: 0, y: 0 }, { x: 3, y: 10 }, { x: 3, y: 20 }]);
  });

  it('draws the way there and the way back side by side, with a half circle at the turn', () => {
    const centers = [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 0 }]; // down and up again
    const points = linePoints(centers, [true, true], 3);
    expect(points.map((p) => [p.in.x, p.out.x])).toEqual([[3, 3], [3, -3], [-3, -3]]);
    expect(points[1].turn).toEqual({ center: { x: 0, y: 10 }, radius: 3, start: 0 });
  });
});
