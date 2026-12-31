// Tests for the spawn points and the boss waves. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { isBossWave, pickAllSpawns } from './spawns.js';

describe('spawn points', () => {
  it('all of them attack', () => {
    expect(pickAllSpawns({ spawns: [{}] })).toEqual([0]);
    expect(pickAllSpawns({ spawns: [{}, {}, {}] })).toEqual([0, 1, 2]);
  });
});

describe('boss waves', () => {
  it('are the last wave of every stage', () => {
    expect([1, 4, 6, 9].some(isBossWave)).toBe(false);
    expect([5, 10, 15].every(isBossWave)).toBe(true);
    expect(isBossWave(0)).toBe(false);
  });
});
