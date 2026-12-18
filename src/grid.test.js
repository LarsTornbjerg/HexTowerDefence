// Tests for the debug map. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { makeDebugGrid } from './grid.js';

describe('makeDebugGrid', () => {
  const grid = makeDebugGrid();

  it('is 7 columns by 12 rows (GDD)', () => {
    expect(CONFIG.mapCols).toBe(7);
    expect(CONFIG.mapRows).toBe(12);
    expect(grid.tiles).toHaveLength(12);
    expect(grid.tiles[0]).toHaveLength(7);
  });

  it('puts the castle on the middle tile of the bottom row (GDD)', () => {
    expect(grid.castle).toEqual({ col: 3, row: 11 });
  });

  it('puts the first spawn point on the top row', () => {
    expect(grid.spawns).toHaveLength(1);
    expect(grid.spawns[0].row).toBe(0);
  });
});
