import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { startRun, MODE } from './run.js';
import { validateMap } from './generator.js';
import { computeLayout, setScroll, isInView } from './render.js';
import { createReveal, tileProgress, revealDone, revealFront } from './reveal.js';

const count = (map, type) => map.tiles.flat().filter((t) => t === type).length;

describe('tall Play maps', () => {
  it('are 18 rows, with the same number of special tiles and the castle in the lower half', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const { map, routes } = startRun(MODE.ROGUELIKE, seed, 3);
      expect(map.tiles.length).toBe(CONFIG.roguelike.mapRows);
      expect(count(map, 'rock')).toBeGreaterThanOrEqual(12);
      expect(count(map, 'rock')).toBeLessThanOrEqual(14);
      for (const type of ['buff', 'water', 'lava']) expect(count(map, type)).toBe(1);
      expect(map.castle.row).toBeGreaterThanOrEqual(CONFIG.roguelike.mapRows / 2);
      expect(routes[0].route.length - 1).toBeGreaterThanOrEqual(CONFIG.roguelike.pathSteps[0]);
    }
  });

  it('leaves Endless maps at 12 rows, also after a Play map', () => {
    startRun(MODE.ROGUELIKE, 'a', 3);
    const { map } = startRun(MODE.ENDLESS, 'a', 3);
    expect(map.tiles.length).toBe(12);
    expect(validateMap(map)).toEqual([]);
  });
});

describe('scrolling', () => {
  it('shows 12 rows of a tall map at the same size as a short one', () => {
    startRun(MODE.ENDLESS, 'a', 3);
    const short = computeLayout(360, 600);
    startRun(MODE.ROGUELIKE, 'a', 3);
    const tall = computeLayout(360, 600);
    expect(tall.size).toBeCloseTo(short.size);
    expect(short.maxScroll).toBe(0);
    expect(tall.maxScroll).toBeCloseTo((CONFIG.roguelike.mapRows - CONFIG.mapRows) * 1.5 * tall.size);
  });

  it('stays inside the map, and the hidden part cannot be touched', () => {
    startRun(MODE.ROGUELIKE, 'a', 3);
    const layout = computeLayout(360, 600);
    setScroll(layout, -50);
    expect(layout.scrollY).toBe(0);
    setScroll(layout, 1e6);
    expect(layout.scrollY).toBe(layout.maxScroll);
    expect(isInView(layout.viewTop - 1, layout)).toBe(false);
    expect(isInView(layout.viewTop + 1, layout)).toBe(true);
  });
});

describe('the reveal', () => {
  it('starts at the top and ends with every tile', () => {
    const reveal = createReveal(CONFIG.roguelike.mapRows, 0);
    expect(tileProgress(reveal, 0, 0)).toBe(0);
    reveal.time = 0.5;
    expect(tileProgress(reveal, 0, 0)).toBe(1);
    expect(tileProgress(reveal, 0, 17)).toBe(0);
    expect(revealFront(reveal)).toBe(5); // 10 rows a second, no pause
    expect(revealDone(reveal, 1000)).toBe(false);
    expect(revealDone(reveal, 20000)).toBe(true);
    reveal.time = 20;
    expect(tileProgress(reveal, 6, 17)).toBe(1);
    expect(revealFront(reveal)).toBe(CONFIG.roguelike.mapRows);
  });
});
