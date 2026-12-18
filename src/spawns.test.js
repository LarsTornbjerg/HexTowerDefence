// Tests for the spawn schedule. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { openSpawnCount, nextOpening, spawnStatus, spawnOpensAt, spawnNotice } from './spawns.js';

describe('the spawn schedule (M3)', () => {
  it('adds up to the number of spawn points the generator makes', () => {
    const total = CONFIG.spawnSchedule.reduce((sum, step) => sum + step.count, 0);
    expect(total).toBe(CONFIG.generator.spread.count);
  });

  it('opens 1 spawn point at wave 1, 3 at wave 4 and all 5 at wave 8', () => {
    expect([1, 2, 3].map(openSpawnCount)).toEqual([1, 1, 1]);
    expect([4, 5, 7].map(openSpawnCount)).toEqual([3, 3, 3]);
    expect([8, 9, 50].map(openSpawnCount)).toEqual([5, 5, 5]);
  });

  it('knows which group opens next', () => {
    expect(nextOpening(1)).toEqual({ wave: 4, count: 2, first: 1, end: 3 });
    expect(nextOpening(3)).toEqual({ wave: 4, count: 2, first: 1, end: 3 });
    expect(nextOpening(4)).toEqual({ wave: 8, count: 2, first: 3, end: 5 });
    expect(nextOpening(8)).toBe(null);
  });

  it('says whether each spawn point is open, next or later', () => {
    const at = (wave) => [0, 1, 2, 3, 4].map((i) => spawnStatus(wave, i));
    expect(at(1)).toEqual(['open', 'next', 'next', 'later', 'later']);
    expect(at(4)).toEqual(['open', 'open', 'open', 'next', 'next']);
    expect(at(8)).toEqual(['open', 'open', 'open', 'open', 'open']);
  });

  it('says in which wave each spawn point opens', () => {
    expect([0, 1, 2, 3, 4].map(spawnOpensAt)).toEqual([1, 4, 4, 8, 8]);
  });

  it('warns in the build phase before and during the wave that opens spawn points', () => {
    expect(spawnNotice(1)).toBe(null);
    expect(spawnNotice(3)).toBe('Next wave: 2 new spawn points open.');
    expect(spawnNotice(4)).toBe('2 new spawn points open this wave!');
    expect(spawnNotice(5)).toBe(null);
    expect(spawnNotice(7)).toBe('Next wave: 2 new spawn points open.');
    expect(spawnNotice(8)).toBe('2 new spawn points open this wave!');
    expect(spawnNotice(9)).toBe(null);
  });
});
